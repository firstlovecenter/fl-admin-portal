jest.mock('./helper-functions', () => ({
  ...jest.requireActual('./helper-functions'),
  directoryLock: jest.fn(() => false),
}))

jest.mock('../utils/assert-can', () => ({
  assertCan: jest.fn(),
}))

jest.mock('../utils/notify', () => ({
  sendServantPromotionEmail: jest.fn().mockResolvedValue(true),
  sendServantRemovalEmail: jest.fn().mockResolvedValue(true),
}))

import { GraphQLError } from 'graphql'
import {
  AddAssistantAdmin,
  MAX_ASSISTANT_ADMINS,
  MakeServant,
  PromoteAssistantAdmin,
  RemoveAssistantAdmin,
  RemoveServant,
} from './make-remove-servants'
import { directoryLock } from './helper-functions'
import servantCypher from './servant-cypher'
import { assertCan } from '../utils/assert-can'
import { sendServantPromotionEmail, sendServantRemovalEmail } from '../utils/notify'
import { permitAdmin } from '../permissions'
import type { Context } from '../utils/neo4j-types'
import type { Role } from '../utils/types'

const mockQueryResult = (data: Record<string, unknown>) => ({
  records: [{ keys: Object.keys(data), _fields: Object.values(data) }],
})

const makeMember = (id: string, firstName = 'Ama', lastName = 'Mensah') => ({
  id,
  firstName,
  lastName,
  email: `${id}@example.com`,
  isAdminForGovernorship: [],
})

const makeChurch = (id: string, name = 'Test Gov', type = 'Governorship') => ({
  id,
  name,
  type,
})

type SessionMockOptions = {
  isPrimaryCaller?: boolean
  primaryAdminIds?: string[]
  assistantAdminIds?: string[]
  church?: ReturnType<typeof makeChurch>
  servant?: ReturnType<typeof makeMember>
  prevPrimary?: { id: string; firstName: string; lastName: string } | null
}

const makeContext = (
  roles: Role[],
  servantTrees: any[] = [],
  options: SessionMockOptions = {}
) => {
  const {
    isPrimaryCaller = false,
    primaryAdminIds = ['primary_1'],
    assistantAdminIds = [],
    church = makeChurch('gov_1'),
    servant = makeMember('member_2'),
    prevPrimary = null,
  } = options

  const txRun = jest.fn(async (cypher: string) => {
    if (cypher === servantCypher.getChurchAdminState) {
      return mockQueryResult({ primaryAdminIds, assistantAdminIds })
    }
    if (cypher === servantCypher.createHistoryLog) {
      return mockQueryResult({ id: 'log_1' })
    }
    if (cypher === servantCypher.promoteChurchAssistantAdmin) {
      return mockQueryResult({
        id: church.id,
        name: church.name,
        higherChurchId: 'council_1',
        higherChurchName: 'Test Council',
        prevPrimaryId: prevPrimary?.id ?? null,
        prevPrimaryFirstName: prevPrimary?.firstName ?? null,
        prevPrimaryLastName: prevPrimary?.lastName ?? null,
      })
    }
    return mockQueryResult({
      id: church.id,
      name: church.name,
      higherChurchId: 'council_1',
      higherChurchName: 'Test Council',
    })
  })

  const executeRead = jest.fn(async (cb: (tx: any) => Promise<any>) => {
    const readTx = {
      run: jest.fn(async (cypher: string, params: { id?: string }) => {
        if (cypher === servantCypher.isPrimaryAdminOfChurch) {
          return mockQueryResult({ isPrimaryAdmin: isPrimaryCaller })
        }
        if (params?.id === church.id) {
          return mockQueryResult(church)
        }
        return mockQueryResult({ member: servant })
      }),
    }
    return cb(readTx)
  })

  const executeWrite = jest.fn(async (cb: (tx: any) => Promise<any>) =>
    cb({ run: txRun })
  )

  const session = jest.fn(() => ({
    executeRead,
    executeWrite,
    close: jest.fn().mockResolvedValue(undefined),
  }))

  return {
    context: {
      jwt: {
        userId: 'caller_1',
        roles,
        servantTrees,
      },
      executionContext: { session },
    } as unknown as Context,
    txRun,
    executeWrite,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(directoryLock as jest.Mock).mockReturnValue(false)
  ;(assertCan as jest.Mock).mockImplementation(() => undefined)
})

