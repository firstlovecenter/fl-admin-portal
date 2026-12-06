import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ChurchContext } from 'contexts/ChurchContext'
import { HigherChurch } from 'global-types'
import DisplayChurchList from './DisplayChurchList'

vi.mock('hooks/useSetUserChurch', () => ({
  default: () => ({ setUserFinancials: vi.fn() }),
}))

vi.mock('./CloudinaryImage', () => ({
  default: () => <div />,
}))

afterEach(() => {
  cleanup()
})

const makeChurch = (overrides: Partial<HigherChurch> = {}): HigherChurch =>
  ({
    __typename: 'Governorship',
    id: 'gov-1',
    name: 'Grace Gov',
    leader: {
      __typename: 'Member',
      id: 'l-1',
      firstName: 'Ama',
      lastName: 'Leader',
    },
    memberCount: 25,
    history: [],
    ...overrides,
  } as HigherChurch)

describe('DisplayChurchList multi-admin summary', () => {
  it('shows Primary Admin and (+N) when assistantAdmins are present', () => {
    render(
      <MemoryRouter>
        <ChurchContext.Provider value={{ clickCard: vi.fn() } as never}>
          <DisplayChurchList
            churchType="Governorship"
            data={[
              makeChurch({
                admin: {
                  __typename: 'Member',
                  id: 'a-1',
                  firstName: 'Kofi',
                  lastName: 'Admin',
                } as never,
                assistantAdmins: [
                  { id: 'a-2', firstName: 'Esi', lastName: 'Two' },
                  { id: 'a-3', firstName: 'Yaw', lastName: 'Three' },
                ] as never,
              }),
            ]}
          />
        </ChurchContext.Provider>
      </MemoryRouter>
    )

    expect(screen.getByText(/\| Admin: Kofi Admin \(\+2\)/)).toBeInTheDocument()
  })

  it('falls back to Assistant Admins when Primary Admin is absent', () => {
    render(
      <MemoryRouter>
        <ChurchContext.Provider value={{ clickCard: vi.fn() } as never}>
          <DisplayChurchList
            churchType="Governorship"
            data={[
              makeChurch({
                admin: undefined,
                assistantAdmins: [
                  { id: 'a-2', firstName: 'Esi', lastName: 'Two' },
                  { id: 'a-3', firstName: 'Yaw', lastName: 'Three' },
                ] as never,
              }),
            ]}
          />
        </ChurchContext.Provider>
      </MemoryRouter>
    )

    expect(screen.getByText(/\| Admin: Esi Two \(\+1\)/)).toBeInTheDocument()
  })
})
