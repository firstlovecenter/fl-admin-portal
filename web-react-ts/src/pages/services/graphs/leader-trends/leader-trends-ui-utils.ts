import type { TFunction } from 'i18next'
import type { ChurchLevel } from 'global-types'
import { formatChurchLevel } from 'lib/scope-display'
import type {
  LeaderCombinedRollup,
  LeaderTenureTrend,
  LeaderTrendsReport,
} from './LeaderTrendsQueries'

export type SelectableScope =
  | { kind: 'rollup'; id: string; item: LeaderCombinedRollup }
  | { kind: 'tenure'; id: string; item: LeaderTenureTrend }

export const formatDisplayDate = (ymd?: string | null): string => {
  if (!ymd) return ''
  const parsed = Date.parse(`${ymd}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return ymd
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(parsed))
}

export const formatGrowthDelta = (pct?: number | null) => {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return undefined
  }
  const rounded = Math.abs(pct).toFixed(1).replace(/\.0$/, '')
  return {
    label: `${pct >= 0 ? '+' : '-'}${rounded}%`,
    up: pct >= 0,
  }
}

export const formatStatCount = (value?: number | null): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return value.toLocaleString('en-GH', { maximumFractionDigits: 1 })
}

export const toWeekLabel = (
  week: number,
  year: number,
  currentYear: number
) => (year !== currentYear ? `W${week}'${String(year).slice(-2)}` : `W${week}`)

export const buildSelectableScopes = (
  report?: LeaderTrendsReport
): SelectableScope[] => {
  if (!report) return []
  const rollups: SelectableScope[] = report.combinedRollups.map((r) => ({
    kind: 'rollup',
    id: r.id,
    item: r,
  }))
  const tenures: SelectableScope[] = report.tenures.map((ten) => ({
    kind: 'tenure',
    id: ten.serviceLogId,
    item: ten,
  }))
  return [...rollups, ...tenures]
}

export const pickDefaultScope = (
  scopes: SelectableScope[]
): SelectableScope | null => {
  if (scopes.length === 0) return null
  const activeAll = scopes.find(
    (s) => s.kind === 'rollup' && s.item.scopeType === 'ACTIVE_ALL'
  )
  if (activeAll) return activeAll
  const anyRollup = scopes.find((s) => s.kind === 'rollup')
  if (anyRollup) return anyRollup
  const firstActiveTenure = scopes.find(
    (s) => s.kind === 'tenure' && s.item.isCurrent
  )
  return firstActiveTenure ?? scopes[0]
}

export const formatRollupLabel = (
  rollup: LeaderCombinedRollup,
  t: TFunction
): string => {
  if (rollup.scopeType === 'ACTIVE_ALL') {
    return t('services.leaderTrends.activeAllRollupLabel', {
      count: rollup.churchCount,
    })
  }
  if (rollup.scopeType === 'CAREER_ALL') {
    return t('services.leaderTrends.careerAllRollupLabel', {
      count: rollup.churchCount,
    })
  }
  const levelLabel = formatChurchLevel(rollup.churchLevel as ChurchLevel, t)
  return t('services.leaderTrends.combinedRollupLabel', {
    level: levelLabel,
    count: rollup.churchCount,
  })
}

export const formatActiveScopeTitle = (
  selection: SelectableScope | null,
  t: TFunction
): string => {
  if (!selection) return ''
  if (selection.kind === 'rollup') {
    return formatRollupLabel(selection.item, t)
  }
  const levelLabel = formatChurchLevel(
    selection.item.churchLevel as ChurchLevel,
    t
  )
  return `${selection.item.churchName} (${levelLabel})`
}
