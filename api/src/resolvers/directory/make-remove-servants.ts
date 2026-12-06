import { GraphQLError } from 'graphql'
import {
  badRequest,
  errorHandling,
  isAuth,
  isClassifiedError,
  noEmptyArgsValidation,
  rearrangeCypherObject,
  throwToSentry,
} from '../utils/utils'
import { ChurchLevel, Member, Role, ServantType } from '../utils/types'
import {
  sendServantPromotionEmail,
  sendServantRemovalEmail,
} from '../utils/notify'
import { Context } from '../utils/neo4j-types'
import { assertCan } from '../utils/assert-can'
import { canDoAt, permitAdmin } from '../permissions'
import { matchChurchQuery } from '../cypher/resolver-cypher'
import {
  churchInEmail,
  directoryLock,
  parseForCache,
  parseForCacheRemoval,
} from './helper-functions'
import servantCypher from './servant-cypher'
import { formatting, makeServantCypher, removeServantCypher } from './utils'

export const MAX_ASSISTANT_ADMINS = 4

const texts = require('../texts.json')

/**
 * Composable validation - separates concerns into focused functions
 */
const validateAuthAndPermissions = (
  permittedRoles: Role[],
  userRoles: string[] | undefined
): void => {
  isAuth(permittedRoles, userRoles as Role[] | undefined)
}

// `arrivalsCounter` and `teller` are flexible operational assignments, not
// leadership changes, so they are exempt from the weekly directory lock —
// Stream Admins must be able to add/remove Stream Tellers on any day.
const DIRECTORY_LOCK_EXEMPT_SERVANTS = ['arrivalsCounter', 'teller']

const validateDirectoryLock = (
  userRoles: string[] | undefined,
  servantType: string
): void => {
  if (
    directoryLock(userRoles ?? []) &&
    !DIRECTORY_LOCK_EXEMPT_SERVANTS.includes(servantType)
  ) {
    // SYN-296 — an expected business-rule refusal, not a fault: BAD_USER_INPUT
    // logs at WARN (SYN-253), where a plain Error logged at ERROR.
    throw badRequest('Directory is locked till next Tuesday')
  }
}

const validateArguments = (
  churchLower: string,
  churchId: string,
  servantLower: string,
  servantId: string
): void => {
  noEmptyArgsValidation([
    `${churchLower}Id`,
    churchId,
    `${servantLower}Id`,
    servantId,
  ])
}

const validateServant = (
  servant: Member | Partial<Member> | undefined
): boolean => {
  if (!servant || !servant.id) {
    return false
  }
  errorHandling(servant as Member)
  return true
}

/**
 * Pre-flight checks: Authorization, locks, and argument validation
 * Composed from smaller, testable validation functions
 */
const validateMutation = (params: {
  permittedRoles: Role[]
  context: Context
  churchLower: string
  servantLower: string
  servantId: string
  churchId: string
}): void => {
  const {
    permittedRoles,
    context,
    churchLower,
    servantLower,
    servantId,
    churchId,
  } = params

  // `isAuth` runs first so unauthenticated callers get a clean FORBIDDEN
  // and never see the directory-lock state ("Directory is locked till next
  // Tuesday") as an information leak.
  validateAuthAndPermissions(permittedRoles, context.jwt?.roles)
  validateDirectoryLock(context.jwt?.roles, servantLower)
  validateArguments(churchLower, churchId, servantLower, servantId)
  // Per-instance authorization — `isAuth` only confirms the caller holds
  // one of the permitted coarse roles SOMEWHERE in the church spine, but
  // does not bind that role to the specific target church. Without this
  // gate, a `leaderOversight` for Africa West could mutate servants on a
  // Bacenta beneath Europe (the David Dag Vanderpuije exploit). The
  // `servantTrees` cache on `context.jwt` lets us answer "does the user
  // hold a permitted role AT $churchId?" in O(trees * reach.length).
  assertCan(context, permittedRoles, churchId)
}

/**
 * Query builder: Fetch church and servant data
 * Each query gets its own independent session to avoid session reuse
 */
