import {
  badRequest,
  isClassifiedError,
  nextHigherChurch,
  rearrangeCypherObject,
  throwToSentry,
} from '../utils/utils'
import {
  ChurchLevel,
  MemberWithoutBioData,
  ServantType,
  ServantTypeLowerCase,
} from '../utils/types'
import { Context } from '../utils/neo4j-types'
import { HistoryRecordArgs, historyRecordString } from './helper-functions'
import servantCypher from './servant-cypher'
import {
  matchMemberDenominationQuery,
  matchMemberOversightQuery,
  matchMemberQuery,
  matchMemberTellerQuery,
} from '../cypher/resolver-cypher'

export const setPriorityLevel = (churchType: ChurchLevel) => {
  let priority = 0
  switch (churchType) {
    case 'Denomination':
      priority = 1
      break
    case 'Oversight':
      priority = 2
      break
    case 'Campus':
      priority = 3
      break
    case 'Stream':
      priority = 4
      break
    case 'Council':
      priority = 5
      break
    case 'Governorship':
      priority = 6
      break
    case 'Bacenta':
      priority = 7
      break
    default:
      priority = 0
  }

  return priority
}

export const formatting = (
  churchType: ChurchLevel,
  servantType: ServantType
) => {
  let churchLower = churchType?.toLowerCase()
  let servantLower: ServantTypeLowerCase = 'leader'
  let memberQuery = matchMemberQuery

  let verb = `leads${churchType}`
  if (servantType === 'Admin') {
    verb = `isAdminFor${churchType}`
    servantLower = 'admin'
  }
  if (servantType === 'ArrivalsAdmin') {
    verb = `isArrivalsAdminFor${churchType}`
    servantLower = 'arrivalsAdmin'
  }
  if (servantType === 'ArrivalsCounter') {
    verb = `isArrivalsCounterFor${churchType}`
    servantLower = 'arrivalsCounter'
  }

  if (servantType === 'ArrivalsPayer') {
    verb = `isArrivalsPayerFor${churchType}`
    servantLower = 'arrivalsPayer'
  }
  if (servantType === 'Teller') {
    verb = `isTellerFor${churchType}`
    servantLower = 'teller'
    memberQuery = matchMemberTellerQuery
  }

  if (churchType === 'Campus') {
    churchLower = 'campus'
  }
  if (churchType === 'Oversight') {
    memberQuery = matchMemberOversightQuery
  }
  if (churchType === 'Denomination') {
    memberQuery = matchMemberDenominationQuery
  }

  const priority = setPriorityLevel(churchType)

  return {
    verb,
    servantLower,
    churchLower,
    memberQuery,
    priority,
  }
}

type MakeRemoveServantArgs = {
  context: Context
  churchType: ChurchLevel
  servantType: ServantType
  servant: MemberWithoutBioData
  church: { id: string; name: string }
  args?: { leaderId: string }
  oldServant?: MemberWithoutBioData
  mirrorStreamTeller?: boolean
}

