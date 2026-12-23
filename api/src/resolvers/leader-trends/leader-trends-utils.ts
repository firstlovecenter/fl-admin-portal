/* eslint-disable no-relative-import-paths/no-relative-import-paths */
import { ServantTree } from '../utils/allowed-church-ids'
import { badRequest } from '../utils/utils'
import {
  CombinedRollupScopeType,
  LeaderBussingTrendPoint,
  LeaderCombinedRollup,
  LeaderTenureScorecard,
  LeaderTenureTrend,
  LeaderTrendPoint,
  RawAggregateBussingRow,
  RawAggregateServiceRow,
  RawBacentaBussingRow,
  RawBacentaServiceRow,
} from './leader-trends-types'

const ADMIN_ALLOWED_LEVELS = new Set(['Oversight', 'Denomination'])

const CHURCH_LEVEL_ORDER: ReadonlyArray<{
  label: string
  closedLabel: string
  priority: number
}> = [
  { label: 'Denomination', closedLabel: 'ClosedDenomination', priority: 1 },
  { label: 'Oversight', closedLabel: 'ClosedOversight', priority: 2 },
  { label: 'Campus', closedLabel: 'ClosedCampus', priority: 3 },
  { label: 'Stream', closedLabel: 'ClosedStream', priority: 4 },
  { label: 'Council', closedLabel: 'ClosedCouncil', priority: 5 },
  { label: 'Governorship', closedLabel: 'ClosedGovernorship', priority: 6 },
  { label: 'Bacenta', closedLabel: 'ClosedBacenta', priority: 7 },
]

const ISO_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/

/**
 * Collects all church IDs covered specifically by `IS_ADMIN_FOR` edges at
 * `Oversight` or `Denomination` level. Lower-level or non-admin servant trees
 * (e.g. an oversight admin who also leads a Bacenta elsewhere) are excluded so
 * authority never leaks outside the oversight/denomination admin tree.
 */
export const getOversightAdminReach = (
  servantTrees: ServantTree[] | undefined
): string[] => {
  if (!Array.isArray(servantTrees) || servantTrees.length === 0) return []
  const reachSet = new Set<string>()
  for (const tree of servantTrees) {
    if (
      tree?.type === 'IS_ADMIN_FOR' &&
      ADMIN_ALLOWED_LEVELS.has(tree.level) &&
      Array.isArray(tree.reach)
    ) {
      for (const id of tree.reach) {
        if (typeof id === 'string' && id) {
          reachSet.add(id)
        }
      }
    }
  }
  return Array.from(reachSet)
}

export const toNumber = (value: unknown, fallback = 0): number => {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'object' && value !== null) {
    const neo = value as { toNumber?: () => number; low?: number }
    if (typeof neo.toNumber === 'function') {
      const converted = neo.toNumber()
      return Number.isFinite(converted) ? converted : fallback
    }
    if (typeof neo.low === 'number') {
      return Number.isFinite(neo.low) ? neo.low : fallback
    }
  }
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

export const toFiniteNullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null
  const num = toNumber(value, Number.NaN)
  return Number.isFinite(num) ? num : null
}

export const normalizeYmd = (value: unknown): string | null => {
  if (!value) return null
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/)
    return match ? match[1] : null
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  }
  if (typeof value === 'object') {
    const maybeNeo = value as {
      year?: unknown
      month?: unknown
      day?: unknown
      toString?: () => string
    }
    if (
      maybeNeo.year !== undefined &&
      maybeNeo.month !== undefined &&
      maybeNeo.day !== undefined
    ) {
      const y = String(toNumber(maybeNeo.year, 0)).padStart(4, '0')
      const m = String(toNumber(maybeNeo.month, 0)).padStart(2, '0')
      const d = String(toNumber(maybeNeo.day, 0)).padStart(2, '0')
      return `${y}-${m}-${d}`
    }
    if (typeof maybeNeo.toString === 'function') {
      const match = maybeNeo.toString().match(/^(\d{4}-\d{2}-\d{2})/)
      return match ? match[1] : null
    }
  }
  return null
}