const fetchChurchAndServant = async (
  context: Context,
  memberQuery: any,
  churchId: string,
  servantId: string
) => {
  // Separate session for church query
  const churchSession = context.executionContext.session()
  const churchPromise = (async () => {
    try {
      const result = await churchSession.executeRead((tx) =>
        tx.run(matchChurchQuery, { id: churchId })
      )
      return rearrangeCypherObject(result)
    } finally {
      await churchSession.close()
    }
  })()

  // Separate session for servant query
  const servantSession = context.executionContext.session()
  const servantPromise = (async () => {
    try {
      const result = await servantSession.executeRead((tx) =>
        tx.run(memberQuery, { id: servantId })
      )
      return rearrangeCypherObject(result)
    } finally {
      await servantSession.close()
    }
  })()

  const [church, servant] = await Promise.all([churchPromise, servantPromise])

  return { church, servant }
}

export type ServantMutationOptions = {
  mirrorStreamTeller?: boolean
}

/**
 * MakeServant: Promote a member to a leadership/admin role
 * DRY principle: Shared validation logic composed from smaller functions
 */
export const MakeServant = async (
  context: Context,
  args: any,
  permittedRoles: Role[],
  churchType: ChurchLevel,
  servantType: ServantType,
  options?: ServantMutationOptions
) => {
  const { verb, servantLower, churchLower, memberQuery } = formatting(
    churchType,
    servantType
  )

  // Validate early and fail fast
  validateMutation({
    permittedRoles,
    context,
    churchLower,
    servantLower,
    churchId: args[`${churchLower}Id`],
    servantId: args[`${servantLower}Id`],
  })

  // Fetch primary entities with independent sessions
  const { church, servant } = await fetchChurchAndServant(
    context,
    memberQuery,
    args[`${churchLower}Id`],
    args[`${servantLower}Id`]
  )

  if (
    servantType === 'Admin' &&
    (!church?.id || church.type !== churchType)
  ) {
    throw badRequest(`${churchType} not found`)
  }

  validateServant(servant)

  // Fetch old servant if being replaced (independent session per query)
  let oldServant: Member | undefined
  if (args[`old${servantType}Id`]) {
    const oldServantSession = context.executionContext.session()
    try {
      const oldServantRes = await oldServantSession.executeRead((tx) =>
        tx.run(memberQuery, { id: args[`old${servantType}Id`] })
      )
      oldServant = rearrangeCypherObject(oldServantRes)
    } finally {
      await oldServantSession.close()
    }
  }

  const churchNameInEmail = `${church.name} ${church.type}`

  await makeServantCypher({
    context,
    churchType,
    servantType,
    servant,
    args,
    church,
    oldServant,
    mirrorStreamTeller: options?.mirrorStreamTeller,
  })

  await sendServantPromotionEmail(
    servant.email,
    servant.firstName,
    servant.lastName,
    churchType,
    servantType,
    churchNameInEmail,
    texts.html.helpdesk
  )

  return parseForCache(servant, church, verb, servantLower)
}

/**
 * RemoveServant: Demote a member from a leadership/admin role
 * Same validation strategy as MakeServant
 */
