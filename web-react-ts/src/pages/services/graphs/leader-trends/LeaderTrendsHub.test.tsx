import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MockedProvider } from '@apollo/client/testing'
import { ChurchContext } from 'contexts/ChurchContext'
import 'lib/i18n'
import LeaderTrendsHub from './LeaderTrendsHub'
import { SEARCH_LEADERS_FOR_TRENDS } from './LeaderTrendsQueries'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

const clickCard = vi.fn()

const mocks = [
  {
    request: {
      query: SEARCH_LEADERS_FOR_TRENDS,
      variables: {
        searchKey: '',
        level: 'ALL',
        includePast: false,
        limit: 30,
        offset: 0,
      },
    },
    result: {
      data: {
        searchLeadersForTrends: [
          {
            id: 'leader-1',
            firstName: 'Kwame',
            lastName: 'Mensah',
            fullName: 'Kwame Mensah',
            nameWithTitle: 'Ps. Kwame Mensah',
            pictureUrl: null,
            currentTitle: 'Pastor',
            activeChurches: [
              {
                id: 'bac-1',
                name: 'Grace Bacenta',
                level: 'Bacenta',
                isCurrent: true,
              },
            ],
            tenureCount: 3,
            highestLevel: 'Bacenta',
          },
        ],
      },
    },
  },
  {
    request: {
      query: SEARCH_LEADERS_FOR_TRENDS,
      variables: {
        searchKey: '',
        level: 'ALL',
        includePast: true,
        limit: 30,
        offset: 0,
      },
    },
    result: {
      data: {
        searchLeadersForTrends: [
          {
            id: 'leader-2',
            firstName: 'Ama',
            lastName: 'Boateng',
            fullName: 'Ama Boateng',
            nameWithTitle: 'LP Ama Boateng',
            pictureUrl: null,
            currentTitle: 'Pastor',
            activeChurches: [],
            tenureCount: 2,
            highestLevel: null,
          },
        ],
      },
    },
  },
]

describe('LeaderTrendsHub', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders leader search results and navigates to /member/trends on click', async () => {
    render(
      <MockedProvider mocks={mocks} addTypename={false}>
        <MemoryRouter>
          <ChurchContext.Provider value={{ clickCard } as any}>
            <LeaderTrendsHub />
          </ChurchContext.Provider>
        </MemoryRouter>
      </MockedProvider>
    )

    const leaderCard = await screen.findByText('Ps. Kwame Mensah')
    expect(leaderCard).toBeInTheDocument()
    expect(screen.getByText('Bacenta: Grace Bacenta')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(leaderCard.closest('button')!)

    expect(clickCard).toHaveBeenCalledWith({
      id: 'leader-1',
      __typename: 'Member',
    })
    expect(mockNavigate).toHaveBeenCalledWith('/member/trends?memberId=leader-1')
    expect(screen.getByText('Combined')).toBeInTheDocument()
  })

  it('toggles include former leaders filter', async () => {
    render(
      <MockedProvider mocks={mocks} addTypename={false}>
        <MemoryRouter>
          <ChurchContext.Provider value={{ clickCard } as any}>
            <LeaderTrendsHub />
          </ChurchContext.Provider>
        </MemoryRouter>
      </MockedProvider>
    )

    await screen.findByText('Ps. Kwame Mensah')

    const toggle = screen.getByRole('switch', {
      name: /Include former leaders/i,
    })
    const user = userEvent.setup()
    await act(async () => {
      await user.click(toggle)
    })

    expect(await screen.findByText('LP Ama Boateng')).toBeInTheDocument()
    expect(screen.getByText('Former leader')).toBeInTheDocument()
  })
})
