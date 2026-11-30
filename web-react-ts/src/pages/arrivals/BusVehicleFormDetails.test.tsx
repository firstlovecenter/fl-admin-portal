import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import 'lib/i18n'
import { ChurchContext } from 'contexts/ChurchContext'
import { ServiceContext } from 'contexts/ServiceContext'
import { MemberContext } from 'contexts/MemberContext'
import BusVehicleFormDetails from './BusVehicleFormDetails'

const queryState = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return {
    ...actual,
    useQuery: () => ({
      data: queryState.data,
      loading: false,
      error: undefined,
      refetch: vi.fn(),
    }),
    useMutation: () => [vi.fn(), { loading: false }],
  }
})

vi.mock('contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}))

vi.mock('components/base-component/ApolloWrapper', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('components/base-component/PullToRefresh', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const CDN = 'cdn.test'
const s3 = (key: string) =>
  `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${key}`

const wrap = (ui: React.ReactNode) =>
  render(
    <MemoryRouter>
      <MemberContext.Provider
        value={
          { currentUser: { id: 'user-1', roles: ['leaderBacenta'] } } as never
        }
      >
        <ChurchContext.Provider
          value={{ bacentaId: 'b-1', clickCard: vi.fn() } as never}
        >
          <ServiceContext.Provider
            value={
              { bussingRecordId: 'br-1', vehicleRecordId: 'vr-1' } as never
            }
          >
            {ui}
          </ServiceContext.Provider>
        </ChurchContext.Provider>
      </MemberContext.Provider>
    </MemoryRouter>
  )

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  queryState.data = {}
})

describe('BusVehicleFormDetails vehicle picture', () => {
  it('shows the display copy and opens the original', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
    queryState.data = {
      vehicleRecords: [
        { id: 'vr-1', vehicle: 'Sprinter', picture: s3('uploads/l-1/bus.jpg') },
      ],
      bacentas: [
        {
          id: 'b-1',
          name: 'Test',
          __typename: 'Bacenta',
          stream: {
            id: 's-1',
            name: 'Stream',
            mobilisationStartTime: '1970-01-01T05:00:00.000Z',
            mobilisationEndTime: '1970-01-01T08:00:00.000Z',
            arrivalStartTime: '1970-01-01T05:00:00.000Z',
            arrivalEndTime: '1970-01-01T09:00:00.000Z',
          },
        },
      ],
    }
    wrap(<BusVehicleFormDetails />)

    const open = screen.getByRole('button', {
      name: 'View full-size vehicle picture',
    })
    expect(open.querySelector('img')).toHaveAttribute(
      'src',
      `https://${CDN}/display/uploads/l-1/bus.jpg.webp`
    )
    fireEvent.click(open)
    expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute(
      'src',
      `https://${CDN}/uploads/l-1/bus.jpg`
    )
  })
})