export const RemoveServant = async (
  context: Context,
  args: any,
  permittedRoles: Role[],
  churchType: ChurchLevel,
  servantType: ServantType,
  removeOnly?: boolean,
  options?: ServantMutationOptions
) => {
  const { verb, servantLower, churchLower, memberQuery } = formatting(
    churchType,
    servantType
  )

  validateMutation({
    permittedRoles,
    context,
    churchLower,
    servantLower,
    churchId: args[`${churchLower}Id`],
    servantId: args[`${servantLower}Id`],
  })

  // Fetch primary entities with independent session
  const { church, servant } = await fetchChurchAndServant(
    context,
    memberQuery,
    args[`${churchLower}Id`],
    args[`${servantLower}Id`]
  )

  if (
    servantType === 'Admin' &&
    !removeOnly &&
    (!church?.id || church.type !== churchType)
  ) {
    throw badRequest(`${churchType} not found`)
  }

  // Fetch replacement servant if exists (independent session)
  let newServant: Member | undefined
  if (args[`new${servantType}Id`]) {
    const newServantSession = context.executionContext.session()
    try {
      const newServantRes = await newServantSession.executeRead((tx) =>
        tx.run(memberQuery, { id: args[`new${servantType}Id`] })
      )
      newServant = rearrangeCypherObject(newServantRes)
    } finally {
      await newServantSession.close()
    }
  }

  // Early exit if validation fails (except for special types).
  // Admin is only exempt on standalone removal (when no replacement newAdminId
  // is supplied) so an invalid replacement still aborts RemoveAdmin before
  // MakeAdmin runs.
  const specialRemovalTypes = [
    'ArrivalsCounter',
    'Teller',
    'ArrivalsPayer',
    ...(args.newAdminId === undefined || args.newAdminId === null
      ? ['Admin']
      : []),
  ]
  if (
    (!validateServant(servant) || !validateServant(newServant ?? {})) &&
    !specialRemovalTypes.includes(servantType) &&
    !removeOnly
  ) {
    return null
  }

  if (servant.id) {
    await removeServantCypher({
      context,
      churchType,
      servantType,
      servant,
      church,
      mirrorStreamTeller: options?.mirrorStreamTeller,
    })
  }

  if (servant.email) {
    await sendServantRemovalEmail(
      servant.email,
      servant.firstName,
      servant.lastName,
      churchType,
      servantType,
      churchInEmail(church)
    )
  }

  return parseForCacheRemoval(servant, church, verb, servantLower)
}

const forbiddenError = (message: string): GraphQLError =>
  new GraphQLError(message, {
    extensions: { code: 'FORBIDDEN', severity: 'USER_ERROR' },
  })

const assertCanManageAssistants = async (params: {
  context: Context
  parentPermittedRoles: Role[]
  churchType: ChurchLevel
  churchLower: string
  churchId: string
  adminId: string
}): Promise<void> => {
  const {
    context,
    parentPermittedRoles,
    churchType,
    churchLower,
    churchId,
    adminId,
  } = params

  // Coarse gate first (admin<Level> and above) so unauthorized callers never
  // see the directory-lock state.
  validateAuthAndPermissions(permitAdmin(churchType), context.jwt?.roles)
  validateDirectoryLock(context.jwt?.roles, 'admin')
  validateArguments(churchLower, churchId, 'admin', adminId)

  if (canDoAt(context.jwt?.servantTrees, parentPermittedRoles, churchId)) {
    return
  }

  const userId = context.jwt?.userId
  if (!userId) {
    throw forbiddenError(
      "You do not hold a required role at this church. Only a parent-level admin or this church's Primary Admin can manage Assistant Admins."
    )
  }

  const session = context.executionContext.session()
  try {
    const res = await session.executeRead((tx) =>
      tx.run(servantCypher.isPrimaryAdminOfChurch, { userId, churchId })
    )
    const isPrimary = Boolean(rearrangeCypherObject(res)?.isPrimaryAdmin)
    if (!isPrimary) {
      throw forbiddenError(
        "You do not hold a required role at this church. Only a parent-level admin or this church's Primary Admin can manage Assistant Admins."
      )
    }
  } finally {
    await session.close()
  }
}

const getAdminListsFromState = (stateRes: Record<string, any>) => ({
  primaryAdminIds: Array.isArray(stateRes?.primaryAdminIds)
    ? (stateRes.primaryAdminIds as string[])
    : [],
  assistantAdminIds: Array.isArray(stateRes?.assistantAdminIds)
    ? (stateRes.assistantAdminIds as string[])
    : [],
})

/**
 * AddAssistantAdmin: Add an Assistant Admin (up to MAX_ASSISTANT_ADMINS = 4)
 * Permitted for parent-level admins or the church's Primary Admin.
 */
