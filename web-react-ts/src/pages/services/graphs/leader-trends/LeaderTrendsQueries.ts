import { gql } from '@apollo/client'

export type LeaderTrendPoint = {
  id?: string | null
  week: number
  year: number
  date?: string | null
  attendance: number
  income?: number | null
  dollarIncome?: number | null
  currency?: string | null
  numberOfServices?: number | null
}

export type LeaderBussingTrendPoint = {
  id?: string | null
  week: number
  year: number
  date?: string | null
  attendance: number
  numberOfSprinters?: number | null
  numberOfUrvans?: number | null
  numberOfCars?: number | null
}

export type LeaderTenureScorecard = {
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

export type LeaderTenureTrend = {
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

export type LeaderCombinedRollup = {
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

export type LeaderTrendsReport = {
  leader: {
    id: string
    firstName: string
    lastName: string
    fullName: string
    nameWithTitle: string
    pictureUrl?: string | null
    currentTitle?: string | null
  }
  startDate?: string | null
  endDate?: string | null
  tenures: LeaderTenureTrend[]
  combinedRollups: LeaderCombinedRollup[]
}

export type LeaderTrendsDirectoryItem = {
  id: string
  firstName: string
  lastName: string
  fullName: string
  nameWithTitle: string
  pictureUrl?: string | null
  currentTitle?: string | null
  activeChurches: {
    id: string
    name: string
    level: string
    isCurrent: boolean
  }[]
  tenureCount: number
  highestLevel?: string | null
}

export type LeadershipHandover = {
  serviceLogId: string
  leaderId: string
  leaderName: string
  leaderPictureUrl?: string | null
  startedOn: string
  week: number
  year: number
}

export const LEADER_TRENDS_REPORT = gql`
  query leaderTrendsReport(
    $memberId: ID!
    $startDate: String
    $endDate: String
  ) {
    leaderTrends(
      memberId: $memberId
      startDate: $startDate
      endDate: $endDate
    ) {
      leader {
        id
        firstName
        lastName
        fullName
        nameWithTitle
        pictureUrl
        currentTitle
      }
      startDate
      endDate
      tenures {
        serviceLogId
        churchId
        churchName
        churchLevel
        priority
        isCurrent
        isClosed
        startedOn
        endedOn
        currency
        noIncomeTracking
        services {
          id
          week
          year
          date
          attendance
          income
          dollarIncome
          currency
          numberOfServices
        }
        bussing {
          id
          week
          year
          date
          attendance
          numberOfSprinters
          numberOfUrvans
          numberOfCars
        }
        scorecard {
          weeksActive
          elapsedWeeks
          startAvgAttendance
          currentAvgAttendance
          attendanceGrowthPct
          startAvgBussing
          currentAvgBussing
          bussingGrowthPct
          startAvgIncome
          currentAvgIncome
          incomeGrowthPct
          serviceSubmissionRatePct
          bankingCompliancePct
        }
      }
      combinedRollups {
        id
        scopeType
        churchLevel
        currency
        isMultiCurrency
        noIncomeTracking
        churchCount
        churchNames
        deduplicatedChildChurches
        services {
          id
          week
          year
          date
          attendance
          income
          dollarIncome
          currency
          numberOfServices
        }
        bussing {
          id
          week
          year
          date
          attendance
          numberOfSprinters
          numberOfUrvans
          numberOfCars
        }
        scorecard {
          weeksActive
          elapsedWeeks
          startAvgAttendance
          currentAvgAttendance
          attendanceGrowthPct
          startAvgBussing
          currentAvgBussing
          bussingGrowthPct
          startAvgIncome
          currentAvgIncome
          incomeGrowthPct
          serviceSubmissionRatePct
          bankingCompliancePct
        }
      }
    }
  }
`

export const SEARCH_LEADERS_FOR_TRENDS = gql`
  query searchLeadersForTrends(
    $searchKey: String
    $level: String
    $includePast: Boolean
    $limit: Int
    $offset: Int
  ) {
    searchLeadersForTrends(
      searchKey: $searchKey
      level: $level
      includePast: $includePast
      limit: $limit
      offset: $offset
    ) {
      id
      firstName
      lastName
      fullName
      nameWithTitle
      pictureUrl
      currentTitle
      activeChurches {
        id
        name
        level
        isCurrent
      }
      tenureCount
      highestLevel
    }
  }
`

export const CHURCH_LEADERSHIP_HANDOVERS = gql`
  query churchLeadershipHandovers($churchId: ID!) {
    churchLeadershipHandovers(churchId: $churchId) {
      serviceLogId
      leaderId
      leaderName
      leaderPictureUrl
      startedOn
      week
      year
    }
  }
`
