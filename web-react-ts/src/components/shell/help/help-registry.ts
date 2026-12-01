import {
  Bot,
  Bus,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Home,
  type LucideIcon,
  Map as MapIcon,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Wallet,
} from 'lucide-react'
import type { i18n as I18nInstance, TFunction } from 'i18next'
import i18nDefault from 'lib/i18n'
import { Role } from 'global-types'
import {
  hasOnlyRolesFrom,
  permitArrivalsHelpers,
  permitLeaderAdmin,
  permitLeaderAdminArrivals,
  permitMe,
  permitShepherdingControl,
  permitTellerStream,
} from 'permission-utils'

const focusedSpecialistRoles: Role[] = [
  ...permitArrivalsHelpers('Stream'),
  ...permitTellerStream(),
]

const arrivalsNavRoles: Role[] = [
  ...permitMe('Bacenta').filter(
    (role) =>
      role !== 'leaderDenomination' &&
      role !== 'adminDenomination' &&
      role !== 'leaderOversight' &&
      role !== 'adminOversight' &&
      role !== 'tellerStream'
  ),
  ...permitArrivalsHelpers('Stream'),
]

export interface HelpAction {
  id: string
  titleKey: string
  descriptionKey: string
  keywordsKey: string
  to: string
  category: 'navigate' | 'task'
  icon: LucideIcon
  accentClass?: string
  /**
   * Dot-paths into the active i18n translation bundle whose strings belong to
   * this page. Used to index every word on every page relevant to the user.
   */
  contentPaths: string[]
  /** When true, surfaced in search results & related jumps but omitted from the top-level browse list. */
  isSubPage?: boolean
  roles?: Role[]
  additionalRoles?: Role[]
  hideForRoles?: Role[]
}

export interface HelpSearchResult {
  action: HelpAction
  matchedSnippet?: string
  score: number
}

export interface PageHelpEntry {
  id: string
  match: (pathname: string) => boolean
  titleKey: string
  summaryKey: string
  tipKeys: string[]
  relatedActionIds: string[]
}

export interface TourStep {
  id: string
  target?: string
  titleKey: string
  descriptionKey: string
}

