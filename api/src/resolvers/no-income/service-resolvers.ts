import { badRequest, isAuth, rearrangeCypherObject } from '../utils/utils'
import {
  checkCurrentServiceLog,
  checkFormFilledThisWeek,
  getServantAndChurch as getServantAndChurchCypher,
} from '../services/service-cypher'
import { Context } from '../utils/neo4j-types'
import { withReadBack } from '../utils/read-back-node'
import { permitLeaderAdmin } from '../permissions'
import { makeServantCypher } from '../directory/utils'
import { assertChurchScope } from '../utils/scope-utils'
import { assertServiceDateInCurrentWeek } from '../utils/date-utils'
import recordService from './service-cypher'

const errorMessage = require('../texts.json').error

type RecordServiceNoIncomeArgs = {
  churchId: string
  serviceDate: string
  attendance: number
  familyPicture: string
}

const serviceNoIncomeMutations = {
  RecordServiceNoIncome: withReadBack(
    'serviceRecords',
    'RecordServiceNoIncome',
    async (object: any, args: RecordServiceNoIncomeArgs, context: Context) => {
      isAuth(permitLeaderAdmin('Bacenta'), context.jwt?.roles)
      assertServiceDateInCurrentWeek(args.serviceDate)
      await assertChurchScope(context, args.churchId)
      const session = context.executionContext.session()

      try {
        const relationshipCheck = rearrangeCypherObject(
          await session.executeRead((tx) =>
            tx.run(checkCurrentServiceLog, args)
          )
        )

        if (!relationshipCheck.exists) {
          // Checks if the church has a current history record otherwise creates it
          const getServantAndChurch = rearrangeCypherObject(
            await session.executeRead((tx) =>
              tx.run(getServantAndChurchCypher, args)
            )
          )

          await makeServantCypher({
            context,
            churchType: getServantAndChurch.churchType,
            servantType: 'Leader',
            servant: {
              id: getServantAndChurch.servantId,
              firstName: getServantAndChurch.firstName,
              lastName: getServantAndChurch.lastName,
            },
            args: {
              leaderId: getServantAndChurch.servantId,
            },
            church: {
              id: getServantAndChurch.churchId,
              name: getServantAndChurch.churchName,
            },
          })
        }

        const serviceCheck = rearrangeCypherObject(
          await session.executeRead((tx) =>
            tx.run(checkFormFilledThisWeek, args)
          )
        )

        // SYN-264: expected refusals — BAD_USER_INPUT logs at WARN (SYN-253).
        if (serviceCheck.alreadyFilled) {
          throw badRequest(errorMessage.no_double_form_filling)
        }
        if (serviceCheck.labels?.includes('Vacation')) {
          throw badRequest(errorMessage.vacation_cannot_fill_service)
        }

        const serviceDetails = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(recordService, {
              ...args,
              jwt: context.jwt,
            })
          )
        )

        return serviceDetails.serviceRecord.properties
      } finally {
        await session.close()
      }
    }
  ),
}

export default serviceNoIncomeMutations
