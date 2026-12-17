import { ServantTree } from '../utils/allowed-church-ids'
import {
  aggregateBacentaBussingRows,
  aggregateBacentaServiceRows,
  computeCombinedRollups,
  computeTenureScorecard,
  dedupeAggregateBussingPoints,
  dedupeAggregateServicePoints,
  filterPointsByDateBounds,
  formatNameWithTitle,
  getOversightAdminReach,
  isoWeekSundayYmd,
  normalizeYmd,
  resolveChurchLevelFromLabels,
  validateDateRange,
} from './leader-trends-utils'
import { LeaderTenureTrend } from './leader-trends-types'

describe('getOversightAdminReach', () => {
  it('includes only IS_ADMIN_FOR edges at Oversight and Denomination levels', () => {
    const trees: ServantTree[] = [
      {
        type: 'LEADS',
        level: 'Oversight',
        churchId: 'ov-lead',
        churchName: 'Other Oversight',
        reach: ['ov-lead', 'c-other'],
      },
      {
        type: 'IS_ADMIN_FOR',
        level: 'Campus',
        churchId: 'campus-admin',
        churchName: 'Campus Admin Only',
        reach: ['campus-admin', 'stream-only'],
      },
      {
        type: 'IS_ADMIN_FOR',
        level: 'Oversight',
        churchId: 'ov-1',
        churchName: 'Oversight One',
        reach: ['ov-1', 'campus-1', 'bacenta-1'],
      },
      {
        type: 'IS_ADMIN_FOR',
        level: 'Denomination',
        churchId: 'denom-1',
        churchName: 'FLC',
        reach: ['denom-1', 'ov-2', 'bacenta-1'],
      },
    ]

    expect(getOversightAdminReach(trees)).toEqual([
      'ov-1',
      'campus-1',
      'bacenta-1',
      'denom-1',
      'ov-2',
    ])
  })

  it('returns empty array when no matching admin trees exist', () => {
    expect(getOversightAdminReach(undefined)).toEqual([])
    expect(getOversightAdminReach([])).toEqual([])
  })
})

describe('validateDateRange', () => {
  it('accepts empty or valid YYYY-MM-DD bounds', () => {
    expect(validateDateRange(undefined, undefined)).toEqual({
      startDate: null,
      endDate: null,
    })
    expect(validateDateRange('2025-01-01', '2025-06-30')).toEqual({
      startDate: '2025-01-01',
      endDate: '2025-06-30',
    })
  })

  it('rejects malformed or impossible calendar dates', () => {
    expect(() => validateDateRange('2025-02-30', null)).toThrow(
      'Invalid startDate format. Expected YYYY-MM-DD.'
    )
    expect(() => validateDateRange(null, 'not-a-date')).toThrow(
      'Invalid endDate format. Expected YYYY-MM-DD.'
    )
  })

  it('rejects startDate after endDate', () => {
    expect(() => validateDateRange('2025-08-01', '2025-07-01')).toThrow(
      'startDate cannot be after endDate.'
    )
  })
})

describe('date & label helpers', () => {
  it('normalizes string, Date, and Neo4j Date objects', () => {
    expect(normalizeYmd('2025-03-15T12:00:00Z')).toBe('2025-03-15')
    expect(normalizeYmd(new Date('2025-04-02T00:00:00Z'))).toBe('2025-04-02')
    expect(normalizeYmd({ year: 2025, month: 5, day: 7 })).toBe('2025-05-07')
    expect(normalizeYmd(null)).toBeNull()
  })

  it('computes Sunday YMD for an ISO week', () => {
    expect(isoWeekSundayYmd(1, 2025)).toBe('2025-01-05')
    expect(isoWeekSundayYmd(0, 2025)).toBeNull()
  })

  it('resolves active and Closed church labels accurately', () => {
    expect(resolveChurchLevelFromLabels(['Governorship'])).toEqual({
      churchLevel: 'Governorship',
      priority: 6,
      isClosed: false,
    })
    expect(resolveChurchLevelFromLabels(['ClosedBacenta'])).toEqual({
      churchLevel: 'Bacenta',
      priority: 7,
      isClosed: true,
    })
  })

  it('formats ecclesiastical titles matching Member.nameWithTitle', () => {
    expect(formatNameWithTitle('Kwame', 'Mensah', 'Bishop', 'Male')).toBe(
      'Bishop Kwame Mensah'
    )
    expect(formatNameWithTitle('Ama', 'Boateng', 'Reverend', 'Female')).toBe(
      'LR Ama Boateng'
    )
    expect(formatNameWithTitle('Kofi', 'Asante', null, null)).toBe('Kofi Asante')
  })
})

