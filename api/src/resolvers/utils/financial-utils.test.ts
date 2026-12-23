/**
 * SYN-304 — a stream that is not on self-banking ('manual', or Anagkazo's
 * 'aes_account') is refused on purpose. The refusal must reach Apollo as
 * BAD_USER_INPUT so error-reference.ts logs it at WARN instead of filing an
 * INTERNAL_SERVER_ERROR ticket per attempt (SYN-253).
 */

jest.mock('../secrets', () => ({
  loadSecrets: jest.fn().mockResolvedValue({
    PAYSTACK_PRIVATE_KEY_WEEKDAY: 'sk_test',
    PS_SB_FLE: 'ACCT_fle',
    PS_SB_FLOC: 'ACCT_floc',
  }),
}))

import { GraphQLError } from 'graphql'
import { getStreamFinancials } from './financial-utils'
import { logLevelForCode } from './error-reference'

type BankAccount = Parameters<typeof getStreamFinancials>[0]['bankAccount']

const refusalFor = async (bankAccount: BankAccount) => {
  try {
    await getStreamFinancials({ bankAccount })
  } catch (error) {
    return error as GraphQLError
  }
  throw new Error('expected getStreamFinancials to refuse')
}

describe('getStreamFinancials', () => {
  it.each<[BankAccount, string]>([
    ['manual', 'Payment Error You may not use the self-banking platform'],
    ['aes_account', 'Payment Error Anagkazo has a different financial system'],
  ])(
    "refuses a '%s' stream with BAD_USER_INPUT so it logs at WARN",
    async (bankAccount, message) => {
      const error = await refusalFor(bankAccount)

      expect(error).toBeInstanceOf(GraphQLError)
      expect(error.message).toContain(message)
      expect(error.extensions.code).toBe('BAD_USER_INPUT')
      expect(logLevelForCode(error.extensions.code)).toBe('warn')
    }
  )

  it('returns the auth key and subaccount for a self-banking stream', async () => {
    await expect(
      getStreamFinancials({ bankAccount: 'acc_floc' })
    ).resolves.toEqual({ auth: 'sk_test', subaccount: 'ACCT_floc' })
  })

  it('falls back to the FLE subaccount for an unlisted account', async () => {
    await expect(
      getStreamFinancials({ bankAccount: 'unknown' as unknown as BankAccount })
    ).resolves.toEqual({ auth: 'sk_test', subaccount: 'ACCT_fle' })
  })
})
