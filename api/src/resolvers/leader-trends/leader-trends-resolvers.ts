/* eslint-disable no-relative-import-paths/no-relative-import-paths */
import { GraphQLError } from 'graphql'
import neo4j from 'neo4j-driver'
import { permitAdmin } from '../permissions'
import { assertCan } from '../utils/assert-can'
import { Context } from '../utils/neo4j-types'
import { isAuth, throwToSentry } from '../utils/utils'
import { LEADER_TRENDS_CYPHER } from './leader-trends-cypher'
import {
  LeaderBussingTrendPoint,
  LeaderTenureTrend,
  LeaderTrendPoint,
  LeaderTrendsDirectoryItem,
  LeaderTrendsReport,
  LeadershipHandover,
  RawAggregateBussingRow,
  RawAggregateServiceRow,
  RawBacentaBussingRow,
  RawBacentaServiceRow,
  RawTenureRow,
} from './leader-trends-types'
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
  normalizeYmd,
  resolveChurchLevelFromLabels,
  stripInternalPointFields,
  toNumber,
  validateDateRange,
} from './leader-trends-utils'

const forbidden = (message: string): GraphQLError =>
  new GraphQLError(message, {
    extensions: { code: 'FORBIDDEN', severity: 'USER_ERROR' },
  })

const requireOversightAdminReach = (context: Context): string[] => {
  isAuth(permitAdmin('Oversight'), context.jwt?.roles)
  const reach = getOversightAdminReach(context.jwt?.servantTrees)
  if (reach.length === 0) {
    throw forbidden(
      'Leader trends are only available to Denomination and Oversight Admins.'
    )
  }
  return reach
}

type LeaderTrendsArgs = {
  memberId: string
  startDate?: string | null
  endDate?: string | null
}

type SearchLeadersArgs = {
  searchKey?: string | null
  level?: string | null
  includePast?: boolean | null
  limit?: number | null
  offset?: number | null
}

type HandoversArgs = {
  churchId: string
}

const VALID_SEARCH_LEVELS = new Set([
  'ALL',
  'Oversight',
  'Campus',
  'Stream',
  'Council',
  'Governorship',
  'Bacenta',
  'Denomination',
])

