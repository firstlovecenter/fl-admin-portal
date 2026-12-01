import { useContext, useEffect, useState, type ReactNode } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { HelpCircle, Menu, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MemberContext } from 'contexts/MemberContext'
import { cn } from 'components/lib/utils'
import { Sidebar } from './Sidebar'
import { MobileNav } from './MobileNav'
import { BackButton } from './BackButton'
import SearchPalette from './SearchPalette'
import { HelpDrawer } from './help/HelpDrawer'
import { GuidedTour } from './help/GuidedTour'
import { hasCompletedTour } from './help/help-registry'

interface AppShellProps {
  children: ReactNode
  title?: string
  subtitle?: string
  userName?: string
  userImageUrl?: string
}

const FLOATING_HELP_HIDDEN_PREFIXES = [
  '/ai-assistant',
  '/maps',
  '/shepherding-control',
]

const shouldShowMobileHelpWidget = (pathname: string) =>
  !FLOATING_HELP_HIDDEN_PREFIXES.some((prefix) =>
    pathname.toLowerCase().startsWith(prefix)
  )

const RouterPathnameReader = ({
  children,
}: {
  children: (pathname: string) => ReactNode
}) => {
  const { pathname } = useLocation()
  return <>{children(pathname)}</>
}

const isEditableTarget = (target: EventTarget | null) => {
  const el = target as HTMLElement | null
  return Boolean(
    el?.isContentEditable ||
      el?.tagName === 'INPUT' ||
      el?.tagName === 'TEXTAREA' ||
      el?.tagName === 'SELECT'
  )
}

/**
 * Responsive shell:
 * - Desktop (md+): Aceternity-style sidebar (open by default, manual toggle) + main content area
 * - Mobile (<md): floating PanelLeft toggle → Sheet drawer
 *
 * SidebarProvider / SidebarInset removed — they were adding CSS variable offsets
 * that caused layout jank. Simple `flex h-screen` is the ground truth now.
 */
export const AppShell = ({
  children,
  userName,
  userImageUrl,
}: AppShellProps) => {
  const { t } = useTranslation()
  const memberContext = useContext(MemberContext)
  const currentUser = memberContext?.currentUser
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)

  // Global shortcuts: Cmd/Ctrl+K for search palette, '?' for contextual help.
  // Skip when the user is typing in a form field so we don't hijack edits.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return

      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setSearchOpen(true)
        return
      }

      if (event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        setHelpOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Launch the guided tour once for first-time signed-in users.
  useEffect(() => {
    const userId = currentUser?.id
    if (!userId || hasCompletedTour(userId)) return
    const timer = window.setTimeout(() => {
      setTourOpen(true)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [currentUser?.id])

  const openSearch = () => setSearchOpen(true)
  const openHelp = () => setHelpOpen(true)
  const startTour = () => setTourOpen(true)
  const inRouter = useInRouterContext()

  const renderContentColumn = (pathname: string) => {
    const showFloatingHelp = shouldShowMobileHelpWidget(pathname)

    return (
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {/* PWA back button — only renders in standalone mode */}
        <BackButton className="absolute left-3 top-3 z-20 md:hidden" />

        {/* High-contrast mobile nav toggle — stands alone in top-right */}
        <div className="absolute right-3 top-3 z-20 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="flex size-11 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-md ring-1 ring-black/5 backdrop-blur-md transition-all hover:bg-accent active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:ring-white/10"
            aria-label={
              mobileOpen ? t('nav.closeNavigation') : t('nav.openNavigation')
            }
          >
            {mobileOpen ? (
              <X className="size-5" />
            ) : (
              <Menu className="size-5" />
            )}
          </button>
        </div>

        <main
          className={cn(
            'flex-1 overflow-y-auto',
            showFloatingHelp && 'pb-20 md:pb-0'
          )}
        >
          {children}
        </main>

        {/* Compact floating Help widget on mobile — auto-hidden on full-bleed / composer routes */}
        {showFloatingHelp && (
          <button
            type="button"
            data-tour="shell-help-trigger"
            data-tour-floating-help="true"
            onClick={openHelp}
            className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-4 z-30 flex size-11 items-center justify-center rounded-full border border-border/80 bg-card/90 text-brand shadow-lg ring-1 ring-black/5 backdrop-blur-md transition-all hover:bg-accent active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:ring-white/10 md:hidden"
            aria-label={t('nav.openHelp')}
          >
            <HelpCircle className="size-5" />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop sidebar */}
      <div className="hidden shrink-0 md:block">
        <Sidebar
          userName={userName}
          userImageUrl={userImageUrl}
          onOpenSearch={openSearch}
          onOpenHelp={openHelp}
        />
      </div>

      {/* Content column */}
      {inRouter ? (
        <RouterPathnameReader>{renderContentColumn}</RouterPathnameReader>
      ) : (
        renderContentColumn(
          typeof window !== 'undefined' ? window.location.pathname : ''
        )
      )}

      {/* Mobile sheet nav */}
      <MobileNav
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        userName={userName}
        userImageUrl={userImageUrl}
        onOpenSearch={openSearch}
        onOpenHelp={openHelp}
        tourActive={tourOpen}
      />

      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />

      <HelpDrawer
        open={helpOpen}
        onOpenChange={setHelpOpen}
        onStartTour={startTour}
        onOpenSearch={openSearch}
      />

      <GuidedTour
        open={tourOpen}
        onOpenChange={setTourOpen}
        onMobileNavOpenChange={setMobileOpen}
      />
    </div>
  )
}