describe('Primary Admin standalone removal & single-primary guard', () => {
  it('RemoveServant removes Primary Admin cleanly even when newAdminId is omitted', async () => {
    const { context, txRun } = makeContext(
      ['adminCouncil'],
      [{ type: 'IS_ADMIN_FOR', level: 'Council', churchId: 'council_1', reach: ['council_1', 'gov_1'] }],
      { servant: makeMember('primary_1', 'Kofi', 'Boateng') }
    )

    const result = await RemoveServant(
      context,
      { governorshipId: 'gov_1', adminId: 'primary_1' },
      permitAdmin('Council'),
      'Governorship',
      'Admin'
    )

    expect(result).toBeDefined()
    expect(txRun).toHaveBeenCalledWith(servantCypher.disconnectChurchAdmin, {
      adminId: 'primary_1',
      churchId: 'gov_1',
      jwt: context.jwt,
    })
    expect(sendServantRemovalEmail).toHaveBeenCalledTimes(1)
  })

  it('MakeServant rejects with BAD_USER_INPUT when another Primary Admin already exists', async () => {
    const { context } = makeContext(
      ['adminCouncil'],
      [{ type: 'IS_ADMIN_FOR', level: 'Council', churchId: 'council_1', reach: ['council_1', 'gov_1'] }],
      { primaryAdminIds: ['primary_1'], servant: makeMember('member_2') }
    )

    await expect(
      MakeServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_2' },
        permitAdmin('Council'),
        'Governorship',
        'Admin'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
      message: expect.stringContaining('already has a Primary Admin'),
    })
  })
})

describe('AddAssistantAdmin', () => {
  const parentTree = [
    {
      type: 'IS_ADMIN_FOR',
      level: 'Council',
      churchId: 'council_1',
      reach: ['council_1', 'gov_1'],
    },
  ]

  it('allows a parent-level admin to add an Assistant Admin', async () => {
    const { context, txRun } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: ['asst_1'],
      servant: makeMember('member_2', 'Esi', 'Owusu'),
    })

    await AddAssistantAdmin(
      context,
      { governorshipId: 'gov_1', adminId: 'member_2' },
      permitAdmin('Council'),
      'Governorship'
    )

    expect(txRun).toHaveBeenCalledWith(servantCypher.connectChurchAssistantAdmin, {
      adminId: 'member_2',
      churchId: 'gov_1',
      jwt: context.jwt,
    })
    expect(txRun).toHaveBeenCalledWith(
      servantCypher.createHistoryLog,
      expect.objectContaining({
        historyRecord:
          'Esi Owusu became an Assistant Admin of Test Gov Governorship',
      })
    )
    expect(sendServantPromotionEmail).toHaveBeenCalledWith(
      'member_2@example.com',
      'Esi',
      'Owusu',
      'Governorship',
      'Assistant Admin',
      'Test Gov Governorship',
      expect.any(String)
    )
  })

  it('allows the church Primary Admin (verified via Neo4j) to add an Assistant Admin', async () => {
    const { context, txRun } = makeContext(['adminGovernorship'], [], {
      isPrimaryCaller: true,
      primaryAdminIds: ['caller_1'],
      assistantAdminIds: [],
      servant: makeMember('member_2'),
    })

    await AddAssistantAdmin(
      context,
      { governorshipId: 'gov_1', adminId: 'member_2' },
      permitAdmin('Council'),
      'Governorship'
    )

    expect(txRun).toHaveBeenCalledWith(
      servantCypher.connectChurchAssistantAdmin,
      expect.objectContaining({ adminId: 'member_2', churchId: 'gov_1' })
    )
  })

  it('rejects an Assistant Admin of the same church with FORBIDDEN', async () => {
    const { context, executeWrite } = makeContext(['adminGovernorship'], [], {
      isPrimaryCaller: false,
    })

    await expect(
      AddAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'member_2' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    })
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('rejects adding a member who is already an admin with BAD_USER_INPUT', async () => {
    const { context } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: ['member_2'],
      servant: makeMember('member_2'),
    })

    await expect(
      AddAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'member_2' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
      message: 'This member is already an admin for this church',
    })
  })

  it('enforces the MAX_ASSISTANT_ADMINS = 4 cap with BAD_USER_INPUT', async () => {
    const { context } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: ['a1', 'a2', 'a3', 'a4'],
      servant: makeMember('a5'),
    })

    await expect(
      AddAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'a5' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
      message: `This church already has the maximum of ${MAX_ASSISTANT_ADMINS} Assistant Admins`,
    })
  })

  it('enforces the weekly directory lock', async () => {
    ;(directoryLock as jest.Mock).mockReturnValue(true)
    const { context, executeWrite } = makeContext(['adminCouncil'], parentTree)

    const error = (await AddAssistantAdmin(
      context,
      { governorshipId: 'gov_1', adminId: 'member_2' },
      permitAdmin('Council'),
      'Governorship'
    ).catch((e) => e)) as GraphQLError

    expect(error).toBeInstanceOf(GraphQLError)
    expect(error.extensions.code).toBe('BAD_USER_INPUT')
    expect(error.message).toBe('Directory is locked till next Tuesday')
    expect(executeWrite).not.toHaveBeenCalled()
  })
})

