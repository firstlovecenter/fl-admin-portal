import { ChurchLevel, Role } from './utils/types'
import { ServantEdgeType, ServantTree } from './utils/allowed-church-ids'

// Permissions Things
export const permitLeader = (churchLevel: ChurchLevel) => {
  let permittedFor: Role[] = []
  switch (churchLevel.toLowerCase()) {
    case 'bacenta':
      permittedFor = [
        'leaderDenomination',
        'leaderOversight',
        'leaderCampus',
        'leaderStream',
        'leaderCouncil',
        'leaderGovernorship',
        'leaderBacenta',
      ]
      break
    case 'governorship':
      permittedFor = [
        'leaderDenomination',
        'leaderOversight',
        'leaderCampus',
        'leaderStream',
        'leaderCouncil',
        'leaderGovernorship',
      ]
      break
    case 'council':
      permittedFor = [
        'leaderDenomination',
        'leaderOversight',
        'leaderCampus',
        'leaderStream',
        'leaderCouncil',
      ]
      break
    case 'stream':
      permittedFor = [
        'leaderDenomination',
        'leaderOversight',
        'leaderCampus',
        'leaderStream',
      ]
      break
    case 'campus':
      permittedFor = ['leaderDenomination', 'leaderOversight', 'leaderCampus']
      break
    case 'oversight':
      permittedFor = ['leaderDenomination', 'leaderOversight']
      break
    case 'denomination':
      permittedFor = ['leaderDenomination']
      break
    default:
      permittedFor = []
      break
  }

  return permittedFor
}

export const permitAdmin = (churchLevel: ChurchLevel) => {
  let permittedFor: Role[] = []
  switch (churchLevel) {
    case 'Bacenta':
      permittedFor = [
        'adminGovernorship',
        'adminCouncil',
        'adminStream',
        'adminCampus',
        'adminDenomination',
        'adminOversight',
      ]
      break
    case 'Governorship':
      permittedFor = [
        'adminDenomination',
        'adminOversight',
        'adminCampus',
        'adminStream',
        'adminCouncil',
        'adminGovernorship',
      ]
      break

    case 'Council':
      permittedFor = [
        'adminDenomination',
        'adminOversight',
        'adminCampus',
        'adminStream',
        'adminCouncil',
      ]
      break
    case 'Stream':
      permittedFor = [
        'adminDenomination',
        'adminOversight',
        'adminCampus',
        'adminStream',
      ]
      break
    case 'Campus':
      permittedFor = ['adminDenomination', 'adminOversight', 'adminCampus']
      break
    case 'Oversight':
      permittedFor = ['adminDenomination', 'adminOversight']
      break
    case 'Denomination':
      permittedFor = ['adminDenomination']
      break
    default:
      permittedFor = []
      break
  }

  return permittedFor
}

export const permitLeaderAdmin = (churchLevel: ChurchLevel): Role[] => {
  return [...permitLeader(churchLevel), ...permitAdmin(churchLevel)]
}

export const permitMe = (churchLevel: ChurchLevel): Role[] => {
  return [
    ...permitLeaderAdmin(churchLevel),
    ...permitArrivals(churchLevel),
    ...permitArrivalsHelpers(churchLevel),
    ...permitTellerStream(),
  ]
}

export const permitArrivals = (churchLevel: ChurchLevel): Role[] => {
  let permittedFor: Role[] = []
  switch (churchLevel) {
    case 'Bacenta':
      permittedFor = [
        'arrivalsAdminCampus',
        'arrivalsAdminStream',
        'arrivalsAdminCouncil',
        'arrivalsAdminGovernorship',
      ]
      break
    case 'Governorship':
      permittedFor = [
        'arrivalsAdminCampus',
        'arrivalsAdminStream',
        'arrivalsAdminCouncil',
        'arrivalsAdminGovernorship',
      ]
      break
    case 'Council':
      permittedFor = [
        'arrivalsAdminCampus',
        'arrivalsAdminStream',
        'arrivalsAdminCouncil',
      ]
      break
    case 'Stream':
      permittedFor = ['arrivalsAdminCampus', 'arrivalsAdminStream']
      break
    case 'Campus':
      permittedFor = ['arrivalsAdminCampus']
      break
    default:
      permittedFor = []
      break
  }

  if (churchLevel === 'Stream') {
    return [...permitAdmin(churchLevel), ...permittedFor]
  }
  return permittedFor
}

export const permitArrivalsCounter = (): Role[] => {
  return ['arrivalsCounterStream']
}

// True when the user's only operational role is Stream Arrivals Counter.
// `fishers` is ignored because it gates the Accounts page only and does not
// imply any church-leadership / dashboard responsibility — counters commonly
// also carry the `fishers` marker.
// Mirrors web-react-ts/src/permission-utils.ts (ADR-001). The FE uses this
// to scope the dashboard + sidebar around counting; BE keeps it in sync so
// future authorization paths can branch on the same predicate.
// Empty roles → false; counter-only must be an affirmative claim.
export const isArrivalsCounterOnly = (roles?: Role[] | null): boolean =>
  hasOnlyRolesFrom(roles, permitArrivalsCounter())

