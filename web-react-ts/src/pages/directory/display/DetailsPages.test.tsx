/**
 * Regression coverage for the translation-owned props in the seven directory
 * detail-page wrappers. DisplayChurchDetails has its own behaviour tests; this
 * suite keeps these thin query/context wrappers honest without duplicating it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from 'lib/i18n'
import { ChurchContext } from 'contexts/ChurchContext'
import { MemberContext } from 'contexts/MemberContext'
import DetailsBacenta from './DetailsBacenta'
import DetailsCampus from './DetailsCampus'
import DetailsCouncil from './DetailsCouncil'
import DetailsDenomination from './DetailsDenomination'
import DetailsGovernorship from './DetailsGovernorship'
import DetailsOversight from './DetailsOversight'
import DetailsStream from './DetailsStream'

const useQueryMock = vi.hoisted(() =>
  vi.fn((): { data: unknown; loading: boolean } => ({
    data: undefined,
    loading: false,
  }))
)

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return {
    ...actual,
    useQuery: useQueryMock,
  }
})

vi.mock('components/base-component/ApolloWrapper', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('components/DisplayChurchDetails/DisplayChurchDetails', () => ({
  default: ({
    churchId,
    details,
    leaderTitle,
    assistantAdmins,
  }: {
    churchId: string
    details: { title: string }[]
    leaderTitle: string
    assistantAdmins?: unknown[]
  }) => (
    <section
      data-testid={churchId}
      data-assistant-count={String(assistantAdmins?.length ?? 0)}
    >
      <p>{leaderTitle}</p>
      {details.map((detail) => (
        <p key={detail.title}>{detail.title}</p>
      ))}
    </section>
  ),
}))

vi.mock('hooks/useClickCard', () => ({
  default: () => ({ setChurch: vi.fn() }),
}))

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

const churchContextValue = {
  bacentaId: 'bacenta-details',
  campusId: 'campus-details',
  councilId: 'council-details',
  denominationId: 'denomination-details',
  governorshipId: 'governorship-details',
  oversightId: 'oversight-details',
  streamId: 'stream-details',
  setFilters: vi.fn(),
}

function renderPages() {
  return render(
    <MemoryRouter>
      <ChurchContext.Provider value={churchContextValue as never}>
        <MemberContext.Provider
          value={{ currentUser: { currency: 'GHS' } } as never}
        >
          <DetailsBacenta />
          <DetailsCampus />
          <DetailsCouncil />
          <DetailsDenomination />
          <DetailsGovernorship />
          <DetailsOversight />
          <DetailsStream />
        </MemberContext.Provider>
      </ChurchContext.Provider>
    </MemoryRouter>
  )
}

describe('directory detail-page wrappers i18n', () => {
  it('passes English stat labels and leader titles to the shared detail view', () => {
    renderPages()

    expect(screen.getByTestId('bacenta-details')).toHaveTextContent(
      'Bacenta Leader'
    )
    expect(screen.getByTestId('campus-details')).toHaveTextContent('Members')
    expect(screen.getByTestId('council-details')).toHaveTextContent(
      'Governorships'
    )
    expect(screen.getByTestId('denomination-details')).toHaveTextContent(
      'Lead Pastor'
    )
    expect(screen.getByTestId('governorship-details')).toHaveTextContent(
      'Governor'
    )
    expect(screen.getByTestId('oversight-details')).toHaveTextContent(
      'Oversight Leader'
    )
    expect(screen.getByTestId('stream-details')).toHaveTextContent(
      'Stream Leader'
    )
  })

  it('passes French labels rather than English fallback text', async () => {
    await i18n.changeLanguage('fr')
    renderPages()

    expect(screen.getByTestId('bacenta-details')).toHaveTextContent(
      i18n.t('directory.leaderTitle.bacentaLeader')
    )
    expect(screen.getByTestId('campus-details')).toHaveTextContent(
      i18n.t('shared.churchLevelPlural.Stream')
    )
    expect(screen.getByTestId('council-details')).toHaveTextContent(
      i18n.t('shared.churchLevelPlural.Governorship')
    )
    expect(screen.getByTestId('denomination-details')).toHaveTextContent(
      i18n.t('directory.leaderTitle.leadPastor')
    )
    expect(screen.getByTestId('governorship-details')).toHaveTextContent(
      i18n.t('directory.leaderTitle.governor')
    )
    expect(screen.getByTestId('oversight-details')).toHaveTextContent(
      i18n.t('directory.leaderTitle.oversightLeader')
    )
    expect(screen.getByTestId('stream-details')).toHaveTextContent(
      i18n.t('directory.leaderTitle.streamLeader')
    )
  })

  it('forwards assistantAdmins from query data for all 5 multi-admin levels', () => {
    const churchPayload = {
      name: 'Test',
      history: [],
      governorship: { council: { id: 'c-1' } },
      meetingDay: { day: 'Sunday' },
      services: [],
      rehearsals: [],
      assistantAdmins: [{ id: 'a-1', firstName: 'Esi', lastName: 'Owusu' }],
    }
    useQueryMock.mockReturnValue({
      data: {
        governorships: [churchPayload],
        councils: [churchPayload],
        streams: [churchPayload],
        campuses: [churchPayload],
        oversights: [churchPayload],
        bacentas: [churchPayload],
        denominations: [churchPayload],
      },
      loading: false,
    })

    renderPages()

    for (const testId of [
      'governorship-details',
      'council-details',
      'stream-details',
      'campus-details',
      'oversight-details',
    ]) {
      expect(screen.getByTestId(testId)).toHaveAttribute(
        'data-assistant-count',
        '1'
      )
    }

    useQueryMock.mockReturnValue({ data: undefined, loading: false })
  })
})
