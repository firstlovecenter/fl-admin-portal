import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MockedProvider } from '@apollo/client/testing'
import { MemberContext } from 'contexts/MemberContext'
import 'lib/i18n'
import LeaderTrendsPrint from './LeaderTrendsPrint'
import { LEADER_TRENDS_REPORT } from './LeaderTrendsQueries'

vi.mock('recharts', async () => ({
  ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
  AreaChart: () => <div data-testid="print-area-chart" />,
  Area: () => null,
  BarChart: () => <div data-testid="print-bar-chart" />,
  Bar: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
}))

const reportMock = {
  request: {
    query: LEADER_TRENDS_REPORT,
    variables: {
      memberId: 'leader-1',
      startDate: '2026-01-01',
      endDate: '2026-03-31',
    },
  },
  result: {
    data: {
      leaderTrends: {
        leader: {
          id: 'leader-1',
          firstName: 'Kwame',
          lastName: 'Mensah',
          fullName: 'Kwame Mensah',
          nameWithTitle: 'Ps. Kwame Mensah',
          pictureUrl: null,
          currentTitle: 'Pastor',
        },
        startDate: '2026-01-01',
        endDate: '2026-03-31',
        tenures: [
          {
            serviceLogId: 'log-1',
            churchId: 'gov-1',
            churchName: 'Hope Governorship',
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
                id: 's1',
                week: 2,
                year: 2026,
                date: '2026-01-11',
                attendance: 120,
                income: 1200,
                dollarIncome: 100,
                currency: 'GHS',
                numberOfServices: 4,
              },
            ],
            bussing: [
              {
                id: 'b1',
                week: 2,
                year: 2026,
                date: '2026-01-11',
                attendance: 65,
                numberOfSprinters: 1,
                numberOfUrvans: 2,
                numberOfCars: 1,
              },
            ],
            scorecard: {
              weeksActive: 1,
              elapsedWeeks: 1,
              startAvgAttendance: 120,
              currentAvgAttendance: 120,
              attendanceGrowthPct: null,
              startAvgBussing: 65,
              currentAvgBussing: 65,
              bussingGrowthPct: null,
              startAvgIncome: 1200,
              currentAvgIncome: 1200,
              incomeGrowthPct: null,
              serviceSubmissionRatePct: 100,
              bankingCompliancePct: null,
            },
          },
        ],
        combinedRollups: [
          {
            id: 'combined-active-all',
            scopeType: 'ACTIVE_ALL',
            churchLevel: 'Combined',
            currency: 'GHS',
            isMultiCurrency: false,
            noIncomeTracking: false,
            churchCount: 2,
            churchNames: ['Hope Governorship', 'Faith Bacenta'],
            deduplicatedChildChurches: [],
            services: [
              {
                id: 'r1',
                week: 2,
                year: 2026,
                date: '2026-01-11',
                attendance: 145,
                income: 1350,
                dollarIncome: 112,
                currency: 'GHS',
                numberOfServices: 5,
              },
            ],
            bussing: [],
            scorecard: {
              weeksActive: 1,
              elapsedWeeks: 1,
              startAvgAttendance: 145,
              currentAvgAttendance: 145,
              attendanceGrowthPct: null,
              startAvgBussing: null,
              currentAvgBussing: null,
              bussingGrowthPct: null,
              startAvgIncome: 1350,
              currentAvgIncome: 1350,
              incomeGrowthPct: null,
              serviceSubmissionRatePct: 100,
              bankingCompliancePct: null,
            },
          },
        ],
      },
    },
  },
}

describe('LeaderTrendsPrint (PDF Export)', () => {
  const originalRaf = window.requestAnimationFrame

  beforeEach(() => {
    vi.clearAllMocks()
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    }
  })

  afterEach(() => {
    window.requestAnimationFrame = originalRaf
    cleanup()
  })

  it('renders executive PDF view with weekly breakdown and triggers window.print()', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})

    render(
      <MockedProvider mocks={[reportMock]} addTypename={false}>
        <MemoryRouter
          initialEntries={[
            '/member/trends/print?memberId=leader-1&scope=combined-active-all&startDate=2026-01-01&endDate=2026-03-31',
          ]}
        >
          <MemberContext.Provider
            value={{
              currentUser: {
                id: 'admin-1',
                roles: ['adminOversight'],
                noIncomeTracking: false,
              },
            }}
          >
            <LeaderTrendsPrint />
          </MemberContext.Provider>
        </MemoryRouter>
      </MockedProvider>
    )

    expect(await screen.findByText('Ps. Kwame Mensah')).toBeInTheDocument()
    expect(screen.getByText('All Active Churches (2)')).toBeInTheDocument()
    expect(screen.getByText('Weekly Breakdown')).toBeInTheDocument()
    expect(screen.getByText('Leadership Track Record')).toBeInTheDocument()
    expect(screen.getByTestId('print-area-chart')).toBeInTheDocument()

    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1))
    printSpy.mockRestore()
  })
})
