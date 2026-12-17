import { useContext, useEffect, useMemo, useRef } from 'react'
import { useQuery } from '@apollo/client'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Printer } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts'
import { MemberContext } from 'contexts/MemberContext'
import { formatChurchLevel } from 'lib/scope-display'
import type { ChurchLevel } from 'global-types'
import { Button } from 'components/ui/button'
import { formatIncomeStat } from '../graphs-utils'
import { getGraphPageLabels } from '../graph-labels'
import { LEADER_TRENDS_REPORT, LeaderTrendsReport } from './LeaderTrendsQueries'
import {
  buildSelectableScopes,
  formatActiveScopeTitle,
  formatDisplayDate,
  formatGrowthDelta,
  formatStatCount,
  pickDefaultScope,
  toWeekLabel,
} from './leader-trends-ui-utils'

const PRINT_STYLES = `
  @page { size: A4 portrait; margin: 12mm; }
  @media print {
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; background: #ffffff !important; }
  }
`

const LeaderTrendsPrint = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { currentUser } = useContext(MemberContext)

  const memberId = params.get('memberId') ?? ''
  const scopeParam = params.get('scope')
  const startDate = params.get('startDate') || null
  const endDate = params.get('endDate') || null

  const printedRef = useRef(false)

  const { data, loading, error } = useQuery<{
    leaderTrends?: LeaderTrendsReport
  }>(LEADER_TRENDS_REPORT, {
    variables: { memberId, startDate, endDate },
    skip: !memberId,
  })

  const report = data?.leaderTrends
  const labels = getGraphPageLabels(t, 'Oversight')
  const incomeTrackedGlobal = !currentUser?.noIncomeTracking

  const scopes = useMemo(() => buildSelectableScopes(report), [report])
  const activeSelection = useMemo(() => {
    if (scopes.length === 0) return null
    if (scopeParam) {
      const matched = scopes.find((s) => s.id === scopeParam)
      if (matched) return matched
    }
    return pickDefaultScope(scopes)
  }, [scopes, scopeParam])

  const activeScopeTitle = formatActiveScopeTitle(activeSelection, t)

  useEffect(() => {
    if (report?.leader?.nameWithTitle) {
      document.title = `${report.leader.nameWithTitle} — ${t(
        'services.leaderTrends.printTitle'
      )}`
    } else {
      document.title = t('services.leaderTrends.printTitle')
    }
  }, [report?.leader?.nameWithTitle, t])

  // Paint a frame before opening the print dialog so SVG charts flush cleanly.
  useEffect(() => {
    if (loading || error || !report || printedRef.current) return
    printedRef.current = true
    const frameId = requestAnimationFrame(() => window.print())
    return () => cancelAnimationFrame(frameId)
  }, [loading, error, report])

  const currentYear = new Date().getFullYear()
  const services = useMemo(
    () =>
      (activeSelection?.item.services ?? []).map((pt) => ({
        ...pt,
        weekLabel: toWeekLabel(pt.week, pt.year, currentYear),
      })),
    [activeSelection, currentYear]
  )
  const bussing = useMemo(
    () =>
      (activeSelection?.item.bussing ?? []).map((pt) => ({
        ...pt,
        weekLabel: toWeekLabel(pt.week, pt.year, currentYear),
      })),
    [activeSelection, currentYear]
  )

  const weeklyRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string
        sortKey: number
        weekLabel: string
        date: string | null
        serviceAttendance: number | null
        income: number | null
        bussingAttendance: number | null
      }
    >()

    for (const s of services) {
      const key = `${s.year}-${s.week}`
      map.set(key, {
        key,
        sortKey: s.year * 100 + s.week,
        weekLabel: s.weekLabel,
        date: s.date ?? null,
        serviceAttendance: s.attendance,
        income: s.income ?? null,
        bussingAttendance: null,
      })
    }
    for (const b of bussing) {
      const key = `${b.year}-${b.week}`
      const existing = map.get(key)
      if (existing) {
        existing.bussingAttendance = b.attendance
        if (!existing.date && b.date) existing.date = b.date
      } else {
        map.set(key, {
          key,
          sortKey: b.year * 100 + b.week,
          weekLabel: b.weekLabel,
          date: b.date ?? null,
          serviceAttendance: null,
          income: null,
          bussingAttendance: b.attendance,
        })
      }
    }

    return Array.from(map.values()).sort((a, b) => a.sortKey - b.sortKey)
  }, [services, bussing])

  const scorecard = activeSelection?.item.scorecard
  const scopeIncomeTracked =
    incomeTrackedGlobal && !(activeSelection?.item.noIncomeTracking ?? false)
  const scopeCurrency = activeSelection?.item.currency ?? 'USD'

  const attDelta = formatGrowthDelta(scorecard?.attendanceGrowthPct)
  const bussDelta = formatGrowthDelta(scorecard?.bussingGrowthPct)
  const incDelta = formatGrowthDelta(scorecard?.incomeGrowthPct)

  const dateRangeText =
    startDate || endDate
      ? `${startDate ? formatDisplayDate(startDate) : '…'} – ${
          endDate
            ? formatDisplayDate(endDate)
            : t('services.leaderTrends.present')
        }`
      : t('services.leaderTrends.presets.full')

  const generatedOn = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date())

  const handleBack = () => {
    const qs = new URLSearchParams()
    if (memberId) qs.set('memberId', memberId)
    navigate(`/member/trends${qs.toString() ? `?${qs.toString()}` : ''}`)
  }

  return (
    // eslint-disable-next-line react/no-danger
    <div className="min-h-svh bg-white text-slate-900">
      <style dangerouslySetInnerHTML={{ __html: PRINT_STYLES }} />

      {/* Non-printed toolbar */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 print:hidden">
        <Button
          type="button"
          variant="outline"
          onClick={handleBack}
          className="min-h-[40px] gap-1.5 border-slate-300 bg-white text-slate-900 hover:bg-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t('services.leaderTrends.backToReport')}</span>
        </Button>
        <Button
          type="button"
          disabled={loading || !report}
          onClick={() => window.print()}
          className="min-h-[40px] gap-1.5 bg-slate-900 text-white hover:bg-slate-800"
        >
          <Printer className="h-4 w-4" />
          <span>{t('services.leaderTrends.printAction')}</span>
        </Button>
      </div>

      {!memberId ? (
        <div className="mx-auto max-w-3xl p-8 text-center text-sm text-slate-600">
          {t('services.leaderTrends.noLeaderSelected')}
        </div>
      ) : loading ? (
        <div className="mx-auto max-w-3xl p-8 text-center text-sm text-slate-500">
          Loading…
        </div>
      ) : error || !report ? (
        <div className="mx-auto max-w-3xl p-8 text-center text-sm text-red-600">
          {error?.message ?? t('services.leaderTrends.noLeaderSelected')}
        </div>
      ) : (
        <main className="mx-auto max-w-4xl space-y-6 p-6 print:max-w-none print:p-0">
          {/* Executive Header */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-700">
                {t('services.leaderTrends.printTitle')}
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {report.leader.nameWithTitle}
              </h1>
              <p className="text-sm font-medium text-slate-700">
                {activeScopeTitle}
              </p>
            </div>

            <div className="space-y-1 text-right text-xs text-slate-600 tabular-nums">
              <p>
                <span className="font-semibold text-slate-800">
                  {t('services.leaderTrends.dateRangeTitle')}:
                </span>{' '}
                {dateRangeText}
              </p>
              <p>
                <span className="font-semibold text-slate-800">
                  {t('services.leaderTrends.generatedOn')}:
                </span>{' '}
                {generatedOn}
              </p>
            </div>
          </header>

          {/* Scope Transparency Notes */}
          {activeSelection?.kind === 'rollup' && (
            <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
              <p>
                <span className="font-semibold text-slate-900">
                  {t('services.leaderTrends.includedChurchesLabel')}
                </span>{' '}
                {activeSelection.item.churchNames.join(', ')}
              </p>
              {activeSelection.item.isMultiCurrency && (
                <p className="text-emerald-700 font-medium">
                  {t('services.leaderTrends.multiCurrencyNote')}
                </p>
              )}
              {activeSelection.item.deduplicatedChildChurches.length > 0 && (
                <p className="text-slate-600">
                  {t('services.leaderTrends.deduplicatedChildrenNote', {
                    churches:
                      activeSelection.item.deduplicatedChildChurches.join(', '),
                  })}
                </p>
              )}
            </section>
          )}

          {/* 4-KPI Scorecard Grid */}
          {scorecard && (
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 break-inside-avoid">
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  {labels.avgWeeklyAttendance}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {formatStatCount(scorecard.currentAvgAttendance)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                  {scorecard.startAvgAttendance !== null
                    ? t('services.leaderTrends.startAvgHint', {
                        value: formatStatCount(scorecard.startAvgAttendance),
                      })
                    : ''}
                  {attDelta ? ` · ${attDelta.label}` : ''}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  {labels.avgWeeklyBussing}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {formatStatCount(scorecard.currentAvgBussing)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                  {scorecard.startAvgBussing !== null
                    ? t('services.leaderTrends.startAvgHint', {
                        value: formatStatCount(scorecard.startAvgBussing),
                      })
                    : ''}
                  {bussDelta ? ` · ${bussDelta.label}` : ''}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  {scopeIncomeTracked
                    ? `${labels.avgWeeklyIncome} (${scopeCurrency})`
                    : labels.avgWeeklyIncome}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {formatIncomeStat(
                    scorecard.currentAvgIncome !== null
                      ? String(scorecard.currentAvgIncome)
                      : undefined,
                    scopeIncomeTracked,
                    scopeCurrency,
                    t
                  )}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                  {scopeIncomeTracked && scorecard.startAvgIncome !== null
                    ? `${t('services.leaderTrends.startAvgHint', {
                        value: formatIncomeStat(
                          String(scorecard.startAvgIncome),
                          true,
                          scopeCurrency,
                          t
                        ),
                      })}${incDelta ? ` · ${incDelta.label}` : ''}`
                    : '—'}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  {t('services.leaderTrends.submissionRate')}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {scorecard.serviceSubmissionRatePct !== null
                    ? `${scorecard.serviceSubmissionRatePct}%`
                    : '—'}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                  {scorecard.bankingCompliancePct !== null
                    ? t('services.leaderTrends.bankingInlineHint', {
                        active: scorecard.weeksActive,
                        elapsed: scorecard.elapsedWeeks,
                        banking: scorecard.bankingCompliancePct,
                      })
                    : t('services.leaderTrends.weeksActiveHint', {
                        active: scorecard.weeksActive,
                        elapsed: scorecard.elapsedWeeks,
                      })}
                </p>
              </div>
            </section>
          )}

          {/* Vector Trend Charts */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 break-inside-avoid">
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                {t('services.leaderTrends.rangeServiceTimeline')}
              </p>
              <div className="h-44 w-full">
                {services.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-xs text-slate-400">
                    {labels.noServiceData}
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={services}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="weekLabel"
                        tick={{ fill: '#475569', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        width={36}
                      />
                      <Area
                        type="monotone"
                        dataKey="attendance"
                        stroke="#4f46e5"
                        fill="#e0e7ff"
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                {t('services.leaderTrends.rangeBussingTimeline')}
              </p>
              <div className="h-44 w-full">
                {bussing.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-xs text-slate-400">
                    {labels.noServiceData}
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={bussing}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="weekLabel"
                        tick={{ fill: '#475569', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                      />
                      <YAxis
                        tick={{ fill: '#475569', fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        width={36}
                      />
                      <Bar
                        dataKey="attendance"
                        fill="#ea580c"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </section>

          {/* Weekly Data Table */}
          {weeklyRows.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                {t('services.leaderTrends.weeklyBreakdownTitle')}
              </h2>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-left text-slate-600">
                    <th className="py-1.5 pr-3">
                      {t('services.leaderTrends.weekColumn')}
                    </th>
                    <th className="py-1.5 pr-3 text-right">
                      {t('services.leaderTrends.serviceAttendanceColumn')}
                    </th>
                    {scopeIncomeTracked && (
                      <th className="py-1.5 pr-3 text-right">
                        {t('services.leaderTrends.incomeColumn')} ({scopeCurrency})
                      </th>
                    )}
                    <th className="py-1.5 text-right">
                      {t('services.leaderTrends.bussingAttendanceColumn')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyRows.map((row) => (
                    <tr
                      key={row.key}
                      className="border-b border-slate-200 break-inside-avoid"
                    >
                      <td className="py-1.5 pr-3 tabular-nums font-medium text-slate-900">
                        {row.weekLabel}
                        {row.date ? ` (${formatDisplayDate(row.date)})` : ''}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {row.serviceAttendance !== null
                          ? row.serviceAttendance.toLocaleString('en-GH')
                          : '—'}
                      </td>
                      {scopeIncomeTracked && (
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {row.income !== null
                            ? formatIncomeStat(
                                String(row.income),
                                true,
                                scopeCurrency,
                                t
                              )
                            : '—'}
                        </td>
                      )}
                      <td className="py-1.5 text-right tabular-nums">
                        {row.bussingAttendance !== null
                          ? row.bussingAttendance.toLocaleString('en-GH')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Leadership Track Record */}
          {report.tenures.length > 0 && (
            <section className="space-y-2 break-inside-avoid">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                {t('services.leaderTrends.careerTitle')}
              </h2>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-left text-slate-600">
                    <th className="py-1.5 pr-3">
                      {t('services.leaderTrends.columns.church')}
                    </th>
                    <th className="py-1.5 pr-3">
                      {t('services.leaderTrends.columns.level')}
                    </th>
                    <th className="py-1.5 pr-3">
                      {t('services.leaderTrends.columns.status')}
                    </th>
                    <th className="py-1.5 pr-3">
                      {t('services.leaderTrends.columns.tenure')}
                    </th>
                    <th className="py-1.5 pr-3 text-right">
                      {t('services.leaderTrends.columns.weeks')}
                    </th>
                    <th className="py-1.5 pr-3 text-right">
                      {t('services.leaderTrends.columns.avgAttendance')}
                    </th>
                    <th className="py-1.5 text-right">
                      {t('services.leaderTrends.columns.growth')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.tenures.map((ten) => {
                    const growth = formatGrowthDelta(
                      ten.scorecard.attendanceGrowthPct
                    )
                    return (
                      <tr
                        key={ten.serviceLogId}
                        className="border-b border-slate-200 break-inside-avoid"
                      >
                        <td className="py-1.5 pr-3 font-medium text-slate-900">
                          {ten.churchName}
                        </td>
                        <td className="py-1.5 pr-3">
                          {formatChurchLevel(
                            ten.churchLevel as ChurchLevel,
                            t
                          )}
                        </td>
                        <td className="py-1.5 pr-3">
                          {ten.isCurrent
                            ? t('services.leaderTrends.statusActive')
                            : ten.isClosed
                            ? t('services.leaderTrends.statusClosed')
                            : t('services.leaderTrends.statusPast')}
                        </td>
                        <td className="py-1.5 pr-3 tabular-nums text-slate-600">
                          {formatDisplayDate(ten.startedOn) || '—'} –{' '}
                          {ten.isCurrent
                            ? t('services.leaderTrends.present')
                            : formatDisplayDate(ten.endedOn) || '—'}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {ten.scorecard.weeksActive}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {formatStatCount(ten.scorecard.startAvgAttendance)} →{' '}
                          {formatStatCount(ten.scorecard.currentAvgAttendance)}
                        </td>
                        <td className="py-1.5 text-right tabular-nums font-medium">
                          {growth ? growth.label : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}
        </main>
      )}
    </div>
  )
}

export default LeaderTrendsPrint
