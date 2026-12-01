import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from 'lib/i18n'
import useArrivalsExport from 'pages/arrivals/utils/useArrivalsExport'
import useCanExportArrivals from 'pages/arrivals/utils/useCanExportArrivals'

import ArrivalsReportPage from './ArrivalsReportPage'
import ArrivalsSubChurchesReportPage from './ArrivalsSubChurchesReportPage'

// SYN-294 — a role scope the API refuses (e.g. a Stream arrivals counter)
// must not fire the export request, and must explain why nothing loads.
vi.mock('pages/arrivals/utils/useCanExportArrivals', () => ({
  default: vi.fn(),
}))
vi.mock('pages/arrivals/utils/useArrivalsExport', () => ({
  default: vi.fn(() => ({ payload: null, loading: false, error: null })),
}))
const scope = vi.hoisted(() => ({ churchType: 'Stream' }))
vi.mock('contexts/ChurchRoleScopeContext', () => ({
  useChurchRoleScope: () => ({
    selectedScope: {
      ...scope,
      key: 'arrivalsCounterStream:stream-1',
      authRole: 'arrivalsCounterStream',
      churchId: 'stream-1',
      churchName: 'Test Stream',
      roleName: 'arrivalsCounter',
      roleDisplayName: 'Stream Arrivals Counter',
    },
  }),
}))
vi.mock('hooks/useSelectedArrivalDate', () => ({
  default: () => ({ arrivalDate: '2026-11-29', dateLabel: '29 Nov 2026' }),
}))
vi.mock('components/ArrivalDateSelector/ArrivalDateSelector', () => ({
  default: () => <div />,
}))

const mockedCanExport = vi.mocked(useCanExportArrivals)
const mockedExport = vi.mocked(useArrivalsExport)

const renderPage = (ui: JSX.Element) =>
  render(<MemoryRouter>{ui}</MemoryRouter>)

describe('Arrivals report pages (SYN-294)', () => {
  afterEach(cleanup)

  beforeEach(async () => {
    scope.churchType = 'Stream'
    await i18n.changeLanguage('en')
  })

  describe('ArrivalsReportPage', () => {
    it('skips the export and explains when the scope role cannot export', () => {
      mockedCanExport.mockReturnValue(false)
      renderPage(<ArrivalsReportPage />)

      // SYN-294 — gated per church: the scope's level AND its church.
      expect(mockedCanExport).toHaveBeenCalledWith('Stream', 'stream-1')
      expect(mockedExport).toHaveBeenCalledWith(null, 'stream-1', '2026-11-29')
      expect(
        screen.getByText(i18n.t('reports.arrivals.notPermittedScope'))
      ).toBeInTheDocument()
    })

    it('keeps the unavailable-level message for a non-download scope', () => {
      scope.churchType = 'Bacenta'
      mockedCanExport.mockReturnValue(false)
      renderPage(<ArrivalsReportPage />)

      expect(mockedCanExport).toHaveBeenCalledWith(null, 'stream-1')
      expect(mockedExport).toHaveBeenCalledWith(null, 'stream-1', '2026-11-29')
      expect(
        screen.getByText(i18n.t('reports.arrivals.unavailableScope'))
      ).toBeInTheDocument()
      expect(
        screen.queryByText(i18n.t('reports.arrivals.notPermittedScope'))
      ).not.toBeInTheDocument()
    })

    it('requests the export when the scope role can export', () => {
      mockedCanExport.mockReturnValue(true)
      renderPage(<ArrivalsReportPage />)

      expect(mockedExport).toHaveBeenCalledWith(
        'Stream',
        'stream-1',
        '2026-11-29'
      )
      expect(
        screen.queryByText(i18n.t('reports.arrivals.notPermittedScope'))
      ).not.toBeInTheDocument()
    })
  })

  describe('ArrivalsSubChurchesReportPage', () => {
    it('skips the export and explains when the scope role cannot export', () => {
      mockedCanExport.mockReturnValue(false)
      renderPage(<ArrivalsSubChurchesReportPage />)

      // SYN-294 — gated per church: the scope's level AND its church.
      expect(mockedCanExport).toHaveBeenCalledWith('Stream', 'stream-1')
      expect(mockedExport).toHaveBeenCalled()
      for (const call of mockedExport.mock.calls) {
        expect(call[0]).toBeNull()
      }
      expect(
        screen.getByText(i18n.t('reports.arrivals.notPermittedScope'))
      ).toBeInTheDocument()
    })

    it('requests the export when the scope role can export', () => {
      mockedCanExport.mockReturnValue(true)
      renderPage(<ArrivalsSubChurchesReportPage />)

      expect(mockedExport).toHaveBeenLastCalledWith(
        'Stream',
        'stream-1',
        '2026-11-29',
        'Governorship'
      )
      expect(
        screen.queryByText(i18n.t('reports.arrivals.notPermittedScope'))
      ).not.toBeInTheDocument()
    })
  })
})
