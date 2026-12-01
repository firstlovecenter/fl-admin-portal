import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from 'lib/i18n'

import DownloadArrivalsButton from './DownloadArrivalsButton'
import useCanExportArrivals from './utils/useCanExportArrivals'

vi.mock('./utils/useCanExportArrivals', () => ({ default: vi.fn() }))
vi.mock('hooks/useSelectedArrivalDate', () => ({
  default: () => ({ arrivalDate: '2026-11-29' }),
}))

const mockedCanExport = vi.mocked(useCanExportArrivals)

describe('DownloadArrivalsButton (SYN-294)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('renders nothing when the user cannot export at this level', () => {
    mockedCanExport.mockReturnValue(false)
    const { container } = render(
      <DownloadArrivalsButton level="Stream" churchId="stream-1" />
    )
    expect(container).toBeEmptyDOMElement()
    // SYN-294 — gated per church: the level AND this button's church.
    expect(mockedCanExport).toHaveBeenCalledWith('Stream', 'stream-1')
  })

  it('renders the download button when the user can export', () => {
    mockedCanExport.mockReturnValue(true)
    render(<DownloadArrivalsButton level="Council" churchId="council-1" />)
    expect(
      screen.getByRole('button', {
        name: i18n.t('arrivals.download.listAriaLabel'),
      })
    ).toBeEnabled()
    expect(mockedCanExport).toHaveBeenCalledWith('Council', 'council-1')
  })
})