// True when the user's only operational role is Stream Teller. Tellers
// confirm manual bank deposits handed in by governorships and have no
// other responsibility — the FE renders a focused dashboard for them.
// Mirrors `isArrivalsCounterOnly` semantics so authorization paths on
// the BE can branch on the same predicate later (ADR-001).
export const isTellerStreamOnly = (roles?: Role[] | null): boolean =>
  hasOnlyRolesFrom(roles, permitTellerStream())

// Generic version of isArrivalsCounterOnly: true when every operational role
// the user holds is in `allowed`. `fishers` is treated as non-operational;
// empty roles → false. Mirrors web-react-ts/src/permission-utils.ts.
export const hasOnlyRolesFrom = (
  roles: Role[] | null | undefined,
  allowed: Role[]
): boolean => {
  if (!roles?.length || !allowed.length) return false
  const operational = roles.filter((r) => r !== 'fishers')
  if (!operational.length) return false
  return operational.every((r) => allowed.includes(r))
}
export const permitArrivalsPayer = (): Role[] => {
  return ['arrivalsPayerCouncil']
}

export const permitArrivalsHelpers = (churchLevel: ChurchLevel): Role[] => {
  if (churchLevel === 'Stream') {
    return ['arrivalsCounterStream', 'arrivalsPayerCouncil']
  }
  return []
}
export const permitLeaderAdminArrivals = (churchLevel: ChurchLevel): Role[] => {
  return [...permitLeaderAdmin(churchLevel), ...permitArrivals(churchLevel)]
}

export const permitAdminArrivals = (churchLevel: ChurchLevel): Role[] => {
  return [...permitAdmin(churchLevel), ...permitArrivals(churchLevel)]
}

// SYN-294 — who may download the arrivals export (leader phones, vehicle
// top-ups, masked momo numbers) at `churchLevel`: leaders, admins, arrivals
// admins and, at Council, the Arrivals Payer who pays those top-ups. Payers
// are added at Council only — the payer edge sits on a Council, and
// `assertArrivalsExportScope` counts it on that Council alone, never on the
// Stream above it. The Stream Arrivals Counter is left out on purpose:
// counting needs no export, and its edge never satisfies that scope check.
// Gates `handleArrivalsDownload` and the FE Download button alike. MIRROR any
// change in web-react-ts/src/permission-utils.ts (ADR-001).
export const permitArrivalsExport = (churchLevel: ChurchLevel): Role[] => [
  ...permitLeaderAdminArrivals(churchLevel),
  ...(churchLevel === 'Council' ? permitArrivalsPayer() : []),
]

// SYN-185 — exact role set permitted to edit a Bacenta's bussing (top-up)
// details. Deliberately narrower than `permitAdminArrivals('Stream')`, which
// also returns adminOversight/adminDenomination; those roles only ever saw a
// dead-end editor the backend rejected. Used by the FE button gate and the
// `UpdateBacentaBussingDetails` resolver alike. MIRROR any change in
// web-react-ts/src/permission-utils.ts (ADR-001).
export const permitBacentaBussingAdmin = (): Role[] => [
  'adminCampus',
  'adminStream',
  'arrivalsAdminCampus',
  'arrivalsAdminStream',
]

export const permitTellerStream = (): Role[] => {
  return ['tellerStream']
}

// SYN-266 — who may confirm an offering by hand (ManuallyConfirmOfferingPayment)
// on a service at any church level: Stream tellers and Stream-and-higher
// admins. Always pair it with a per-church check (assertCan on the BE, useCan
// on the FE) so the role must cover the service's own church. `fishers` is
// deliberately absent: it maps to no servant edge, so it can never be bound
// to a church.
// MIRROR any change in web-react-ts/src/permission-utils.ts (ADR-001).
export const permitConfirmOffering = (): Role[] => [
  ...permitTellerStream(),
  ...permitAdmin('Stream'),
]

// SYN-230 — every role that can sign in and hold a device. Gates the
// self-scoped push-token and notification-preference operations, which only
// ever touch the caller's own Member node (jwt.userId), so there is nothing to
// scope by church. `permitMe('Bacenta')` was used before, but it omits Stream
// Arrivals Counters, Council Arrivals Payers and fishers-only members — they
// could sign in and enable push, then every RegisterPushToken came back
// FORBIDDEN. Roleless members are still excluded: they receive no reminders.
// MIRROR any change in web-react-ts/src/permission-utils.ts (ADR-001).
export const permitSelfService = (): Role[] => [
  ...permitMe('Bacenta'),
  ...permitArrivalsCounter(),
  ...permitArrivalsPayer(),
  'fishers',
]

// SYN-230 — true when the caller holds any `permitSelfService()` role. The FE
// uses it to skip push-token registration (and the push soft-ask) for roleless
// members, whom the BE gate would reject anyway.
// Mirrors web-react-ts/src/permission-utils.ts (ADR-001).
export const hasSelfServiceRole = (
  roles?: Role[] | null | undefined
): boolean =>
  !!roles?.length && permitSelfService().some((r) => roles.includes(r))

