/* eslint-disable no-underscore-dangle */
import {
  badRequest,
  isAuth,
  noEmptyArgsValidation,
  rearrangeCypherObject,
  throwToSentry,
} from '../utils/utils'
import { MakeServant, RemoveServant } from '../directory/make-remove-servants'
import { withMemberReadBack, withReadBack } from '../utils/read-back-node'
import { permitAdmin, permitTellerStream } from '../permissions'
import { assertCan } from '../utils/assert-can'
import { Context } from '../utils/neo4j-types'
import treasury from './treasury-cypher'

const treasuryMutations = {
  // Same as SYN-299: read the member back so `history` etc. are answered.
  MakeStreamTeller: withMemberReadBack(
    'MakeStreamTeller',
    async (object: never, args: never, context: Context) =>
      MakeServant(context, args, [...permitAdmin('Stream')], 'Stream', 'Teller')
  ),
  RemoveStreamTeller: withMemberReadBack(
    'RemoveStreamTeller',
    async (object: never, args: never, context: Context) =>
      RemoveServant(
        context,
        args,
        [...permitAdmin('Stream')],
        'Stream',
        'Teller'
      )
  ),
  ConfirmBanking: withReadBack(
    'governorships',
    'ConfirmBanking',
    async (
      object: never,
      args: { governorshipId: string },
      context: Context
    ): Promise<any> => {
      isAuth(permitTellerStream(), context?.jwt?.roles)
      noEmptyArgsValidation([args.governorshipId])
      // Per-instance check: the caller's `tellerStream` role must bind to a
      // Stream whose reach includes this governorship. Without it any teller
      // could confirm any governorship's banking (real money — IDOR class
      // defect).
      assertCan(context, permitTellerStream(), args.governorshipId)
      const session = context.executionContext.session()

      // const today = new Date()
      // if (today.getDay() > 6) {
      //   throw new Error('You cannot receive offerings today! Thank you')
      // }

      //  implement checks to make sure that all the bacentas have filled their offering

      // SYN-292: the precheck sits inside the try so `finally` closes the
      // session on its refusal too — it used to leak one per refusal.
      try {
        // Form-defaulter precheck is a pure read with no write side, so the
        // read-then-throw pattern is safe (no race with the write below).
        const formDefaultersResponse = rearrangeCypherObject(
          await session
            .run(treasury.formDefaultersCount, args)
            .catch((error: any) =>
              throwToSentry('There was an error running cypher', error)
            )
        )

        const formDefaultersCount = formDefaultersResponse.defaulters.low
        const formDefaultersList = formDefaultersResponse.defaultersNames

        // SYN-292: a refusal the teller is meant to see (chase the bacentas), so
        // BAD_USER_INPUT logs at WARN (SYN-253), not a plain INTERNAL Error.
        if (formDefaultersCount > 0) {
          throw badRequest(
            `You cannot confirm this governorship until all the active bacentas have filled their forms. Outstanding bacentas are: ${formDefaultersList.join(
              ', '
            )}`
          )
        }

        // Removed the bankingDefaulersCount read-then-write precheck: two
        // tellers could both read non-zero and both fire confirmBanking. The
        // Cypher itself is now the source of truth — it returns affectedCount
        // and we throw "already banked" when zero records were updated.
        const response = await session.executeWrite((tx) =>
          tx.run(treasury.confirmBanking, {
            ...args,
            jwt: context.jwt,
            // bh_fromStatus and bh_msg are captured in-scope by the Cypher:
            //   record.transactionStatus AS bh_fromStatus,
            //   'Teller batch-confirmed banking for ' + governorship.name AS bh_msg
            // so the audit row carries the human-readable Governorship name
            // instead of the raw UUID.
            bh_method: 'teller',
            bh_toStatus: 'teller-confirmed',
          })
        )
        const confirmationResponse = rearrangeCypherObject(response)

        if (
          !confirmationResponse?.governorship ||
          !confirmationResponse.affectedCount ||
          confirmationResponse.affectedCount.low === 0
        ) {
          // SYN-292: zero rows means another teller (or a second tap, or a
          // stale pending list) confirmed it first — a refusal the teller sees,
          // not a server fault, so BAD_USER_INPUT logs at WARN (SYN-253).
          throw badRequest(
            "This governorship's offering has already been banked!"
          )
        }

        return {
          ...confirmationResponse.governorship.properties,
          banked: true,
        }
      } catch (error: any) {
        // Re-throw our own refusal raw rather than wrapping it in "There was a
        // problem…": the UI shows the precise reason, and wrapping in a plain
        // Error would drop BAD_USER_INPUT back to INTERNAL_SERVER_ERROR.
        if (error?.extensions?.code === 'BAD_USER_INPUT') {
          throw error
        }
        throw new Error(`There was a problem confirming the banking ${error}`)
      } finally {
        await session.close()
      }
    }
  ),
  ConfirmCouncilBanking: withReadBack(
    'councils',
    'ConfirmCouncilBanking',
    async (
      object: never,
      args: { councilId: string },
      context: Context
    ): Promise<any> => {
      isAuth(permitTellerStream(), context?.jwt?.roles)
      noEmptyArgsValidation([args.councilId])
      // Per-instance: teller must hold IS_TELLER_FOR on a Stream whose
      // reach covers this Council. Mirrors the ConfirmBanking IDOR fix.
      assertCan(context, permitTellerStream(), args.councilId)
      const session = context.executionContext.session()

      try {
        const response = await session.executeWrite((tx) =>
          tx.run(treasury.confirmCouncilBanking, {
            ...args,
            jwt: context.jwt,
            // bh_msg is built in-Cypher with the Council's actual name so the
            // audit row reads as a sentence instead of a UUID.
            bh_method: 'teller',
            bh_toStatus: 'teller-confirmed',
          })
        )
        const confirmationResponse = rearrangeCypherObject(response)

        if (
          !confirmationResponse?.council ||
          !confirmationResponse.affectedCount ||
          confirmationResponse.affectedCount.low === 0
        ) {
          // SYN-292: same expected refusal as ConfirmBanking — WARN, not ERROR.
          throw badRequest("This council's offering has already been banked!")
        }

        return {
          ...confirmationResponse.council.properties,
          banked: true,
        }
      } catch (error: any) {
        if (error?.extensions?.code === 'BAD_USER_INPUT') {
          throw error
        }
        throw new Error(`There was a problem confirming the banking ${error}`)
      } finally {
        await session.close()
      }
    }
  ),
}

export default treasuryMutations
