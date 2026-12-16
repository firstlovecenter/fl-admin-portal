import { useContext, useEffect, useState } from 'react'
import { useQuery } from '@apollo/client'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ChevronRight,
  Search,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react'
import { ChurchContext } from 'contexts/ChurchContext'
import { formatChurchLevel } from 'lib/scope-display'
import type { ChurchLevel } from 'global-types'
import { StickyPageHeader } from 'components/shell/StickyPageHeader'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Badge } from 'components/ui/badge'
import { Button } from 'components/ui/button'
import { Card, CardContent } from 'components/ui/card'
import { Input } from 'components/ui/input'
import { Label } from 'components/ui/label'
import { Skeleton } from 'components/ui/skeleton'
import { Switch } from 'components/ui/switch'
import { cn } from 'components/lib/utils'
import {
  LeaderTrendsDirectoryItem,
  SEARCH_LEADERS_FOR_TRENDS,
} from './LeaderTrendsQueries'

const LEVEL_FILTERS: Array<{ value: string; churchLevel?: ChurchLevel }> = [
  { value: 'ALL' },
  { value: 'Oversight', churchLevel: 'Oversight' },
  { value: 'Campus', churchLevel: 'Campus' },
  { value: 'Stream', churchLevel: 'Stream' },
  { value: 'Council', churchLevel: 'Council' },
  { value: 'Governorship', churchLevel: 'Governorship' },
  { value: 'Bacenta', churchLevel: 'Bacenta' },
]

const PAGE_SIZE = 30

const LeaderTrendsHub = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { clickCard } = useContext(ChurchContext)

  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [level, setLevel] = useState('ALL')
  const [includePast, setIncludePast] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setLimit(PAGE_SIZE)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  const { data, loading, error } = useQuery<{
    searchLeadersForTrends?: LeaderTrendsDirectoryItem[]
  }>(SEARCH_LEADERS_FOR_TRENDS, {
    variables: {
      searchKey: debouncedSearch,
      level,
      includePast,
      limit,
      offset: 0,
    },
    fetchPolicy: 'cache-and-network',
  })

  const leaders = data?.searchLeadersForTrends ?? []

  const handleOpenLeader = (leader: LeaderTrendsDirectoryItem) => {
    clickCard({ id: leader.id, __typename: 'Member' })
    navigate(`/member/trends?memberId=${encodeURIComponent(leader.id)}`)
  }

  return (
    <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
      <StickyPageHeader>
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-churches/10 text-churches">
            <TrendingUp className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
              {t('services.leaderTrends.hubTitle')}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t('services.leaderTrends.hubSubtitle')}
            </p>
          </div>
        </div>
      </StickyPageHeader>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 lg:px-6 lg:py-8">
        {/* Search & Filters */}
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('services.leaderTrends.searchPlaceholder')}
                aria-label={t('services.leaderTrends.searchPlaceholder')}
                className="min-h-[44px] pl-9 pr-10"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label={t('services.leaderTrends.clearSearch')}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {LEVEL_FILTERS.map((item) => {
                const active = level === item.value
                const label =
                  item.value === 'ALL'
                    ? t('services.leaderTrends.allLevels')
                    : formatChurchLevel(item.churchLevel!, t)
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setLevel(item.value)
                      setLimit(PAGE_SIZE)
                    }}
                    className={cn(
                      'min-h-[44px] shrink-0 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors',
                      active
                        ? 'border-churches bg-churches text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-accent'
                    )}
                  >
                    {label}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <Label
                htmlFor="include-past-leaders"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                {t('services.leaderTrends.includeFormerLeaders')}
              </Label>
              <Switch
                id="include-past-leaders"
                checked={includePast}
                onCheckedChange={(checked) => {
                  setIncludePast(checked)
                  setLimit(PAGE_SIZE)
                }}
              />
            </div>
          </CardContent>
        </Card>

        {error && (
          <Card className="border-destructive/50">
            <CardContent className="p-4 text-sm text-destructive">
              {error.message}
            </CardContent>
          </Card>
        )}

        {/* Directory List */}
        {loading && leaders.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[...Array(6)].map((_, i) => (
              <Card key={i}>
                <CardContent className="flex items-center gap-3 p-4">
                  <Skeleton className="h-12 w-12 rounded-full shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : leaders.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <UserCheck
                className="h-8 w-8 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                {t('services.leaderTrends.noLeadersFound')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('services.leaderTrends.noLeadersFoundHint')}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {leaders.map((leader) => {
                const initials = `${leader.firstName?.[0] ?? ''}${
                  leader.lastName?.[0] ?? ''
                }`
                const shownChurches = leader.activeChurches.slice(0, 2)
                const overflowCount = Math.max(
                  0,
                  leader.activeChurches.length - shownChurches.length
                )

                return (
                  <button
                    key={leader.id}
                    type="button"
                    onClick={() => handleOpenLeader(leader)}
                    className="group flex min-h-[72px] w-full items-center gap-3.5 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent active:scale-[0.99]"
                  >
                    <Avatar className="h-12 w-12 shrink-0">
                      <AvatarImage
                        src={leader.pictureUrl ?? undefined}
                        alt={leader.nameWithTitle}
                      />
                      <AvatarFallback className="bg-muted text-sm font-semibold text-muted-foreground">
                        {initials}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {leader.nameWithTitle}
                        </p>
                        <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                          {t('services.leaderTrends.tenureCountLabel', {
                            count: leader.tenureCount,
                          })}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {shownChurches.length > 0 ? (
                          <>
                            {shownChurches.map((ch) => (
                              <Badge
                                key={ch.id}
                                variant="secondary"
                                className="max-w-[170px] truncate text-[11px] font-normal"
                              >
                                {ch.level}: {ch.name}
                              </Badge>
                            ))}
                            {overflowCount > 0 && (
                              <Badge variant="outline" className="text-[11px]">
                                +{overflowCount}
                              </Badge>
                            )}
                          </>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[11px] text-muted-foreground"
                          >
                            {t('services.leaderTrends.formerLeaderBadge')}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </button>
                )
              })}
            </div>

            {leaders.length >= limit && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setLimit((prev) => prev + PAGE_SIZE)}
                  className="min-h-[44px]"
                >
                  {t('services.leaderTrends.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

export default LeaderTrendsHub