describe('ADR-014 dedup & Bacenta aggregation', () => {
  it('dedupes higher-church AggregateServiceRecord by (year, week) preferring latest recomputedAt & matching church prefix', () => {
    const points = dedupeAggregateServicePoints(
      [
        {
          serviceLogId: 'log-1',
          id: 'other-2025-10',
          week: 10,
          year: 2025,
          attendance: 50,
          income: 500,
          dollarIncome: 50,
          currency: 'GHS',
          numberOfServices: 3,
          recomputedAt: '2025-03-09T10:00:00Z',
        },
        {
          serviceLogId: 'log-1',
          id: 'gov-1-2025-10',
          week: 10,
          year: 2025,
          attendance: 65,
          income: Number.POSITIVE_INFINITY,
          dollarIncome: 65,
          currency: null,
          numberOfServices: 4,
          recomputedAt: '2025-03-10T10:00:00Z',
        },
        {
          serviceLogId: 'log-1',
          id: 'gov-1-2025-09',
          week: 9,
          year: 2025,
          attendance: 40,
          income: 400,
          dollarIncome: 40,
          currency: null,
          numberOfServices: 2,
          recomputedAt: '2025-03-02T10:00:00Z',
        },
      ],
      'gov-1',
      false,
      'GHS'
    )

    expect(points).toHaveLength(2)
    expect(points[0].week).toBe(9)
    expect(points[1].week).toBe(10)
    expect(points[1].attendance).toBe(65)
    expect(points[1].income).toBe(0)
    expect(points[1].currency).toBe('GHS')
  })

  it('aggregates multiple Bacenta ServiceRecords in the same ISO week and strips income when noIncomeTracking is true', () => {
    const points = aggregateBacentaServiceRows(
      [
        {
          serviceLogId: 'log-b1',
          id: 'sr-1',
          date: '2025-03-05',
          week: 10,
          year: 2025,
          attendance: 12,
          income: 100,
          dollarIncome: 10,
          isBanked: true,
        },
        {
          serviceLogId: 'log-b1',
          id: 'sr-2',
          date: '2025-03-08',
          week: 10,
          year: 2025,
          attendance: 18,
          income: 200,
          dollarIncome: 20,
          isBanked: false,
        },
      ],
      true,
      'GHS'
    )

    expect(points).toHaveLength(1)
    expect(points[0].attendance).toBe(30)
    expect(points[0].income).toBeNull()
    expect(points[0]._isBanked).toBe(false)
  })

  it('dedupes AggregateBussingRecord and aggregates Bacenta BussingRecords', () => {
    const higher = dedupeAggregateBussingPoints(
      [
        {
          serviceLogId: 'l1',
          id: 'c1-2025-5',
          week: 5,
          year: 2025,
          attendance: 80,
          numberOfSprinters: 2,
          numberOfUrvans: 1,
          numberOfCars: 3,
          recomputedAt: '2025-02-02T12:00:00Z',
        },
      ],
      'c1'
    )
    expect(higher[0].attendance).toBe(80)

    const bacenta = aggregateBacentaBussingRows([
      {
        serviceLogId: 'l2',
        id: 'br-1',
        date: '2025-02-02',
        week: 5,
        year: 2025,
        attendance: 24,
        numberOfSprinters: 1,
        numberOfUrvans: 0,
        numberOfCars: 1,
      },
    ])
    expect(bacenta[0].attendance).toBe(24)
  })
})

