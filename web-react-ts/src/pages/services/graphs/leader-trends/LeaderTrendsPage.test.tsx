import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MockedProvider } from '@apollo/client/testing'
import { ChurchContext } from 'contexts/ChurchContext'
import { MemberContext } from 'contexts/MemberContext'
import 'lib/i18n'
import LeaderTrendsPage from './LeaderTrendsPage'
import { LEADER_TRENDS_REPORT } from './LeaderTrendsQueries'

vi.mock('recharts', async () => {
  const React = (await import('react')).default
  return {
    ResponsiveContainer: ({ children }: any) => (
      <div data-testid="responsive">{children}</div>
    ),
    AreaChart: ({ data }: any) => (
      <div data-testid="area-chart" data-count={data?.length ?? 0} />
    ),
    Area: () => null,
    BarChart: ({ data, children }: any) => (
      <div data-testid="bar-chart" data-count={data?.length ?? 0}>
        {React.Children.map(children, (c: any) => c)}
      </div>
    ),
    Bar: () => null,
    CartesianGrid: () => null,
    LabelList: () => null,
    ReferenceLine: () => null,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: () => null,
  }
})

const clickCard = vi.fn()

const makeScorecard = (overrides: Record<string, unknown> = {}) => ({
  weeksActive: 6,
  elapsedWeeks: 8,
  startAvgAttendance: 20,
  currentAvgAttendance: 32,
  attendanceGrowthPct: 60,
  startAvgBussing: 10,
  currentAvgBussing: 15,
  bussingGrowthPct: 50,
  startAvgIncome: 200,
  currentAvgIncome: 350,
  incomeGrowthPct: 75,
  serviceSubmissionRatePct: 75,
  bankingCompliancePct: 83.3,
  ...overrides,
})

const fullReportMock = {
  request: {
    query: LEADER_TRENDS_REPORT,
    variables: {
      memberId: 'leader-1',
      startDate: null,
      endDate: null,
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
        startDate: null,
        endDate: null,
        tenures: [
          {
            serviceLogId: 'log-gov-1',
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
                id: 'agg-1',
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
            bussing: [],
            scorecard: makeScorecard({
              currentAvgAttendance: 120,
              bankingCompliancePct: null,
            }),
          },
          {
            serviceLogId: 'log-bac-1',
            churchId: 'bac-1',
            churchName: 'Grace Bacenta',
            churchLevel: 'Bacenta',
            priority: 7,
            isCurrent: true,
            isClosed: false,
            startedOn: '2025-01-01',
            endedOn: null,
            currency: 'GHS',
            noIncomeTracking: false,
            services: [
              {
                id: 'sr-1',
                week: 1,
                year: 2026,
                date: '2026-01-04',
                attendance: 20,
                income: 200,
                dollarIncome: 20,
                currency: 'GHS',
                numberOfServices: 1,
              },
              {
                id: 'sr-2',
                week: 2,
                year: 2026,
                date: '2026-01-11',
                attendance: 32,
                income: 350,
                dollarIncome: 35,
                currency: 'GHS',
                numberOfServices: 1,
              },
            ],
            bussing: [
              {
                id: 'br-1',
                week: 1,
                year: 2026,
                date: '2026-01-04',
                attendance: 10,
                numberOfSprinters: 0,
                numberOfUrvans: 0,
                numberOfCars: 1,
              },
            ],
            scorecard: makeScorecard(),
          },
        ],
        combinedRollups: [
          {
            id: 'combined-active-all',
            scopeType: 'ACTIVE_ALL',
            churchLevel: 'Combined',
            currency: 'USD',
            isMultiCurrency: true,
            noIncomeTracking: false,
            churchCount: 2,
            churchNames: ['Hope Governorship', 'Grace Bacenta'],
            deduplicatedChildChurches: ['Grace Bacenta'],
            services: [
              {
                id: 'r-2',
                week: 2,
                year: 2026,
                date: '2026-01-11',
                attendance: 120,
                income: 100,
                dollarIncome: 100,
                currency: 'USD',
                numberOfServices: 4,
              },
            ],
            bussing: [],
            scorecard: makeScorecard({
              currentAvgAttendance: 120,
              bankingCompliancePct: null,
            }),
          },
        ],
      },
    },
  },
}

const customRangeMock = {
  request: {
    query: LEADER_TRENDS_REPORT,
    variables: {
      memberId: 'leader-1',
      startDate: '2026-01-10',
      endDate: '2026-01-31',
    },
  },
  result: {
    data: {
      leaderTrends: {
        ...fullReportMock.result.data.leaderTrends,
        startDate: '2026-01-10',
        endDate: '2026-01-31',
        tenures: [
          {
            ...fullReportMock.result.data.leaderTrends.tenures[0],
            scorecard: makeScorecard({
              currentAvgAttendance: 145,
              weeksActive: 2,
              elapsedWeeks: 3,
              serviceSubmissionRatePct: 66.7,
              bankingCompliancePct: null,
            }),
          },
        ],
        combinedRollups: [],
      },
    },
  },
}

const renderPage = () =>
  render(
    <MockedProvider mocks={[fullReportMock, customRangeMock]} addTypename={false}>
      <MemoryRouter initialEntries={['/member/trends?memberId=leader-1']}>
        <ChurchContext.Provider value={{ clickCard, memberId: 'leader-1' } as any}>
          <MemberContext.Provider
            value={{
              currentUser: {
                id: 'admin-1',
                roles: ['adminOversight'],
                noIncomeTracking: false,
              },
            }}
          >
            <LeaderTrendsPage />
          </MemberContext.Provider>
        </ChurchContext.Provider>
      </MemoryRouter>
    </MockedProvider>
  )

describe('LeaderTrendsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('defaults to combined active rollup, shows transparency notes, switches to Full Range and opens print URL on Export PDF', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    renderPage()

    expect(
      (await screen.findAllByText('Submission Rate')).length
    ).toBeGreaterThan(0)
    expect(
      screen.getByRole('button', { name: /All Active Churches \(2\)/i })
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Consolidated in USD across multiple currencies/i)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Child churches already counted via parent: Grace Bacenta/i)
    ).toBeInTheDocument()

    const user = userEvent.setup()

    // Switch chart mode to Full Range & toggle to Income
    await user.click(screen.getByRole('button', { name: /Full Range/i }))
    expect(screen.getByTestId('area-chart')).toBeInTheDocument()

    // Click Export PDF button
    await user.click(screen.getByRole('button', { name: /Export PDF/i }))
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '/member/trends/print?memberId=leader-1&scope=combined-active-all'
      ),
      '_blank',
      'noopener,noreferrer'
    )

    // Click career track record row for Grace Bacenta
    const table = screen.getByRole('table')
    await user.click(within(table).getByText('Grace Bacenta'))
    expect(screen.getAllByText(/Banking: 83\.3%/i).length).toBeGreaterThan(0)
    openSpy.mockRestore()
  })

  it('validates custom date range and refetches with valid dates', async () => {
    renderPage()
    await screen.findAllByText('Submission Rate')

    const user = userEvent.setup()
    const fromInput = screen.getByLabelText('From')
    const toInput = screen.getByLabelText('To')

    await user.type(fromInput, '2026-02-01')
    await user.type(toInput, '2026-01-01')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'From date cannot be after To date.'
    )

    await user.clear(fromInput)
    await user.type(fromInput, '2026-01-10')
    await user.clear(toInput)
    await user.type(toInput, '2026-01-31')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    expect((await screen.findAllByText('66.7%')).length).toBeGreaterThan(0)
  })
})