export const permitShepherdingControl = (): Role[] => [
  'leaderGovernorship',
  'leaderCouncil',
  'leaderStream',
  'leaderCampus',
  'leaderOversight',
  'leaderDenomination',
  'adminGovernorship',
  'adminCouncil',
  'adminStream',
  'adminCampus',
  'adminOversight',
  'adminDenomination',
]

// ─────────────────────────────────────────────────────────────────────────
// Per-instance authority helpers.
//
// These mirror `web-react-ts/src/permission-utils.ts` (ADR-001) — any change
// here MUST land in the FE file in the same PR and vice-versa.
//
// The flat `context.jwt?.roles` claim is coarse and unbound — holding
// `adminStream` says nothing about WHICH stream. The per-instance helpers
// answer "at THIS church, does the user hold a role that satisfies this
// permitX(level) set?" by walking the user's servant trees from
// `context.jwt?.servantTrees`.
// ─────────────────────────────────────────────────────────────────────────

// Maps a servant edge `(type, level)` to the coarse Role name produced by
// the auth service. The pairing follows the existing permitX helpers:
//   LEADS / DEPUTY_LEADS  →  leader<Level>
//   IS_ADMIN_FOR          →  admin<Level>
//   DOES_ARRIVALS_FOR     →  arrivalsAdmin<Level>
//   COUNTS_ARRIVALS_FOR   →  arrivalsCounterStream (only Stream is meaningful)
//   IS_TELLER_FOR         →  tellerStream (only Stream is meaningful)
//   IS_ARRIVALS_PAYER_FOR →  arrivalsPayerCouncil (only Council is meaningful)
//
// Returns `null` for pairings the Role enum does not cover (e.g.
// `IS_ADMIN_FOR + Bacenta` — Bacenta has no `admin` relationship in the SDL,
// so this combination should never appear in `servantTrees`, but the helper
// stays total).
export const edgeToRole = (
  type: ServantEdgeType,
  level: ChurchLevel
): Role | null => {
  switch (type) {
    case 'LEADS':
    case 'DEPUTY_LEADS': {
      switch (level) {
        case 'Bacenta':
          return 'leaderBacenta'
        case 'Governorship':
          return 'leaderGovernorship'
        case 'Council':
          return 'leaderCouncil'
        case 'Stream':
          return 'leaderStream'
        case 'Campus':
          return 'leaderCampus'
        case 'Oversight':
          return 'leaderOversight'
        case 'Denomination':
          return 'leaderDenomination'
        default:
          return null
      }
    }
    case 'IS_ADMIN_FOR': {
      switch (level) {
        case 'Governorship':
          return 'adminGovernorship'
        case 'Council':
          return 'adminCouncil'
        case 'Stream':
          return 'adminStream'
        case 'Campus':
          return 'adminCampus'
        case 'Oversight':
          return 'adminOversight'
        case 'Denomination':
          return 'adminDenomination'
        default:
          return null
      }
    }
    case 'DOES_ARRIVALS_FOR': {
      switch (level) {
        case 'Governorship':
          return 'arrivalsAdminGovernorship'
        case 'Council':
          return 'arrivalsAdminCouncil'
        case 'Stream':
          return 'arrivalsAdminStream'
        case 'Campus':
          return 'arrivalsAdminCampus'
        default:
          return null
      }
    }
    case 'COUNTS_ARRIVALS_FOR':
      return level === 'Stream' ? 'arrivalsCounterStream' : null
    case 'IS_TELLER_FOR':
      return level === 'Stream' ? 'tellerStream' : null
    case 'IS_ARRIVALS_PAYER_FOR':
      return level === 'Council' ? 'arrivalsPayerCouncil' : null
    default:
      return null
  }
}

// Returns the coarse roles the user holds AT this specific church. Because
// each tree's `reach` already contains the tree root plus every spine
// descendant, a higher-level edge cascades down by construction — e.g.
// `LEADS` on Oversight X yields `leaderOversight` for every Bacenta below X.
export const rolesAt = (
  trees: ServantTree[] | undefined | null,
  churchId: string | undefined | null
): Role[] => {
  if (!churchId || !trees || trees.length === 0) return []
  const hits: Role[] = []
  for (const tree of trees) {
    if (tree.reach.includes(churchId)) {
      const role = edgeToRole(tree.type, tree.level)
      if (role && !hits.includes(role)) hits.push(role)
    }
  }
  return hits
}

// True iff the user holds any role at `churchId` that satisfies a
// permitX(level) set. The set comes from the existing permitX helpers.
export const canDoAt = (
  trees: ServantTree[] | undefined | null,
  permittedRoles: Role[],
  churchId: string | undefined | null
): boolean => {
  if (!permittedRoles || permittedRoles.length === 0) return false
  const held = rolesAt(trees, churchId)
  return held.some((r) => permittedRoles.includes(r))
}

// Spine visibility — separate from action authority. A user can see a
// crumb's ancestors so the breadcrumb chain renders, but holds no role
// there.
export const isViewable = (
  viewable: string[] | undefined | null,
  churchId: string | undefined | null
): boolean => !!churchId && !!viewable && viewable.includes(churchId)