const isRealCalendarDate = (ymd: string): boolean => {
  if (!ISO_YMD_REGEX.test(ymd)) return false
  const [y, m, d] = ymd.split('-').map(Number)
  const parsed = new Date(Date.UTC(y, m - 1, d))
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  )
}

export const validateDateRange = (
  startDate?: string | null,
  endDate?: string | null
): { startDate: string | null; endDate: string | null } => {
  const start = startDate?.trim() || null
  const end = endDate?.trim() || null

  if (start && !isRealCalendarDate(start)) {
    throw badRequest('Invalid startDate format. Expected YYYY-MM-DD.')
  }
  if (end && !isRealCalendarDate(end)) {
    throw badRequest('Invalid endDate format. Expected YYYY-MM-DD.')
  }
  if (start && end && start > end) {
    throw badRequest('startDate cannot be after endDate.')
  }

  return { startDate: start, endDate: end }
}

export const isoWeekSundayYmd = (week: number, year: number): string | null => {
  if (!Number.isFinite(week) || !Number.isFinite(year)) return null
  if (week < 1 || week > 53 || year < 2000) return null
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4Day = jan4.getUTCDay() || 7
  const week1Monday = new Date(jan4)
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1))
  const sunday = new Date(week1Monday)
  sunday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7 + 6)
  return sunday.toISOString().slice(0, 10)
}

export const resolveChurchLevelFromLabels = (
  labels: string[] | undefined
): { churchLevel: string; priority: number; isClosed: boolean } => {
  const labelSet = new Set(labels ?? [])
  for (const entry of CHURCH_LEVEL_ORDER) {
    if (labelSet.has(entry.label)) {
      return { churchLevel: entry.label, priority: entry.priority, isClosed: false }
    }
    if (labelSet.has(entry.closedLabel)) {
      return { churchLevel: entry.label, priority: entry.priority, isClosed: true }
    }
  }
  return { churchLevel: 'Bacenta', priority: 7, isClosed: false }
}

export const formatNameWithTitle = (
  firstName: string,
  lastName: string,
  title?: string | null,
  gender?: string | null
): string => {
  let shortTitle = ''
  if (title === 'Bishop') {
    shortTitle = gender === 'Female' ? 'Mother' : 'Bishop'
  } else if (title === 'Reverend') {
    shortTitle = gender === 'Female' ? 'LR' : 'Rev.'
  } else if (title === 'Pastor') {
    shortTitle = gender === 'Female' ? 'LP' : 'Ps.'
  }
  const full = `${firstName} ${lastName}`.trim()
  return shortTitle ? `${shortTitle} ${full}`.trim() : full
}

const recomputedAtMs = (value: unknown): number => {
  if (!value) return 0
  if (typeof value === 'string') {
    const ms = Date.parse(value)
    return Number.isFinite(ms) ? ms : 0
  }
  if (typeof value === 'object') {
    const str = String(value)
    const ms = Date.parse(str)
    return Number.isFinite(ms) ? ms : 0
  }
  return 0
}

type DedupCandidate = {
  id: string | null
  week: unknown
  year: unknown
  attendance: unknown
  recomputedAt?: unknown
}

const sortAndDedupeByWeekYear = <T extends DedupCandidate>(
  rows: T[],
  churchId: string
): T[] => {
  const byWeekYear = new Map<string, T>()

  const ranked = [...rows].sort((a, b) => {
    const tDiff = recomputedAtMs(b.recomputedAt) - recomputedAtMs(a.recomputedAt)
    if (tDiff !== 0) return tDiff
    const attDiff = toNumber(b.attendance, 0) - toNumber(a.attendance, 0)
    if (attDiff !== 0) return attDiff
    const aMatches = a.id?.startsWith(`${churchId}-`) ? 1 : 0
    const bMatches = b.id?.startsWith(`${churchId}-`) ? 1 : 0
    return bMatches - aMatches
  })

  for (const row of ranked) {
    const week = toNumber(row.week, 0)
    const year = toNumber(row.year, 0)
    if (week <= 0 || year <= 0) continue
    const key = `${year}-${week}`
    if (!byWeekYear.has(key)) {
      byWeekYear.set(key, row)
    }
  }

  return Array.from(byWeekYear.values()).sort(
    (a, b) =>
      toNumber(a.year, 0) * 100 +
      toNumber(a.week, 0) -
      (toNumber(b.year, 0) * 100 + toNumber(b.week, 0))
  )
}

