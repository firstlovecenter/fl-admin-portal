/* eslint-disable import/first -- jest.mock() must precede the imports it
   targets so babel-jest hoists mocks before module resolution. */
const mockSend = jest.fn()

jest.mock('@aws-sdk/client-lambda', () => ({
  LambdaClient: jest.fn().mockImplementation(() => ({
    send: (...args: unknown[]) => mockSend(...args),
  })),
  InvokeCommand: jest.fn().mockImplementation((input) => input),
}))

// Read through mockLoadSecrets so SYN-242's TEST_PHONE_NUMBER test can switch
// to the development secrets; the beforeEach below puts production back, so
// no test inherits another's environment.
const mockLoadSecrets = jest.fn()
jest.mock('../secrets', () => ({
  loadSecrets: () => mockLoadSecrets(),
}))

import {
  InvalidSmsRecipientError,
  sendBulkSMS,
  sendServantPromotionEmail,
  sendServantRemovalEmail,
  toSmsRecipient,
} from './notify'

const lambdaResponse = (statusCode: number, body?: string) => ({
  StatusCode: 200,
  Payload: new TextEncoder().encode(JSON.stringify({ statusCode, body })),
})

// The notify service's 429 body for a spent email allowance (SYN-300).
const quotaBody = (code: string) =>
  JSON.stringify({
    success: false,
    error: 'Email quota exceeded',
    data: { provider: 'resend', code },
  })

beforeEach(() => {
  mockLoadSecrets.mockResolvedValue({
    ENVIRONMENT: 'production',
    FLC_NOTIFY_KEY: 'notify-secret-key-value',
  })
})

/**
 * SYN-253 — one SMS failure used to be logged at every layer it passed
 * through (notify twice, throwToSentry twice, then the GraphQL logger).
 * notify now only rethrows; the single ERROR line is written where the
 * failure is handled. The user-facing message is unchanged.
 */
