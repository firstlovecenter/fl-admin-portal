import { GraphQLError } from 'graphql'
import servantCypher from '../directory/servant-cypher'
import type { Context } from '../utils/neo4j-types'
import { Role } from '../utils/types'
import leaderTrendsResolvers from './leader-trends-resolvers'

const { leaderTrends, searchLeadersForTrends, churchLeadershipHandovers } =
  leaderTrendsResolvers.Query

const captureError = async (run: () => Promise<unknown>) => {
  try {
    await run()
  } catch (err) {
    return err as GraphQLError
  }
  throw new Error('Expected resolver to throw')
}

const makeRecord = (obj: Record<string, unknown>) => ({
  get: (key: string) => obj[key],
})

const makeMockContext = (opts: {
  roles: Role[]
  servantTrees?: Array<{
    type: string
    level: string
    churchId: string
    churchName: string
    reach: string[]
  }>
  executeReadImpl?: (cypher: string, params: Record<string, unknown>) => unknown
}) => {
  let inFlight = false
  const executeRead = jest.fn(async (cb: (tx: any) => Promise<unknown>) => {
    if (inFlight) {
      throw new Error(
        'You cannot begin a transaction on a session with ongoing work; either run from within an existing transaction or use a different session.'
      )
    }
    inFlight = true
    try {
      const tx = {
        run: jest.fn(async (cypher: string, params: Record<string, unknown>) => {
          if (opts.executeReadImpl) {
            return opts.executeReadImpl(cypher, params)
          }
          return { records: [] }
        }),
      }
      return await cb(tx)
    } finally {
      inFlight = false
    }
  })

  const session = jest.fn(() => ({
    executeRead,
    close: jest.fn(),
  }))

  return {
    context: {
      jwt: {
        userId: 'admin-1',
        roles: opts.roles,
        servantTrees: opts.servantTrees ?? [],
      },
      executionContext: { session },
    } as unknown as Context,
    executeRead,
    session,
  }
}

describe('leaderTrends resolvers — authorization & scoping', () => {
  it.each([
    [['leaderOversight']],
    [['adminCampus']],
    [['adminCouncil']],
    [['leaderBacenta']],
    [[]],
  ] as Array<[Role[]]>)('denies %p with FORBIDDEN on all 3 queries', async (roles) => {
    const { context, session } = makeMockContext({
      roles,
      servantTrees: [
        {
          type: 'IS_ADMIN_FOR',
          level: 'Campus',
          churchId: 'campus-1',
          churchName: 'Campus 1',
          reach: ['campus-1'],
        },
      ],
    })

    const e1 = await captureError(() =>
      leaderTrends(null, { memberId: 'm-1' }, context)
    )
    const e2 = await captureError(() =>
      searchLeadersForTrends(null, {}, context)
    )
    const e3 = await captureError(() =>
      churchLeadershipHandovers(null, { churchId: 'campus-1' }, context)
    )

    expect(e1.extensions.code).toBe('FORBIDDEN')
    expect(e2.extensions.code).toBe('FORBIDDEN')
    expect(e3.extensions.code).toBe('FORBIDDEN')
    expect(session).not.toHaveBeenCalled()
  })

  it('rejects adminOversight whose only admin tree is not at Oversight/Denomination level', async () => {
    const { context, session } = makeMockContext({
      roles: ['adminOversight'],
      servantTrees: [
        {
          type: 'LEADS',
          level: 'Oversight',
          churchId: 'ov-1',
          churchName: 'Ov 1',
          reach: ['ov-1'],
        },
      ],
    })

    const err = await captureError(() =>
      leaderTrends(null, { memberId: 'm-1' }, context)
    )
    expect(err.extensions.code).toBe('FORBIDDEN')
    expect(session).not.toHaveBeenCalled()
  })

  it('rejects adminOversight querying an out-of-scope leader or church', async () => {
    const { context } = makeMockContext({
      roles: ['adminOversight'],
      servantTrees: [
        {
          type: 'IS_ADMIN_FOR',
          level: 'Oversight',
          churchId: 'ov-1',
          churchName: 'Ov 1',
          reach: ['ov-1', 'gov-1'],
        },
      ],
      executeReadImpl: () => ({ records: [] }),
    })

    const errLeader = await captureError(() =>
      leaderTrends(null, { memberId: 'foreign-leader' }, context)
    )
    expect(errLeader.extensions.code).toBe('FORBIDDEN')

    const errHandover = await captureError(() =>
      churchLeadershipHandovers(null, { churchId: 'foreign-church' }, context)
    )
    expect(errHandover.extensions.code).toBe('FORBIDDEN')
  })

  it('rejects invalid date range before querying DB records', async () => {
    const { context, session } = makeMockContext({
      roles: ['adminDenomination'],
      servantTrees: [
        {
          type: 'IS_ADMIN_FOR',
          level: 'Denomination',
          churchId: 'denom-1',
          churchName: 'FLC',
          reach: ['denom-1', 'ov-1'],
        },
      ],
    })

    const err = await captureError(() =>
      leaderTrends(
        null,
        {
          memberId: 'leader-1',
          startDate: '2025-10-01',
          endDate: '2025-09-01',
        },
        context
      )
    )
    expect(err.extensions.code).toBe('BAD_USER_INPUT')
    expect(session).not.toHaveBeenCalled()
  })
})