const leaderTrends = async (
  _source: unknown,
  args: LeaderTrendsArgs,
  context: Context
): Promise<LeaderTrendsReport> => {
  const adminReach = requireOversightAdminReach(context)
  const { startDate, endDate } = validateDateRange(args.startDate, args.endDate)

  const session = context.executionContext.session()
  try {
    const profileRes = await session.executeRead((tx) =>
      tx.run(LEADER_TRENDS_CYPHER.getLeaderProfile, {
        memberId: args.memberId,
        adminReach,
      })
    )

    if (profileRes.records.length === 0) {
      throw forbidden(
        'Leader not found or outside your Oversight/Denomination admin scope.'
      )
    }

    const pRec = profileRes.records[0]
    const firstName = String(pRec.get('firstName') ?? '')
    const lastName = String(pRec.get('lastName') ?? '')
    const currentTitle = (pRec.get('currentTitle') as string | null) ?? null
    const gender = (pRec.get('gender') as string | null) ?? null

    const leader = {
      id: String(pRec.get('id')),
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`.trim(),
      nameWithTitle: formatNameWithTitle(firstName, lastName, currentTitle, gender),
      pictureUrl: (pRec.get('pictureUrl') as string | null) ?? null,
      currentTitle,
    }

    const tenuresRes = await session.executeRead((tx) =>
      tx.run(LEADER_TRENDS_CYPHER.getLeaderTenures, {
        memberId: args.memberId,
        adminReach,
      })
    )

    const rawTenures: RawTenureRow[] = tenuresRes.records.map((r) => ({
      serviceLogId: String(r.get('serviceLogId')),
      churchId: String(r.get('churchId')),
      churchName: String(r.get('churchName') ?? ''),
      churchLabels: (r.get('churchLabels') as string[]) ?? [],
      priority: r.get('priority'),
      isCurrent: Boolean(r.get('isCurrent')),
      startedOn: r.get('startedOn'),
      endedAt: r.get('endedAt'),
      nextLogStartedOn: r.get('nextLogStartedOn'),
      campusCurrency: (r.get('campusCurrency') as string | null) ?? null,
      noIncomeTracking: Boolean(r.get('noIncomeTracking')),
      ancestorChurchIds: ((r.get('ancestorChurchIds') as string[] | null) ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      ),
    }))

    const ancestorsByChurchId = new Map<string, string[]>()
    for (const raw of rawTenures) {
      if (raw.ancestorChurchIds.length > 0) {
        const existing = ancestorsByChurchId.get(raw.churchId) ?? []
        ancestorsByChurchId.set(
          raw.churchId,
          Array.from(new Set([...existing, ...raw.ancestorChurchIds]))
        )
      }
    }

    const bacentaLogIds: string[] = []
    const higherLogIds: string[] = []

    const tenureMeta = rawTenures.map((raw) => {
      const levelInfo = resolveChurchLevelFromLabels(raw.churchLabels)
      if (levelInfo.churchLevel === 'Bacenta') {
        bacentaLogIds.push(raw.serviceLogId)
      } else {
        higherLogIds.push(raw.serviceLogId)
      }
      return { raw, ...levelInfo }
    })

    const bacentaServicesByLog = new Map<string, RawBacentaServiceRow[]>()
    const bacentaBussingByLog = new Map<string, RawBacentaBussingRow[]>()
    const higherServicesByLog = new Map<string, RawAggregateServiceRow[]>()
    const higherBussingByLog = new Map<string, RawAggregateBussingRow[]>()

    const { bacSvcRes, bacBusRes, highSvcRes, highBusRes } =
      await session.executeRead(async (tx) => {
        const bacSvc = bacentaLogIds.length
          ? await tx.run(LEADER_TRENDS_CYPHER.getBacentaLogServices, {
              logIds: bacentaLogIds,
            })
          : null
        const bacBus = bacentaLogIds.length
          ? await tx.run(LEADER_TRENDS_CYPHER.getBacentaLogBussing, {
              logIds: bacentaLogIds,
            })
          : null
        const highSvc = higherLogIds.length
          ? await tx.run(LEADER_TRENDS_CYPHER.getHigherChurchLogServices, {
              logIds: higherLogIds,
            })
          : null
        const highBus = higherLogIds.length
          ? await tx.run(LEADER_TRENDS_CYPHER.getHigherChurchLogBussing, {
              logIds: higherLogIds,
            })
          : null
        return {
          bacSvcRes: bacSvc,
          bacBusRes: bacBus,
          highSvcRes: highSvc,
          highBusRes: highBus,
        }
      })

    bacSvcRes?.records.forEach((r) => {
      const logId = String(r.get('serviceLogId'))
      const list = bacentaServicesByLog.get(logId) ?? []
      list.push({
        serviceLogId: logId,
        id: r.get('id') ?? null,
        date: r.get('date'),
        week: r.get('week'),
        year: r.get('year'),
        attendance: r.get('attendance'),
        income: r.get('income'),
        dollarIncome: r.get('dollarIncome'),
        isBanked: Boolean(r.get('isBanked')),
      })
      bacentaServicesByLog.set(logId, list)
    })

    bacBusRes?.records.forEach((r) => {
      const logId = String(r.get('serviceLogId'))
      const list = bacentaBussingByLog.get(logId) ?? []
      list.push({
        serviceLogId: logId,
        id: r.get('id') ?? null,
        date: r.get('date'),
        week: r.get('week'),
        year: r.get('year'),
        attendance: r.get('attendance'),
        numberOfSprinters: r.get('numberOfSprinters'),
        numberOfUrvans: r.get('numberOfUrvans'),
        numberOfCars: r.get('numberOfCars'),
      })
      bacentaBussingByLog.set(logId, list)
    })

    highSvcRes?.records.forEach((r) => {
      const logId = String(r.get('serviceLogId'))
      const list = higherServicesByLog.get(logId) ?? []
      list.push({
        serviceLogId: logId,
        id: r.get('id') ?? null,
        week: r.get('week'),
        year: r.get('year'),
        attendance: r.get('attendance'),
        income: r.get('income'),
        dollarIncome: r.get('dollarIncome'),
        currency: r.get('currency') ?? null,
        numberOfServices: r.get('numberOfServices'),
        recomputedAt: r.get('recomputedAt'),
      })
      higherServicesByLog.set(logId, list)
    })

    highBusRes?.records.forEach((r) => {
      const logId = String(r.get('serviceLogId'))
      const list = higherBussingByLog.get(logId) ?? []
      list.push({
        serviceLogId: logId,
        id: r.get('id') ?? null,
        week: r.get('week'),
        year: r.get('year'),
        attendance: r.get('attendance'),
        numberOfSprinters: r.get('numberOfSprinters'),
        numberOfUrvans: r.get('numberOfUrvans'),
        numberOfCars: r.get('numberOfCars'),
        recomputedAt: r.get('recomputedAt'),
      })
      higherBussingByLog.set(logId, list)
    })

    const tenures: LeaderTenureTrend[] = tenureMeta.map((item) => {
      const { raw, churchLevel, priority, isClosed } = item
      const isBacenta = churchLevel === 'Bacenta'
      const startedOn = normalizeYmd(raw.startedOn)
      const explicitEnd = normalizeYmd(raw.endedAt)
      const inferredEnd = normalizeYmd(raw.nextLogStartedOn)
      const endedOn = raw.isCurrent ? null : explicitEnd ?? inferredEnd

      let rawServices: LeaderTrendPoint[]
      let rawBussing: LeaderBussingTrendPoint[]

      if (isBacenta) {
        rawServices = aggregateBacentaServiceRows(
          bacentaServicesByLog.get(raw.serviceLogId) ?? [],
          raw.noIncomeTracking,
          raw.campusCurrency
        )
        rawBussing = aggregateBacentaBussingRows(
          bacentaBussingByLog.get(raw.serviceLogId) ?? []
        )
      } else {
        rawServices = dedupeAggregateServicePoints(
          higherServicesByLog.get(raw.serviceLogId) ?? [],
          raw.churchId,
          raw.noIncomeTracking,
          raw.campusCurrency
        )
        rawBussing = dedupeAggregateBussingPoints(
          higherBussingByLog.get(raw.serviceLogId) ?? [],
          raw.churchId
        )
      }

      const filteredServices = filterPointsByDateBounds(rawServices, {
        tenureStart: startedOn,
        tenureEnd: endedOn,
        isCurrent: raw.isCurrent,
        reportStart: startDate,
        reportEnd: endDate,
      })
      const filteredBussing = filterPointsByDateBounds(rawBussing, {
        tenureStart: startedOn,
        tenureEnd: endedOn,
        isCurrent: raw.isCurrent,
        reportStart: startDate,
        reportEnd: endDate,
      })

      const resolvedCurrency =
        raw.campusCurrency ??
        [...filteredServices]
          .reverse()
          .find((s) => s.currency)?.currency ??
        null

      const scorecard = computeTenureScorecard({
        services: filteredServices,
        bussing: filteredBussing,
        tenureStart: startedOn,
        tenureEnd: endedOn,
        reportStart: startDate,
        reportEnd: endDate,
        noIncomeTracking: raw.noIncomeTracking,
        isBacenta,
      })

      return {
        serviceLogId: raw.serviceLogId,
        churchId: raw.churchId,
        churchName: raw.churchName,
        churchLevel,
        priority: toNumber(raw.priority, priority),
        isCurrent: raw.isCurrent,
        isClosed,
        startedOn,
        endedOn,
        currency: raw.noIncomeTracking ? null : resolvedCurrency,
        noIncomeTracking: raw.noIncomeTracking,
        services: stripInternalPointFields(filteredServices),
        bussing: filteredBussing,
        scorecard,
      }
    })

    // Sort active tenures first, then highest church level (lowest priority int),
    // then newest start date descending.
    tenures.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
      if (a.priority !== b.priority) return a.priority - b.priority
      const aStart = a.startedOn ?? ''
      const bStart = b.startedOn ?? ''
      const dateCmp = bStart.localeCompare(aStart)
      if (dateCmp !== 0) return dateCmp
      return a.churchName.localeCompare(b.churchName)
    })

    const combinedRollups = computeCombinedRollups(
      tenures,
      startDate,
      endDate,
      ancestorsByChurchId
    )

    return {
      leader,
      startDate,
      endDate,
      tenures,
      combinedRollups,
    }
  } catch (error) {
    return throwToSentry('Error fetching leader trends', error)
  } finally {
    await session.close()
  }
}

const searchLeadersForTrends = async (
  _source: unknown,
  args: SearchLeadersArgs,
  context: Context
): Promise<LeaderTrendsDirectoryItem[]> => {
  const adminReach = requireOversightAdminReach(context)
  const searchKey = (args.searchKey ?? '').trim().toLowerCase()
  const rawLevel = args.level ?? 'ALL'
  const level = VALID_SEARCH_LEVELS.has(rawLevel) ? rawLevel : 'ALL'
  const includePast = Boolean(args.includePast)
  const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 30)))
  const offset = Math.max(0, Math.floor(args.offset ?? 0))

  const session = context.executionContext.session()
  try {
    const cypher = includePast
      ? LEADER_TRENDS_CYPHER.searchAllLeadersForTrends
      : LEADER_TRENDS_CYPHER.searchCurrentLeadersForTrends

    const result = await session.executeRead((tx) =>
      tx.run(cypher, {
        adminReach,
        searchKey,
        level,
        offset: neo4j.int(offset),
        limit: neo4j.int(limit),
      })
    )

    return result.records.map((rec) => {
      const firstName = String(rec.get('firstName') ?? '')
      const lastName = String(rec.get('lastName') ?? '')
      const currentTitle = (rec.get('currentTitle') as string | null) ?? null
      const gender = (rec.get('gender') as string | null) ?? null
      const rawChurches = (rec.get('activeChurches') as Array<{
        id: string
        name: string
        labels: string[]
        isCurrent: boolean
      }>) ?? []

      const mappedChurches = rawChurches
        .filter((c) => c && c.id)
        .map((c) => {
          const info = resolveChurchLevelFromLabels(c.labels)
          return {
            id: c.id,
            name: c.name,
            level: info.churchLevel,
            isCurrent: Boolean(c.isCurrent),
            priority: info.priority,
          }
        })
        .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))

      const highestLevel = mappedChurches[0]?.level ?? null

      return {
        id: String(rec.get('id')),
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim(),
        nameWithTitle: formatNameWithTitle(firstName, lastName, currentTitle, gender),
        pictureUrl: (rec.get('pictureUrl') as string | null) ?? null,
        currentTitle,
        activeChurches: mappedChurches.map(({ priority: _p, ...c }) => c),
        tenureCount: toNumber(rec.get('tenureCount'), 0),
        highestLevel,
      }
    })
  } catch (error) {
    return throwToSentry('Error searching leaders for trends', error)
  } finally {
    await session.close()
  }
}

const churchLeadershipHandovers = async (
  _source: unknown,
  args: HandoversArgs,
  context: Context
): Promise<LeadershipHandover[]> => {
  requireOversightAdminReach(context)
  assertCan(context, permitAdmin('Oversight'), args.churchId)

  const session = context.executionContext.session()
  try {
    const res = await session.executeRead((tx) =>
      tx.run(LEADER_TRENDS_CYPHER.getChurchLeadershipHandovers, {
        churchId: args.churchId,
      })
    )

    return res.records
      .map((rec) => {
        const startedOn = normalizeYmd(rec.get('startedOn'))
        if (!startedOn) return null
        const firstName = String(rec.get('firstName') ?? '')
        const lastName = String(rec.get('lastName') ?? '')
        const title = (rec.get('leaderTitle') as string | null) ?? null
        const gender = (rec.get('gender') as string | null) ?? null
        return {
          serviceLogId: String(rec.get('serviceLogId')),
          leaderId: String(rec.get('leaderId')),
          leaderName: formatNameWithTitle(firstName, lastName, title, gender),
          leaderPictureUrl: (rec.get('leaderPictureUrl') as string | null) ?? null,
          startedOn,
          week: toNumber(rec.get('week'), 0),
          year: toNumber(rec.get('year'), 0),
        }
      })
      .filter((item): item is LeadershipHandover => item !== null)
  } catch (error) {
    return throwToSentry('Error fetching church leadership handovers', error)
  } finally {
    await session.close()
  }
}

const leaderTrendsResolvers = {
  Query: {
    leaderTrends,
    searchLeadersForTrends,
    churchLeadershipHandovers,
  },
}

export default leaderTrendsResolvers