export const AddAssistantAdmin = async (
  context: Context,
  args: any,
  parentPermittedRoles: Role[],
  churchType: ChurchLevel,
  options?: ServantMutationOptions
) => {
  const { verb, servantLower, churchLower, memberQuery } = formatting(
    churchType,
    'Admin'
  )
  const churchId = args[`${churchLower}Id`]
  const { adminId } = args

  await assertCanManageAssistants({
    context,
    parentPermittedRoles,
    churchType,
    churchLower,
    churchId,
    adminId,
  })

  const { church, servant } = await fetchChurchAndServant(
    context,
    memberQuery,
    churchId,
    adminId
  )
  if (!church?.id || church.type !== churchType) {
    throw badRequest(`${churchType} not found`)
  }
  validateServant(servant)

  const session = context.executionContext.session()
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(servantCypher.lockChurchAdminState, {
        churchId: church.id,
      })
      const stateRes = rearrangeCypherObject(
        await tx.run(servantCypher.getChurchAdminState, {
          churchId: church.id,
        })
      )
      const { primaryAdminIds, assistantAdminIds } =
        getAdminListsFromState(stateRes)

      if (
        primaryAdminIds.includes(servant.id) ||
        assistantAdminIds.includes(servant.id)
      ) {
        throw badRequest('This member is already an admin for this church')
      }
      if (assistantAdminIds.length >= MAX_ASSISTANT_ADMINS) {
        throw badRequest(
          `This church already has the maximum of ${MAX_ASSISTANT_ADMINS} Assistant Admins`
        )
      }

      await tx.run(servantCypher.connectChurchAssistantAdmin, {
        adminId: servant.id,
        churchId: church.id,
        jwt: context.jwt,
      })

      if (options?.mirrorStreamTeller && churchType === 'Stream') {
        await tx.run(servantCypher.connectChurchTeller, {
          tellerId: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      }

      const historyLogRes = rearrangeCypherObject(
        await tx.run(servantCypher.createHistoryLog, {
          id: servant.id,
          churchType,
          historyRecord: `${servant.firstName} ${servant.lastName} became an Assistant Admin of ${church.name} ${churchType}`,
        })
      )
      await tx.run(servantCypher.connectHistoryLog, {
        churchId: church.id,
        servantId: servant.id,
        logId: historyLogRes.id,
        jwt: context.jwt,
      })
    })
  } catch (e: any) {
    if (isClassifiedError(e)) {
      throw e
    }
    throwToSentry('Error Adding Assistant Admin', e)
  } finally {
    await session.close()
  }

  await sendServantPromotionEmail(
    servant.email,
    servant.firstName,
    servant.lastName,
    churchType,
    'Assistant Admin',
    `${church.name} ${church.type ?? churchType}`,
    texts.html.helpdesk
  )

  return parseForCache(servant, church, verb, servantLower)
}

/**
 * RemoveAssistantAdmin: Remove a single Assistant Admin without disturbing co-admins.
 * Permitted for parent-level admins or the church's Primary Admin.
 */
export const RemoveAssistantAdmin = async (
  context: Context,
  args: any,
  parentPermittedRoles: Role[],
  churchType: ChurchLevel,
  options?: ServantMutationOptions
) => {
  const { verb, servantLower, churchLower, memberQuery } = formatting(
    churchType,
    'Admin'
  )
  const churchId = args[`${churchLower}Id`]
  const { adminId } = args

  await assertCanManageAssistants({
    context,
    parentPermittedRoles,
    churchType,
    churchLower,
    churchId,
    adminId,
  })

  const { church, servant } = await fetchChurchAndServant(
    context,
    memberQuery,
    churchId,
    adminId
  )
  if (!church?.id || church.type !== churchType) {
    throw badRequest(`${churchType} not found`)
  }
  if (!servant?.id) {
    throw badRequest('Assistant Admin member not found')
  }

  const session = context.executionContext.session()
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(servantCypher.lockChurchAdminState, {
        churchId: church.id,
      })
      const stateRes = rearrangeCypherObject(
        await tx.run(servantCypher.getChurchAdminState, {
          churchId: church.id,
        })
      )
      const { assistantAdminIds } = getAdminListsFromState(stateRes)

      if (!assistantAdminIds.includes(servant.id)) {
        throw badRequest(
          'This member is not an Assistant Admin for this church'
        )
      }

      await tx.run(servantCypher.disconnectChurchAssistantAdmin, {
        adminId: servant.id,
        churchId: church.id,
        jwt: context.jwt,
      })

      if (options?.mirrorStreamTeller && churchType === 'Stream') {
        await tx.run(servantCypher.disconnectChurchTeller, {
          tellerId: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      }

      const historyLogRes = rearrangeCypherObject(
        await tx.run(servantCypher.createHistoryLog, {
          id: servant.id,
          churchType,
          historyRecord: `${servant.firstName} ${servant.lastName} was removed as an Assistant Admin for ${church.name} ${churchType}`,
        })
      )
      await tx.run(servantCypher.connectHistoryLog, {
        churchId: church.id,
        servantId: servant.id,
        logId: historyLogRes.id,
        jwt: context.jwt,
      })
    })
  } catch (e: any) {
    if (isClassifiedError(e)) {
      throw e
    }
    throwToSentry('Error Removing Assistant Admin', e)
  } finally {
    await session.close()
  }

  if (servant.email) {
    await sendServantRemovalEmail(
      servant.email,
      servant.firstName,
      servant.lastName,
      churchType,
      'Assistant Admin',
      churchInEmail(church)
    )
  }

  return parseForCacheRemoval(servant, church, verb, servantLower)
}