describe('RemoveAssistantAdmin', () => {
  const parentTree = [
    {
      type: 'IS_ADMIN_FOR',
      level: 'Council',
      churchId: 'council_1',
      reach: ['council_1', 'gov_1'],
    },
  ]

  it('allows Primary Admin to remove an Assistant Admin without disturbing co-admins', async () => {
    const { context, txRun } = makeContext(['adminGovernorship'], [], {
      isPrimaryCaller: true,
      primaryAdminIds: ['caller_1'],
      assistantAdminIds: ['asst_1', 'asst_2'],
      servant: makeMember('asst_1', 'Kojo', 'Mensah'),
    })

    await RemoveAssistantAdmin(
      context,
      { governorshipId: 'gov_1', adminId: 'asst_1' },
      permitAdmin('Council'),
      'Governorship'
    )

    expect(txRun).toHaveBeenCalledWith(
      servantCypher.disconnectChurchAssistantAdmin,
      { adminId: 'asst_1', churchId: 'gov_1', jwt: context.jwt }
    )
    expect(sendServantRemovalEmail).toHaveBeenCalledTimes(1)
  })

  it('rejects Assistant Admin trying to remove another Assistant Admin with FORBIDDEN', async () => {
    const { context, executeWrite } = makeContext(['adminGovernorship'], [], {
      isPrimaryCaller: false,
      assistantAdminIds: ['asst_1', 'caller_1'],
    })

    await expect(
      RemoveAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'asst_1' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } })
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('rejects removing a member who is not an Assistant Admin with BAD_USER_INPUT', async () => {
    const { context } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: [],
      servant: makeMember('primary_1'),
    })

    await expect(
      RemoveAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'primary_1' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
      message: 'This member is not an Assistant Admin for this church',
    })
  })
})

describe('PromoteAssistantAdmin', () => {
  const parentTree = [
    {
      type: 'IS_ADMIN_FOR',
      level: 'Council',
      churchId: 'council_1',
      reach: ['council_1', 'gov_1'],
    },
  ]

  it('allows parent-level admin to promote an Assistant and records demotion of old Primary', async () => {
    const { context, txRun } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: ['asst_1'],
      servant: makeMember('asst_1', 'Abena', 'Sarpong'),
      prevPrimary: { id: 'primary_1', firstName: 'Yaw', lastName: 'Addo' },
    })

    await PromoteAssistantAdmin(
      context,
      { governorshipId: 'gov_1', adminId: 'asst_1' },
      permitAdmin('Council'),
      'Governorship'
    )

    expect(txRun).toHaveBeenCalledWith(
      servantCypher.promoteChurchAssistantAdmin,
      { adminId: 'asst_1', churchId: 'gov_1', jwt: context.jwt }
    )
    expect(txRun).toHaveBeenCalledWith(
      servantCypher.createHistoryLog,
      expect.objectContaining({
        historyRecord:
          'Abena Sarpong was promoted to Primary Admin of Test Gov Governorship (previous Primary Admin Yaw Addo is now an Assistant Admin)',
      })
    )
  })

  it('rejects a Primary Admin of the same church (non-parent) with FORBIDDEN', async () => {
    const { context, executeWrite } = makeContext(['adminGovernorship'], [])

    await expect(
      PromoteAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'asst_1' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } })
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('rejects promoting a member who is not an Assistant Admin with BAD_USER_INPUT', async () => {
    const { context } = makeContext(['adminCouncil'], parentTree, {
      primaryAdminIds: ['primary_1'],
      assistantAdminIds: [],
      servant: makeMember('random_1'),
    })

    await expect(
      PromoteAssistantAdmin(
        context,
        { governorshipId: 'gov_1', adminId: 'random_1' },
        permitAdmin('Council'),
        'Governorship'
      )
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
      message: 'This member is not an Assistant Admin for this church',
    })
  })
})
