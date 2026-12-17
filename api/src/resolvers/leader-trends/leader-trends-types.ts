export interface LeaderTrendPoint {
  id: string | null
  week: number
  year: number
  date: string | null
  attendance: number
  income: number | null
  dollarIncome: number | null
  currency: string | null
  numberOfServices: number | null
  // Internal-only metadata stripped before returning via GraphQL
  _isBanked?: boolean | null
}

export interface LeaderBussingTrendPoint {
  id: string | null
  week: number
  year: number
  date: string | null
  attendance: number
  numberOfSprinters: number | null
  numberOfUrvans: number | null
  numberOfCars: number | null
}

export interface LeaderTenureScorecard {
  weeksActive: number
  elapsedWeeks: number
  startAvgAttendance: number | null
  currentAvgAttendance: number | null
  attendanceGrowthPct: number | null
  startAvgBussing: number | null
  currentAvgBussing: number | null
  bussingGrowthPct: number | null
  startAvgIncome: number | null
  currentAvgIncome: number | null
  incomeGrowthPct: number | null
  serviceSubmissionRatePct: number | null
  bankingCompliancePct: number | null
}

export interface LeaderTenureTrend {
  serviceLogId: string
  churchId: string
  churchName: string
  churchLevel: string
  priority: number
  isCurrent: boolean
  isClosed: boolean
  startedOn: string | null
  endedOn: string | null
  currency: string | null
  noIncomeTracking: boolean
  services: LeaderTrendPoint[]
  bussing: LeaderBussingTrendPoint[]
  scorecard: LeaderTenureScorecard
}

export type CombinedRollupScopeType = 'ACTIVE_ALL' | 'CAREER_ALL' | 'LEVEL_GROUP'

export interface LeaderCombinedRollup {
  id: string
  scopeType: CombinedRollupScopeType
  churchLevel: string
  currency: string | null
  isMultiCurrency: boolean
  noIncomeTracking: boolean
  churchCount: number
  churchNames: string[]
  deduplicatedChildChurches: string[]
  services: LeaderTrendPoint[]
  bussing: LeaderBussingTrendPoint[]
  scorecard: LeaderTenureScorecard
}

export interface LeaderTrendsLeader {
  id: string
  firstName: string
  lastName: string
  fullName: string
  nameWithTitle: string
  pictureUrl: string | null
  currentTitle: string | null
}

export interface LeaderTrendsReport {
  leader: LeaderTrendsLeader
  startDate: string | null
  endDate: string | null
  tenures: LeaderTenureTrend[]
  combinedRollups: LeaderCombinedRollup[]
}

export interface LeaderChurchSummary {
  id: string
  name: string
  level: string
  isCurrent: boolean
}

export interface LeaderTrendsDirectoryItem {
  id: string
  firstName: string
  lastName: string
  fullName: string
  nameWithTitle: string
  pictureUrl: string | null
  currentTitle: string | null
  activeChurches: LeaderChurchSummary[]
  tenureCount: number
  highestLevel: string | null
}

export interface LeadershipHandover {
  serviceLogId: string
  leaderId: string
  leaderName: string
  leaderPictureUrl: string | null
  startedOn: string
  week: number
  year: number
}

export interface RawTenureRow {
  serviceLogId: string
  churchId: string
  churchName: string
  churchLabels: string[]
  priority: unknown
  isCurrent: boolean
  startedOn: unknown
  endedAt: unknown
  nextLogStartedOn: unknown
  campusCurrency: string | null
  noIncomeTracking: boolean
  ancestorChurchIds: string[]
}

export interface RawAggregateServiceRow {
  serviceLogId: string
  id: string | null
  week: unknown
  year: unknown
  attendance: unknown
  income: unknown
  dollarIncome: unknown
  currency: string | null
  numberOfServices: unknown
  recomputedAt: unknown
}

export interface RawAggregateBussingRow {
  serviceLogId: string
  id: string | null
  week: unknown
  year: unknown
  attendance: unknown
  numberOfSprinters: unknown
  numberOfUrvans: unknown
  numberOfCars: unknown
  recomputedAt: unknown
}

export interface RawBacentaServiceRow {
  serviceLogId: string
  id: string | null
  date: unknown
  week: unknown
  year: unknown
  attendance: unknown
  income: unknown
  dollarIncome: unknown
  isBanked: boolean | null
}

export interface RawBacentaBussingRow {
  serviceLogId: string
  id: string | null
  date: unknown
  week: unknown
  year: unknown
  attendance: unknown
  numberOfSprinters: unknown
  numberOfUrvans: unknown
  numberOfCars: unknown
}
