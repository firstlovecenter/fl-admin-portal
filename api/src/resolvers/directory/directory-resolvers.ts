import { getHumanReadableDate } from '../utils/date-utils'
import { Context } from '../utils/neo4j-types'
import { ChurchLevel, Member } from '../utils/types'
import {
  badRequest,
  isAuth,
  isClassifiedError,
  memberContactCollisionError,
  rearrangeCypherObject,
  throwToSentry,
} from '../utils/utils'
import {
  permitAdmin,
  permitLeaderAdmin,
  permitAdminArrivals,
} from '../permissions'
import { RemoveServant } from './make-remove-servants'
import servantCypher from './servant-cypher'

import {
  makeMemberInactive,
  createMember,
  activateInactiveMember,
  removeDuplicateMember,
  updateMemberBacenta,
  setMemberStickyNote,
  createBacenta,
  createGovernorship,
  createCouncil,
  createStream,
  createCampus,
  createOversight,
} from '../cypher/resolver-cypher'
import { sendServantPromotionEmail } from '../utils/notify'
import { clearUserAuthorityCache } from '../utils/allowed-church-ids'
import { assertChurchScope, assertScopeViaMember } from '../utils/scope-utils'
import { assertCan } from '../utils/assert-can'
import { withReadBack } from '../utils/read-back-node'

const cypher = require('../cypher/resolver-cypher')
const closeChurchCypher = require('../cypher/close-church-cypher')
const texts = require('../texts.json')

// SYN-252: the user error for a close-down target that is already a
// ClosedBacenta, or null when the id is not a ClosedBacenta either.
const alreadyClosedError = async (session: any, bacentaId: string) => {
  const closedCheck = rearrangeCypherObject(
    await session.executeRead((tx: any) =>
      tx.run(closeChurchCypher.checkBacentaAlreadyClosed, { bacentaId })
    )
  )

  return closedCheck.name !== undefined
    ? badRequest(`${closedCheck.name} Bacenta has already been closed down.`)
    : null
}

const removeAllChurchAdmins = async (params: {
  context: Context
  session: any
  churchId: string
  churchType: ChurchLevel
  parentLevel: ChurchLevel
  fallbackAdminId?: string
}) => {
  const {
    context,
    session,
    churchId,
    churchType,
    parentLevel,
    fallbackAdminId,
  } = params
  const res = rearrangeCypherObject(
    await session.executeRead((tx: any) =>
      tx.run(servantCypher.getChurchAllAdmins, { churchId })
    )
  )
  const dbAdminIds: string[] = Array.isArray(res?.adminIds) ? res.adminIds : []
  const allAdminIds = Array.from(
    new Set([...dbAdminIds, ...(fallbackAdminId ? [fallbackAdminId] : [])])
  )
  const churchKey = `${churchType.toLowerCase()}Id`

  await Promise.all(
    allAdminIds.flatMap((adminId) => {
      const tasks: Promise<unknown>[] = [
        RemoveServant(
          context,
          { [churchKey]: churchId, adminId },
          permitAdmin(parentLevel),
          churchType,
          'Admin',
          true
        ),
      ]
      if (churchType === 'Stream') {
        tasks.push(
          RemoveServant(
            context,
            { streamId: churchId, tellerId: adminId },
            permitAdmin('Stream'),
            'Stream',
            'Teller',
            true
          )
        )
      }
      return tasks
    })
  )
}