describe('leaderTrends resolvers — happy paths', () => {
  it('returns filtered tenures, combined rollups, and scorecards for in-scope Oversight/Denomination admin', async () => {
    const { context } = makeMockContext({
      roles: ['adminOversight'],
      servantTrees: [
        {
          type: 'IS_ADMIN_FOR',
          level: 'Oversight',
          churchId: 'ov-1',
          churchName: 'Africa Oversight',
          reach: ['ov-1', 'bac-1', 'bac-2'],
        },
      ],
      executeReadImpl: (cypher: string) => {
        if (cypher.includes('leader.id AS id') || cypher.includes('member.id AS id')) {
          return {
            records: [
              makeRecord({
                id: 'leader-1',
                firstName: 'Kwame',
                lastName: 'Mensah',
                pictureUrl: null,
                currentTitle: 'Pastor',
                gender: 'Male',
              }),
            ],
          }
        }
        if (cypher.includes('labels(church) AS churchLabels')) {
          return {
            records: [
              makeRecord({
                serviceLogId: 'log-bac-1',
                churchId: 'bac-1',
                churchName: 'Grace Bacenta',
                churchLabels: ['Bacenta'],
                priority: 7,
                isCurrent: true,
                startedOn: '2025-01-01',
                endedAt: null,
                nextLogStartedOn: null,
                campusCurrency: 'GHS',
                noIncomeTracking: false,
              }),
              makeRecord({
                serviceLogId: 'log-bac-2',
                churchId: 'bac-2',
                churchName: 'Faith Bacenta',
                churchLabels: ['Bacenta'],
                priority: 7,
                isCurrent: true,
                startedOn: '2025-01-01',
                endedAt: null,
                nextLogStartedOn: null,
                campusCurrency: 'GHS',
                noIncomeTracking: false,
              }),
            ],
          }
        }
        if (cypher.includes('HAS_SERVICE]')) {
          return {
            records: [
              makeRecord({
                serviceLogId: 'log-bac-1',
                id: 'sr-1',
                date: '2025-01-12',
                week: 2,
                year: 2025,
                attendance: 15,
                income: 120,
                dollarIncome: 10,
                isBanked: true,
              }),
              makeRecord({
                serviceLogId: 'log-bac-2',
                id: 'sr-2',
                date: '2025-01-12',
                week: 2,
                year: 2025,
                attendance: 20,
                income: 180,
                dollarIncome: 15,
                isBanked: true,
              }),
              makeRecord({
                serviceLogId: 'log-bac-1',
                id: 'sr-out-of-range',
                date: '2025-05-04',
                week: 18,
                year: 2025,
                attendance: 99,
                income: 999,
                dollarIncome: 90,
                isBanked: true,
              }),
            ],
          }
        }
        if (cypher.includes('HAS_BUSSING')) {
          return { records: [] }
        }
        return { records: [] }
      },
    })

    const report = await leaderTrends(
      null,
      {
        memberId: 'leader-1',
        startDate: '2025-01-01',
        endDate: '2025-03-31',
      },
      context
    )

    expect(report.leader.nameWithTitle).toBe('Ps. Kwame Mensah')
    expect(report.tenures).toHaveLength(2)
    expect(report.tenures[0].churchName).toBe('Faith Bacenta')
    expect(report.tenures[0].services).toHaveLength(1)
    expect(report.tenures[0].services[0].attendance).toBe(20)
    expect(report.tenures[1].churchName).toBe('Grace Bacenta')
    expect(report.tenures[1].services).toHaveLength(1)
    expect(report.tenures[1].services[0].attendance).toBe(15)
    expect(report.combinedRollups).toHaveLength(1)
    expect(report.combinedRollups[0].churchCount).toBe(2)
    expect(report.combinedRollups[0].services[0].attendance).toBe(35)
    expect(report.combinedRollups[0].services[0].income).toBe(300)
  })

  it('fetches both Bacenta and higher-church logs within a single read transaction without overlapping session work', async () => {
    const { context, executeRead } = makeMockContext({
      roles: ['adminDenomination'],
      servantTrees: [
        {
          type: 'IS_ADMIN_FOR',
          level: 'Denomination',
          churchId: 'denom-1',
          churchName: 'FLC',
          reach: ['denom-1', 'gov-1', 'bac-1'],
        },
      ],
      executeReadImpl: (cypher: string) => {
        if (cypher.includes('head(collect(title.name)) AS currentTitle')) {
          return {
            records: [
              makeRecord({
                id: 'leader-2',
                firstName: 'Ama',
                lastName: 'Boateng',
                pictureUrl: null,
                currentTitle: 'Reverend',
                gender: 'Female',
              }),
            ],
          }
        }
        if (cypher.includes('labels(church) AS churchLabels')) {
          return {
            records: [
              makeRecord({
                serviceLogId: 'log-gov-1',
                churchId: 'gov-1',
                churchName: 'Hope Governorship',
                churchLabels: ['Governorship'],
                priority: 6,
                isCurrent: true,
                startedOn: '2025-01-01',
                endedAt: null,
                nextLogStartedOn: null,
                campusCurrency: 'GHS',
                noIncomeTracking: false,
                ancestorChurchIds: [],
              }),
              makeRecord({
                serviceLogId: 'log-bac-1',
                churchId: 'bac-1',
                churchName: 'Grace Bacenta',
                churchLabels: ['Bacenta'],
                priority: 7,
                isCurrent: false,
                startedOn: '2024-01-01',
                endedAt: '2024-12-31',
                nextLogStartedOn: null,
                campusCurrency: 'GHS',
                noIncomeTracking: false,
                ancestorChurchIds: ['gov-1'],
              }),
            ],
          }
        }
        if (cypher.includes('HAS_SERVICE_AGGREGATE')) {
          return {
            records: [
              makeRecord({
                serviceLogId: 'log-gov-1',
                id: 'gov-1-2025-2',
                week: 2,
                year: 2025,
                attendance: 120,
                income: 1200,
                dollarIncome: 100,
                currency: 'GHS',
                numberOfServices: 4,
                recomputedAt: '2025-01-12T10:00:00Z',
              }),
            ],
          }
        }
        if (cypher.includes('HAS_BUSSING_AGGREGATE')) {
          return { records: [] }
        }
        return { records: [] }
      },
    })

    const report = await leaderTrends(null, { memberId: 'leader-2' }, context)

    expect(report.tenures).toHaveLength(2)
    expect(report.tenures[0].churchName).toBe('Hope Governorship')
    expect(report.tenures[0].services[0].attendance).toBe(120)
    // 1: profile, 2: tenures, 3: sequential batch for services/bussing
    expect(executeRead).toHaveBeenCalledTimes(3)
  })

  it('disconnectChurchLeader Cypher stamps endedAt on old CURRENT_HISTORY log', () => {
    expect(servantCypher.disconnectChurchLeader).toContain(
      'SET oldLog.endedAt = coalesce(oldLog.endedAt, datetime())'
    )
  })
})
