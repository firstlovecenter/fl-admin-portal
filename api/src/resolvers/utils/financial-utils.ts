import { loadSecrets } from '../secrets'
import { badRequest } from './utils'

const dotenv = require('dotenv')

dotenv.config()

export type Network = 'MTN' | 'Vodafone' | 'AirtelTigo' | 'Airtel' | 'Tigo'
export type NetworkCode = 'mtn' | 'vod' | 'tgo'

// Mirrors web-react-ts/src/global-utils.ts:13. Ghanaian mobile-money numbers
// arrive either as 0XXXXXXXXX (10 digits, leading 0) or XXXXXXXXXX (10 digits,
// no leading 0). Anything else is rejected before we hand it to Paystack.
export const MOMO_NUM_REGEX = /^(0[1-9]\d{8}|[1-9]\d{9})$/

// Self-banking payment-rail ceiling (SYN-195). Recording an offering has no
// business cap — a church may record any realistic amount — but a single
// self-banking payment is capped so a fat-fingered typo (e.g. 5000 → 5000000)
// never reaches Paystack. Enforced in BankServiceOffering, surfaced to the
// user before they attempt payment. Mirrors web-react-ts banking-constants.ts.
export const MAX_OFFERING_CASH = 50_000

// SYN-195 — sanity ceiling on recorded service income. This is NOT the old
// 50_000 business cap (removed — real offerings legitimately exceed it). It
// sits far above any conceivable single-service offering at any church level,
// and exists only to catch gross typos (e.g. 5000 → 5000000) and absurd/
// overflow values before they poison the Bacenta→…→Denomination aggregate
// roll-up (recomputeAggregateChainAfterServiceRecord + the aggregation
// lambda sum these unbounded). Well below the float-precision break point.
export const MAX_RECORDED_INCOME = 10_000_000

// SYN-93 — paranoia ceilings on accounts mutations. These are well above
// any realistic single-call value but below the float-precision break
// point. They primarily catch fat-fingered typos before any council
// balance is touched. Adjust deliberately if a campus needs more.
export const MAX_ACCOUNTS_DEPOSIT = 10_000_000
export const MAX_ACCOUNTS_EXPENSE = 1_000_000
export const MAX_ACCOUNTS_CHARGE = 100_000

// SYN-93 — single source of truth for amount validation across every
// accounts money mutation. Throws BAD_USER_INPUT via badRequest (a
// classified error that the resolver catch block re-throws via
// isClassifiedError) so the user sees a friendly message and Sentry
// doesn't get spammed with a stack trace.
//
// `allowZero` defaults false — most money fields are deltas where a
// zero is almost always a UI bug. Set true for new-total fields
// (DepositIntoCouncilBussingSociety.bussingSocietyBalance is the new
// account total, not a delta) and for charges (a zero charge is a
// legitimate "no fee" approval).
//
// `max` is optional. Omit it to validate positive/finite only, with no
// upper ceiling — e.g. recorded service income (SYN-195), where a
// legitimate offering can exceed any fixed ceiling. Ceilings that guard
// a payment rail (self-banking) live at that rail, not on the record.
export const assertPositiveFiniteAmount = (
  value: unknown,
  fieldName: string,
  options: { max?: number; allowZero?: boolean } = {}
): void => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw badRequest(`${fieldName} must be a finite number.`)
  }
  const minOk = options.allowZero ? value >= 0 : value > 0
  if (!minOk) {
    throw badRequest(
      options.allowZero
        ? `${fieldName} must be zero or positive.`
        : `${fieldName} must be a positive number.`
    )
  }
  if (options.max !== undefined && value > options.max) {
    throw badRequest(
      `${fieldName} (${value}) exceeds the ${options.max} ceiling.`
    )
  }
}

export const NETWORKS: readonly Network[] = [
  'MTN',
  'Vodafone',
  'AirtelTigo',
  'Airtel',
  'Tigo',
]

export const isValidNetwork = (value: unknown): value is Network =>
  typeof value === 'string' && (NETWORKS as readonly string[]).includes(value)

export const getMobileCode = (network: Network): NetworkCode => {
  switch (network) {
    case 'MTN':
      return 'mtn'
    case 'Vodafone':
      return 'vod'
    case 'AirtelTigo':
      return 'tgo'
    case 'Airtel':
      return 'tgo'
    case 'Tigo':
      return 'tgo'
    default:
      break
  }

  return 'mtn'
}

export const padNumbers = (number: number): string => {
  if (!number) {
    return ''
  }
  return number.toString().padStart(12, '0')
}
type Stream = {
  bankAccount:
    | 'manual'
    | 'aes_account'
    | 'fle_account'
    | 'acc_floc'
    | 'bjosh_special'
    | 'oa_kumasi'
    | 'oa_ghnorth'
    | 'oa_ghsouth'
    | 'oa_gheast'
    | 'oa_ghwest'
    | 'oa_tarkwa'
    | 'oa_sunyani'
    | 'accra_greater_love_choir'
    | 'accra_dancing_stars'
    | 'accra_film_stars'
}

export const getStreamFinancials = async (stream: Stream) => {
  const SECRETS = await loadSecrets()
  const auth = SECRETS.PAYSTACK_PRIVATE_KEY_WEEKDAY
  let subaccount

  // SYN-304: a stream that banks manually (or through Anagkazo) is refused
  // self-banking on purpose — the leader is meant to see this and go to their
  // admin. As a plain Error it reached Apollo as INTERNAL_SERVER_ERROR and
  // filed an error ticket per attempt; BAD_USER_INPUT logs at WARN (SYN-253).
  switch (stream.bankAccount) {
    case 'manual':
      throw badRequest(
        'Payment Error ' +
          'You may not use the self-banking platform. Please contact your admin'
      )
    case 'aes_account':
      throw badRequest(
        'Payment Error ' +
          'Anagkazo has a different financial system. Thank you!'
      )

    case 'fle_account':
      subaccount = SECRETS.PS_SB_FLE
      break
    case 'acc_floc':
      subaccount = SECRETS.PS_SB_FLOC
      break
    case 'bjosh_special':
      subaccount = SECRETS.PS_SB_BJOSH
      break
    case 'oa_kumasi':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_gheast':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_ghnorth':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_ghsouth':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_ghwest':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_tarkwa':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break
    case 'oa_sunyani':
      subaccount = SECRETS.PS_SB_OA_GHSOUTH
      break

    // Ministry Accounts
    case 'accra_greater_love_choir':
      subaccount = SECRETS.PS_SB_CA_GREATER_LOVE_CHOIR
      break
    case 'accra_dancing_stars':
      subaccount = SECRETS.PS_SB_CA_DANCING_STARS
      break
    case 'accra_film_stars':
      subaccount = SECRETS.PS_SB_CA_FILM_STARS
      break

    default:
      subaccount = SECRETS.PS_SB_FLE
      break
  }

  return { auth, subaccount }
}
