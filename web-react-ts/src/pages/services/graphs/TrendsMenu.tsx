import { ReactNode, useContext } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BarChart3, ChevronRight, Download, Sparkles, UserCheck } from 'lucide-react'
import { ChurchContext } from 'contexts/ChurchContext'
import { useChurchRoleScope } from 'contexts/ChurchRoleScopeContext'
import { MemberContext } from 'contexts/MemberContext'
import RoleView from 'auth/RoleView'
import { permitAdmin, permitLeaderAdmin } from 'permission-utils'
import { cn } from 'components/lib/utils'
import { StickyPageHeader } from 'components/shell/StickyPageHeader'
import { ChurchIdAndName } from 'global-types'

const GRAPHS_TYPES = new Set<string>([
  'Bacenta',
  'Governorship',
  'Council',
  'Stream',
  'Campus',
  'Oversight',
  'Denomination',
])

const QUICK_FACTS_TYPES = new Set<string>([
  'Bacenta',
  'Governorship',
  'Stream',
  'Council',
  'Campus',
])

const DOWNLOAD_MEMBERSHIP_TYPES = new Set<string>([
  'Bacenta',
  'Governorship',
  'Council',
  'Stream',
  'Campus',
  'Oversight',
])

const TrendsMenu = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const { clickCard } = useContext(ChurchContext)
  const { currentUser } = useContext(MemberContext)
  const { selectedScope } = useChurchRoleScope()

  const rawState = location.state as Record<string, unknown> | null
  const rawOverride = rawState?.overrideChurch as ChurchIdAndName | undefined
  const navOverride: ChurchIdAndName | null =
    rawOverride &&
    typeof rawOverride.id === 'string' &&
    typeof rawOverride.__typename === 'string'
      ? rawOverride
      : null

  const fallbackChurch = currentUser?.currentChurch
  const focusChurch: ChurchIdAndName | null =
    navOverride ??
    (selectedScope
      ? {
          id: selectedScope.churchId,
          name: selectedScope.churchName,
          __typename: selectedScope.churchType,
        }
      : fallbackChurch?.id && fallbackChurch?.__typename
      ? {
          id: fallbackChurch.id,
          name: fallbackChurch.name,
          __typename: fallbackChurch.__typename,
        }
      : null)

  const churchType = focusChurch?.__typename
  const routeSlug = churchType?.toLowerCase()

  const handleNavigate = (path: string) => {
    if (!focusChurch) return
    clickCard(focusChurch)
    navigate(path)
  }

  const showGraphs = !!churchType && GRAPHS_TYPES.has(churchType)
  const showQuickFacts = !!churchType && QUICK_FACTS_TYPES.has(churchType)
  const showDownload = !!churchType && DOWNLOAD_MEMBERSHIP_TYPES.has(churchType)

  return (
    <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
      <StickyPageHeader>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {focusChurch && `${focusChurch.name} `}
          <span className="text-churches">{t('services.trends.title')}</span>
        </h1>
        {focusChurch && (
          <p className="text-sm text-muted-foreground">
            {t('services.trends.subtitle')}
          </p>
        )}
      </StickyPageHeader>

      <main className="mx-auto max-w-6xl px-4 py-5 lg:px-6 lg:py-8">
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[1fr_360px] lg:items-start">
          {/* Left — menu list */}
          <div className="space-y-3">
            {!focusChurch ? (
              <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
                {t('services.trends.noChurch')}
              </div>
            ) : (
              <div className="space-y-3">
                {showGraphs && (
                  <MenuCard
                    icon={<BarChart3 className="h-5 w-5" />}
                    accent="bg-churches/10 text-churches"
                    title={t('services.trends.last4Weeks')}
                    description={t('services.trends.last4WeeksDescription')}
                    onClick={() => handleNavigate(`/${routeSlug}/graphs`)}
                  />
                )}

                {showQuickFacts && (
                  <MenuCard
                    icon={<Sparkles className="h-5 w-5" />}
                    accent="bg-campaigns/10 text-campaigns"
                    title={t('services.trends.quickFacts')}
                    description={t('services.trends.quickFactsDescription')}
                    onClick={() =>
                      handleNavigate(`/quick-facts/this-month/${routeSlug}`)
                    }
                  />
                )}

                {showDownload && (
                  <RoleView roles={permitLeaderAdmin('Bacenta')}>
                    <MenuCard
                      icon={<Download className="h-5 w-5" />}
                      accent="bg-banking/10 text-banking"
                      title={t('services.trends.downloadMembership')}
                      description={t(
                        'services.trends.downloadMembershipDescription'
                      )}
                      onClick={() =>
                        handleNavigate(
                          `/download-reports/${routeSlug}/membership`
                        )
                      }
                    />
                  </RoleView>
                )}
              </div>
            )}

            <RoleView roles={permitAdmin('Oversight')}>
              <MenuCard
                icon={<UserCheck className="h-5 w-5" />}
                accent="bg-churches/10 text-churches"
                title={t('services.trends.leaderTrends')}
                description={t('services.trends.leaderTrendsDescription')}
                onClick={() => navigate('/trends/leaders')}
              />
            </RoleView>
          </div>

          {/* Right — intentional negative space */}
          <div className="hidden lg:block" aria-hidden="true" />
        </div>
      </main>
    </div>
  )
}

type MenuCardProps = {
  icon: ReactNode
  accent: string
  title: string
  description: string
  onClick: () => void
}

const MenuCard = ({
  icon,
  accent,
  title,
  description,
  onClick,
}: MenuCardProps) => (
  <button
    type="button"
    onClick={onClick}
    className="group flex w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent active:scale-[0.99] min-h-[64px]"
  >
    <div
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
        accent
      )}
    >
      {icon}
    </div>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground truncate">{description}</p>
    </div>
    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
  </button>
)

export default TrendsMenu