export const dedupeAggregateServicePoints = (
  rows: RawAggregateServiceRow[],
  churchId: string,
  noIncomeTracking: boolean,
  fallbackCurrency: string | null
): LeaderTrendPoint[] => {
  return sortAndDedupeByWeekYear(rows, churchId).map((row) => {
    const week = toNumber(row.week, 0)
    const year = toNumber(row.year, 0)
    return {
      id: row.id ?? null,
      week,
      year,
      date: isoWeekSundayYmd(week, year),
      attendance: toNumber(row.attendance, 0),
      income: noIncomeTracking
        ? null
        : Math.round(toNumber(row.income, 0) * 100) / 100,
      dollarIncome: noIncomeTracking
        ? null
        : Math.round(toNumber(row.dollarIncome, 0) * 100) / 100,
      currency: row.currency ?? fallbackCurrency ?? null,
      numberOfServices: toFiniteNullableNumber(row.numberOfServices),
    }
  })
}

export const dedupeAggregateBussingPoints = (
  rows: RawAggregateBussingRow[],
  churchId: string
): LeaderBussingTrendPoint[] => {
  return sortAndDedupeByWeekYear(rows, churchId).map((row) => {
    const week = toNumber(row.week, 0)
    const year = toNumber(row.year, 0)
    return {
      id: row.id ?? null,
      week,
      year,
      date: isoWeekSundayYmd(week, year),
      attendance: toNumber(row.attendance, 0),
      numberOfSprinters: toFiniteNullableNumber(row.numberOfSprinters),
      numberOfUrvans: toFiniteNullableNumber(row.numberOfUrvans),
      numberOfCars: toFiniteNullableNumber(row.numberOfCars),
    }
  })
}

