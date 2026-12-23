import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@apollo/client'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Bus,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileDown,
  History,
  Info,
  Layers,
  RotateCcw,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ChurchContext } from 'contexts/ChurchContext'
import { MemberContext } from 'contexts/MemberContext'
import { formatChurchLevel } from 'lib/scope-display'
import type { ChurchLevel } from 'global-types'
import { StickyPageHeader } from 'components/shell/StickyPageHeader'
import ApolloWrapper from 'components/base-component/ApolloWrapper'
import PullToRefresh from 'components/base-component/PullToRefresh'
import LeaderAvatar from 'components/LeaderAvatar/LeaderAvatar'
import ChurchGraph from 'components/ChurchGraph/ChurchGraph'
import { Badge } from 'components/ui/badge'
import { Button } from 'components/ui/button'
import { Card, CardContent } from 'components/ui/card'
import { Input } from 'components/ui/input'
import { Label } from 'components/ui/label'
import { StatCard } from 'components/ui/stat-card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from 'components/ui/table'
import { Tabs, TabsList, TabsTrigger } from 'components/ui/tabs'
import { cn } from 'components/lib/utils'
import { formatIncomeStat, GraphTypes } from '../graphs-utils'
import { getGraphPageLabels } from '../graph-labels'
import { LEADER_TRENDS_REPORT, LeaderTrendsReport } from './LeaderTrendsQueries'
import {
  buildSelectableScopes,
  formatActiveScopeTitle,
  formatDisplayDate,
  formatGrowthDelta,
  formatRollupLabel,
  formatStatCount,
  pickDefaultScope,
  toWeekLabel,
} from './leader-trends-ui-utils'

const WINDOW_SIZE = 4

type DatePreset = 'full' | '3m' | '6m' | '12m' | 'ytd' | 'custom'
type MetricTab = 'services' | 'bussing'
type ChartMode = 'window' | 'range'
type RangeServiceMetric = 'attendance' | 'income'

const shiftMonthsYmd = (months: number): string => {
  const now = new Date()
  const copy = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  )
  copy.setUTCMonth(copy.getUTCMonth() - months)
  return copy.toISOString().slice(0, 10)
}

const todayYmd = () => new Date().toISOString().slice(0, 10)
const ytdStartYmd = () => `${new Date().getUTCFullYear()}-01-01`

type RangeTooltipProps = {
  active?: boolean
  payload?: Array<{
    value?: number | string
    name?: string
    color?: string
    payload?: {
      week?: number
      year?: number
      date?: string | null
      numberOfServices?: number | null
    }
  }>
  isIncomeMetric: boolean
  currency: string
}

const RangeChartTooltip = ({
  active,
  payload,
  isIncomeMetric,
  currency,
}: RangeTooltipProps) => {
  if (!active || !payload?.length) return null
  const meta = payload[0]?.payload
  const headerLabel =
    meta?.week && meta?.year
      ? `Week ${meta.week}, ${meta.year}`
      : meta?.date ?? ''

  return (
    <div className="min-w-44 rounded-xl border border-border bg-card px-3 py-2 shadow-lg">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {headerLabel}
      </p>
      <div className="mt-2 space-y-1">
        {payload.map((entry) => {
          const raw = Number(entry.value)
          const formatted = !Number.isFinite(raw)
            ? '—'
            : isIncomeMetric
            ? formatIncomeStat(String(raw), true, currency)
            : raw.toLocaleString('en-GH')
          return (
            <div
              key={entry.name}
              className="flex items-center justify-between gap-4 text-sm"
            >
              <span className="flex items-center gap-2 text-foreground">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                {entry.name}
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatted}
              </span>
            </div>
          )
        })}
        {!!meta?.numberOfServices && (
          <p className="pt-1 text-xs text-muted-foreground">
            Services: {meta.numberOfServices}
          </p>
        )}
      </div>
    </div>
  )
}

