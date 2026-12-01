import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from 'lib/i18n'
import { MemberContext } from 'contexts/MemberContext'
import {
  filterHelpActions,
  getPageHelpForPath,
  getTourStepsForUser,
  getVisibleHelpActions,
  hasCompletedTour,
  markTourCompleted,
  searchHelpActions,
} from './help-registry'
import { HelpDrawer } from './HelpDrawer'
import { GuidedTour } from './GuidedTour'

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

describe('help-registry', () => {
  it('filters actions by user roles (hides unrelated modules for arrivals counter)', () => {
    const arrivalsActions = getVisibleHelpActions(['arrivalsCounterStream'])
    const ids = arrivalsActions.map((a) => a.id)

    expect(ids).toContain('home')
    expect(ids).toContain('arrivals')
    expect(ids).toContain('settings')
    expect(ids).not.toContain('members')
    expect(ids).not.toContain('services')
    expect(ids).not.toContain('accounts')
  })

  it('shows accounts only when user holds both fishers and Council/Campus role', () => {
    const leaderOnly = getVisibleHelpActions(['leaderCampus']).map((a) => a.id)
    expect(leaderOnly).not.toContain('accounts')

    const fishersAndCampus = getVisibleHelpActions([
      'fishers',
      'leaderCampus',
    ]).map((a) => a.id)
    expect(fishersAndCampus).toContain('accounts')
  })

  it('matches natural-language keywords in filterHelpActions', () => {
    const visible = getVisibleHelpActions(['leaderBacenta'])
    const offeringMatches = filterHelpActions(visible, 'offering', i18n.t)
    expect(offeringMatches.map((a) => a.id)).toContain('services')

    const busMatches = filterHelpActions(visible, 'bussing', i18n.t)
    expect(busMatches.map((a) => a.id)).toContain('arrivals')
  })

  it('searches any word from the actual page copy and returns a matched snippet', () => {
    // "countdown" / "vehicle" / "bussing" appear inside arrivals page strings;
    // "deposit" / "approvals" appear inside accounts page strings.
    const campusFishers = getVisibleHelpActions(['fishers', 'leaderCampus'])
    const approvalResults = searchHelpActions(
      campusFishers,
      'approval',
      i18n.t,
      i18n
    )
    const accountsHit = approvalResults.find((r) => r.action.id === 'accounts')
    expect(accountsHit).toBeDefined()
    expect(accountsHit?.matchedSnippet).toBeTruthy()
  })

  it('never leaks words from pages the user is not authorised to access', () => {
    // A Bacenta leader cannot access Accounts
    const bacentaVisible = getVisibleHelpActions(['leaderBacenta'])
    const approvalResults = searchHelpActions(
      bacentaVisible,
      'approval',
      i18n.t,
      i18n
    )
    expect(approvalResults.map((r) => r.action.id)).not.toContain('accounts')
  })

  it('indexes page copy in the active locale when language switches', async () => {
    await i18n.changeLanguage('fr')
    const visible = getVisibleHelpActions(['leaderBacenta'])
    // French word from the settings or arrivals pages
    const frResults = searchHelpActions(visible, 'notifications', i18n.t, i18n)
    expect(frResults.map((r) => r.action.id)).toContain('settings')
  })

  it('returns contextual page help for known routes and falls back gracefully', () => {
    expect(getPageHelpForPath('/arrivals/bacenta').id).toBe('arrivals')
    expect(getPageHelpForPath('/services').id).toBe('services')
    expect(getPageHelpForPath('/unknown/route').id).toBe('general')
  })

  it('builds role-appropriate tour steps including scope step when options exist', () => {
    const withoutScope = getTourStepsForUser(['leaderBacenta'], false)
    expect(withoutScope.map((s) => s.id)).not.toContain('scope')

    const withScope = getTourStepsForUser(['adminCampus'], true)
    expect(withScope.map((s) => s.id)).toContain('scope')
    expect(withScope[0].titleKey).toBe('shell.tour.welcome.admin.title')
  })

  it('persists tour completion per user id', () => {
    expect(hasCompletedTour('user-1')).toBe(false)
    markTourCompleted('user-1')
    expect(hasCompletedTour('user-1')).toBe(true)
    expect(hasCompletedTour('user-2')).toBe(false)
  })
})