export const aggregateBacentaServiceRows = (
  rows: RawBacentaServiceRow[],
  noIncomeTracking: boolean,
  currency: string | null
): LeaderTrendPoint[] => {
  const grouped = new Map<
    string,
    {
      id: string | null
      week: number
      year: number
      date: string | null
      attendance: number
      income: number
      dollarIncome: number
      numberOfServices: number
      hasUnbanked: boolean
      hasRecord: boolean
    }
  >()

  for (const row of rows) {
    const week = toNumber(row.week, 0)
    const year = toNumber(row.year, 0)
    if (week <= 0 || year <= 0) continue
    const date = normalizeYmd(row.date) ?? isoWeekSundayYmd(week, year)
    const key = `${year}-${week}`
    const existing = grouped.get(key)
    const attendance = toNumber(row.attendance, 0)
    const income = toNumber(row.income, 0)
    const dollarIncome = toNumber(row.dollarIncome, 0)

    if (!existing) {
      grouped.set(key, {
        id: row.id ?? null,
        week,
        year,
        date,
        attendance,
        income,
        dollarIncome,
        numberOfServices: 1,
        hasUnbanked: !row.isBanked,
        hasRecord: true,
      })
    } else {
      existing.attendance += attendance
      existing.income += income
      existing.dollarIncome += dollarIncome
      existing.numberOfServices += 1
      if (!row.isBanked) existing.hasUnbanked = true
      if (date && (!existing.date || date > existing.date)) {
        existing.date = date
      }
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => a.year * 100 + a.week - (b.year * 100 + b.week))
    .map((entry) => ({
      id: entry.id,
      week: entry.week,
      year: entry.year,
      date: entry.date,
      attendance: Math.round(entry.attendance),
      income: noIncomeTracking ? null : Math.round(entry.income * 100) / 100,
      dollarIncome: noIncomeTracking
        ? null
        : Math.round(entry.dollarIncome * 100) / 100,
      currency,
      numberOfServices: entry.numberOfServices,
      _isBanked: entry.hasRecord ? !entry.hasUnbanked : null,
    }))
}

export const aggregateBacentaBussingRows = (
  rows: RawBacentaBussingRow[]
): LeaderBussingTrendPoint[] => {
  const grouped = new Map<string, LeaderBussingTrendPoint>()

  for (const row of rows) {
    const week = toNumber(row.week, 0)
    const year = toNumber(row.year, 0)
    if (week <= 0 || year <= 0) continue
    const date = normalizeYmd(row.date) ?? isoWeekSundayYmd(week, year)
    const key = `${year}-${week}`
    const existing = grouped.get(key)

    if (!existing) {
      grouped.set(key, {
        id: row.id ?? null,
        week,
        year,
        date,
        attendance: Math.round(toNumber(row.attendance, 0)),
        numberOfSprinters: toFiniteNullableNumber(row.numberOfSprinters),
        numberOfUrvans: toFiniteNullableNumber(row.numberOfUrvans),
        numberOfCars: toFiniteNullableNumber(row.numberOfCars),
      })
    } else {
      existing.attendance += Math.round(toNumber(row.attendance, 0))
      if (date && (!existing.date || date > existing.date)) {
        existing.date = date
      }
    }
  }

  return Array.from(grouped.values()).sort(
    (a, b) => a.year * 100 + a.week - (b.year * 100 + b.week)
  )
}

export const filterPointsByDateBounds = <
  T extends { week: number; year: number; date: string | null },
>(
  points: T[],
  bounds: {
    tenureStart?: string | null
    tenureEnd?: string | null
    isCurrent?: boolean
    reportStart?: string | null
    reportEnd?: string | null
  }
): T[] => {
  const { tenureStart, tenureEnd, isCurrent, reportStart, reportEnd } = bounds
  return points.filter((pt) => {
    const effectiveDate = pt.date ?? isoWeekSundayYmd(pt.week, pt.year)
    if (!effectiveDate) return true

    // Prevent mid-week handover aggregate bleed onto an outgoing tenure.
    if (!isCurrent && tenureEnd && effectiveDate > tenureEnd) {
      return false
    }
    if (tenureStart) {
      // Allow records from the week the tenure started (within 6 days before start timestamp)
      const startMinus6 = shiftYmd(tenureStart, -6)
      if (startMinus6 && effectiveDate < startMinus6) {
        return false
      }
    }
    if (reportStart && effectiveDate < reportStart) return false
    if (reportEnd && effectiveDate > reportEnd) return false
    return true
  })
}

const shiftYmd = (ymd: string, deltaDays: number): string | null => {
  if (!isRealCalendarDate(ymd)) return null
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return dt.toISOString().slice(0, 10)
}

const avgNonZero = (values: Array<number | null | undefined>): number | null => {
  const valid = values.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  )
  if (valid.length === 0) return null
  const sum = valid.reduce((acc, v) => acc + v, 0)
  return Math.round((sum / valid.length) * 100) / 100
}

const growthPct = (
  startVal: number | null,
  endVal: number | null,
  sampleSize: number
): number | null => {
  if (sampleSize < 2 || startVal === null || endVal === null || startVal <= 0) {
    return null
  }
  return Math.round(((endVal - startVal) / startVal) * 1000) / 10
}

const weeksBetween = (startYmd: string, endYmd: string): number => {
  const s = Date.parse(`${startYmd}T00:00:00Z`)
  const e = Date.parse(`${endYmd}T00:00:00Z`)
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0
  return Math.max(1, Math.floor((e - s) / (7 * 86400000)) + 1)
}

