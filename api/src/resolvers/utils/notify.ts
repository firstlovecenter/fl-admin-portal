/* eslint-disable no-console */
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda'
import { loadSecrets } from '../secrets'
import { summariseError, throwToSentry } from './utils'

interface EmailPayload {
  from: string
  to: string | string[]
  subject: string
  text?: string
  html?: string
  replyTo?: string
}

interface SmsPayload {
  recipient: string[]
  sender: string
  message: string
}

type NotificationResource = '/send-email' | '/send-sms'

interface NotificationEvent {
  resource: string
  path: string
  httpMethod: string
  headers: {
    'x-secret-key': string
    'content-type': string
  }
  body: string
  isBase64Encoded: boolean
}

/**
 * SYN-309: the SMS could not go out because the recipient's stored phone
 * number is not a phone number (e.g. a truncated `233XXXXXXX`). That is bad
 * data on the member record, not a service failure, so fire-and-forget
 * callers log it below ERROR instead of filing an error-intake ticket.
 * Thrown by sendBulkSMS before the send, and for the notify service's 400 on
 * /send-sms (its "No valid recipient phone number" refusal, SYN-274).
 */
export class InvalidSmsRecipientError extends Error {
  constructor(message = 'No valid SMS recipient phone number') {
    super(message)
    this.name = 'InvalidSmsRecipientError'
  }
}

const lambdaClient = new LambdaClient({
  region: process.env.AWS_REGION || 'eu-west-2',
})

/**
 * Get the secret key for notification service authentication
 * Loaded from AWS Secrets Manager for security
 */
const getNotificationSecretKey = async (): Promise<string> => {
  const SECRETS = await loadSecrets()
  const key = SECRETS.FLC_NOTIFY_KEY
  if (!key) {
    throw new Error('FLC_NOTIFY_KEY not found in secrets')
  }
  console.log('[Notification] Using FLC_NOTIFY_KEY for authentication')
  return key
}

/**
 * Determine which notification Lambda to use based on environment
 * Uses ENVIRONMENT from AWS Secrets Manager ("development" or "production")
 */
const getNotificationLambdaName = async (): Promise<string> => {
  const SECRETS = await loadSecrets()
  const environment = SECRETS.ENVIRONMENT || 'production'

  if (environment === 'development') {
    return 'dev-flc-notify-service'
  }

  return 'flc-notify-service'
}

/**
 * Read the provider's quota code (e.g. `daily_quota_exceeded`,
 * `rate_limit_exceeded`) from a notify-service error body so the log tells a
 * spent daily allowance apart from a short throttle. The code carries no PII.
 */
