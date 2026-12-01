import { useContext, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  Building2,
  Compass,
  HelpCircle,
  Lightbulb,
  Search,
  Sparkles,
} from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from 'components/ui/sheet'
import { Button } from 'components/ui/button'
import { Input } from 'components/ui/input'
import { cn } from 'components/lib/utils'
import { MemberContext } from 'contexts/MemberContext'
import { useOptionalChurchRoleScope } from 'contexts/ChurchRoleScopeContext'
import { formatChurchLevel, getRoleRelationLabel } from 'lib/scope-display'
import {
  getPageHelpForPath,
  getVisibleHelpActions,
  searchHelpActions,
  type HelpAction,
} from './help-registry'

interface HelpDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onStartTour: () => void
  onOpenSearch: () => void
}

const HighlightedSnippet = ({
  text,
  query,
}: {
  text: string
  query: string
}) => {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((term) => term.length > 0)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

  if (!terms.length) return <>{text}</>

  const regex = new RegExp(`(${terms.join('|')})`, 'gi')
  const parts = text.split(regex)

  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="rounded-xs bg-primary/15 px-0.5 font-medium text-foreground"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  )
}

const ActionRow = ({
  action,
  onSelect,
  matchedSnippet,
  query,
}: {
  action: HelpAction
  onSelect: (to: string) => void
  matchedSnippet?: string
  query?: string
}) => {
  const { t } = useTranslation()
  const Icon = action.icon
  return (
    <button
      type="button"
      onClick={() => onSelect(action.to)}
      className="group flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground group-hover:bg-background">
        <Icon className={cn('size-4', action.accentClass)} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {t(action.titleKey)}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {t(action.descriptionKey)}
        </p>
        {matchedSnippet && (
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground/90">
            <span className="font-medium text-primary/80">
              {t('shell.help.foundOnPage')}:
            </span>{' '}
            <HighlightedSnippet text={matchedSnippet} query={query ?? ''} />
          </p>
        )}
      </div>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </button>
  )
}

export const HelpDrawer = ({
  open,
  onOpenChange,
  onStartTour,
  onOpenSearch,
}: HelpDrawerProps) => {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const memberContext = useContext(MemberContext)
  const currentUser = memberContext?.currentUser
  const scopeContext = useOptionalChurchRoleScope()
  const selectedScope = scopeContext?.selectedScope

  const [query, setQuery] = useState('')

  const pageHelp = useMemo(
    () => getPageHelpForPath(location.pathname),
    [location.pathname]
  )

  const visibleActions = useMemo(
    () => getVisibleHelpActions(currentUser?.roles),
    [currentUser?.roles]
  )

  const topLevelActions = useMemo(
    () => visibleActions.filter((action) => !action.isSubPage),
    [visibleActions]
  )

  const relatedActions = useMemo(() => {
    const byId = new Map(visibleActions.map((a) => [a.id, a]))
    return pageHelp.relatedActionIds
      .map((id) => byId.get(id))
      .filter((a): a is HelpAction => Boolean(a))
  }, [pageHelp.relatedActionIds, visibleActions])

  const searchResults = useMemo(
    () => searchHelpActions(visibleActions, query, t, i18n),
    [visibleActions, query, t, i18n]
  )

  const handleNavigate = (to: string) => {
    onOpenChange(false)
    setQuery('')
    navigate(to)
  }

  const handleStartTour = () => {
    onOpenChange(false)
    onStartTour()
  }

  const handleOpenSearch = () => {
    onOpenChange(false)
    onOpenSearch()
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('')
        onOpenChange(next)
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5 pr-6">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <HelpCircle className="size-4" />
            </div>
            <div className="min-w-0">
              <SheetTitle className="text-base leading-tight">
                {t('shell.help.title')}
              </SheetTitle>
              <SheetDescription className="text-xs">
                {t('shell.help.subtitle')}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Quick filter inside Help */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('shell.help.filterPlaceholder')}
              aria-label={t('shell.help.filterPlaceholder')}
              className="pl-9 text-sm"
            />
          </div>

          {query.trim() ? (
            <section aria-label={t('shell.help.matchingTasks')}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('shell.help.matchingTasks')}
              </h3>
              {searchResults.length > 0 ? (
                <div className="space-y-1">
                  {searchResults.map(({ action, matchedSnippet }) => (
                    <ActionRow
                      key={action.id}
                      action={action}
                      matchedSnippet={matchedSnippet}
                      query={query}
                      onSelect={handleNavigate}
                    />
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                  {t('shell.help.noMatchingTasks', { query: query.trim() })}
                </p>
              )}
            </section>
          ) : (
            <>
              {/* Active Church & Role Scope */}
              {selectedScope && (
                <section className="rounded-xl border border-border bg-muted/40 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Building2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t('shell.help.currentScopeLabel')}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-foreground">
                        {selectedScope.churchName} ·{' '}
                        {formatChurchLevel(selectedScope.churchType, t)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {getRoleRelationLabel(
                          selectedScope.authRole,
                          selectedScope.roleName,
                          t
                        )}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {t('shell.help.currentScopeHint')}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* Contextual "On this page" guide */}
              <section className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
                  <Lightbulb className="size-3.5" />
                  <span>{t('shell.help.onThisPage')}</span>
                </div>
                <h3 className="mt-1.5 text-sm font-semibold text-foreground">
                  {t(pageHelp.titleKey)}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t(pageHelp.summaryKey)}
                </p>
                {pageHelp.tipKeys.length > 0 && (
                  <ul className="mt-3 space-y-1.5 border-t border-border/60 pt-3">
                    {pageHelp.tipKeys.map((tipKey) => (
                      <li
                        key={tipKey}
                        className="flex items-start gap-2 text-xs leading-relaxed text-foreground/85"
                      >
                        <span
                          aria-hidden
                          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"
                        />
                        <span>{t(tipKey)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Suggested next steps for this page */}
              {relatedActions.length > 0 && (
                <section>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('shell.help.quickJumps')}
                  </h3>
                  <div className="space-y-1">
                    {relatedActions.map((action) => (
                      <ActionRow
                        key={action.id}
                        action={action}
                        onSelect={handleNavigate}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Full directory of available pages */}
              {topLevelActions.length > 0 && (
                <section>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('shell.help.allPages')}
                  </h3>
                  <div className="space-y-1">
                    {topLevelActions.map((action) => (
                      <ActionRow
                        key={action.id}
                        action={action}
                        onSelect={handleNavigate}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <SheetFooter className="border-t border-border bg-muted/20 px-5 py-3.5 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleStartTour}
            className="flex-1 gap-1.5"
          >
            <Compass className="size-4" />
            {t('shell.help.replayTour')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleOpenSearch}
            className="flex-1 gap-1.5"
          >
            <Sparkles className="size-4" />
            {t('shell.help.openSearch')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