export const computeTenureScorecard = (params: {
  services: LeaderTrendPoint[]
  bussing: LeaderBussingTrendPoint[]
  tenureStart: string | null
  tenureEnd: string | null
  reportStart: string | null
  reportEnd: string | null
  noIncomeTracking: boolean
  isBacenta: boolean
  nowYmd?: string
}): LeaderTenureScorecard => {
  const {
    services,
    bussing,
    tenureStart,
    tenureEnd,
    reportStart,
    reportEnd,
    noIncomeTracking,
    isBacenta,
    nowYmd = new Date().toISOString().slice(0, 10),
  } = params

  const serviceWeeks = services.filter((s) => s.attendance > 0)
  const weeksActive = serviceWeeks.length

  const pointDates = [
    ...services.map((s) => s.date),
    ...bussing.map((b) => b.date),
  ].filter((d): d is string => Boolean(d))

  const effectiveStart = [reportStart, tenureStart]
    .filter((d): d is string => Boolean(d))
    .sort()
    .pop() ?? pointDates[0] ?? null

  const effectiveEndCandidates = [reportEnd, tenureEnd, nowYmd].filter(
    (d): d is string => Boolean(d)
  )
  const effectiveEnd = effectiveEndCandidates.sort()[0] ?? nowYmd

  const rawElapsed =
    effectiveStart && effectiveEnd >= effectiveStart
      ? weeksBetween(effectiveStart, effectiveEnd)
      : 0
  const elapsedWeeks = Math.max(weeksActive, rawElapsed)

  const computeWindowPair = (values: number[]) => {
    if (values.length === 0) return { start: null, current: null }
    if (values.length === 1) {
      const only = avgNonZero(values)
      return { start: only, current: only }
    }
    const span = values.length >= 8 ? 4 : Math.floor(values.length / 2)
    return {
      start: avgNonZero(values.slice(0, span)),
      current: avgNonZero(values.slice(-span)),
    }
  }

  const attWindow = computeWindowPair(serviceWeeks.map((s) => s.attendance))
  const startAtt = attWindow.start
  const endAtt = attWindow.current

  const nonZeroBussing = bussing.filter((b) => b.attendance > 0)
  const bussWindow = computeWindowPair(nonZeroBussing.map((b) => b.attendance))
  const startBuss = bussWindow.start
  const endBuss = bussWindow.current

  const nonZeroIncome = noIncomeTracking
    ? []
    : services
        .map((s) => s.income)
        .filter((v): v is number => typeof v === 'number' && v > 0)
  const incWindow = computeWindowPair(nonZeroIncome)
  const startInc = incWindow.start
  const endInc = incWindow.current

  const serviceSubmissionRatePct =
    elapsedWeeks > 0
      ? Math.min(100, Math.round((weeksActive / elapsedWeeks) * 1000) / 10)
      : null

  let bankingCompliancePct: number | null = null
  if (isBacenta && !noIncomeTracking) {
    const bankable = services.filter(
      (s) => s._isBanked !== undefined && s._isBanked !== null && s.attendance > 0
    )
    if (bankable.length > 0) {
      const bankedCount = bankable.filter((s) => s._isBanked === true).length
      bankingCompliancePct =
        Math.round((bankedCount / bankable.length) * 1000) / 10
    }
  }

  return {
    weeksActive,
    elapsedWeeks,
    startAvgAttendance: startAtt,
    currentAvgAttendance: endAtt,
    attendanceGrowthPct: growthPct(startAtt, endAtt, serviceWeeks.length),
    startAvgBussing: startBuss,
    currentAvgBussing: endBuss,
    bussingGrowthPct: growthPct(startBuss, endBuss, nonZeroBussing.length),
    startAvgIncome: startInc,
    currentAvgIncome: endInc,
    incomeGrowthPct: growthPct(startInc, endInc, nonZeroIncome.length),
    serviceSubmissionRatePct,
    bankingCompliancePct,
  }
}

export const stripInternalPointFields = (
  points: LeaderTrendPoint[]
): LeaderTrendPoint[] =>
  points.map(({ _isBanked: _ignored, ...rest }) => rest)

const isChildOfAny = (
  churchId: string,
  otherChurchIds: Set<string>,
  ancestorsByChurchId: Map<string, string[]>
): boolean => {
  const ancestors = ancestorsByChurchId.get(churchId)
  if (!ancestors || ancestors.length === 0) return false
  return ancestors.some(
    (ancestorId) => ancestorId !== churchId && otherChurchIds.has(ancestorId)
  )
}

