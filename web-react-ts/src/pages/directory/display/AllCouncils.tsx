import { useQuery } from '@apollo/client'
import RoleView from 'auth/RoleView'
import ApolloWrapper from 'components/base-component/ApolloWrapper'
import { StickyPageHeader } from 'components/shell/StickyPageHeader'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Badge } from 'components/ui/badge'
import { Button } from 'components/ui/button'
import { Card, CardContent } from 'components/ui/card'
import { Input } from 'components/ui/input'
import { StatCard } from 'components/ui/stat-card'
import { ChurchContext } from 'contexts/ChurchContext'
import {
  Building2,
  ChevronRight,
  Layers,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { permitAdmin } from 'permission-utils'
import { GET_STREAM_COUNCILS } from 'queries/ListQueries'
import { ChangeEvent, useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

type CouncilRow = {
  id: string
  name: string
  memberCount: number
  governorshipCount: number
  __typename?: 'Council'
  leader?: {
    id: string
    firstName: string
    lastName: string
    pictureUrl?: string
  } | null
  admin?: {
    id: string
    firstName: string
    lastName: string
  } | null
}

type StreamLeader = {
  id: string
  firstName?: string
  lastName?: string
  fullName?: string
  pictureUrl?: string
}

const formatCount = (n: number) => n.toLocaleString('en-GH')

const DisplayAllCouncils = () => {
  const { t } = useTranslation()
  const { clickCard, streamId } = useContext(ChurchContext)
  const [search, setSearch] = useState('')

  const { data, loading, error } = useQuery(GET_STREAM_COUNCILS, {
    variables: { id: streamId },
  })

  const stream = data?.streams?.[0]
  const councils: CouncilRow[] = stream?.councils ?? []

  const term = search.trim().toLowerCase()

  const filtered = useMemo(() => {
    if (!term) return councils
    return councils.filter((c) => {
      const haystack = [
        c.name ?? '',
        c.leader?.firstName ?? '',
        c.leader?.lastName ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [councils, term])

  const handleSearch = (e: ChangeEvent<HTMLInputElement>) =>
    setSearch(e.target.value)

  return (
    <ApolloWrapper loading={loading} data={data} error={error}>
      <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
        <StickyPageHeader bare>
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 py-3 pl-16 pr-16 md:px-4 lg:px-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('directory.list.eyebrow')}
              </p>
              <h1 className="truncate text-2xl font-bold tracking-tight text-foreground lg:text-3xl">
                {stream?.name ? `${stream.name} ` : ''}
                <span className="text-members">
                  {t('shared.churchLevelPlural.Council')}
                </span>
              </h1>
            </div>
            <RoleView roles={permitAdmin('Stream')} directoryLock>
              <Link to="/council/addcouncil" className="shrink-0">
                <Button size="sm" className="h-11 gap-2">
                  <Plus className="size-4" />
                  <span className="hidden sm:inline">
                    {t('directory.list.add', {
                      level: t('shared.churchLevel.Council'),
                    })}
                  </span>
                  <span className="sm:hidden">
                    {t('directory.list.addShort')}
                  </span>
                </Button>
              </Link>
            </RoleView>
          </div>
          <div className="border-t border-border lg:hidden">
            <div className="mx-auto max-w-6xl px-4 py-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  className="h-11 pl-9"
                  placeholder={t('directory.list.searchCouncils')}
                  value={search}
                  onChange={handleSearch}
                  aria-label={t('directory.list.searchAria', {
                    levelPlural: t('shared.churchLevelPlural.Council'),
                  })}
                />
              </div>
            </div>
          </div>
        </StickyPageHeader>

        <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 lg:px-6 lg:py-8">
          <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[1fr_320px] lg:items-start">
            <section className="order-2 space-y-3 lg:order-1">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {term
                    ? t('shared.churchLevelPlural.Council')
                    : t('directory.list.allOf', {
                        levelPlural: t('shared.churchLevelPlural.Council'),
                      })}
                </h2>
                <span
                  aria-live="polite"
                  className="text-xs tabular-nums text-muted-foreground"
                >
                  {term
                    ? t('directory.list.countOfTotal', {
                        shown: filtered.length,
                        total: councils.length,
                      })
                    : `${councils.length}`}
                </span>
              </div>

              {filtered.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center gap-2 p-8 text-center">
                    <Layers className="size-8 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">
                      {term
                        ? t('directory.list.noMatchesFor', { term: search })
                        : t('directory.list.noneYet', {
                            levelPlural: t('shared.churchLevelPlural.Council'),
                          })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {term
                        ? t('directory.list.tryDifferentNameOrLeader')
                        : t('directory.list.noneUnder', {
                            parent: t('shared.churchLevel.Stream'),
                            levelPlural: t('shared.churchLevelPlural.Council'),
                          })}
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filtered.map((council) => {
                    const initials =
                      `${council.leader?.firstName?.[0] ?? ''}${
                        council.leader?.lastName?.[0] ?? ''
                      }` ||
                      council.name?.charAt(0) ||
                      '?'

                    return (
                      <Link
                        key={council.id}
                        to="/council/displaydetails"
                        onClick={() => clickCard(council)}
                        aria-label={t('directory.list.openChurch', {
                          name: council.name,
                        })}
                        className="group rounded-xl border border-border bg-card transition-colors hover:bg-muted/40 active:bg-muted"
                      >
                        <div className="flex min-h-[88px] items-center gap-3 p-4">
                          <Avatar className="size-12 shrink-0">
                            <AvatarImage
                              src={council.leader?.pictureUrl}
                              alt={
                                council.leader
                                  ? `${council.leader.firstName} ${council.leader.lastName}`
                                  : council.name
                              }
                            />
                            <AvatarFallback className="bg-members/10 text-sm font-medium text-members">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-base font-semibold text-foreground">
                              {council.name}{' '}
                              <span className="text-xs font-normal text-muted-foreground">
                                {t('shared.churchLevel.Council')}
                              </span>
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {council.leader
                                ? `${council.leader.firstName} ${council.leader.lastName}`
                                : t('directory.list.noLeader')}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className="gap-1 px-2 py-0.5"
                              >
                                <Users className="size-3" />
                                <span className="font-mono tabular-nums">
                                  {formatCount(council.memberCount ?? 0)}
                                </span>
                              </Badge>
                              <Badge
                                variant="outline"
                                className="gap-1 px-2 py-0.5"
                              >
                                <Building2 className="size-3" />
                                <span className="font-mono tabular-nums">
                                  {formatCount(council.governorshipCount ?? 0)}
                                </span>
                              </Badge>
                            </div>
                          </div>
                          <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                        </div>
                      </Link>
                    )
                  })}
                </div>
              )}
            </section>

            <aside className="order-1 space-y-4 lg:sticky lg:top-[73px] lg:order-2">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('shared.churchLevel.Stream')}
                  </p>
                  <Link
                    to="/stream/displaydetails"
                    onClick={() => stream && clickCard(stream)}
                    className="mt-1 block truncate text-base font-semibold text-foreground hover:underline"
                  >
                    {stream?.name}
                  </Link>
                  {stream?.leader &&
                    (() => {
                      const leader: StreamLeader = stream.leader
                      const displayName =
                        leader.fullName ||
                        [leader.firstName, leader.lastName]
                          .filter(Boolean)
                          .join(' ')
                      const initials =
                        `${leader.firstName?.[0] ?? ''}${
                          leader.lastName?.[0] ?? ''
                        }` ||
                        stream?.name?.charAt(0) ||
                        '?'

                      return (
                        <Link
                          to="/member/displaydetails"
                          onClick={() =>
                            clickCard({ ...leader, __typename: 'Member' })
                          }
                          className="-mx-2 mt-3 flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50 active:bg-muted"
                        >
                          <Avatar className="size-10 shrink-0">
                            <AvatarFallback className="bg-members/10 text-sm font-medium text-members">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                              {t('directory.leaderTitle.overseer')}
                            </p>
                            <p className="truncate text-sm font-semibold text-foreground">
                              {displayName ||
                                t('directory.list.unnamed', {
                                  role: t('directory.leaderTitle.overseer'),
                                })}
                            </p>
                          </div>
                        </Link>
                      )
                    })()}
                  {stream?.admin &&
                    (() => {
                      const admin = stream.admin
                      const displayName = [admin.firstName, admin.lastName]
                        .filter(Boolean)
                        .join(' ')
                      const initials =
                        `${admin.firstName?.[0] ?? ''}${
                          admin.lastName?.[0] ?? ''
                        }` ||
                        stream?.name?.charAt(0) ||
                        '?'

                      return (
                        <Link
                          to="/member/displaydetails"
                          onClick={() =>
                            clickCard({ ...admin, __typename: 'Member' })
                          }
                          className="-mx-2 mt-1 flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50 active:bg-muted"
                        >
                          <Avatar className="size-10 shrink-0">
                            <AvatarFallback className="bg-members/10 text-sm font-medium text-members">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                              {t('directory.displayChurchDetails.admin')}
                            </p>
                            <p className="truncate text-sm font-semibold text-foreground">
                              {displayName ||
                                t('directory.list.unnamed', {
                                  role: t(
                                    'directory.displayChurchDetails.admin'
                                  ),
                                })}
                              {stream?.assistantAdmins?.length > 0 && (
                                <span className="ml-1 text-xs font-normal text-muted-foreground">
                                  (+{stream.assistantAdmins.length})
                                </span>
                              )}
                            </p>
                          </div>
                        </Link>
                      )
                    })()}
                </CardContent>
              </Card>

              <div className="grid grid-cols-2 gap-3">
                <StatCard
                  label={t('shared.churchLevelPlural.Council')}
                  value={formatCount(councils.length)}
                  icon={Layers}
                  accent="members"
                  compact
                  loading={loading}
                />
                <Link to="/stream/members" className="block">
                  <StatCard
                    label={t('shared.churchesSummary.members')}
                    value={formatCount(stream?.memberCount ?? 0)}
                    icon={Users}
                    accent="members"
                    compact
                    loading={loading}
                  />
                </Link>
              </div>

              <div className="relative hidden lg:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  className="h-11 pl-9"
                  placeholder={t('directory.list.searchCouncils')}
                  value={search}
                  onChange={handleSearch}
                  aria-label={t('directory.list.searchAria', {
                    levelPlural: t('shared.churchLevelPlural.Council'),
                  })}
                />
              </div>
            </aside>
          </div>
        </main>
      </div>
    </ApolloWrapper>
  )
}

export default DisplayAllCouncils