describe('HelpDrawer', () => {
  it('renders contextual guidance for the current route and filters tasks', () => {
    const onStartTour = vi.fn()
    const onOpenSearch = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <MemoryRouter initialEntries={['/arrivals']}>
        <MemberContext.Provider
          value={{
            currentUser: { id: 'u-1', roles: ['leaderBacenta'] },
          } as never}
        >
          <HelpDrawer
            open
            onOpenChange={onOpenChange}
            onStartTour={onStartTour}
            onOpenSearch={onOpenSearch}
          />
        </MemberContext.Provider>
      </MemoryRouter>
    )

    expect(screen.getByText('Navigation Guide')).toBeInTheDocument()
    expect(screen.getByText('On this page')).toBeInTheDocument()
    expect(screen.getAllByText('Arrivals & Bussing').length).toBeGreaterThan(0)

    const filterInput = screen.getByPlaceholderText(
      /Search any word from your pages/i
    )
    fireEvent.change(filterInput, { target: { value: 'offering' } })
    expect(screen.getByText('Services & Banking')).toBeInTheDocument()

    // Search a word that lives inside page copy rather than the page title
    fireEvent.change(filterInput, { target: { value: 'whatsapp' } })
    expect(screen.getAllByText(/Found on page/i).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /Take guided tour/i }))
    expect(onStartTour).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('GuidedTour', () => {
  it('steps through the tour and marks completion on finish', () => {
    const onOpenChange = vi.fn()

    render(
      <MemberContext.Provider
        value={{
          currentUser: { id: 'tour-user', roles: ['leaderBacenta'] },
        } as never}
      >
        <GuidedTour open onOpenChange={onOpenChange} />
      </MemberContext.Provider>
    )

    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Next/i }))
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Back/i }))
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Skip$/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(hasCompletedTour('tour-user')).toBe(true)
  })

  it('opens MobileNav on mobile viewports for drawer targets and picks the visible target over hidden desktop duplicates', () => {
    const originalWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 390,
    })

    const onOpenChange = vi.fn()
    const onMobileNavOpenChange = vi.fn()

    // Hidden desktop sidebar element appears FIRST in DOM (0x0 rect)
    const hiddenDesktop = document.createElement('div')
    hiddenDesktop.setAttribute('data-tour', 'shell-search')
    hiddenDesktop.getBoundingClientRect = () =>
      ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 } as DOMRect)

    // Visible mobile drawer element appears SECOND in DOM
    const visibleMobile = document.createElement('div')
    visibleMobile.setAttribute('data-tour', 'shell-search')
    visibleMobile.getBoundingClientRect = () =>
      ({
        top: 72,
        left: 12,
        width: 240,
        height: 44,
        right: 252,
        bottom: 116,
      } as DOMRect)

    document.body.appendChild(hiddenDesktop)
    document.body.appendChild(visibleMobile)

    try {
      render(
        <MemberContext.Provider
          value={{
            currentUser: { id: 'mobile-user', roles: ['leaderBacenta'] },
          } as never}
        >
          <GuidedTour
            open
            onOpenChange={onOpenChange}
            onMobileNavOpenChange={onMobileNavOpenChange}
          />
        </MemberContext.Provider>
      )

      // Welcome step keeps mobile drawer closed
      expect(onMobileNavOpenChange).toHaveBeenLastCalledWith(false)

      // Step 2: Search -> opens mobile drawer and spotlights visible mobile element
      fireEvent.click(screen.getByRole('button', { name: /Next/i }))
      expect(onMobileNavOpenChange).toHaveBeenLastCalledWith(true)

      // Spotlight ring should be rendered (meaning it skipped hiddenDesktop and found visibleMobile)
      const dialog = screen.getByRole('dialog')
      expect(dialog.querySelector('.ring-primary')).not.toBeNull()

      // Closing tour closes the mobile drawer too
      fireEvent.click(screen.getByRole('button', { name: /^Skip$/i }))
      expect(onMobileNavOpenChange).toHaveBeenLastCalledWith(false)
    } finally {
      hiddenDesktop.remove()
      visibleMobile.remove()
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: originalWidth,
      })
    }
  })
})