const quotaCode = (body: unknown): string => {
  try {
    const parsed = typeof body === 'string' ? JSON.parse(body) : body
    return parsed?.data?.code ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * SYN-309: whether a /send-sms 400 is the service's "No valid recipient phone
 * number" refusal (SYN-274) rather than another validation failure.
 */
const isNoValidRecipient = (body: unknown): boolean => {
  try {
    const parsed = typeof body === 'string' ? JSON.parse(body) : body
    return parsed?.message === 'No valid recipient phone number'
  } catch {
    return false
  }
}

/**
 * Send a notification (email or SMS) via the FLC notification service Lambda.
 * Routes to the requested resource (`/send-email` or `/send-sms`) on the
 * env-aware Lambda, authenticated with FLC_NOTIFY_KEY.
 * @param resource - The notification service route to hit
 * @param payload - Email or SMS payload for that route
 * @returns Promise<boolean> - True if the notification was sent successfully
 */
const invokeNotificationLambda = async (
  resource: NotificationResource,
  payload: EmailPayload | SmsPayload
): Promise<boolean> => {
  try {
    const lambdaName = await getNotificationLambdaName()
    const secretKey = await getNotificationSecretKey()

    console.log('[Notification] Lambda name:', lambdaName)

    // Construct the notification event
    const event: NotificationEvent = {
      resource,
      path: resource,
      httpMethod: 'POST',
      headers: {
        'x-secret-key': secretKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      isBase64Encoded: false,
    }

    console.log('[Notification] Sending', resource, 'via', lambdaName)

    // Invoke the notification service Lambda
    const command = new InvokeCommand({
      FunctionName: lambdaName,
      InvocationType: 'RequestResponse',
      Payload: JSON.stringify(event),
    })

    const response = await lambdaClient.send(command)

    console.log('[Notification] Lambda response status:', response.StatusCode)
    console.log('[Notification] Function error:', response.FunctionError)

    // Parse response. Only the service's statusCode is logged — the body may
    // echo back PII (e.g. SMS recipient numbers), which must never reach logs.
    if (response.Payload) {
      // A non-JSON payload must not reach the log: Node's JSON.parse error
      // quotes the start of the text, which can carry a recipient address.
      let result: { statusCode?: number; body?: unknown }
      try {
        result = JSON.parse(new TextDecoder().decode(response.Payload))
      } catch {
        throw new Error('Notification service returned a non-JSON payload')
      }

      console.log('[Notification] Service status code:', result.statusCode)

      if (response.StatusCode === 200 && result.statusCode === 200) {
        console.log('[Notification] Notification sent successfully')
        return true
      }
      // SYN-300: 429 = the email provider's allowance is used up
      // (flc-notify-service#10). Every email caller sends after its write has
      // landed, so skip the email rather than 500 the mutation. SMS still
      // throws: OTP and payment callers must know the message never left.
      if (resource === '/send-email' && result.statusCode === 429) {
        console.warn(
          '[Notification] Email skipped, provider quota:',
          quotaCode(result.body)
        )
        return false
      }
      // SYN-309: the recipient's number is not a phone number. Any other 400
      // (e.g. a missing message) stays a failure below.
      if (
        resource === '/send-sms' &&
        result.statusCode === 400 &&
        isNoValidRecipient(result.body)
      ) {
        throw new InvalidSmsRecipientError(
          'Notification service rejected the SMS recipient: status 400'
        )
      }
      // SYN-253: rethrow only — the GraphQL error logger (or the caller that
      // swallows the error) logs the failure once, at the point it is handled.
      throwToSentry(
        'Notification sending failed',
        `status ${result.statusCode}`
      )
      return false
    }

    console.warn('[Notification] No payload in response')
    return false
  } catch (error) {
    if (error instanceof InvalidSmsRecipientError) throw error
    throwToSentry('Error sending notification via Lambda', error)
    return false
  }
}

/**
 * Send an email, best effort. Every email caller (servant promotion and
 * removal, create / close-down flows) sends after its write has landed, so a
 * failed email must not turn a saved change into a 500 — the user would retry
 * and duplicate the write. SYN-300 skipped the quota case (429); SYN-301 /
 * SYN-302 extend that to any failure (a 502, a Lambda function error, an
 * invoke error). The failure is logged once here, where it is handled
 * (SYN-253), as the error message only — never the payload or recipient.
 * SMS does not use this: OTP and payment callers must still see the throw.
 */
const sendEmailBestEffort = async (payload: EmailPayload): Promise<boolean> => {
  try {
    return await invokeNotificationLambda('/send-email', payload)
  } catch (error) {
    console.error('[Notification] Email not sent:', summariseError(error))
    return false
  }
}

/**
 * Generate HTML email template for servant promotion
 */
const generatePromotionEmailHtml = (
  firstName: string,
  lastName: string,
  servantType: string,
  churchName: string,
  helpDeskLink: string
): string => {
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html dir="ltr" lang="en">
  <head>
    <meta content="text/html; charset=UTF-8" http-equiv="Content-Type" />
    <meta name="x-apple-disable-message-reformatting" />
  </head>
  <body style='background-color:rgb(243,244,246);font-family:ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";padding-top:40px;padding-bottom:40px'>
    <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(255,255,255);max-width:600px;margin-left:auto;margin-right:auto;border-radius:8px;box-shadow:var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), 0 0 #0000">
      <tbody>
        <tr style="width:100%">
          <td>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(220,38,38);color:rgb(255,255,255);text-align:center;padding-top:40px;padding-bottom:40px;border-top-left-radius:8px;border-top-right-radius:8px">
              <tbody>
                <tr>
                  <td>
                    <h1 style="font-size:28px;font-weight:700;margin:0px;margin-bottom:8px">First Love Center</h1>
                    <p style="font-size:16px;margin:0px;opacity:0.9;line-height:24px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">Servanthood Status Update</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="padding-left:40px;padding-right:40px;padding-top:48px;padding-bottom:48px">
              <tbody>
                <tr>
                  <td>
                    <p style="font-size:18px;color:rgb(31,41,55);margin-bottom:0px;margin:0px;line-height:24px;margin-top:0px;margin-left:0px;margin-right:0px">Hi ${firstName} ${lastName},</p>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">🎉 <strong>Congratulations!</strong> We are delighted to inform you that you have been appointed to serve as the <strong style="color:rgb(220,38,38)">${servantType}</strong> for <strong>${churchName}</strong>.</p>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">This is an important ministry position, and we trust that God will use you mightily in this role to advance His kingdom.</p>
                    <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(254,242,242);border-left-width:4px;border-color:rgb(220,38,38);padding:24px;margin-bottom:40px;border-top-right-radius:4px;border-bottom-right-radius:4px">
                      <tbody>
                        <tr>
                          <td>
                            <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px"><strong>Next Steps:</strong> Please visit <a href="${helpDeskLink}" style="color:rgb(220,38,38);font-weight:700;text-decoration-line:none" target="_blank">our help center</a> to find comprehensive guidelines, instructions, and answers to frequently asked questions about your role.</p>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">May the Lord bless you abundantly as you continue to serve in His vineyard.</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <hr style="border-color:rgb(229,231,235);margin-left:40px;margin-right:40px;margin-top:40px;margin-bottom:40px;width:100%;border:none;border-top:1px solid #eaeaea" />
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="padding-left:40px;padding-right:40px;padding-bottom:48px">
              <tbody>
                <tr>
                  <td>
                    <p style="font-size:14px;color:rgb(75,85,99);line-height:24px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">If you do not understand this message or believe it has been sent in error, kindly contact your council admin for clarification.</p>
                    <p style="font-size:14px;color:rgb(75,85,99);line-height:24px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">Please do not respond to this email address as it is unmonitored and will not receive a reply.</p>
                    <p style="font-size:14px;color:rgb(55,65,81);line-height:24px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">On behalf of the Lead Pastor,<br /><strong>Regards</strong><br />The Administrator<br />First Love Center HQ<br />Accra</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(220,38,38);height:4px;border-bottom-right-radius:8px;border-bottom-left-radius:8px">
              <tbody>
                <tr>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  </body>
</html>`
}

/**
 * Generate HTML email template for servant removal
 */
const generateRemovalEmailHtml = (
  firstName: string,
  lastName: string,
  servantType: string,
  churchName: string
): string => {
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html dir="ltr" lang="en">
  <head>
    <meta content="text/html; charset=UTF-8" http-equiv="Content-Type" />
    <meta name="x-apple-disable-message-reformatting" />
  </head>
  <body style='background-color:rgb(243,244,246);font-family:ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";padding-top:40px;padding-bottom:40px'>
    <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(255,255,255);max-width:600px;margin-left:auto;margin-right:auto;border-radius:8px;box-shadow:var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), 0 0 #0000">
      <tbody>
        <tr style="width:100%">
          <td>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(220,38,38);color:rgb(255,255,255);text-align:center;padding-top:40px;padding-bottom:40px;border-top-left-radius:8px;border-top-right-radius:8px">
              <tbody>
                <tr>
                  <td>
                    <h1 style="font-size:28px;font-weight:700;margin:0px;margin-bottom:8px">First Love Center</h1>
                    <p style="font-size:16px;margin:0px;opacity:0.9;line-height:24px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">Servanthood Status Change</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="padding-left:40px;padding-right:40px;padding-top:48px;padding-bottom:48px">
              <tbody>
                <tr>
                  <td>
                    <p style="font-size:18px;color:rgb(31,41,55);margin-bottom:0px;margin:0px;line-height:24px;margin-top:0px;margin-left:0px;margin-right:0px">Hi ${firstName} ${lastName},</p>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">We regret to inform you that you have been removed from your position as <strong style="color:rgb(220,38,38)">${servantType}</strong> for <strong>${churchName}</strong>.</p>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">We encourage you to continue serving the Lord faithfully in whatever capacity He opens. Do not be discouraged by this change, as it presents an opportunity to grow and serve in new ways.</p>
                    <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(254,242,242);border-left-width:4px;border-color:rgb(220,38,38);padding:24px;margin-bottom:40px;border-top-right-radius:4px;border-bottom-right-radius:4px">
                      <tbody>
                        <tr>
                          <td>
                            <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px"><strong>Remember:</strong> Your value and calling in Christ are not defined by any single position. We remain grateful for your faithful service and trust God will direct you to the role He has prepared for you.</p>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                    <p style="font-size:16px;color:rgb(55,65,81);line-height:28px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">May God's peace and guidance accompany you always.</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <hr style="border-color:rgb(229,231,235);margin-left:40px;margin-right:40px;margin-top:40px;margin-bottom:40px;width:100%;border:none;border-top:1px solid #eaeaea" />
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="padding-left:40px;padding-right:40px;padding-bottom:48px">
              <tbody>
                <tr>
                  <td>
                    <p style="font-size:14px;color:rgb(75,85,99);line-height:24px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">If you do not understand this message or believe it has been sent in error, kindly contact your council admin for clarification.</p>
                    <p style="font-size:14px;color:rgb(75,85,99);line-height:24px;margin-bottom:0px;margin:0px;margin-top:0px;margin-left:0px;margin-right:0px">Please do not respond to this email address as it is unmonitored and will not receive a reply.</p>
                    <p style="font-size:14px;color:rgb(55,65,81);line-height:24px;margin:0px;margin-top:0px;margin-bottom:0px;margin-left:0px;margin-right:0px">On behalf of the Lead Pastor,<br /><strong>Regards</strong><br />The Administrator<br />First Love Center HQ<br />Accra</p>
                  </td>
                </tr>
              </tbody>
            </table>
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:rgb(220,38,38);height:4px;border-bottom-right-radius:8px;border-bottom-left-radius:8px">
              <tbody>
                <tr>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  </body>
</html>`
}

/**
 * Send email to servant when promoted to new position
 * @breaking Use sendServantPromotionEmail instead of sendSingleEmail
 */
export const sendServantPromotionEmail = async (
  email: string,
  firstName: string,
  lastName: string,
  churchType: string,
  servantType: string,
  churchName: string,
  helpDeskLink: string
): Promise<boolean> => {
  const html = generatePromotionEmailHtml(
    firstName,
    lastName,
    servantType,
    churchName,
    helpDeskLink
  )

  const payload: EmailPayload = {
    from: 'FL Accra Admin <no-reply@updates.firstlovecenter.com>',
    to: email,
    subject: 'FL Servanthood Status Update - Congratulations!',
    html,
    text: `Hi ${firstName} ${lastName}, Congratulations! You have been appointed to serve as the ${servantType} for ${churchName}. Please visit the help center for guidelines and instructions. May the Lord bless you abundantly.`,
  }

  return sendEmailBestEffort(payload)
}

/**
 * Send email to servant when removed from position
 * @breaking Use sendServantRemovalEmail instead of sendSingleEmail
 */
export const sendServantRemovalEmail = async (
  email: string,
  firstName: string,
  lastName: string,
  churchType: string,
  servantType: string,
  churchName: string
): Promise<boolean> => {
  const html = generateRemovalEmailHtml(
    firstName,
    lastName,
    servantType,
    churchName
  )

  const payload: EmailPayload = {
    from: 'FL Accra Admin <no-reply@updates.firstlovecenter.com>',
    to: email,
    subject: 'FL Servanthood Status Change',
    html,
    text: `Hi ${firstName} ${lastName}, We regret to inform you that you have been removed as the ${servantType} for ${churchName}. We encourage you to continue serving the Lord faithfully. May God's peace and guidance accompany you always.`,
  }

  return sendEmailBestEffort(payload)
}

/**
 * Generic email sending function
 * @breaking New interface - use specific functions like sendServantPromotionEmail
 */
export const sendEmail = async (payload: EmailPayload): Promise<boolean> => {
  return sendEmailBestEffort(payload)
}

/**
 * @deprecated Use sendServantPromotionEmail or sendServantRemovalEmail instead
 * This function is preserved for reference only - DO NOT USE
 */
export const sendSingleEmail = async (): Promise<void> => {
  throw new Error(
    'sendSingleEmail is deprecated. Use sendServantPromotionEmail or sendServantRemovalEmail instead.'
  )
}

/**
 * @deprecated Use sendEmail with specific email payloads instead
 * This function is preserved for reference only - DO NOT USE
 */
export const sendBulkEmail = async (): Promise<void> => {
  throw new Error(
    'sendBulkEmail is deprecated. Use sendEmail with an array of recipients in the "to" field instead.'
  )
}

/**
 * Normalise a phone number to the `233XXXXXXXXX` form the notify service's
 * `/send-sms` route expects (the form every scheduled SMS job already sends).
 * SYN-242: local `0XXXXXXXXX` momo numbers were accepted by mNotify before
 * SYN-181 but fail with a 502 through the notify service. Stored numbers stay
 * local — the momo payout path needs that form.
 * SYN-309: mirrors flc-notify-service's `normaliseRecipient` (SYN-274), which
 * drops anything that cannot be a phone number and answers 400 when none is
 * left. Returning '' for those here lets sendBulkSMS refuse before invoking
 * the Lambda. Keep the two in step.
 */
export const toSmsRecipient = (phoneNumber: string | null | undefined) => {
  let digits = (phoneNumber ?? '').replace(/\D/g, '')

  // International dialling prefix: 00233… → 233…
  if (digits.startsWith('00')) digits = digits.slice(2)

  if (/^0\d{9}$/.test(digits)) return `233${digits.slice(1)}`
  // Trunk zero kept after the country code: 2330XXXXXXXXX → 233XXXXXXXXX
  if (/^2330\d{9}$/.test(digits)) return `233${digits.slice(4)}`
  if (/^[1-9]\d{8}$/.test(digits)) return `233${digits}`

  // A Ghana number is exactly 12 digits; a truncated one cannot be sent.
  if (digits.startsWith('233')) return digits.length === 12 ? digits : ''

  // Other countries: anything that fits E.164 keeps its country code.
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : ''
}

/**
 * Send a transactional SMS via the FLC notification service `/send-sms` route.
 * Routes through the env-aware notification Lambda (same boundary as email and
 * the scheduled SMS jobs) rather than hitting an external provider directly.
 * Recipients are normalised with toSmsRecipient; unusable ones are dropped,
 * and if none remain this throws InvalidSmsRecipientError instead of sending.
 * Throws (via throwToSentry) if the service reports failure.
 */
export const sendBulkSMS = async (
  recipient: string[],
  message: string
): Promise<string> => {
  const SECRETS = await loadSecrets()

  // Dev-only guard: when TEST_PHONE_NUMBER is set in the development
  // environment, redirect SMS to that single test number so local/dev testing
  // never messages real church leaders. Never applies in production.
  const recipients = (
    SECRETS.ENVIRONMENT === 'development' && SECRETS.TEST_PHONE_NUMBER
      ? [SECRETS.TEST_PHONE_NUMBER]
      : recipient
  )
    .map(toSmsRecipient)
    .filter(Boolean)

  if (!recipients.length) {
    throw new InvalidSmsRecipientError()
  }

  const payload: SmsPayload = {
    recipient: recipients,
    sender: 'FLC Admin',
    message,
  }

  await invokeNotificationLambda('/send-sms', payload)

  return 'Message sent successfully'
}

export const joinMessageStrings = (strings: string[]) => {
  return strings.join('')
}