export const helpActions: HelpAction[] = [
  {
    id: 'home',
    titleKey: 'shell.help.actions.home.title',
    descriptionKey: 'shell.help.actions.home.description',
    keywordsKey: 'shell.help.actions.home.keywords',
    to: '/',
    category: 'navigate',
    icon: Home,
    contentPaths: ['dashboard'],
  },
  {
    id: 'members',
    titleKey: 'shell.help.actions.members.title',
    descriptionKey: 'shell.help.actions.members.description',
    keywordsKey: 'shell.help.actions.members.keywords',
    to: '/directory/members',
    category: 'navigate',
    icon: UserCheck,
    accentClass: 'text-members',
    contentPaths: ['directory'],
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'add-member',
    titleKey: 'shell.help.actions.addMember.title',
    descriptionKey: 'shell.help.actions.addMember.description',
    keywordsKey: 'shell.help.actions.addMember.keywords',
    to: '/member/addmember',
    category: 'task',
    icon: UserPlus,
    accentClass: 'text-members',
    contentPaths: [
      'directory.createMember',
      'directory.memberForm',
      'directory.create',
    ],
    roles: permitLeaderAdmin('Bacenta'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'services',
    titleKey: 'shell.help.actions.services.title',
    descriptionKey: 'shell.help.actions.services.description',
    keywordsKey: 'shell.help.actions.services.keywords',
    to: '/services',
    category: 'task',
    icon: ClipboardList,
    accentClass: 'text-churches',
    contentPaths: ['services'],
    hideForRoles: permitArrivalsHelpers('Stream'),
  },
  {
    id: 'arrivals',
    titleKey: 'shell.help.actions.arrivals.title',
    descriptionKey: 'shell.help.actions.arrivals.description',
    keywordsKey: 'shell.help.actions.arrivals.keywords',
    to: '/arrivals',
    category: 'task',
    icon: Bus,
    accentClass: 'text-arrivals',
    contentPaths: ['arrivals'],
    roles: arrivalsNavRoles,
  },
  {
    id: 'accounts',
    titleKey: 'shell.help.actions.accounts.title',
    descriptionKey: 'shell.help.actions.accounts.description',
    keywordsKey: 'shell.help.actions.accounts.keywords',
    to: '/accounts',
    category: 'navigate',
    icon: Wallet,
    accentClass: 'text-banking',
    contentPaths: ['accounts'],
    roles: ['fishers'],
    additionalRoles: [
      'leaderCouncil',
      'adminCouncil',
      'leaderCampus',
      'adminCampus',
    ],
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports',
    titleKey: 'shell.help.actions.reports.title',
    descriptionKey: 'shell.help.actions.reports.description',
    keywordsKey: 'shell.help.actions.reports.keywords',
    to: '/reports',
    category: 'navigate',
    icon: Download,
    accentClass: 'text-banking',
    contentPaths: ['reports.home', 'reports.shared'],
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports-directory',
    titleKey: 'shell.help.actions.reportsDirectory.title',
    descriptionKey: 'shell.help.actions.reportsDirectory.description',
    keywordsKey: 'shell.help.actions.reportsDirectory.keywords',
    to: '/reports/directory',
    category: 'navigate',
    icon: FileSpreadsheet,
    accentClass: 'text-members',
    contentPaths: ['reports.directory'],
    isSubPage: true,
    roles: permitMe('Bacenta'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports-bussing',
    titleKey: 'shell.help.actions.reportsBussing.title',
    descriptionKey: 'shell.help.actions.reportsBussing.description',
    keywordsKey: 'shell.help.actions.reportsBussing.keywords',
    to: '/reports/bussing',
    category: 'navigate',
    icon: FileSpreadsheet,
    accentClass: 'text-arrivals',
    contentPaths: ['reports.bussing'],
    isSubPage: true,
    roles: permitMe('Bacenta'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports-weekday',
    titleKey: 'shell.help.actions.reportsWeekday.title',
    descriptionKey: 'shell.help.actions.reportsWeekday.description',
    keywordsKey: 'shell.help.actions.reportsWeekday.keywords',
    to: '/reports/weekday',
    category: 'navigate',
    icon: FileSpreadsheet,
    accentClass: 'text-churches',
    contentPaths: ['reports.weekday'],
    isSubPage: true,
    roles: permitLeaderAdmin('Bacenta'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports-defaulters',
    titleKey: 'shell.help.actions.reportsDefaulters.title',
    descriptionKey: 'shell.help.actions.reportsDefaulters.description',
    keywordsKey: 'shell.help.actions.reportsDefaulters.keywords',
    to: '/reports/defaulters',
    category: 'navigate',
    icon: FileSpreadsheet,
    accentClass: 'text-banking',
    contentPaths: ['reports.defaulters', 'services.defaulters'],
    isSubPage: true,
    roles: permitLeaderAdmin('Governorship'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'reports-arrivals',
    titleKey: 'shell.help.actions.reportsArrivals.title',
    descriptionKey: 'shell.help.actions.reportsArrivals.description',
    keywordsKey: 'shell.help.actions.reportsArrivals.keywords',
    to: '/reports/arrivals',
    category: 'navigate',
    icon: FileSpreadsheet,
    accentClass: 'text-arrivals',
    contentPaths: ['reports.arrivals'],
    isSubPage: true,
    roles: permitLeaderAdminArrivals('Governorship'),
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'trends',
    titleKey: 'shell.help.actions.trends.title',
    descriptionKey: 'shell.help.actions.trends.description',
    keywordsKey: 'shell.help.actions.trends.keywords',
    to: '/trends',
    category: 'navigate',
    icon: TrendingUp,
    accentClass: 'text-churches',
    contentPaths: ['services.trends', 'services.graphs'],
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'maps',
    titleKey: 'shell.help.actions.maps.title',
    descriptionKey: 'shell.help.actions.maps.description',
    keywordsKey: 'shell.help.actions.maps.keywords',
    to: '/maps',
    category: 'navigate',
    icon: MapIcon,
    accentClass: 'text-maps',
    contentPaths: ['maps'],
    roles: permitMe('Bacenta').filter((role) => role !== 'tellerStream'),
  },
  {
    id: 'shepherding-control',
    titleKey: 'shell.help.actions.shepherdingControl.title',
    descriptionKey: 'shell.help.actions.shepherdingControl.description',
    keywordsKey: 'shell.help.actions.shepherdingControl.keywords',
    to: '/shepherding-control',
    category: 'navigate',
    icon: ShieldCheck,
    contentPaths: ['shepherding'],
    roles: permitShepherdingControl(),
  },
  {
    id: 'ai-assistant',
    titleKey: 'shell.help.actions.aiAssistant.title',
    descriptionKey: 'shell.help.actions.aiAssistant.description',
    keywordsKey: 'shell.help.actions.aiAssistant.keywords',
    to: '/ai-assistant',
    category: 'task',
    icon: Bot,
    contentPaths: ['assistant'],
    hideForRoles: focusedSpecialistRoles,
  },
  {
    id: 'settings',
    titleKey: 'shell.help.actions.settings.title',
    descriptionKey: 'shell.help.actions.settings.description',
    keywordsKey: 'shell.help.actions.settings.keywords',
    to: '/settings',
    category: 'navigate',
    icon: Settings,
    contentPaths: ['settings', 'directory.userProfile'],
  },
]

export const pageHelpEntries: PageHelpEntry[] = [
  {
    id: 'dashboard',
    match: (p) =>
      p === '/' || p === '/servants' || p.startsWith('/dashboard'),
    titleKey: 'shell.help.pages.dashboard.title',
    summaryKey: 'shell.help.pages.dashboard.summary',
    tipKeys: [
      'shell.help.pages.dashboard.tip1',
      'shell.help.pages.dashboard.tip2',
      'shell.help.pages.dashboard.tip3',
    ],
    relatedActionIds: ['services', 'arrivals', 'members', 'reports'],
  },
  {
    id: 'members',
    match: (p) =>
      p.startsWith('/directory') ||
      p.startsWith('/member') ||
      p.endsWith('/members') ||
      p.endsWith('/displaydetails'),
    titleKey: 'shell.help.pages.members.title',
    summaryKey: 'shell.help.pages.members.summary',
    tipKeys: [
      'shell.help.pages.members.tip1',
      'shell.help.pages.members.tip2',
    ],
    relatedActionIds: ['add-member', 'members', 'reports-directory', 'maps'],
  },
  {
    id: 'services',
    match: (p) =>
      p.startsWith('/services') ||
      p.startsWith('/banking') ||
      p.startsWith('/bacenta/record-service') ||
      p.startsWith('/governorship/record-service'),
    titleKey: 'shell.help.pages.services.title',
    summaryKey: 'shell.help.pages.services.summary',
    tipKeys: [
      'shell.help.pages.services.tip1',
      'shell.help.pages.services.tip2',
    ],
    relatedActionIds: ['services', 'trends', 'reports-defaulters', 'accounts'],
  },
  {
    id: 'arrivals',
    match: (p) => p.startsWith('/arrivals'),
    titleKey: 'shell.help.pages.arrivals.title',
    summaryKey: 'shell.help.pages.arrivals.summary',
    tipKeys: [
      'shell.help.pages.arrivals.tip1',
      'shell.help.pages.arrivals.tip2',
    ],
    relatedActionIds: ['arrivals', 'reports-arrivals', 'reports-bussing', 'services'],
  },
  {
    id: 'accounts',
    match: (p) => p.startsWith('/accounts') || p.startsWith('/recon'),
    titleKey: 'shell.help.pages.accounts.title',
    summaryKey: 'shell.help.pages.accounts.summary',
    tipKeys: [
      'shell.help.pages.accounts.tip1',
      'shell.help.pages.accounts.tip2',
    ],
    relatedActionIds: ['accounts', 'services', 'reports'],
  },
  {
    id: 'reports',
    match: (p) => p.startsWith('/reports') || p.startsWith('/trends'),
    titleKey: 'shell.help.pages.reports.title',
    summaryKey: 'shell.help.pages.reports.summary',
    tipKeys: [
      'shell.help.pages.reports.tip1',
      'shell.help.pages.reports.tip2',
    ],
    relatedActionIds: [
      'reports-directory',
      'reports-bussing',
      'reports-weekday',
      'reports-defaulters',
    ],
  },
  {
    id: 'maps',
    match: (p) => p.startsWith('/maps'),
    titleKey: 'shell.help.pages.maps.title',
    summaryKey: 'shell.help.pages.maps.summary',
    tipKeys: ['shell.help.pages.maps.tip1', 'shell.help.pages.maps.tip2'],
    relatedActionIds: ['maps', 'members'],
  },
  {
    id: 'shepherding-control',
    match: (p) => p.startsWith('/shepherding-control'),
    titleKey: 'shell.help.pages.shepherdingControl.title',
    summaryKey: 'shell.help.pages.shepherdingControl.summary',
    tipKeys: [
      'shell.help.pages.shepherdingControl.tip1',
      'shell.help.pages.shepherdingControl.tip2',
    ],
    relatedActionIds: ['shepherding-control', 'members', 'services'],
  },
  {
    id: 'ai-assistant',
    match: (p) => p.startsWith('/ai-assistant'),
    titleKey: 'shell.help.pages.aiAssistant.title',
    summaryKey: 'shell.help.pages.aiAssistant.summary',
    tipKeys: [
      'shell.help.pages.aiAssistant.tip1',
      'shell.help.pages.aiAssistant.tip2',
    ],
    relatedActionIds: ['home', 'reports', 'services'],
  },
  {
    id: 'settings',
    match: (p) => p.startsWith('/settings') || p.startsWith('/user-profile'),
    titleKey: 'shell.help.pages.settings.title',
    summaryKey: 'shell.help.pages.settings.summary',
    tipKeys: [
      'shell.help.pages.settings.tip1',
      'shell.help.pages.settings.tip2',
    ],
    relatedActionIds: ['home', 'settings'],
  },
]

const fallbackPageHelp: PageHelpEntry = {
  id: 'general',
  match: () => true,
  titleKey: 'shell.help.pages.general.title',
  summaryKey: 'shell.help.pages.general.summary',
  tipKeys: [
    'shell.help.pages.general.tip1',
    'shell.help.pages.general.tip2',
  ],
  relatedActionIds: ['home', 'members', 'services', 'arrivals'],
}

export const isHelpActionVisible = (
  action: HelpAction,
  userRoles?: Role[]
): boolean => {
  const roles = userRoles ?? []
  if (action.hideForRoles && hasOnlyRolesFrom(roles, action.hideForRoles)) {
    return false
  }
  if (action.roles && !action.roles.includes('all')) {
    if (!action.roles.some((r) => roles.includes(r))) {
      return false
    }
  }
  if (action.additionalRoles && !action.additionalRoles.includes('all')) {
    if (!action.additionalRoles.some((r) => roles.includes(r))) {
      return false
    }
  }
  return true
}

export const getVisibleHelpActions = (userRoles?: Role[]): HelpAction[] =>
  helpActions.filter((action) => isHelpActionVisible(action, userRoles))

// ---------------------------------------------------------------------------
// Full-text page copy indexing (from active i18n resource bundle)
// ---------------------------------------------------------------------------

const INTERPOLATION_RE = /\{\{[^}]+\}\}/g

const cleanTranslationString = (raw: string): string =>
  raw
    .replace(INTERPOLATION_RE, '')
    .replace(/\s+/g, ' ')
    .trim()

const collectLeafStrings = (node: unknown, out: string[]): void => {
  if (typeof node === 'string') {
    const cleaned = cleanTranslationString(node)
    if (cleaned.length >= 2) {
      out.push(cleaned)
    }
    return
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectLeafStrings(item, out)
    }
    return
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectLeafStrings(value, out)
    }
  }
}

const resolveDotPath = (
  root: Record<string, unknown> | undefined,
  dotPath: string
): unknown => {
  if (!root) return undefined
  let current: unknown = root
  for (const segment of dotPath.split('.')) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

const contentStringsCache = new Map<string, string[]>()

const getPageContentStrings = (
  action: HelpAction,
  i18nInstance: I18nInstance
): string[] => {
  const lang = i18nInstance.resolvedLanguage || i18nInstance.language || 'en'
  const cacheKey = `${lang}::${action.id}`
  const cached = contentStringsCache.get(cacheKey)
  if (cached) return cached

  const bundle =
    (i18nInstance.getResourceBundle(lang, 'translation') as
      | Record<string, unknown>
      | undefined) ??
    (i18nInstance.getResourceBundle('en', 'translation') as
      | Record<string, unknown>
      | undefined)

  const collected: string[] = []
  for (const dotPath of action.contentPaths) {
    collectLeafStrings(resolveDotPath(bundle, dotPath), collected)
  }

  // Deduplicate while preserving order
  const unique = Array.from(new Set(collected))
  contentStringsCache.set(cacheKey, unique)
  return unique
}

const truncateSnippet = (text: string, maxLen = 96): string => {
  if (text.length <= maxLen) return text
  return `${text.slice(0, maxLen - 1).trimEnd()}…`
}

export const searchHelpActions = (
  actions: HelpAction[],
  query: string,
  t: TFunction,
  i18nInstance: I18nInstance = i18nDefault
): HelpSearchResult[] => {
  const normalized = query.trim().toLowerCase()
  if (!normalized) {
    return actions.map((action) => ({ action, score: 0 }))
  }

  const terms = normalized.split(/\s+/).filter(Boolean)
  const results: HelpSearchResult[] = []

  for (const action of actions) {
    const title = t(action.titleKey)
    const description = t(action.descriptionKey)
    const keywords = t(action.keywordsKey)

    const titleLower = title.toLowerCase()
    const metaLower = `${title} ${description} ${keywords} ${action.to}`.toLowerCase()

    let score = 0
    let matchedSnippet: string | undefined

    const allInTitle = terms.every((term) => titleLower.includes(term))
    const allInMeta = terms.every((term) => metaLower.includes(term))

    if (allInTitle) {
      score = titleLower.startsWith(normalized) ? 120 : 100
    } else if (allInMeta) {
      score = 60
    } else {
      const contentStrings = getPageContentStrings(action, i18nInstance)

      // 1. Prefer a single phrase on the page that contains all search terms
      const phraseMatch = contentStrings.find((phrase) => {
        const lower = phrase.toLowerCase()
        return terms.every((term) => lower.includes(term))
      })

      if (phraseMatch) {
        score = 35
        matchedSnippet = truncateSnippet(phraseMatch)
      } else {
        // 2. Fallback: all terms appear across metadata + page content combined
        const combined = `${metaLower} ${contentStrings.join(' ').toLowerCase()}`
        if (terms.every((term) => combined.includes(term))) {
          score = 15
          const snippetCandidate = contentStrings.find((phrase) => {
            const lower = phrase.toLowerCase()
            return terms.some((term) => lower.includes(term))
          })
          if (snippetCandidate) {
            matchedSnippet = truncateSnippet(snippetCandidate)
          }
        }
      }
    }

    if (score > 0) {
      // Slightly prefer top-level pages over sub-pages on equal scores
      if (!action.isSubPage) score += 1
      results.push({ action, matchedSnippet, score })
    }
  }

  return results.sort((a, b) => b.score - a.score)
}

export const filterHelpActions = (
  actions: HelpAction[],
  query: string,
  t: TFunction,
  i18nInstance: I18nInstance = i18nDefault
): HelpAction[] =>
  searchHelpActions(actions, query, t, i18nInstance).map((r) => r.action)

export const getPageHelpForPath = (pathname: string): PageHelpEntry =>
  pageHelpEntries.find((entry) => entry.match(pathname)) ?? fallbackPageHelp

export type UserRoleProfile = 'arrivals' | 'teller' | 'admin' | 'leader'

export const getUserRoleProfile = (userRoles?: Role[]): UserRoleProfile => {
  const roles = userRoles ?? []
  if (hasOnlyRolesFrom(roles, permitArrivalsHelpers('Stream'))) {
    return 'arrivals'
  }
  if (hasOnlyRolesFrom(roles, permitTellerStream())) {
    return 'teller'
  }
  if (roles.some((r) => r.startsWith('admin'))) {
    return 'admin'
  }
  return 'leader'
}

export const getTourStepsForUser = (
  userRoles?: Role[],
  hasScopeOptions = false
): TourStep[] => {
  const profile = getUserRoleProfile(userRoles)

  const steps: TourStep[] = [
    {
      id: 'welcome',
      titleKey: `shell.tour.welcome.${profile}.title`,
      descriptionKey: `shell.tour.welcome.${profile}.description`,
    },
    {
      id: 'search',
      target: 'shell-search',
      titleKey: 'shell.tour.steps.search.title',
      descriptionKey: 'shell.tour.steps.search.description',
    },
    {
      id: 'navigation',
      target: 'shell-primary-nav',
      titleKey: 'shell.tour.steps.navigation.title',
      descriptionKey: 'shell.tour.steps.navigation.description',
    },
  ]

  if (hasScopeOptions) {
    steps.push({
      id: 'scope',
      target: 'shell-scope-picker',
      titleKey: 'shell.tour.steps.scope.title',
      descriptionKey: 'shell.tour.steps.scope.description',
    })
  }

  steps.push({
    id: 'help',
    target: 'shell-help-trigger',
    titleKey: 'shell.tour.steps.help.title',
    descriptionKey: 'shell.tour.steps.help.description',
  })

  return steps
}

const TOUR_STORAGE_PREFIX = 'synago:tour-completed:v1:'

export const hasCompletedTour = (userId?: string): boolean => {
  if (typeof window === 'undefined' || !userId) return true
  try {
    return window.localStorage.getItem(`${TOUR_STORAGE_PREFIX}${userId}`) === '1'
  } catch {
    return true
  }
}

export const markTourCompleted = (userId?: string): void => {
  if (typeof window === 'undefined' || !userId) return
  try {
    window.localStorage.setItem(`${TOUR_STORAGE_PREFIX}${userId}`, '1')
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}