export const removeServantCypher = async ({
  context,
  churchType,
  servantType,
  servant,
  church,
  mirrorStreamTeller,
}: MakeRemoveServantArgs) => {
  const terms = formatting(churchType, servantType)
  const { servantLower } = terms
  const session = context.executionContext.session()

  try {
    if (!servant.id) {
      // Skip servant removal if there's no servant to remove
      return
    }

    await session.executeWrite(async (tx) => {
      if (servantType === 'Admin') {
        await tx.run(servantCypher.lockChurchAdminState, {
          churchId: church.id,
        })
      }

      // Disconnect him from the Church
      await tx.run(servantCypher[`disconnectChurch${servantType}`], {
        [`${servantLower}Id`]: servant.id ?? '',
        churchId: church.id,
        jwt: context.jwt,
      })

      if (mirrorStreamTeller && churchType === 'Stream') {
        await tx.run(servantCypher.disconnectChurchTeller, {
          tellerId: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      }

      const historyRecordStringArgs = {
        servant,
        church,
        churchType,
        servantType,
        removed: true,
      }

      const historyLogRes = rearrangeCypherObject(
        await tx.run(servantCypher.createHistoryLog, {
          id: servant.id,
          churchType,
          historyRecord: historyRecordString(historyRecordStringArgs),
        })
      )

      await tx.run(servantCypher.connectHistoryLog, {
        churchId: church.id,
        servantId: servant.id,
        logId: historyLogRes.id,
        jwt: context.jwt,
      })
    })
  } finally {
    await session.close()
  }
}

export const makeServantCypher = async ({
  context,
  churchType,
  servantType,
  servant,
  args,
  church,
  oldServant,
  mirrorStreamTeller,
}: MakeRemoveServantArgs) => {
  const terms = formatting(churchType, servantType)
  const { servantLower, priority } = terms

  const session = context.executionContext.session()

  try {
    // One transaction: leader connect + history log + ServiceLog/CURRENT_HISTORY
    // must commit or roll back together. A partial commit would leave a church
    // with a :LEADS leader but no CURRENT_HISTORY — invisible to the aggregation
    // Lambdas and recordService (the SYN-153 orphan failure mode).
    await session.executeWrite(async (tx) => {
      if (servantType === 'Admin') {
        await tx.run(servantCypher.lockChurchAdminState, {
          churchId: church.id,
        })
        const stateRes = rearrangeCypherObject(
          await tx.run(servantCypher.getChurchAdminState, {
            churchId: church.id,
          })
        )
        const primaryAdminIds: string[] = stateRes?.primaryAdminIds ?? []
        if (primaryAdminIds.includes(servant.id)) {
          throw badRequest(
            'This member is already the Primary Admin for this church'
          )
        }
        if (primaryAdminIds.length > 0) {
          throw badRequest(
            'This church already has a Primary Admin. Remove or replace the current Primary Admin first.'
          )
        }
      }

      // 1. Connect leader to church (returns the higher church name used to
      //    build the history record string).
      const connectedChurchRes = rearrangeCypherObject(
        await tx.run(servantCypher[`connectChurch${servantType}`], {
          [`${servantLower}Id`]: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      )

      if (mirrorStreamTeller && churchType === 'Stream') {
        await tx.run(servantCypher.connectChurchTeller, {
          tellerId: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      }

      const historyRecordStringArgs: HistoryRecordArgs = {
        servant,
        servantType,
        oldServant,
        church,
        churchType,
        removed: false,
        args,
        higherChurch: {
          type: nextHigherChurch(churchType),
          name: connectedChurchRes?.higherChurchName,
        },
      }

      // 2. Create the history log.
      const serviceLogRes = rearrangeCypherObject(
        await tx.run(servantCypher.createHistoryLog, {
          id: servant.id,
          churchType,
          historyRecord: historyRecordString(historyRecordStringArgs),
        })
      )

      // 3. Leaders get a ServiceLog + CURRENT_HISTORY; everyone else just the
      //    history log connection.
      if (servantType === 'Leader') {
        await tx.run(servantCypher.makeHistoryServiceLog, {
          logId: serviceLogRes.id,
          priority,
        })
        await tx.run(servantCypher.connectServiceLog, {
          churchId: church.id,
          servantId: servant.id,
          oldServantId: oldServant?.id ?? '',
          logId: serviceLogRes.id,
          jwt: context.jwt,
        })
      } else {
        await tx.run(servantCypher.connectHistoryLog, {
          churchId: church.id,
          servantId: servant.id,
          oldServantId: oldServant?.id ?? '',
          logId: serviceLogRes.id,
          jwt: context.jwt,
        })
      }
    })
  } catch (e: any) {
    if (isClassifiedError(e)) {
      throw e
    }
    throwToSentry(`Error Making Servant${servantType}`, e)
  } finally {
    await session.close()
  }
}