// Same as SYN-299: every mutation below that returns a node builds it from
// its own write Cypher, which carries no @cypher / relationship fields (the
// non-null `history`, `bacentas`, ...). withReadBack reads the node back
// through the generated list query so the caller's whole selection is
// answered, falling back to the write row if the read finds nothing or fails.
const directoryMutation = {
  CreateMember: withReadBack(
    'members',
    'CreateMember',
    async (object: any, args: Member, context: Context) => {
      isAuth(permitLeaderAdmin('Bacenta'), context?.jwt?.roles)

      // isAuth only checks the caller HOLDS a bacenta-level role, not WHERE.
      // Gate the destination bacenta so a leader cannot create — or reactivate —
      // members into a bacenta outside their scope. Both the new-member and the
      // `activateInactiveMember` branches below attach to `$bacenta`, so scoping
      // it once here covers them both (SYN-186).
      await assertChurchScope(context, args.bacenta)

      const session = context.executionContext.session()
      try {
        const email = args?.email?.trim().toLowerCase() || null
        const inactiveMemberResponse = rearrangeCypherObject(
          await session.executeRead((tx) =>
            tx.run(cypher.checkInactiveMember, {
              email,
              whatsappNumber: args?.whatsappNumber ?? null,
            })
          )
        )

        if (inactiveMemberResponse.count > 0) {
          const activateInactiveMemberResponse = await session.executeWrite(
            (tx) =>
              tx.run(activateInactiveMember, {
                id: inactiveMemberResponse.id,
                firstName: args?.firstName ?? '',
                middleName: args?.middleName ?? '',
                lastName: args?.lastName ?? '',
                phoneNumber: args?.phoneNumber ?? '',
                dob: args?.dob ?? '',
                maritalStatus: args?.maritalStatus ?? '',
                occupation: args?.occupation ?? '',
                bacenta: args?.bacenta ?? '',
                basonta: args?.basonta ?? '',
                visitationArea: args?.visitationArea ?? '',
                pictureUrl: args?.pictureUrl ?? '',
                userId: context.jwt?.userId,
              })
          )

          return rearrangeCypherObject(activateInactiveMemberResponse)
        }

        const memberResponse = await session.executeRead((tx) =>
          tx.run(cypher.checkMemberEmailExists, {
            email,
            whatsappNumber: args?.whatsappNumber ?? null,
          })
        )
        const memberCheck = rearrangeCypherObject(memberResponse, true)[0]
        const duplicateMember = memberCheck.member?.properties

        if (memberCheck.predicate) {
          if (duplicateMember.email === email) {
            const errorMsg = `There is a member with this email "${duplicateMember.email}" called ${duplicateMember.firstName} ${duplicateMember.lastName}`

            // SYN-253: refusals are BAD_USER_INPUT so they log at WARN. The old
            // error.name ('DuplicateEmail') never reached the client.
            throw badRequest(errorMsg)
          }

          if (duplicateMember.whatsappNumber === args.whatsappNumber) {
            const errorMsg = `There is a member with this whatsapp number "${duplicateMember.whatsappNumber}" called ${duplicateMember.firstName} ${duplicateMember.lastName}`
            throw badRequest(errorMsg)
          }
        }

        const createMemberResponse = await session.executeWrite((tx) =>
          tx.run(createMember, {
            firstName: args?.firstName ?? '',
            middleName: args?.middleName ?? null,
            lastName: args?.lastName ?? '',
            email,
            phoneNumber: args?.phoneNumber ?? '',
            whatsappNumber: args?.whatsappNumber ?? '',
            dob: args?.dob ?? '',
            maritalStatus: args?.maritalStatus ?? '',
            gender: args?.gender ?? '',
            occupation: args?.occupation ?? '',
            bacenta: args?.bacenta ?? '',
            basonta: args?.basonta ?? '',
            visitationArea: args?.visitationArea ?? '',
            pictureUrl: args?.pictureUrl ?? '',
            userId: context.jwt?.userId,
          })
        )

        const member = rearrangeCypherObject(createMemberResponse)

        return member
      } finally {
        await session.close()
      }
    }
  ),
  UpdateMemberDetails: withReadBack(
    'members',
    'UpdateMemberDetails',
    async (object: any, args: Member, context: Context) => {
      isAuth(permitLeaderAdmin('Bacenta'), context?.jwt?.roles)

      // isAuth only checks the caller HOLDS a bacenta-level role, not WHERE.
      // Without this, any bacenta leader/admin could edit any member's profile
      // org-wide by id — the same IDOR class as UpdateMemberBacenta (SYN-207).
      await assertScopeViaMember(context, args.id)

      const session = context.executionContext.session()
      const email = args?.email?.trim().toLowerCase() || null

      try {
        // Reject an email / whatsapp already held by ANOTHER member with a
        // readable message — Member.email and Member.whatsappNumber are unique,
        // so the bare write would otherwise surface "Constraint validation
        // failed". Mirrors the CreateMember pre-check, but excludes self. The
        // query can return two different members (one per field), so check each
        // field against every returned row.
        const collisions = rearrangeCypherObject(
          await session.executeRead((tx) =>
            tx.run(cypher.checkMemberContactExistsOnOther, {
              id: args.id,
              email,
              whatsappNumber: args?.whatsappNumber ?? null,
            })
          ),
          true
        )
          .map((row: any) => ({
            ...(row?.member?.properties ?? {}),
            isActive: Boolean(row?.isActive),
            bacentaName: row?.bacentaName ?? null,
          }))
          .filter((m: any) => m.id)

        const emailClash = email
          ? collisions.find((m: any) => m.email === email)
          : undefined
        if (emailClash) {
          throw memberContactCollisionError('email', emailClash)
        }

        const whatsappClash = args.whatsappNumber
          ? collisions.find(
              (m: any) => m.whatsappNumber === args.whatsappNumber
            )
          : undefined
        if (whatsappClash) {
          throw memberContactCollisionError('whatsappNumber', whatsappClash)
        }

        const updateResponse = await session.executeWrite((tx) =>
          tx.run(cypher.updateMemberDetails, {
            id: args.id,
            firstName: args?.firstName ?? '',
            middleName: args?.middleName ?? null,
            lastName: args?.lastName ?? '',
            email,
            phoneNumber: args?.phoneNumber ?? '',
            whatsappNumber: args?.whatsappNumber ?? null,
            pictureUrl: args?.pictureUrl ?? '',
            gender: args?.gender ?? '',
            dob: args?.dob ?? null,
            maritalStatus: args?.maritalStatus ?? null,
            occupation: args?.occupation ?? null,
            userId: context.jwt?.userId,
          })
        )

        return rearrangeCypherObject(updateResponse)
      } finally {
        await session.close()
      }
    }
  ),
  ReactivateMemberToBacenta: withReadBack(
    'members',
    'ReactivateMemberToBacenta',
    async (
      object: any,
      args: { memberId: string; bacentaId: string },
      context: Context
    ) => {
      isAuth(permitLeaderAdmin('Bacenta'), context?.jwt?.roles)

      // isAuth only checks the caller HOLDS a bacenta-level role, not WHERE.
      // The member being reactivated is Inactive and has no live bacenta to
      // anchor on, so the only meaningful gate is the destination: the bacenta
      // they are being attached to must sit within the caller's scope. Without
      // this any bacenta admin could reactivate any member org-wide into any
      // bacenta they pass (SYN-186, same IDOR class as SYN-185).
      await assertChurchScope(context, args.bacentaId)

      const session = context.executionContext.session()

      try {
        const response = await session.executeWrite((tx) =>
          tx.run(cypher.reactivateMemberToBacenta, {
            id: args.memberId,
            bacentaId: args.bacentaId,
            userId: context.jwt?.userId,
          })
        )

        if (!response.records.length) {
          throw badRequest(
            'That member could not be reactivated. They may already be active, no longer exist, or the bacenta was not found.'
          )
        }

        return rearrangeCypherObject(response)
      } finally {
        await session.close()
      }
    }
  ),
  UpdateMemberBacenta: withReadBack(
    'members',
    'UpdateMemberBacenta',
    async (
      object: Member,
      args: { memberId: string; bacentaId: string },
      context: Context
    ) => {
      // Defense-in-depth: the FE route to UpdateMember is already gated on
      // `permitLeaderAdmin('Bacenta')`, but the resolver itself was on the
      // looser `permitMe('Bacenta')` — which lets `arrivalsCounterStream`,
      // `arrivalsPayerCouncil`, and `tellerStream` reorganise the membership
      // graph via direct API calls. Tighten to match the FE gate.
      isAuth(permitLeaderAdmin('Bacenta'), context.jwt?.roles)

      // isAuth only checks the caller HOLDS a bacenta-level role, not WHERE.
      // Gate both ends of the move: the member must already sit within the
      // caller's scope, and the destination bacenta must too. Without this any
      // bacenta leader could move any member org-wide into any bacenta (BOLA).
      await assertScopeViaMember(context, args.memberId)
      await assertChurchScope(context, args.bacentaId)

      const session = context.executionContext.session()

      try {
        const moveRes = await session.executeWrite((tx) =>
          tx.run(updateMemberBacenta, {
            id: args.memberId,
            bacentaId: args.bacentaId,
          })
        )

        return moveRes.records[0]?.get('member').properties
      } finally {
        await session.close()
      }
    }
  ),
  SetMemberStickyNote: withReadBack(
    'members',
    'SetMemberStickyNote',
    async (
      object: Member,
      args: { memberId: string; stickyNote: string },
      context: Context
    ) => {
      isAuth(permitLeaderAdmin('Bacenta'), context.jwt?.roles)

      // SYN-290: refuse out-of-scope callers with FORBIDDEN before writing, not
      // by filtering inside the write — a write that matches nothing returns
      // null for this non-null field and surfaces as INTERNAL_SERVER_ERROR.
      await assertScopeViaMember(context, args.memberId)

      const session = context.executionContext.session()

      try {
        const noteRes = await session.executeWrite((tx) =>
          tx.run(setMemberStickyNote, {
            id: args.memberId,
            stickyNote: args.stickyNote,
          })
        )

        const updatedMember = noteRes.records[0]?.get('member').properties

        // Only reachable if the member was deactivated between the scope check
        // and the write; a user error, not a server fault.
        if (!updatedMember) {
          throw badRequest(
            'This member is no longer active, so the sticky note was not saved'
          )
        }

        return updatedMember
      } catch (error: any) {
        if (isClassifiedError(error)) throw error
        return throwToSentry('Error saving sticky note', error)
      } finally {
        await session.close()
      }
    }
  ),
  MakeMemberInactive: withReadBack(
    'members',
    'MakeMemberInactive',
    async (
      object: any,
      args: {
        id: string
        reason: string
      },
      context: Context
    ) => {
      isAuth([...permitLeaderAdmin('Governorship')], context.jwt?.roles)

      // isAuth only checks the caller HOLDS a governorship-level role, not WHERE.
      // Without this, any governorship leader/admin could deactivate any member
      // org-wide by id — the same IDOR class as UpdateMemberDetails (SYN-207).
      // Must stay above the `duplicate` fork below, which routes to the
      // destructive removeDuplicateMember (SYN-210).
      await assertScopeViaMember(context, args.id)

      const session = context.executionContext.session()

      try {
        const memberCheck = rearrangeCypherObject(
          await session.executeRead((tx) =>
            tx.run(cypher.checkMemberHasNoActiveRelationships, args)
          )
        )

        // SYN-227 — a user-correctable rule (remove the roles first), not a
        // server fault: badRequest tags it BAD_USER_INPUT. A plain Error was
        // coded INTERNAL_SERVER_ERROR and paged as a Lambda failure.
        // `activeRoles` names each blocking role so the delete dialog can list
        // them. They go in extensions, not the message, so the error-reference
        // log line stays one fixed sentence with no church names in it.
        if (memberCheck.relationshipCount.low > 0) {
          throw badRequest(
            'This member has active roles in church. Please remove all active roles and try again',
            { activeRoles: memberCheck.activeRoles ?? [] }
          )
        }

        const isDuplicate = args.reason.toLowerCase().includes('duplicate')

        const written = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(isDuplicate ? removeDuplicateMember : makeMemberInactive, {
              id: args.id,
              reason: args.reason,
              jwt: context.jwt,
            })
          )
        )

        // The duplicate path deletes the member, so it returns the member's
        // properties as they were just before the delete: the caller still gets
        // the id and name of whom it removed. The read-back then finds nothing
        // and falls back to that snapshot. No row (nothing matched) stays null.
        if (isDuplicate) return written?.id ? written : null

        return written?.properties
      } finally {
        await session.close()
      }
    }
  ),
  CloseDownBacenta: withReadBack(
    'governorships',
    'CloseDownBacenta',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdminArrivals('Governorship'), context.jwt?.roles)
      // Bind the action to the target church — `isAuth` only checks the role
      // exists somewhere; without this a phantom (leaderless) close-down would
      // skip the per-instance scope gate that RemoveServant otherwise enforces.
      assertCan(context, permitAdmin('Governorship'), args.bacentaId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkBacentaHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.bacentaId,
            })
          ),
        ])

        const bacentaCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        // SYN-252: an id that is no longer :Bacenta (a repeated close, or a
        // RetryLink replay of a close whose response was lost) used to pass every
        // pre-check and return null from a zero-row write. Refuse it before
        // RemoveServant runs — replaying success would touch the leader slot again.
        if (!res[0].records.length) {
          throw (
            (await alreadyClosedError(session, args.bacentaId)) ??
            badRequest('This bacenta could not be found.')
          )
        }

        // SYN-236 / SYN-233: user-actionable refusals (members left, unbanked
        // offering) are badRequest; the catch rethrows them as-is so the user
        // sees the reason without the "Error closing down bacenta:" prefix.
        if (Number(bacentaCheck.memberCount) > 0) {
          throw badRequest(
            `${bacentaCheck?.name} Bacenta has ${bacentaCheck?.memberCount} members. Please transfer all members and try again.`
          )
        }

        // SYN-252: checked here, not after the write, so RemoveServant cannot
        // detach the leader of a bacenta the close-down would then skip.
        if (!bacentaCheck.hasGovernorship) {
          throw badRequest(
            `${bacentaCheck?.name} Bacenta is not under a Governorship and cannot be closed down here.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this bacenta`
          )
        }

        // Leaderless ("phantom") bacentas have no leader to remove; only detach
        // a leader when one was supplied.
        if (args.leaderId) {
          await RemoveServant(
            context,
            args,
            permitAdmin('Governorship'),
            'Bacenta',
            'Leader',
            true
          )
        }

        const closeBacentaResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownBacenta, {
            jwt: context.jwt,
            bacentaId: args.bacentaId,
          })
        )

        const bacentaResponse = rearrangeCypherObject(closeBacentaResponse)

        // SYN-252: never return null for the non-nullable mutation. A concurrent
        // duplicate that lost the race gets the same user error as a replay;
        // anything else (e.g. no Member node for the admin) is a real failure.
        if (!bacentaResponse.governorship) {
          throw (
            (await alreadyClosedError(session, args.bacentaId)) ??
            new Error(
              'Close-down matched no active bacenta, governorship or admin member'
            )
          )
        }

        return bacentaResponse.governorship
      } catch (error: any) {
        if (isClassifiedError(error)) throw error
        throwToSentry('Error closing down bacenta', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),
  CloseDownGovernorship: withReadBack(
    'councils',
    'CloseDownGovernorship',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdmin('Council'), context.jwt?.roles)
      assertCan(context, permitAdmin('Council'), args.governorshipId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkGovernorshipHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.governorshipId,
            })
          ),
        ])

        const governorshipCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        if (governorshipCheck.bacentaCount.toNumber()) {
          throw badRequest(
            `${governorshipCheck?.name} Governorship has ${governorshipCheck?.bacentaCount} active bacentas. Please close down all bacentas and try again.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this governorship`
          )
        }

        // Remove Governorship Leader and all Admins (Primary + Assistants)
        await Promise.all([
          args.leaderId
            ? RemoveServant(
                context,
                args,
                permitAdmin('Council'),
                'Governorship',
                'Leader',
                true
              )
            : null,
          removeAllChurchAdmins({
            context,
            session: sessionTwo,
            churchId: args.governorshipId,
            churchType: 'Governorship',
            parentLevel: 'Council',
            fallbackAdminId: args.adminId,
          }),
        ])

        const closeGovernorshipResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownGovernorship, {
            jwt: context.jwt,
            governorshipId: args.governorshipId,
          })
        )

        const governorshipResponse = rearrangeCypherObject(
          closeGovernorshipResponse
        )
        return governorshipResponse.council
      } catch (error: any) {
        throwToSentry('Error closing down governorship', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),

  CloseDownCouncil: withReadBack(
    'streams',
    'CloseDownCouncil',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdmin('Stream'), context.jwt?.roles)
      assertCan(context, permitAdmin('Stream'), args.councilId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkCouncilHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.councilId,
            })
          ),
        ])

        const councilCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        if (councilCheck.governorshipCount.toNumber()) {
          throw badRequest(
            `${councilCheck?.name} Council has ${councilCheck?.governorshipCount} active governorships. Please close down all governorships and try again.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this council`
          )
        }

        // Remove Council Leader and all Admins (Primary + Assistants)
        await Promise.all([
          args.leaderId
            ? RemoveServant(
                context,
                args,
                permitAdmin('Stream'),
                'Council',
                'Leader',
                true
              )
            : null,
          removeAllChurchAdmins({
            context,
            session: sessionTwo,
            churchId: args.councilId,
            churchType: 'Council',
            parentLevel: 'Stream',
            fallbackAdminId: args.adminId,
          }),
        ])

        const closeCouncilResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownCouncil, {
            jwt: context.jwt,
            councilId: args.councilId,
          })
        )

        const councilResponse = rearrangeCypherObject(closeCouncilResponse)
        return councilResponse.stream
      } catch (error: any) {
        throwToSentry('Error closing down council', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),

  CloseDownStream: withReadBack(
    'campuses',
    'CloseDownStream',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdmin('Campus'), context.jwt?.roles)
      assertCan(context, permitAdmin('Campus'), args.streamId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkStreamHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.streamId,
            })
          ),
        ])

        const streamCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        if (streamCheck.councilCount.toNumber()) {
          throw badRequest(
            `${streamCheck?.name} Stream has ${streamCheck?.councilCount} active councils. Please close down all councils and try again.`
          )
        }

        if (streamCheck.ministryCount.toNumber()) {
          throw badRequest(
            `${streamCheck?.name} Stream has ${streamCheck?.ministryCount} active ministries. Please close down all ministries and try again.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this stream`
          )
        }

        // Remove Stream Leader and all Admins (Primary + Assistants + mirrored Tellers)
        await Promise.all([
          args.leaderId
            ? RemoveServant(
                context,
                args,
                permitAdmin('Campus'),
                'Stream',
                'Leader',
                true
              )
            : null,
          removeAllChurchAdmins({
            context,
            session: sessionTwo,
            churchId: args.streamId,
            churchType: 'Stream',
            parentLevel: 'Campus',
            fallbackAdminId: args.adminId,
          }),
        ])

        const closeStreamResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownStream, {
            jwt: context.jwt,
            streamId: args.streamId,
          })
        )

        const streamResponse = rearrangeCypherObject(closeStreamResponse)
        return streamResponse.campus
      } catch (error: any) {
        throwToSentry('Error closing down stream', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),

  CloseDownCampus: withReadBack(
    'oversights',
    'CloseDownCampus',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdmin('Oversight'), context.jwt?.roles)
      assertCan(context, permitAdmin('Oversight'), args.campusId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkCampusHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.campusId,
            })
          ),
        ])

        const campusCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        if (campusCheck.streamCount.toNumber()) {
          throw badRequest(
            `${campusCheck?.name} Campus has ${campusCheck?.streamCount} active streams. Please close down all streams and try again.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this campus`
          )
        }

        // Remove Campus Leader and all Admins (Primary + Assistants)
        await Promise.all([
          args.leaderId
            ? RemoveServant(
                context,
                args,
                permitAdmin('Oversight'),
                'Campus',
                'Leader',
                true
              )
            : null,
          removeAllChurchAdmins({
            context,
            session: sessionTwo,
            churchId: args.campusId,
            churchType: 'Campus',
            parentLevel: 'Oversight',
            fallbackAdminId: args.adminId,
          }),
        ])

        const closeCampusResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownCampus, {
            jwt: context.jwt,
            campusId: args.campusId,
          })
        )

        const campusResponse = rearrangeCypherObject(closeCampusResponse)
        return campusResponse.oversight
      } catch (error: any) {
        throwToSentry('Error closing down campus', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),

  CloseDownOversight: withReadBack(
    'denominations',
    'CloseDownOversight',
    async (object: any, args: any, context: Context) => {
      isAuth(permitAdmin('Denomination'), context.jwt?.roles)
      assertCan(context, permitAdmin('Denomination'), args.oversightId)

      const session = context.executionContext.session()
      const sessionTwo = context.executionContext.session()

      try {
        const res: any = await Promise.all([
          session.executeRead((tx) =>
            tx.run(closeChurchCypher.checkOversightHasNoMembers, args)
          ),
          sessionTwo.executeRead((tx) =>
            tx.run(closeChurchCypher.getLastServiceRecord, {
              churchId: args.oversightId,
            })
          ),
        ])

        const oversightCheck = rearrangeCypherObject(res[0])
        const lastServiceRecord = rearrangeCypherObject(res[1])

        if (oversightCheck.campusCount.toNumber()) {
          throw badRequest(
            `${oversightCheck?.name} Oversight has ${oversightCheck?.campusCount} active campuses. Please close down all campuses and try again.`
          )
        }

        const record = lastServiceRecord.lastService?.properties ?? {
          bankingSlip: null,
        }

        if (
          !(
            'bankingSlip' in record ||
            record.transactionStatus === 'success' ||
            'tellerConfirmationTime' in record
          )
        ) {
          throw badRequest(
            `Please bank outstanding offering for your service filled on ${getHumanReadableDate(
              record.createdAt
            )} before attempting to close down this oversight`
          )
        }

        // Remove Oversight Leader and all Admins (Primary + Assistants)
        await Promise.all([
          args.leaderId
            ? RemoveServant(
                context,
                args,
                permitAdmin('Denomination'),
                'Oversight',
                'Leader',
                true
              )
            : null,
          removeAllChurchAdmins({
            context,
            session: sessionTwo,
            churchId: args.oversightId,
            churchType: 'Oversight',
            parentLevel: 'Denomination',
            fallbackAdminId: args.adminId,
          }),
        ])

        const closeOversightResponse = await session.executeWrite((tx) =>
          tx.run(closeChurchCypher.closeDownOversight, {
            jwt: context.jwt,
            oversightId: args.oversightId,
          })
        )

        const oversightResponse = rearrangeCypherObject(closeOversightResponse)
        return oversightResponse.denomination
      } catch (error: any) {
        throwToSentry('Error closing down oversight', error)
        throw error
      } finally {
        await session.close()
        await sessionTwo.close()
      }
    }
  ),
  CreateBacenta: withReadBack(
    'bacentas',
    'CreateBacenta',
    async (
      object: any,
      args: {
        name: string
        governorshipId: string
        leaderId: string
        meetingDay: string
        venueLongitude: number
        venueLatitude: number
      },
      context: Context
    ) => {
      isAuth(
        [
          ...permitAdmin('Council'),
          ...permitAdmin('Stream'),
          ...permitAdmin('Campus'),
          ...permitAdminArrivals('Campus'),
        ],
        context.jwt?.roles
      )

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createBacenta, {
              name: args.name,
              governorshipId: args.governorshipId,
              leaderId: args.leaderId,
              meetingDay: args.meetingDay,
              venueLongitude: args.venueLongitude,
              venueLatitude: args.venueLatitude,
              jwt: context.jwt,
            })
          )
        )

        const { bacenta, leader } = result

        // The new node's id is in neither the creator's nor the new leader's
        // cached `allowedChurchIds`, so both would see a blank dashboard on
        // redirect until their token's TTL lapses. Recompute on next request.
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        // Send notification email to the new leader
        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Bacenta',
          'Leader',
          `${bacenta.name} Bacenta`,
          texts.html.helpdesk
        )

        return bacenta
      } catch (error: any) {
        throwToSentry('Error creating bacenta', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
  CreateGovernorship: withReadBack(
    'governorships',
    'CreateGovernorship',
    async (
      object: any,
      args: {
        name: string
        leaderId: string
        councilId: string
      },
      context: Context
    ) => {
      isAuth(
        [
          ...permitAdmin('Campus'),
          ...permitAdmin('Stream'),
          ...permitAdmin('Council'),
        ],
        context.jwt?.roles
      )

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createGovernorship, {
              name: args.name,
              leaderId: args.leaderId,
              councilId: args.councilId,
              jwt: context.jwt,
            })
          )
        )

        const { governorship, leader } = result

        // Invalidate so creator + new leader see the new node, not a blank
        // dashboard, on redirect (SYN-166).
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        // Send notification email to the new leader
        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Governorship',
          'Leader',
          `${governorship.name} Governorship`,
          texts.html.helpdesk
        )

        return governorship
      } catch (error: any) {
        throwToSentry('Error creating governorship', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
  CreateCouncil: withReadBack(
    'councils',
    'CreateCouncil',
    async (
      object: any,
      args: {
        name: string
        leaderId: string
        streamId: string
      },
      context: Context
    ) => {
      isAuth(
        [...permitAdmin('Campus'), ...permitAdmin('Stream')],
        context.jwt?.roles
      )

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createCouncil, {
              name: args.name,
              leaderId: args.leaderId,
              streamId: args.streamId,
              jwt: context.jwt,
            })
          )
        )

        const { council, leader } = result

        // Invalidate so creator + new leader see the new node, not a blank
        // dashboard, on redirect (SYN-166).
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Council',
          'Leader',
          `${council.name} Council`,
          texts.html.helpdesk
        )

        return council
      } catch (error: any) {
        throwToSentry('Error creating council', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
  CreateStream: withReadBack(
    'streams',
    'CreateStream',
    async (
      object: any,
      args: {
        name: string
        leaderId: string
        campusId: string
        meetingDay: string
        bankAccount: string
      },
      context: Context
    ) => {
      isAuth(
        [...permitAdmin('Campus'), ...permitAdmin('Oversight')],
        context.jwt?.roles
      )

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createStream, {
              name: args.name,
              leaderId: args.leaderId,
              campusId: args.campusId,
              meetingDay: args.meetingDay,
              bankAccount: args.bankAccount,
              jwt: context.jwt,
            })
          )
        )

        const { stream, leader } = result

        // Invalidate so creator + new leader see the new node, not a blank
        // dashboard, on redirect (SYN-166).
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Stream',
          'Leader',
          `${stream.name} Stream`,
          texts.html.helpdesk
        )

        return stream
      } catch (error: any) {
        throwToSentry('Error creating stream', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
  CreateCampus: withReadBack(
    'campuses',
    'CreateCampus',
    async (
      object: any,
      args: {
        name: string
        leaderId: string
        oversightId: string
        noIncomeTracking: boolean
        currency: string
        conversionRateToDollar: number
      },
      context: Context
    ) => {
      isAuth(
        [...permitAdmin('Oversight'), ...permitAdmin('Denomination')],
        context.jwt?.roles
      )

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createCampus, {
              name: args.name,
              leaderId: args.leaderId,
              oversightId: args.oversightId,
              noIncomeTracking: args.noIncomeTracking,
              currency: args.currency,
              conversionRateToDollar: args.conversionRateToDollar,
              jwt: context.jwt,
            })
          )
        )

        const { campus, leader } = result

        // Invalidate so creator + new leader see the new node, not a blank
        // dashboard, on redirect (SYN-166).
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Campus',
          'Leader',
          `${campus.name} Campus`,
          texts.html.helpdesk
        )

        return campus
      } catch (error: any) {
        throwToSentry('Error creating campus', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
  CreateOversight: withReadBack(
    'oversights',
    'CreateOversight',
    async (
      object: any,
      args: {
        name: string
        leaderId: string
        denominationId: string
      },
      context: Context
    ) => {
      isAuth([...permitAdmin('Denomination')], context.jwt?.roles)

      const session = context.executionContext.session()

      try {
        const result = rearrangeCypherObject(
          await session.executeWrite((tx) =>
            tx.run(createOversight, {
              name: args.name,
              leaderId: args.leaderId,
              denominationId: args.denominationId,
              jwt: context.jwt,
            })
          )
        )

        const { oversight, leader } = result

        // Invalidate so creator + new leader see the new node, not a blank
        // dashboard, on redirect (SYN-166).
        clearUserAuthorityCache(context.jwt?.userId)
        clearUserAuthorityCache(args.leaderId)

        await sendServantPromotionEmail(
          leader.email,
          leader.firstName,
          leader.lastName,
          'Oversight',
          'Leader',
          `${oversight.name} Oversight`,
          texts.html.helpdesk
        )

        return oversight
      } catch (error: any) {
        throwToSentry('Error creating oversight', error)
        throw error
      } finally {
        await session.close()
      }
    }
  ),
}

export default directoryMutation