const buildRollupFromTenures = (params: {
  id: string
  scopeType: CombinedRollupScopeType
  churchLevel: string
  sourceTenures: LeaderTenureTrend[]
  perWeekDedupe: boolean
  reportStart: string | null
  reportEnd: string | null
  ancestorsByChurchId: Map<string, string[]>
}): LeaderCombinedRollup | null => {
  const {
    id,
    scopeType,
    churchLevel,
    sourceTenures,
    perWeekDedupe,
    reportStart,
    reportEnd,
    ancestorsByChurchId,
  } = params

  if (sourceTenures.length < 2) return null

  const deduplicatedChildSet = new Set<string>()
  const groupChurchIds = new Set(sourceTenures.map((t) => t.churchId))

  const baseTenures = perWeekDedupe
    ? sourceTenures
    : sourceTenures.filter((t) => {
        if (isChildOfAny(t.churchId, groupChurchIds, ancestorsByChurchId)) {
          deduplicatedChildSet.add(t.churchName)
          return false
        }
        return true
      })

  const trackedTenures = baseTenures.filter((t) => !t.noIncomeTracking)
  const noIncomeTracking = trackedTenures.length === 0
  const distinctCurrencies = Array.from(
    new Set(
      trackedTenures
        .map((t) => t.currency?.trim().toUpperCase())
        .filter((c): c is string => Boolean(c))
    )
  )
  const isMultiCurrency = !noIncomeTracking && distinctCurrencies.length > 1
  const resolvedCurrency = noIncomeTracking
    ? null
    : isMultiCurrency
    ? 'USD'
    : distinctCurrencies[0] ?? null

  // For perWeekDedupe (CAREER_ALL), determine which churchIds are active in each (year, week)
  // so an ancestor and descendant led in the *same* week never double-count.
  const serviceWeekChurchIds = new Map<string, Set<string>>()
  const bussingWeekChurchIds = new Map<string, Set<string>>()
  if (perWeekDedupe) {
    for (const t of sourceTenures) {
      for (const pt of t.services) {
        const wkKey = `${pt.year}-${pt.week}`
        const set = serviceWeekChurchIds.get(wkKey) ?? new Set<string>()
        set.add(t.churchId)
        serviceWeekChurchIds.set(wkKey, set)
      }
      for (const pt of t.bussing) {
        const wkKey = `${pt.year}-${pt.week}`
        const set = bussingWeekChurchIds.get(wkKey) ?? new Set<string>()
        set.add(t.churchId)
        bussingWeekChurchIds.set(wkKey, set)
      }
    }
  }

  const serviceMap = new Map<string, LeaderTrendPoint>()
  for (const tenure of baseTenures) {
    for (const pt of tenure.services) {
      const key = `${pt.year}-${pt.week}`
      if (perWeekDedupe) {
        const weekSet = serviceWeekChurchIds.get(key) ?? groupChurchIds
        if (isChildOfAny(tenure.churchId, weekSet, ancestorsByChurchId)) {
          deduplicatedChildSet.add(tenure.churchName)
          continue
        }
      }

      const rawDollar = toNumber(pt.dollarIncome, 0)
      const ptIncome = tenure.noIncomeTracking
        ? 0
        : isMultiCurrency
        ? rawDollar
        : toNumber(pt.income, 0)

      const current = serviceMap.get(key)
      if (!current) {
        serviceMap.set(key, {
          ...pt,
          id: `${id}-svc-${key}`,
          income: noIncomeTracking ? null : Math.round(ptIncome * 100) / 100,
          dollarIncome: noIncomeTracking ? null : Math.round(rawDollar * 100) / 100,
          currency: resolvedCurrency,
        })
      } else {
        current.attendance += pt.attendance
        if (!noIncomeTracking) {
          current.income =
            Math.round(((current.income ?? 0) + ptIncome) * 100) / 100
          current.dollarIncome =
            Math.round(((current.dollarIncome ?? 0) + rawDollar) * 100) / 100
        }
        current.numberOfServices =
          (current.numberOfServices ?? 0) + (pt.numberOfServices ?? 0)
      }
    }
  }

  const bussingMap = new Map<string, LeaderBussingTrendPoint>()
  for (const tenure of baseTenures) {
    for (const pt of tenure.bussing) {
      const key = `${pt.year}-${pt.week}`
      if (perWeekDedupe) {
        const weekSet = bussingWeekChurchIds.get(key) ?? groupChurchIds
        if (isChildOfAny(tenure.churchId, weekSet, ancestorsByChurchId)) {
          deduplicatedChildSet.add(tenure.churchName)
          continue
        }
      }

      const current = bussingMap.get(key)
      if (!current) {
        bussingMap.set(key, {
          ...pt,
          id: `${id}-bus-${key}`,
        })
      } else {
        current.attendance += pt.attendance
        current.numberOfSprinters =
          (current.numberOfSprinters ?? 0) + (pt.numberOfSprinters ?? 0)
        current.numberOfUrvans =
          (current.numberOfUrvans ?? 0) + (pt.numberOfUrvans ?? 0)
        current.numberOfCars =
          (current.numberOfCars ?? 0) + (pt.numberOfCars ?? 0)
      }
    }
  }

  const services = Array.from(serviceMap.values()).sort(
    (a, b) => a.year * 100 + a.week - (b.year * 100 + b.week)
  )
  const bussing = Array.from(bussingMap.values()).sort(
    (a, b) => a.year * 100 + a.week - (b.year * 100 + b.week)
  )

  const earliestStart =
    sourceTenures
      .map((t) => t.startedOn)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null

  const allEnded = sourceTenures.every((t) => !t.isCurrent)
  const latestEnd = allEnded
    ? sourceTenures
        .map((t) => t.endedOn)
        .filter((d): d is string => Boolean(d))
        .sort()
        .pop() ?? null
    : null

  const scorecard = computeTenureScorecard({
    services,
    bussing,
    tenureStart: earliestStart,
    tenureEnd: latestEnd,
    reportStart,
    reportEnd,
    noIncomeTracking,
    isBacenta: false,
  })

  const uniqueChurchNames = Array.from(
    new Set(sourceTenures.map((t) => t.churchName))
  )

  return {
    id,
    scopeType,
    churchLevel,
    currency: resolvedCurrency,
    isMultiCurrency,
    noIncomeTracking,
    churchCount: uniqueChurchNames.length,
    churchNames: uniqueChurchNames,
    deduplicatedChildChurches: Array.from(deduplicatedChildSet),
    services,
    bussing,
    scorecard,
  }
}