describe('sendBulkSMS failure logging (SYN-253)', () => {
  let errorSpy: jest.SpyInstance
  let logSpy: jest.SpyInstance

  beforeEach(() => {
    mockSend.mockReset()
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
    logSpy.mockRestore()
  })

  it('SYN-253: rethrows a provider rejection with the same message and logs no error', async () => {
    mockSend.mockResolvedValue(lambdaResponse(402))

    const error = await sendBulkSMS(['0200000000'], 'hi').catch(
      (e: unknown) => e
    )

    expect((error as Error).message).toBe(
      'Error sending notification via Lambda: Notification sending failed: status 402'
    )
    expect((error as Error & { cause?: Error }).cause?.message).toBe(
      'Notification sending failed: status 402'
    )
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('SYN-253: rethrows an invoke failure without logging it', async () => {
    mockSend.mockRejectedValue(new Error('Rate exceeded'))

    await expect(sendBulkSMS(['0200000000'], 'hi')).rejects.toThrow(
      'Error sending notification via Lambda: Rate exceeded'
    )
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('does not log any part of the notification secret key', async () => {
    mockSend.mockResolvedValue(lambdaResponse(200))

    await expect(sendBulkSMS(['0200000000'], 'hi')).resolves.toBe(
      'Message sent successfully'
    )
    const logged = JSON.stringify(logSpy.mock.calls)
    expect(logged).not.toContain('notify-secr')
  })
})

/**
 * SYN-242 — SMS recipient normalisation in sendBulkSMS.
 *
 * SendMobileVerificationNumber failed with "Notification sending failed:
 * status 502" because the momo number reached the notify service in local
 * `0XXXXXXXXX` form. sendBulkSMS now normalises every recipient to the
 * `233XXXXXXXXX` form the scheduled SMS jobs already send.
 *
 * The tests read back the event sendBulkSMS hands to InvokeCommand and assert
 * on its `recipient` list. Numbers below are synthetic.
 */
describe('SYN-242: toSmsRecipient', () => {
  it.each([
    ['local 10-digit momo number', '0241234567', '233241234567'],
    ['local number missing its leading 0', '241234567', '233241234567'],
    ['already international', '233241234567', '233241234567'],
    ['plus-prefixed international', '+233241234567', '233241234567'],
    ['spaced and dashed', '+233 24-123 4567', '233241234567'],
    ['foreign number keeps its country code', '+447700900123', '447700900123'],
  ])('%s', (_label, input, expected) => {
    expect(toSmsRecipient(input)).toBe(expected)
  })

  it('returns an empty string for blank input', () => {
    expect(toSmsRecipient('')).toBe('')
    expect(toSmsRecipient(null)).toBe('')
    expect(toSmsRecipient(undefined)).toBe('')
  })
})

/**
 * SYN-309 — the notify service (SYN-274) answers 400 "No valid recipient
 * phone number" for a number it cannot send to, and the bussing payment SMS
 * logged that at ERROR. toSmsRecipient now applies the same rules, so such a
 * number never reaches the Lambda. Numbers are synthetic.
 */
describe('SYN-309: toSmsRecipient mirrors the notify service', () => {
  it.each([
    ['00-prefixed international', '00233241234567', '233241234567'],
    ['trunk zero kept after 233', '+2330241234567', '233241234567'],
    ['truncated 233 number', '2332412345', ''],
    ['over-long 233 number', '2332412345678', ''],
    ['too short to be a phone', '12345', ''],
    ['too long to be E.164', '1234567890123456', ''],
    ['letters only', 'n/a', ''],
  ])('%s', (_label, input, expected) => {
    expect(toSmsRecipient(input)).toBe(expected)
  })
})

describe('SYN-309: sendBulkSMS with an unusable recipient', () => {
  beforeEach(() => {
    mockSend.mockReset()
    jest.spyOn(console, 'log').mockImplementation(() => undefined)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('throws InvalidSmsRecipientError without invoking the Lambda', async () => {
    const sending = sendBulkSMS(['2332412345'], 'hi')

    await expect(sending).rejects.toBeInstanceOf(InvalidSmsRecipientError)
    await expect(sending).rejects.toThrow('No valid SMS recipient phone number')
    expect(mockSend).not.toHaveBeenCalled()
  })

  // The notify service's body for a number it cannot send to (SYN-274).
  const noValidRecipientBody = JSON.stringify({
    success: false,
    error: 'Validation error',
    message: 'No valid recipient phone number',
    data: { provider: 'flashsms', invalidRecipientCount: 1 },
  })

  it("maps the service's no-valid-recipient 400 to InvalidSmsRecipientError", async () => {
    mockSend.mockResolvedValue(lambdaResponse(400, noValidRecipientBody))

    const sending = sendBulkSMS(['0241234567'], 'hi')

    await expect(sending).rejects.toBeInstanceOf(InvalidSmsRecipientError)
    await expect(sending).rejects.toThrow(
      'Notification service rejected the SMS recipient: status 400'
    )
  })

  it('any other 400 on /send-sms is still a plain failure', async () => {
    mockSend.mockResolvedValue(
      lambdaResponse(
        400,
        JSON.stringify({ success: false, message: 'Missing message field' })
      )
    )

    const sending = sendBulkSMS(['0241234567'], 'hi')

    await expect(sending).rejects.toThrow(
      'Error sending notification via Lambda: Notification sending failed: status 400'
    )
    await expect(sending).rejects.not.toBeInstanceOf(InvalidSmsRecipientError)
  })

  it('a 502 on /send-sms is still a plain failure, not a bad recipient', async () => {
    mockSend.mockResolvedValue(lambdaResponse(502))

    const sending = sendBulkSMS(['0241234567'], 'hi')

    await expect(sending).rejects.toThrow(
      'Error sending notification via Lambda: Notification sending failed: status 502'
    )
    await expect(sending).rejects.not.toBeInstanceOf(InvalidSmsRecipientError)
  })

  it('a 400 on an email is not treated as a bad SMS recipient', async () => {
    mockSend.mockResolvedValue(lambdaResponse(400, noValidRecipientBody))

    await expect(
      sendServantRemovalEmail(
        'leader@example.com',
        'Ama',
        'Mensah',
        'Bacenta',
        'Leader',
        'Test Bacenta'
      )
    ).resolves.toBe(false)
    expect(console.error).toHaveBeenCalledWith(
      '[Notification] Email not sent:',
      'Error sending notification via Lambda: Notification sending failed: status 400'
    )
  })
})

describe('SYN-242: sendBulkSMS', () => {
  const sentSmsBody = () => {
    const event = JSON.parse(mockSend.mock.calls[0][0].Payload)
    return { event, body: JSON.parse(event.body) }
  }

  beforeEach(() => {
    mockSend.mockReset()
    jest.spyOn(console, 'log').mockImplementation(() => undefined)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('sends a local momo number to /send-sms in 233 form', async () => {
    mockSend.mockResolvedValue(lambdaResponse(200))

    await expect(sendBulkSMS(['0241234567'], 'Your OTP is 1234')).resolves.toBe(
      'Message sent successfully'
    )

    const { event, body } = sentSmsBody()
    expect(event.path).toBe('/send-sms')
    expect(body.recipient).toEqual(['233241234567'])
    expect(body.sender).toBe('FLC Admin')
  })

  it('drops blank recipients and keeps the rest', async () => {
    mockSend.mockResolvedValue(lambdaResponse(200))

    await sendBulkSMS(['', '0201234567'], 'hi')

    expect(sentSmsBody().body.recipient).toEqual(['233201234567'])
  })

  it('throws without calling the service when no recipient is usable', async () => {
    await expect(sendBulkSMS([''], 'hi')).rejects.toThrow(
      'No valid SMS recipient phone number'
    )
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('normalises the dev TEST_PHONE_NUMBER override too', async () => {
    mockLoadSecrets.mockResolvedValue({
      ENVIRONMENT: 'development',
      FLC_NOTIFY_KEY: 'notify-secret-key-value',
      TEST_PHONE_NUMBER: '0551234567',
    })
    mockSend.mockResolvedValue(lambdaResponse(200))

    await sendBulkSMS(['0241234567'], 'hi')

    expect(sentSmsBody().body.recipient).toEqual(['233551234567'])
  })

  it('still surfaces a service failure as an error', async () => {
    mockSend.mockResolvedValue(lambdaResponse(502))

    await expect(sendBulkSMS(['0241234567'], 'hi')).rejects.toThrow(
      'Error sending notification via Lambda'
    )
  })
})

/**
 * SYN-300 — MakeBacentaLeader / RemoveBacentaLeader / CreateBacenta failed
 * with "Notification sending failed: status 502" when the email provider's
 * sending allowance ran out, after the leader change was already written.
 * The notify service now answers 429 for that (flc-notify-service#10); the
 * email is skipped instead of failing the mutation. Addresses are synthetic.
 */
describe('SYN-300: email quota exhaustion', () => {
  let warnSpy: jest.SpyInstance

  const sendPromotion = () =>
    sendServantPromotionEmail(
      'leader@example.test',
      'Test',
      'Leader',
      'Bacenta',
      'Leader',
      'Test Bacenta',
      'https://help.example.test'
    )

  beforeEach(() => {
    mockSend.mockReset()
    jest.spyOn(console, 'log').mockImplementation(() => undefined)
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('SYN-300: a 429 on a promotion email resolves false instead of throwing', async () => {
    mockSend.mockResolvedValue(
      lambdaResponse(429, quotaBody('daily_quota_exceeded'))
    )

    await expect(sendPromotion()).resolves.toBe(false)
  })

  it('SYN-300: a 429 on a removal email resolves false instead of throwing', async () => {
    mockSend.mockResolvedValue(lambdaResponse(429))

    await expect(
      sendServantRemovalEmail(
        'leader@example.test',
        'Test',
        'Leader',
        'Governorship',
        'Leader',
        'Test Governorship'
      )
    ).resolves.toBe(false)
  })

  it.each(['daily_quota_exceeded', 'rate_limit_exceeded'])(
    'SYN-300: logs the provider code %s at WARN',
    async (code) => {
      mockSend.mockResolvedValue(lambdaResponse(429, quotaBody(code)))

      await expect(sendPromotion()).resolves.toBe(false)
      expect(warnSpy).toHaveBeenCalledWith(
        '[Notification] Email skipped, provider quota:',
        code
      )
    }
  )

  it.each([
    ['no body', undefined],
    ['a body that is not JSON', 'Too Many Requests'],
  ])(
    'SYN-300: a 429 with %s still skips, logging code unknown',
    async (_l, body) => {
      mockSend.mockResolvedValue(lambdaResponse(429, body))

      await expect(sendPromotion()).resolves.toBe(false)
      expect(warnSpy).toHaveBeenCalledWith(
        '[Notification] Email skipped, provider quota:',
        'unknown'
      )
    }
  )

  it('SYN-300: the skip warning never contains the recipient address', async () => {
    mockSend.mockResolvedValue(
      lambdaResponse(429, quotaBody('daily_quota_exceeded'))
    )

    await sendPromotion()

    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(
      'leader@example.test'
    )
  })

  it('SYN-300: a 429 on an SMS still throws — callers rely on it', async () => {
    mockSend.mockResolvedValue(lambdaResponse(429))

    await expect(sendBulkSMS(['0241234567'], 'hi')).rejects.toThrow(
      'Notification sending failed: status 429'
    )
  })
})

/**
 * SYN-301 / SYN-302 — CreateGovernorship and CloseDownGovernorship (and
 * CloseDownBacenta) 500'd with "Notification sending failed: status 502"
 * after their write had landed: the notify service answered 502 when the
 * email provider's daily quota ran out. SYN-300 only skipped the 429 case;
 * any email failure is now logged once and skipped, so the mutation carries
 * on. CloseDownGovernorship removes the leader before it closes the church,
 * so a throw there left it half done. SMS still throws. Addresses synthetic.
 */
describe('SYN-301/302: a failed email never fails the mutation', () => {
  let errorSpy: jest.SpyInstance

  const sendPromotion = () =>
    sendServantPromotionEmail(
      'leader@example.test',
      'Test',
      'Leader',
      'Governorship',
      'Leader',
      'Test Governorship',
      'https://help.example.test'
    )

  const sendRemoval = () =>
    sendServantRemovalEmail(
      'leader@example.test',
      'Test',
      'Leader',
      'Governorship',
      'Leader',
      'Test Governorship'
    )

  beforeEach(() => {
    mockSend.mockReset()
    jest.spyOn(console, 'log').mockImplementation(() => undefined)
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it.each([500, 502, 503])(
    'a %i on a promotion email resolves false and logs one ERROR line',
    async (status) => {
      mockSend.mockResolvedValue(lambdaResponse(status))

      await expect(sendPromotion()).resolves.toBe(false)
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(
        '[Notification] Email not sent:',
        `Error sending notification via Lambda: Notification sending failed: status ${status}`
      )
    }
  )

  it('a 502 on a removal email resolves false', async () => {
    mockSend.mockResolvedValue(lambdaResponse(502))

    await expect(sendRemoval()).resolves.toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('a non-JSON payload resolves false without logging its contents', async () => {
    mockSend.mockResolvedValue({
      StatusCode: 200,
      Payload: new TextEncoder().encode('leader@example.test is not json'),
    })

    await expect(sendRemoval()).resolves.toBe(false)
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('leader@example')
  })

  it('a Lambda function error (no service status) resolves false', async () => {
    mockSend.mockResolvedValue({
      StatusCode: 200,
      FunctionError: 'Unhandled',
      Payload: new TextEncoder().encode(
        JSON.stringify({ errorType: 'Error', errorMessage: 'boom' })
      ),
    })

    await expect(sendRemoval()).resolves.toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('an invoke error resolves false', async () => {
    mockSend.mockRejectedValue(new Error('Rate exceeded'))

    await expect(sendPromotion()).resolves.toBe(false)
    expect(errorSpy).toHaveBeenCalledWith(
      '[Notification] Email not sent:',
      'Error sending notification via Lambda: Rate exceeded'
    )
  })

  it('the failure log never contains the recipient or the secret key', async () => {
    mockSend.mockResolvedValue(lambdaResponse(502, 'leader@example.test'))

    await sendPromotion()

    const logged = JSON.stringify(errorSpy.mock.calls)
    expect(logged).not.toContain('leader@example.test')
    expect(logged).not.toContain('notify-secret-key-value')
  })

  it('a successful email still resolves true without logging an error', async () => {
    mockSend.mockResolvedValue(lambdaResponse(200))

    await expect(sendPromotion()).resolves.toBe(true)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('a 502 on an SMS still throws — OTP and payment callers rely on it', async () => {
    mockSend.mockResolvedValue(lambdaResponse(502))

    await expect(sendBulkSMS(['0241234567'], 'hi')).rejects.toThrow(
      'Notification sending failed: status 502'
    )
  })
})