/**
 * PromoteAssistantAdmin: Promote an Assistant Admin to Primary Admin.
 * Permitted ONLY for parent-level admins. Demotes any existing Primary to Assistant.
 */
export const PromoteAssistantAdmin = async (
  context: Context,
  args: any,
  parentPermittedRoles: Role[],
  churchType: ChurchLevel
) => {
  const { verb, servantLower, churchLower, memberQuery } = formatting(
    churchType,
    'Admin'
  )
  const churchId = args[`${churchLower}Id`]
  const { adminId } = args

  validateMutation({
    permittedRoles: parentPermittedRoles,
    context,
    churchLower,
    servantLower,
    churchId,
    servantId: adminId,
  })

  const { church, servant } = await fetchChurchAndServant(
    context,
    memberQuery,
    churchId,
    adminId
  )
  if (!church?.id || church.type !== churchType) {
    throw badRequest(`${churchType} not found`)
  }
  validateServant(servant)

  const session = context.executionContext.session()
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(servantCypher.lockChurchAdminState, {
        churchId: church.id,
      })
      const stateRes = rearrangeCypherObject(
        await tx.run(servantCypher.getChurchAdminState, {
          churchId: church.id,
        })
      )
      const { primaryAdminIds, assistantAdminIds } =
        getAdminListsFromState(stateRes)

      if (primaryAdminIds.includes(servant.id)) {
        throw badRequest(
          'This member is already the Primary Admin for this church'
        )
      }
      if (!assistantAdminIds.includes(servant.id)) {
        throw badRequest(
          'This member is not an Assistant Admin for this church'
        )
      }

      const promoteRes = rearrangeCypherObject(
        await tx.run(servantCypher.promoteChurchAssistantAdmin, {
          adminId: servant.id,
          churchId: church.id,
          jwt: context.jwt,
        })
      )

      let historyRecord = `${servant.firstName} ${servant.lastName} was promoted to Primary Admin of ${church.name} ${churchType}`
      if (promoteRes?.prevPrimaryId) {
        historyRecord += ` (previous Primary Admin ${promoteRes.prevPrimaryFirstName} ${promoteRes.prevPrimaryLastName} is now an Assistant Admin)`
      }

      const historyLogRes = rearrangeCypherObject(
        await tx.run(servantCypher.createHistoryLog, {
          id: servant.id,
          churchType,
          historyRecord,
        })
      )
      await tx.run(servantCypher.connectHistoryLog, {
        churchId: church.id,
        servantId: servant.id,
        logId: historyLogRes.id,
        jwt: context.jwt,
      })
    })
  } catch (e: any) {
    if (isClassifiedError(e)) {
      throw e
    }
    throwToSentry('Error Promoting Assistant Admin', e)
  } finally {
    await session.close()
  }

  await sendServantPromotionEmail(
    servant.email,
    servant.firstName,
    servant.lastName,
    churchType,
    'Admin',
    `${church.name} ${church.type ?? churchType}`,
    texts.html.helpdesk
  )

  return parseForCache(servant, church, verb, servantLower)
}