export const computeCombinedRollups = (
  tenures: LeaderTenureTrend[],
  reportStart: string | null,
  reportEnd: string | null,
  ancestorsByChurchId: Map<string, string[]> = new Map()
): LeaderCombinedRollup[] => {
  const active = tenures.filter((t) => t.isCurrent && !t.isClosed)
  const rollups: LeaderCombinedRollup[] = []

  // 1. All active churches combined (across levels, currencies, and deduped hierarchy)
  if (active.length >= 2) {
    const activeAll = buildRollupFromTenures({
      id: 'combined-active-all',
      scopeType: 'ACTIVE_ALL',
      churchLevel: 'Combined',
      sourceTenures: active,
      perWeekDedupe: false,
      reportStart,
      reportEnd,
      ancestorsByChurchId,
    })
    if (activeAll) rollups.push(activeAll)
  }

  // 2. Full career rollup whenever there are past tenures or multiple tenures beyond ACTIVE_ALL
  const hasPastOrExtra =
    tenures.length >= 2 &&
    (tenures.length !== active.length || active.length < 2)
  if (hasPastOrExtra) {
    const careerAll = buildRollupFromTenures({
      id: 'combined-career-all',
      scopeType: 'CAREER_ALL',
      churchLevel: 'All Tenures',
      sourceTenures: tenures,
      perWeekDedupe: true,
      reportStart,
      reportEnd,
      ancestorsByChurchId,
    })
    if (careerAll) rollups.push(careerAll)
  }

  // 3. Per-level active groups when leader spans multiple levels and has 2+ churches at a single level
  const distinctActiveLevels = new Set(active.map((t) => t.churchLevel))
  if (distinctActiveLevels.size > 1) {
    const byLevel = new Map<string, LeaderTenureTrend[]>()
    for (const t of active) {
      const list = byLevel.get(t.churchLevel) ?? []
      list.push(t)
      byLevel.set(t.churchLevel, list)
    }
    for (const [level, group] of byLevel.entries()) {
      if (group.length < 2) continue
      const levelRollup = buildRollupFromTenures({
        id: `combined-level-${level}`,
        scopeType: 'LEVEL_GROUP',
        churchLevel: level,
        sourceTenures: group,
        perWeekDedupe: false,
        reportStart,
        reportEnd,
        ancestorsByChurchId,
      })
      if (levelRollup) rollups.push(levelRollup)
    }
  }

  return rollups
}