const LeaderTrendsPage = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { memberId: contextMemberId } = useContext(ChurchContext)
  const { currentUser } = useContext(MemberContext)

  const targetMemberId = searchParams.get('memberId') || contextMemberId
  const chartCardRef = useRef<HTMLDivElement | null>(null)

  const [preset, setPreset] = useState<DatePreset>('full')
  const [draftStart, setDraftStart] = useState('')
  const [draftEnd, setDraftEnd] = useState('')
  const [appliedRange, setAppliedRange] = useState<{
    startDate: string | null
    endDate: string | null
  }>({ startDate: null, endDate: null })
  const [dateError, setDateError] = useState<string | null>(null)

  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null)
  const [metricTab, setMetricTab] = useState<MetricTab>('services')
  const [chartMode, setChartMode] = useState<ChartMode>('window')
  const [rangeMetric, setRangeMetric] =
    useState<RangeServiceMetric>('attendance')
  const [windowEnd, setWindowEnd] = useState<number | null>(null)

  const { data, loading, error, refetch } = useQuery<{
    leaderTrends?: LeaderTrendsReport
  }>(LEADER_TRENDS_REPORT, {
    variables: {
      memberId: targetMemberId,
      startDate: appliedRange.startDate,
      endDate: appliedRange.endDate,
    },
    skip: !targetMemberId,
  })

  const report = data?.leaderTrends
  const labels = getGraphPageLabels(t, 'Oversight')
  const incomeTrackedGlobal = !currentUser?.noIncomeTracking

  const selectableScopes = useMemo(
    () => buildSelectableScopes(report),
    [report]
  )

  useEffect(() => {
    if (selectableScopes.length === 0) return
    if (
      selectedScopeId &&
      selectableScopes.some((s) => s.id === selectedScopeId)
    ) {
      return
    }
    const preferred = pickDefaultScope(selectableScopes)
    if (preferred) setSelectedScopeId(preferred.id)
  }, [selectableScopes, selectedScopeId])

  const activeSelection = useMemo(() => {
    if (selectableScopes.length === 0) return null
    return (
      selectableScopes.find((s) => s.id === selectedScopeId) ??
      pickDefaultScope(selectableScopes)
    )
  }, [selectableScopes, selectedScopeId])

  const handlePresetClick = (nextPreset: DatePreset) => {
    setPreset(nextPreset)
    setDateError(null)
    setWindowEnd(null)

    if (nextPreset === 'full') {
      setDraftStart('')
      setDraftEnd('')
      setAppliedRange({ startDate: null, endDate: null })
      return
    }
    const today = todayYmd()
    if (nextPreset === '3m') {
      const start = shiftMonthsYmd(3)
      setDraftStart(start)
      setDraftEnd(today)
      setAppliedRange({ startDate: start, endDate: today })
      return
    }
    if (nextPreset === '6m') {
      const start = shiftMonthsYmd(6)
      setDraftStart(start)
      setDraftEnd(today)
      setAppliedRange({ startDate: start, endDate: today })
      return
    }
    if (nextPreset === '12m') {
      const start = shiftMonthsYmd(12)
      setDraftStart(start)
      setDraftEnd(today)
      setAppliedRange({ startDate: start, endDate: today })
      return
    }
    if (nextPreset === 'ytd') {
      const start = ytdStartYmd()
      setDraftStart(start)
      setDraftEnd(today)
      setAppliedRange({ startDate: start, endDate: today })
    }
  }

  const handleApplyCustomRange = () => {
    if (draftStart && draftEnd && draftStart > draftEnd) {
      setDateError(t('services.leaderTrends.invalidDateRange'))
      return
    }
    setDateError(null)
    setPreset('custom')
    setWindowEnd(null)
    setAppliedRange({
      startDate: draftStart || null,
      endDate: draftEnd || null,
    })
  }

  const handleResetDateRange = () => {
    handlePresetClick('full')
  }

  const currentYear = new Date().getFullYear()

  const activeServices = useMemo(() => {
    const raw = activeSelection?.item.services ?? []
    return raw.map((pt) => ({
      ...pt,
      weekLabel: toWeekLabel(pt.week, pt.year, currentYear),
    }))
  }, [activeSelection, currentYear])

  const activeBussing = useMemo(() => {
    const raw = activeSelection?.item.bussing ?? []
    return raw.map((pt) => ({
      ...pt,
      weekLabel: toWeekLabel(pt.week, pt.year, currentYear),
    }))
  }, [activeSelection, currentYear])

  const activeDataset =
    metricTab === 'services' ? activeServices : activeBussing

  const datasetLength = activeDataset.length
  const effectiveWindowEnd = windowEnd ?? datasetLength
  const clampedWindowEnd = Math.min(
    Math.max(effectiveWindowEnd, WINDOW_SIZE),
    datasetLength
  )
  const windowStart = Math.max(0, clampedWindowEnd - WINDOW_SIZE)
  const windowedData = activeDataset.slice(windowStart, clampedWindowEnd)
  const canGoOlder = windowStart > 0
  const canGoNewer = clampedWindowEnd < datasetLength

  const weekRangeLabel = useMemo(() => {
    if (windowedData.length === 0) return labels.noServiceData
    const first = windowedData[0]
    const last = windowedData[windowedData.length - 1]
    if (first.year === last.year) {
      return labels.weeksRange(first.week, last.week, first.year)
    }
    return `${labels.weekShort(first.week, first.year)} – ${labels.weekShort(
      last.week,
      last.year
    )}`
  }, [windowedData, labels])

  const activeScorecard = activeSelection?.item.scorecard
  const scopeIncomeTracked =
    incomeTrackedGlobal && !(activeSelection?.item.noIncomeTracking ?? false)
  const scopeCurrency = activeSelection?.item.currency ?? 'USD'
  const showIncomeBar =
    metricTab === 'services' &&
    scopeIncomeTracked &&
    windowedData.some(
      (d: { income?: number | null }) =>
        typeof d.income === 'number' && d.income > 0
    )

  const churchGraphType: GraphTypes = useMemo(() => {
    if (!activeSelection) return 'services'
    const level = activeSelection.item.churchLevel
    if (metricTab === 'bussing') {
      return level === 'Bacenta' && activeSelection.kind === 'tenure'
        ? 'bussing'
        : 'bussingAggregate'
    }
    return level === 'Bacenta' && activeSelection.kind === 'tenure'
      ? 'services'
      : 'serviceAggregate'
  }, [activeSelection, metricTab])

  const churchGraphLevelSlug =
    activeSelection?.kind === 'tenure'
      ? activeSelection.item.churchLevel.toLowerCase()
      : 'oversight'

  const attDelta = formatGrowthDelta(activeScorecard?.attendanceGrowthPct)
  const bussDelta = formatGrowthDelta(activeScorecard?.bussingGrowthPct)
  const incDelta = formatGrowthDelta(activeScorecard?.incomeGrowthPct)

  const activeDateSummary =
    appliedRange.startDate || appliedRange.endDate
      ? `${
          appliedRange.startDate
            ? formatDisplayDate(appliedRange.startDate)
            : '…'
        } – ${
          appliedRange.endDate
            ? formatDisplayDate(appliedRange.endDate)
            : t('services.leaderTrends.present')
        }`
      : t('services.leaderTrends.presets.full')

  const activeScopeTitle = formatActiveScopeTitle(activeSelection, t)

  const submissionHint = activeScorecard
    ? activeScorecard.bankingCompliancePct !== null
      ? t('services.leaderTrends.bankingInlineHint', {
          active: activeScorecard.weeksActive,
          elapsed: activeScorecard.elapsedWeeks,
          banking: activeScorecard.bankingCompliancePct,
        })
      : t('services.leaderTrends.weeksActiveHint', {
          active: activeScorecard.weeksActive,
          elapsed: activeScorecard.elapsedWeeks,
        })
    : undefined

  const handleExportPdf = () => {
    if (!targetMemberId) return
    const qs = new URLSearchParams()
    qs.set('memberId', targetMemberId)
    if (activeSelection?.id) qs.set('scope', activeSelection.id)
    if (appliedRange.startDate) qs.set('startDate', appliedRange.startDate)
    if (appliedRange.endDate) qs.set('endDate', appliedRange.endDate)
    const url = `/member/trends/print?${qs.toString()}`
    const opened = window.open(url, '_blank', 'noopener,noreferrer')
    if (!opened) {
      navigate(url)
    }
  }

  const effectiveRangeDataKey =
    metricTab === 'services' && scopeIncomeTracked && rangeMetric === 'income'
      ? 'income'
      : 'attendance'

  if (!targetMemberId) {
    return (
      <div className="min-h-svh bg-background p-6">
        <Card className="mx-auto max-w-lg">
          <CardContent className="space-y-4 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {t('services.leaderTrends.noLeaderSelected')}
            </p>
            <Button
              type="button"
              onClick={() => navigate('/trends/leaders')}
              className="min-h-[44px]"
            >
              {t('services.leaderTrends.browseLeaders')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <PullToRefresh onRefresh={() => refetch()}>
      <ApolloWrapper
        loading={loading && !report}
        error={error}
        data={data}
        placeholder
      >
        <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
          <StickyPageHeader>
            <h1 className="truncate text-2xl font-bold tracking-tight text-foreground lg:text-3xl">
              {report?.leader?.nameWithTitle ??
                t('services.leaderTrends.pageTitle')}{' '}
              <span className="text-churches">{labels.trends}</span>
            </h1>
            <p className="truncate text-xs text-muted-foreground sm:text-sm">
              {activeScopeTitle
                ? `${activeScopeTitle} · ${activeDateSummary}`
                : activeDateSummary}
            </p>
          </StickyPageHeader>

          <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 lg:px-6 lg:py-8">
            {/* Leader Header Card (matches *Graphs.tsx LeaderAvatar card) */}
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-5">
                <LeaderAvatar
                  leader={
                    report?.leader
                      ? {
                          ...report.leader,
                          __typename: 'Member',
                          currentTitle:
                            (report.leader.currentTitle as
                              | 'Pastor'
                              | 'Reverend'
                              | 'Bishop'
                              | undefined) ?? 'Pastor',
                          phoneNumber: '',
                          whatsappNumber: '',
                          pictureUrl: report.leader.pictureUrl ?? '',
                        }
                      : undefined
                  }
                  leaderTitle={
                    report?.leader?.currentTitle ||
                    t('services.leaderTrends.pastoralLeader')
                  }
                  loading={!report?.leader}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => navigate('/trends/leaders')}
                    className="min-h-[44px] gap-1.5"
                  >
                    <Users className="size-4" aria-hidden="true" />
                    <span>{t('services.leaderTrends.allLeaders')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    disabled={!report}
                    onClick={handleExportPdf}
                    className="min-h-[44px] gap-1.5"
                  >
                    <FileDown className="size-4" aria-hidden="true" />
                    <span>{t('services.leaderTrends.exportPdf')}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Symmetrical 4-card KPI Strip */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard
                compact
                label={labels.avgWeeklyAttendance}
                value={formatStatCount(activeScorecard?.currentAvgAttendance)}
                delta={attDelta?.label}
                deltaUp={attDelta?.up}
                hint={
                  activeScorecard?.startAvgAttendance !== null &&
                  activeScorecard?.startAvgAttendance !== undefined
                    ? t('services.leaderTrends.startAvgHint', {
                        value: formatStatCount(
                          activeScorecard.startAvgAttendance
                        ),
                      })
                    : undefined
                }
                icon={TrendingUp}
                accent="churches"
                loading={loading && !report}
              />

              <StatCard
                compact
                label={labels.avgWeeklyBussing}
                value={formatStatCount(activeScorecard?.currentAvgBussing)}
                delta={bussDelta?.label}
                deltaUp={bussDelta?.up}
                hint={
                  activeScorecard?.startAvgBussing !== null &&
                  activeScorecard?.startAvgBussing !== undefined
                    ? t('services.leaderTrends.startAvgHint', {
                        value: formatStatCount(activeScorecard.startAvgBussing),
                      })
                    : undefined
                }
                icon={Bus}
                accent="defaulters"
                loading={loading && !report}
              />

              <StatCard
                compact
                label={
                  scopeIncomeTracked
                    ? `${labels.avgWeeklyIncome} (${scopeCurrency})`
                    : labels.avgWeeklyIncome
                }
                value={formatIncomeStat(
                  activeScorecard?.currentAvgIncome !== null &&
                    activeScorecard?.currentAvgIncome !== undefined
                    ? String(activeScorecard.currentAvgIncome)
                    : undefined,
                  scopeIncomeTracked,
                  scopeCurrency,
                  t
                )}
                delta={scopeIncomeTracked ? incDelta?.label : undefined}
                deltaUp={incDelta?.up}
                hint={
                  scopeIncomeTracked &&
                  activeScorecard?.startAvgIncome !== null &&
                  activeScorecard?.startAvgIncome !== undefined
                    ? t('services.leaderTrends.startAvgHint', {
                        value: formatIncomeStat(
                          String(activeScorecard.startAvgIncome),
                          true,
                          scopeCurrency,
                          t
                        ),
                      })
                    : undefined
                }
                icon={Wallet}
                accent="banking"
                loading={loading && !report}
              />

              <StatCard
                compact
                label={t('services.leaderTrends.submissionRate')}
                value={
                  activeScorecard?.serviceSubmissionRatePct !== null &&
                  activeScorecard?.serviceSubmissionRatePct !== undefined
                    ? `${activeScorecard.serviceSubmissionRatePct}%`
                    : '—'
                }
                hint={submissionHint}
                icon={CheckCircle2}
                accent="arrivals"
                loading={loading && !report}
              />
            </section>

            {/* 2-column body on lg+ (matches DefaultersDashboard layout rhythm) */}
            <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[1fr_320px] lg:items-start">
              {/* Right sticky sidebar (order-first on mobile so date picker stays handy) */}
              <aside className="order-first space-y-4 lg:order-none lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
                {/* Report Date Range */}
                <Card>
                  <CardContent className="space-y-3.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Calendar
                          className="h-4 w-4 text-churches"
                          aria-hidden="true"
                        />
                        <h2 className="text-sm font-semibold text-foreground">
                          {t('services.leaderTrends.dateRangeTitle')}
                        </h2>
                      </div>
                      <Badge
                        variant="secondary"
                        className="max-w-[140px] truncate text-[11px] tabular-nums"
                      >
                        {activeDateSummary}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        ['full', '3m', '6m', '12m', 'ytd'] as DatePreset[]
                      ).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handlePresetClick(key)}
                          className={cn(
                            'min-h-[38px] rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                            preset === key
                              ? 'border-churches bg-churches text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-accent'
                          )}
                        >
                          {t(`services.leaderTrends.presets.${key}`)}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <Label
                          htmlFor="leader-trends-from"
                          className="text-xs text-muted-foreground"
                        >
                          {t('services.leaderTrends.fromDate')}
                        </Label>
                        <Input
                          id="leader-trends-from"
                          type="date"
                          value={draftStart}
                          onChange={(e) => {
                            setDraftStart(e.target.value)
                            setPreset('custom')
                            setDateError(null)
                          }}
                          className="min-h-[44px] bg-muted/40 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="leader-trends-to"
                          className="text-xs text-muted-foreground"
                        >
                          {t('services.leaderTrends.toDate')}
                        </Label>
                        <Input
                          id="leader-trends-to"
                          type="date"
                          value={draftEnd}
                          onChange={(e) => {
                            setDraftEnd(e.target.value)
                            setPreset('custom')
                            setDateError(null)
                          }}
                          className="min-h-[44px] bg-muted/40 text-xs"
                        />
                      </div>
                    </div>

                    {dateError && (
                      <p
                        role="alert"
                        className="text-xs font-medium text-destructive"
                      >
                        {dateError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        onClick={handleApplyCustomRange}
                        className="min-h-[44px] flex-1"
                      >
                        {t('services.leaderTrends.applyRange')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleResetDateRange}
                        className="min-h-[44px] gap-1.5"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span>{t('services.leaderTrends.resetRange')}</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {/* Scope Details Card */}
                {activeSelection && (
                  <Card>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-center gap-2">
                        <Info
                          className="h-4 w-4 text-churches"
                          aria-hidden="true"
                        />
                        <h2 className="text-sm font-semibold text-foreground">
                          {t('services.leaderTrends.scopeDetailsTitle')}
                        </h2>
                      </div>

                      {activeSelection.kind === 'rollup' ? (
                        <div className="space-y-2.5 text-xs">
                          <p className="text-muted-foreground">
                            {t('services.leaderTrends.includedChurchesLabel')}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {activeSelection.item.churchNames.map((name) => (
                              <Badge
                                key={name}
                                variant="secondary"
                                className="font-normal"
                              >
                                {name}
                              </Badge>
                            ))}
                          </div>
                          {activeSelection.item.isMultiCurrency && (
                            <p className="rounded-lg bg-banking/10 px-2.5 py-2 text-banking">
                              {t('services.leaderTrends.multiCurrencyNote')}
                            </p>
                          )}
                          {activeSelection.item.deduplicatedChildChurches
                            .length > 0 && (
                            <p className="rounded-lg bg-muted/60 px-2.5 py-2 text-muted-foreground">
                              {t(
                                'services.leaderTrends.deduplicatedChildrenNote',
                                {
                                  churches:
                                    activeSelection.item.deduplicatedChildChurches.join(
                                      ', '
                                    ),
                                }
                              )}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">
                              {activeSelection.item.churchName}
                            </span>
                            <Badge
                              variant={
                                activeSelection.item.isCurrent
                                  ? 'default'
                                  : 'outline'
                              }
                            >
                              {activeSelection.item.isCurrent
                                ? t('services.leaderTrends.statusActive')
                                : activeSelection.item.isClosed
                                ? t('services.leaderTrends.statusClosed')
                                : t('services.leaderTrends.statusPast')}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground">
                            {formatChurchLevel(
                              activeSelection.item.churchLevel as ChurchLevel,
                              t
                            )}
                          </p>
                          <p className="tabular-nums text-muted-foreground">
                            {t('services.leaderTrends.tenureWindow', {
                              start:
                                formatDisplayDate(
                                  activeSelection.item.startedOn
                                ) || '—',
                              end: activeSelection.item.isCurrent
                                ? t('services.leaderTrends.present')
                                : formatDisplayDate(
                                    activeSelection.item.endedOn
                                  ) || '—',
                            })}
                          </p>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </aside>

              {/* Left Primary Column */}
              <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">
                {/* Scope & Tenure Switcher */}
                {selectableScopes.length > 0 && (
                  <section
                    className="space-y-2.5"
                    aria-label={t('services.leaderTrends.selectTenure')}
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('services.leaderTrends.selectTenure')}
                    </p>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {selectableScopes.map((scope) => {
                        const selected = activeSelection?.id === scope.id
                        if (scope.kind === 'rollup') {
                          const Icon =
                            scope.item.scopeType === 'CAREER_ALL'
                              ? History
                              : Layers
                          return (
                            <button
                              key={scope.id}
                              type="button"
                              onClick={() => {
                                setSelectedScopeId(scope.id)
                                setWindowEnd(null)
                              }}
                              className={cn(
                                'flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-medium transition-colors',
                                selected
                                  ? 'border-churches bg-churches/10 text-foreground ring-1 ring-churches'
                                  : 'border-border bg-card text-foreground hover:bg-accent'
                              )}
                            >
                              <Icon
                                className="h-4 w-4 shrink-0 text-churches"
                                aria-hidden="true"
                              />
                              <span>{formatRollupLabel(scope.item, t)}</span>
                            </button>
                          )
                        }

                        const ten = scope.item
                        const levelLabel = formatChurchLevel(
                          ten.churchLevel as ChurchLevel,
                          t
                        )
                        return (
                          <button
                            key={scope.id}
                            type="button"
                            onClick={() => {
                              setSelectedScopeId(scope.id)
                              setWindowEnd(null)
                            }}
                            className={cn(
                              'flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-medium transition-colors',
                              selected
                                ? 'border-churches bg-churches/10 text-foreground ring-1 ring-churches'
                                : 'border-border bg-card text-foreground hover:bg-accent'
                            )}
                          >
                            <span className="font-semibold">
                              {ten.churchName}
                            </span>
                            <span className="text-muted-foreground">·</span>
                            <span className="text-muted-foreground">
                              {levelLabel}
                            </span>
                            <Badge
                              variant={ten.isCurrent ? 'default' : 'outline'}
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {ten.isCurrent
                                ? t('services.leaderTrends.statusActive')
                                : ten.isClosed
                                ? t('services.leaderTrends.statusClosed')
                                : t('services.leaderTrends.statusPast')}
                            </Badge>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}

                {/* Metric Tabs & Interactive Graph */}
                <div ref={chartCardRef} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Tabs
                      value={metricTab}
                      onValueChange={(val) => {
                        setMetricTab(val as MetricTab)
                        setWindowEnd(null)
                      }}
                      className="w-full sm:w-auto sm:min-w-[260px]"
                    >
                      <TabsList className="grid h-11 w-full grid-cols-2">
                        <TabsTrigger value="services" className="h-9">
                          {t('services.graphs.options.services')}
                        </TabsTrigger>
                        <TabsTrigger value="bussing" className="h-9">
                          {t('services.graphs.options.bussing')}
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>

                    <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
                      <button
                        type="button"
                        onClick={() => setChartMode('window')}
                        className={cn(
                          'min-h-[38px] rounded-md px-3 text-xs font-medium transition-colors',
                          chartMode === 'window'
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {t('services.leaderTrends.view4Weeks')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMode('range')}
                        className={cn(
                          'min-h-[38px] rounded-md px-3 text-xs font-medium transition-colors',
                          chartMode === 'range'
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {t('services.leaderTrends.viewFullRange')}
                      </button>
                    </div>
                  </div>

                  <Card>
                    <CardContent className="px-3 pb-2 pt-4 sm:px-5 sm:pt-5">
                      {activeDataset.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                          <p className="text-sm font-medium text-muted-foreground">
                            {t('services.leaderTrends.noDataInRange')}
                          </p>
                          {(appliedRange.startDate || appliedRange.endDate) && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={handleResetDateRange}
                              className="min-h-[44px]"
                            >
                              {t('services.leaderTrends.resetToFullTenure')}
                            </Button>
                          )}
                        </div>
                      ) : chartMode === 'window' ? (
                        <ChurchGraph
                          stat1="attendance"
                          stat2={showIncomeBar ? 'income' : null}
                          churchData={windowedData}
                          church={churchGraphLevelSlug}
                          graphType={churchGraphType}
                        />
                      ) : (
                        <div className="w-full space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-foreground">
                                {metricTab === 'services'
                                  ? t(
                                      'services.leaderTrends.rangeServiceTimeline'
                                    )
                                  : t(
                                      'services.leaderTrends.rangeBussingTimeline'
                                    )}
                              </p>
                              <p className="text-xs tabular-nums text-muted-foreground">
                                {t('services.leaderTrends.weeksCount', {
                                  count: activeDataset.length,
                                })}
                              </p>
                            </div>
                            {metricTab === 'services' && scopeIncomeTracked && (
                              <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
                                <button
                                  type="button"
                                  onClick={() => setRangeMetric('attendance')}
                                  className={cn(
                                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                    rangeMetric === 'attendance'
                                      ? 'bg-card text-foreground shadow-sm'
                                      : 'text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {t(
                                    'services.leaderTrends.rangeMetricAttendance'
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRangeMetric('income')}
                                  className={cn(
                                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                    rangeMetric === 'income'
                                      ? 'bg-card text-foreground shadow-sm'
                                      : 'text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {t('services.leaderTrends.rangeMetricIncome')} (
                                  {scopeCurrency})
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="h-72 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart
                                data={activeDataset}
                                margin={{
                                  top: 16,
                                  right: 12,
                                  left: 0,
                                  bottom: 8,
                                }}
                              >
                                <CartesianGrid
                                  stroke="hsl(var(--border))"
                                  strokeDasharray="4 6"
                                  vertical={false}
                                  opacity={0.55}
                                />
                                <XAxis
                                  dataKey="weekLabel"
                                  tickLine={false}
                                  axisLine={false}
                                  interval="preserveStartEnd"
                                  minTickGap={24}
                                  tick={{
                                    fill: 'hsl(var(--muted-foreground))',
                                    fontSize: 11,
                                  }}
                                />
                                <YAxis
                                  hide
                                  yAxisId="left"
                                  domain={[0, 'auto']}
                                />
                                <RechartsTooltip
                                  cursor={{ fill: 'hsl(var(--accent) / 0.24)' }}
                                  content={
                                    <RangeChartTooltip
                                      isIncomeMetric={
                                        effectiveRangeDataKey === 'income'
                                      }
                                      currency={scopeCurrency}
                                    />
                                  }
                                />
                                <Area
                                  type="monotone"
                                  dataKey={effectiveRangeDataKey}
                                  yAxisId="left"
                                  name={
                                    effectiveRangeDataKey === 'income'
                                      ? `${t(
                                          'services.leaderTrends.rangeMetricIncome'
                                        )} (${scopeCurrency})`
                                      : t('services.leaderTrends.attendanceLabel')
                                  }
                                  stroke={
                                    effectiveRangeDataKey === 'income'
                                      ? 'hsl(var(--banking))'
                                      : metricTab === 'bussing'
                                      ? 'hsl(var(--defaulters))'
                                      : 'hsl(var(--churches))'
                                  }
                                  fill={
                                    effectiveRangeDataKey === 'income'
                                      ? 'hsl(var(--banking) / 0.16)'
                                      : metricTab === 'bussing'
                                      ? 'hsl(var(--defaulters) / 0.16)'
                                      : 'hsl(var(--churches) / 0.16)'
                                  }
                                  strokeWidth={2}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}
                    </CardContent>

                    {chartMode === 'window' && activeDataset.length > 0 && (
                      <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-3 sm:px-5">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            setWindowEnd(
                              Math.max(
                                WINDOW_SIZE,
                                clampedWindowEnd - WINDOW_SIZE
                              )
                            )
                          }
                          disabled={!canGoOlder}
                          className="min-h-[44px] flex-1 sm:flex-none"
                        >
                          <ChevronLeft className="size-4" />
                          {labels.older}
                        </Button>

                        <span className="text-xs font-medium tabular-nums text-muted-foreground">
                          {weekRangeLabel}
                        </span>

                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            setWindowEnd(
                              Math.min(
                                datasetLength,
                                clampedWindowEnd + WINDOW_SIZE
                              )
                            )
                          }
                          disabled={!canGoNewer}
                          className="min-h-[44px] flex-1 sm:flex-none"
                        >
                          {labels.newer}
                          <ChevronRight className="size-4" />
                        </Button>
                      </div>
                    )}
                  </Card>
                </div>

                {/* Career Track Record */}
                {report && report.tenures.length > 0 && (
                  <section className="space-y-3">
                    <div>
                      <h2 className="text-lg font-semibold text-foreground">
                        {t('services.leaderTrends.careerTitle')}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {t('services.leaderTrends.careerSubtitle')}
                      </p>
                    </div>

                    <Card>
                      <CardContent className="p-3 sm:p-0">
                        {/* Mobile cards */}
                        <div className="space-y-2.5 md:hidden">
                          {report.tenures.map((ten) => {
                            const growth = formatGrowthDelta(
                              ten.scorecard.attendanceGrowthPct
                            )
                            const isSelected =
                              activeSelection?.id === ten.serviceLogId
                            return (
                              <button
                                key={ten.serviceLogId}
                                type="button"
                                onClick={() => {
                                  setSelectedScopeId(ten.serviceLogId)
                                  setWindowEnd(null)
                                  chartCardRef.current?.scrollIntoView?.({
                                    behavior: 'smooth',
                                    block: 'start',
                                  })
                                }}
                                className={cn(
                                  'w-full rounded-xl border p-3.5 text-left transition-colors',
                                  isSelected
                                    ? 'border-churches bg-churches/5'
                                    : 'border-border bg-card hover:bg-accent'
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                      {ten.churchName}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {formatChurchLevel(
                                        ten.churchLevel as ChurchLevel,
                                        t
                                      )}{' '}
                                      ·{' '}
                                      {formatDisplayDate(ten.startedOn) || '—'}{' '}
                                      –{' '}
                                      {ten.isCurrent
                                        ? t('services.leaderTrends.present')
                                        : formatDisplayDate(ten.endedOn) || '—'}
                                    </p>
                                  </div>
                                  <Badge
                                    variant={
                                      ten.isCurrent ? 'default' : 'outline'
                                    }
                                  >
                                    {ten.isCurrent
                                      ? t('services.leaderTrends.statusActive')
                                      : ten.isClosed
                                      ? t('services.leaderTrends.statusClosed')
                                      : t('services.leaderTrends.statusPast')}
                                  </Badge>
                                </div>
                                <div className="mt-2.5 flex items-center justify-between text-xs tabular-nums">
                                  <span className="text-muted-foreground">
                                    {t('services.leaderTrends.avgTransition', {
                                      start: formatStatCount(
                                        ten.scorecard.startAvgAttendance
                                      ),
                                      end: formatStatCount(
                                        ten.scorecard.currentAvgAttendance
                                      ),
                                    })}
                                  </span>
                                  {growth && (
                                    <span
                                      className={cn(
                                        'font-semibold',
                                        growth.up
                                          ? 'text-success'
                                          : 'text-destructive'
                                      )}
                                    >
                                      {growth.label}
                                    </span>
                                  )}
                                </div>
                              </button>
                            )
                          })}
                        </div>

                        {/* Desktop table */}
                        <div className="hidden md:block">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>
                                  {t('services.leaderTrends.columns.church')}
                                </TableHead>
                                <TableHead>
                                  {t('services.leaderTrends.columns.level')}
                                </TableHead>
                                <TableHead>
                                  {t('services.leaderTrends.columns.status')}
                                </TableHead>
                                <TableHead>
                                  {t('services.leaderTrends.columns.tenure')}
                                </TableHead>
                                <TableHead className="text-right">
                                  {t('services.leaderTrends.columns.weeks')}
                                </TableHead>
                                <TableHead className="text-right">
                                  {t(
                                    'services.leaderTrends.columns.avgAttendance'
                                  )}
                                </TableHead>
                                <TableHead className="text-right">
                                  {t('services.leaderTrends.columns.growth')}
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {report.tenures.map((ten) => {
                                const growth = formatGrowthDelta(
                                  ten.scorecard.attendanceGrowthPct
                                )
                                const isSelected =
                                  activeSelection?.id === ten.serviceLogId
                                return (
                                  <TableRow
                                    key={ten.serviceLogId}
                                    onClick={() => {
                                      setSelectedScopeId(ten.serviceLogId)
                                      setWindowEnd(null)
                                      chartCardRef.current?.scrollIntoView?.({
                                        behavior: 'smooth',
                                        block: 'start',
                                      })
                                    }}
                                    className={cn(
                                      'cursor-pointer',
                                      isSelected && 'bg-churches/5'
                                    )}
                                  >
                                    <TableCell className="font-medium">
                                      {ten.churchName}
                                    </TableCell>
                                    <TableCell>
                                      {formatChurchLevel(
                                        ten.churchLevel as ChurchLevel,
                                        t
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      <Badge
                                        variant={
                                          ten.isCurrent ? 'default' : 'outline'
                                        }
                                      >
                                        {ten.isCurrent
                                          ? t(
                                              'services.leaderTrends.statusActive'
                                            )
                                          : ten.isClosed
                                          ? t(
                                              'services.leaderTrends.statusClosed'
                                            )
                                          : t(
                                              'services.leaderTrends.statusPast'
                                            )}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                                      {formatDisplayDate(ten.startedOn) || '—'}{' '}
                                      –{' '}
                                      {ten.isCurrent
                                        ? t('services.leaderTrends.present')
                                        : formatDisplayDate(ten.endedOn) || '—'}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                      {ten.scorecard.weeksActive}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                      {formatStatCount(
                                        ten.scorecard.startAvgAttendance
                                      )}{' '}
                                      →{' '}
                                      {formatStatCount(
                                        ten.scorecard.currentAvgAttendance
                                      )}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                      {growth ? (
                                        <span
                                          className={cn(
                                            'font-semibold',
                                            growth.up
                                              ? 'text-success'
                                              : 'text-destructive'
                                          )}
                                        >
                                          {growth.label}
                                        </span>
                                      ) : (
                                        '—'
                                      )}
                                    </TableCell>
                                  </TableRow>
                                )
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      </CardContent>
                    </Card>
                  </section>
                )}
              </div>
            </div>
          </main>
        </div>
      </ApolloWrapper>
    </PullToRefresh>
  )
}

export default LeaderTrendsPage