describe('filterPointsByDateBounds & scorecard & rollups', () => {
  it('clips handover-week bleed on closed tenures and enforces inclusive report date bounds', () => {
    const pts = [
      { id: '1', week: 1, year: 2025, date: '2025-01-05', attendance: 20 },
      { id: '2', week: 5, year: 2025, date: '2025-02-02', attendance: 25 },
      { id: '3', week: 10, year: 2025, date: '2025-03-09', attendance: 30 },
    ]

    const filtered = filterPointsByDateBounds(pts, {
      tenureStart: '2025-01-01',
      tenureEnd: '2025-02-10',
      isCurrent: false,
      reportStart: '2025-01-10',
      reportEnd: '2025-03-15',
    })

    expect(filtered.map((p) => p.id)).toEqual(['2'])
  })

  it('computes tenure scorecard growth, submission rate, and banking compliance', () => {
    const scorecard = computeTenureScorecard({
      services: [
        { id: '1', week: 1, year: 2025, date: '2025-01-05', attendance: 10, income: 100, dollarIncome: 10, currency: 'GHS', numberOfServices: 1, _isBanked: true },
        { id: '2', week: 2, year: 2025, date: '2025-01-12', attendance: 10, income: 100, dollarIncome: 10, currency: 'GHS', numberOfServices: 1, _isBanked: false },
        { id: '3', week: 3, year: 2025, date: '2025-01-19', attendance: 20, income: 200, dollarIncome: 20, currency: 'GHS', numberOfServices: 1, _isBanked: true },
        { id: '4', week: 4, year: 2025, date: '2025-01-26', attendance: 20, income: 200, dollarIncome: 20, currency: 'GHS', numberOfServices: 1, _isBanked: true },
      ],
      bussing: [
        { id: 'b1', week: 1, year: 2025, date: '2025-01-05', attendance: 8, numberOfSprinters: 0, numberOfUrvans: 0, numberOfCars: 1 },
        { id: 'b4', week: 4, year: 2025, date: '2025-01-26', attendance: 16, numberOfSprinters: 1, numberOfUrvans: 0, numberOfCars: 0 },
      ],
      tenureStart: '2025-01-01',
      tenureEnd: '2025-01-26',
      reportStart: null,
      reportEnd: null,
      noIncomeTracking: false,
      isBacenta: true,
      nowYmd: '2025-01-26',
    })

    expect(scorecard.weeksActive).toBe(4)
    expect(scorecard.elapsedWeeks).toBe(4)
    expect(scorecard.serviceSubmissionRatePct).toBe(100)
    expect(scorecard.bankingCompliancePct).toBe(75)
    expect(scorecard.startAvgAttendance).toBe(10)
    expect(scorecard.currentAvgAttendance).toBe(20)
    expect(scorecard.attendanceGrowthPct).toBe(100)
    expect(scorecard.bussingGrowthPct).toBe(100)
  })

  it('builds ACTIVE_ALL, CAREER_ALL, and LEVEL_GROUP rollups across multi-level & multi-currency churches with ancestor deduplication', () => {
    const emptyScorecard = {
      weeksActive: 1,
      elapsedWeeks: 1,
      startAvgAttendance: 10,
      currentAvgAttendance: 10,
      attendanceGrowthPct: null,
      startAvgBussing: null,
      currentAvgBussing: null,
      bussingGrowthPct: null,
      startAvgIncome: null,
      currentAvgIncome: null,
      incomeGrowthPct: null,
      serviceSubmissionRatePct: 100,
      bankingCompliancePct: null,
    }
    const basePoint = {
      id: 'p1',
      week: 10,
      year: 2025,
      date: '2025-03-09',
      attendance: 20,
      income: 100,
      dollarIncome: 10,
      currency: 'GHS',
      numberOfServices: 1,
    }

    const tenures: LeaderTenureTrend[] = [
      {
        serviceLogId: 'l1',
        churchId: 'b1',
        churchName: 'Bacenta A',
        churchLevel: 'Bacenta',
        priority: 7,
        isCurrent: true,
        isClosed: false,
        startedOn: '2025-01-01',
        endedOn: null,
        currency: 'GHS',
        noIncomeTracking: false,
        services: [basePoint],
        bussing: [],
        scorecard: emptyScorecard,
      },
      {
        serviceLogId: 'l2',
        churchId: 'b2',
        churchName: 'Bacenta B (child of Gov)',
        churchLevel: 'Bacenta',
        priority: 7,
        isCurrent: true,
        isClosed: false,
        startedOn: '2025-01-15',
        endedOn: null,
        currency: 'GHS',
        noIncomeTracking: false,
        services: [{ ...basePoint, attendance: 35, income: 150, dollarIncome: 15 }],
        bussing: [],
        scorecard: emptyScorecard,
      },
      {
        serviceLogId: 'l3',
        churchId: 'g1',
        churchName: 'Governorship X',
        churchLevel: 'Governorship',
        priority: 6,
        isCurrent: true,
        isClosed: false,
        startedOn: '2025-01-01',
        endedOn: null,
        currency: 'USD',
        noIncomeTracking: false,
        services: [
          { ...basePoint, attendance: 200, income: 500, dollarIncome: 500, currency: 'USD' },
        ],
        bussing: [],
        scorecard: emptyScorecard,
      },
      {
        serviceLogId: 'l4',
        churchId: 'b-old',
        churchName: 'Past Bacenta',
        churchLevel: 'Bacenta',
        priority: 7,
        isCurrent: false,
        isClosed: false,
        startedOn: '2024-01-01',
        endedOn: '2024-12-31',
        currency: 'GHS',
        noIncomeTracking: false,
        services: [
          {
            ...basePoint,
            week: 5,
            year: 2024,
            date: '2024-02-04',
            attendance: 99,
            income: 300,
            dollarIncome: 30,
          },
        ],
        bussing: [],
        scorecard: emptyScorecard,
      },
    ]

    const ancestorsByChurchId = new Map<string, string[]>([
      ['b2', ['g1']], // b2 sits under Governorship X (g1)
    ])

    const rollups = computeCombinedRollups(
      tenures,
      null,
      null,
      ancestorsByChurchId
    )
    expect(rollups).toHaveLength(3)

    // 1. ACTIVE_ALL: combines b1 (Bacenta) + g1 (Governorship), skips child b2, consolidates GHS+USD -> USD
    const activeAll = rollups.find((r) => r.scopeType === 'ACTIVE_ALL')!
    expect(activeAll).toBeDefined()
    expect(activeAll.churchCount).toBe(3)
    expect(activeAll.deduplicatedChildChurches).toEqual(['Bacenta B (child of Gov)'])
    expect(activeAll.isMultiCurrency).toBe(true)
    expect(activeAll.currency).toBe('USD')
    expect(activeAll.services).toHaveLength(1)
    expect(activeAll.services[0].attendance).toBe(220) // 20 + 200 (b2 deduped)
    expect(activeAll.services[0].income).toBe(510) // $10 + $500

    // 2. CAREER_ALL: covers 2024 past bacenta (99) + 2025 week 10 (220, b2 deduped in week 10)
    const careerAll = rollups.find((r) => r.scopeType === 'CAREER_ALL')!
    expect(careerAll).toBeDefined()
    expect(careerAll.churchCount).toBe(4)
    expect(careerAll.services).toHaveLength(2)
    expect(careerAll.services[0].attendance).toBe(99)
    expect(careerAll.services[1].attendance).toBe(220)

    // 3. LEVEL_GROUP for Bacenta (both b1 + b2 summed since g1 is not in Bacenta group)
    const bacentaGroup = rollups.find((r) => r.scopeType === 'LEVEL_GROUP')!
    expect(bacentaGroup).toBeDefined()
    expect(bacentaGroup.churchLevel).toBe('Bacenta')
    expect(bacentaGroup.isMultiCurrency).toBe(false)
    expect(bacentaGroup.currency).toBe('GHS')
    expect(bacentaGroup.services[0].attendance).toBe(55)
    expect(bacentaGroup.services[0].income).toBe(250)
  })

  it('builds CAREER_ALL even when leader only has 1 active church and 1 past church', () => {
    const emptyScorecard = {
      weeksActive: 1,
      elapsedWeeks: 1,
      startAvgAttendance: 10,
      currentAvgAttendance: 10,
      attendanceGrowthPct: null,
      startAvgBussing: null,
      currentAvgBussing: null,
      bussingGrowthPct: null,
      startAvgIncome: null,
      currentAvgIncome: null,
      incomeGrowthPct: null,
      serviceSubmissionRatePct: 100,
      bankingCompliancePct: null,
    }
    const tenures: LeaderTenureTrend[] = [
      {
        serviceLogId: 'l-now',
        churchId: 'g1',
        churchName: 'Gov 1',
        churchLevel: 'Governorship',
        priority: 6,
        isCurrent: true,
        isClosed: false,
        startedOn: '2025-01-01',
        endedOn: null,
        currency: 'GHS',
        noIncomeTracking: false,
        services: [
          {
            id: 's2',
            week: 2,
            year: 2025,
            date: '2025-01-12',
            attendance: 150,
            income: 600,
            dollarIncome: 60,
            currency: 'GHS',
            numberOfServices: 3,
          },
        ],
        bussing: [],
        scorecard: emptyScorecard,
      },
      {
        serviceLogId: 'l-past',
        churchId: 'b1',
        churchName: 'Bacenta 1',
        churchLevel: 'Bacenta',
        priority: 7,
        isCurrent: false,
        isClosed: false,
        startedOn: '2024-01-01',
        endedOn: '2024-12-31',
        currency: 'GHS',
        noIncomeTracking: false,
        services: [
          {
            id: 's1',
            week: 20,
            year: 2024,
            date: '2024-05-19',
            attendance: 30,
            income: 120,
            dollarIncome: 12,
            currency: 'GHS',
            numberOfServices: 1,
          },
        ],
        bussing: [],
        scorecard: emptyScorecard,
      },
    ]

    const rollups = computeCombinedRollups(tenures, null, null, new Map())
    expect(rollups).toHaveLength(1)
    expect(rollups[0].scopeType).toBe('CAREER_ALL')
    expect(rollups[0].isMultiCurrency).toBe(false)
    expect(rollups[0].currency).toBe('GHS')
    expect(rollups[0].services.map((s) => s.attendance)).toEqual([30, 150])
  })
})
