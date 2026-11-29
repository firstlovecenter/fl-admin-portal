import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import 'lib/i18n'
import { ChurchContext } from 'contexts/ChurchContext'
import { ServiceContext } from 'contexts/ServiceContext'
import { MemberContext } from 'contexts/MemberContext'
import BusFormDetails from './BusFormDetails'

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

describe('BusFormDetails bussing pictures', () => {
  it('shows display copies and opens the original in the lightbox', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
    queryState.data = {
      bussingRecords: [
        {
          id: 'br-1',
          bussingPictures: [s3('cloudinary/bussing-pictures/b1.jpg')],
          vehicleRecords: [],
        },
      ],
      bacentas: [{ id: 'b-1', name: 'Test', __typename: 'Bacenta' }],
    }
    wrap(<BusFormDetails />)

    const thumb = screen.getByRole('button', { name: 'View bussing picture 1' })
    expect(thumb.querySelector('img')).toHaveAttribute(
      'src',
      `https://${CDN}/display/cloudinary/bussing-pictures/b1.jpg.webp`
    )
    fireEvent.click(thumb)
    expect(screen.getByAltText('Full size bussing picture')).toHaveAttribute(
      'src',
      `https://${CDN}/cloudinary/bussing-pictures/b1.jpg`
    )
  })
})
