/**
 * Servant Resolver Configuration
 * This is the SOURCE OF TRUTH for all servant mutations.
 * Adding a new mutation? Add one line here. That's it.
 */

import { ChurchLevel, ServantType } from '../utils/types'

export type ServantMutationAction =
  | 'make'
  | 'remove'
  | 'addAssistant'
  | 'removeAssistant'
  | 'promoteAssistant'

export type ServantMutationConfig = {
  name: string // e.g., "MakeOversightAdmin"
  churchType: ChurchLevel
  servantType: ServantType
  requiredPermissionLevel: ChurchLevel // Which level must you admin to make this change?
  action: ServantMutationAction
  // When set, the factory mirrors this make/remove onto the Stream Teller
  // (IS_TELLER_FOR) edge for the same stream + member. Stream Admins double
  // as Stream Tellers so they can confirm midweek manual-banking offerings.
  mirrorStreamTeller?: boolean
}

/**
 * All servant mutations, declaratively.
 * Format: {name, churchType, servantType, requiredPermissionLevel, action}
 * The factory generates the actual resolvers from this.
 */
export const SERVANT_MUTATIONS: ServantMutationConfig[] = [
  // ADMINISTRATIVE MUTATIONS
  {
    name: 'MakeOversightAdmin',
    churchType: 'Oversight',
    servantType: 'Admin',
    requiredPermissionLevel: 'Denomination',
    action: 'make',
  },
  {
    name: 'RemoveOversightAdmin',
    churchType: 'Oversight',
    servantType: 'Admin',
    requiredPermissionLevel: 'Denomination',
    action: 'remove',
  },
  {
    name: 'AddOversightAssistantAdmin',
    churchType: 'Oversight',
    servantType: 'Admin',
    requiredPermissionLevel: 'Denomination',
    action: 'addAssistant',
  },
  {
    name: 'RemoveOversightAssistantAdmin',
    churchType: 'Oversight',
    servantType: 'Admin',
    requiredPermissionLevel: 'Denomination',
    action: 'removeAssistant',
  },
  {
    name: 'PromoteOversightAssistantAdmin',
    churchType: 'Oversight',
    servantType: 'Admin',
    requiredPermissionLevel: 'Denomination',
    action: 'promoteAssistant',
  },
  {
    name: 'MakeCampusAdmin',
    churchType: 'Campus',
    servantType: 'Admin',
    requiredPermissionLevel: 'Oversight',
    action: 'make',
  },
  {
    name: 'RemoveCampusAdmin',
    churchType: 'Campus',
    servantType: 'Admin',
    requiredPermissionLevel: 'Oversight',
    action: 'remove',
  },
  {
    name: 'AddCampusAssistantAdmin',
    churchType: 'Campus',
    servantType: 'Admin',
    requiredPermissionLevel: 'Oversight',
    action: 'addAssistant',
  },
  {
    name: 'RemoveCampusAssistantAdmin',
    churchType: 'Campus',
    servantType: 'Admin',
    requiredPermissionLevel: 'Oversight',
    action: 'removeAssistant',
  },
  {
    name: 'PromoteCampusAssistantAdmin',
    churchType: 'Campus',
    servantType: 'Admin',
    requiredPermissionLevel: 'Oversight',
    action: 'promoteAssistant',
  },
  {
    name: 'MakeStreamAdmin',
    churchType: 'Stream',
    servantType: 'Admin',
    requiredPermissionLevel: 'Campus',
    action: 'make',
    mirrorStreamTeller: true,
  },
  {
    name: 'RemoveStreamAdmin',
    churchType: 'Stream',
    servantType: 'Admin',
    requiredPermissionLevel: 'Campus',
    action: 'remove',
    mirrorStreamTeller: true,
  },
  {
    name: 'AddStreamAssistantAdmin',
    churchType: 'Stream',
    servantType: 'Admin',
    requiredPermissionLevel: 'Campus',
    action: 'addAssistant',
    mirrorStreamTeller: true,
  },
  {
    name: 'RemoveStreamAssistantAdmin',
    churchType: 'Stream',
    servantType: 'Admin',
    requiredPermissionLevel: 'Campus',
    action: 'removeAssistant',
    mirrorStreamTeller: true,
  },
  {
    name: 'PromoteStreamAssistantAdmin',
    churchType: 'Stream',
    servantType: 'Admin',
    requiredPermissionLevel: 'Campus',
    action: 'promoteAssistant',
  },
  {
    name: 'MakeCouncilAdmin',
    churchType: 'Council',
    servantType: 'Admin',
    requiredPermissionLevel: 'Stream',
    action: 'make',
  },
  {
    name: 'RemoveCouncilAdmin',
    churchType: 'Council',
    servantType: 'Admin',
    requiredPermissionLevel: 'Stream',
    action: 'remove',
  },
  {
    name: 'AddCouncilAssistantAdmin',
    churchType: 'Council',
    servantType: 'Admin',
    requiredPermissionLevel: 'Stream',
    action: 'addAssistant',
  },
  {
    name: 'RemoveCouncilAssistantAdmin',
    churchType: 'Council',
    servantType: 'Admin',
    requiredPermissionLevel: 'Stream',
    action: 'removeAssistant',
  },
  {
    name: 'PromoteCouncilAssistantAdmin',
    churchType: 'Council',
    servantType: 'Admin',
    requiredPermissionLevel: 'Stream',
    action: 'promoteAssistant',
  },
  {
    name: 'MakeGovernorshipAdmin',
    churchType: 'Governorship',
    servantType: 'Admin',
    requiredPermissionLevel: 'Council',
    action: 'make',
  },
  {
    name: 'RemoveGovernorshipAdmin',
    churchType: 'Governorship',
    servantType: 'Admin',
    requiredPermissionLevel: 'Council',
    action: 'remove',
  },
  {
    name: 'AddGovernorshipAssistantAdmin',
    churchType: 'Governorship',
    servantType: 'Admin',
    requiredPermissionLevel: 'Council',
    action: 'addAssistant',
  },
  {
    name: 'RemoveGovernorshipAssistantAdmin',
    churchType: 'Governorship',
    servantType: 'Admin',
    requiredPermissionLevel: 'Council',
    action: 'removeAssistant',
  },
  {
    name: 'PromoteGovernorshipAssistantAdmin',
    churchType: 'Governorship',
    servantType: 'Admin',
    requiredPermissionLevel: 'Council',
    action: 'promoteAssistant',
  },
  // PASTORAL MUTATIONS
  {
    name: 'MakeBacentaLeader',
    churchType: 'Bacenta',
    servantType: 'Leader',
    requiredPermissionLevel: 'Governorship',
    action: 'make',
  },
  {
    name: 'RemoveBacentaLeader',
    churchType: 'Bacenta',
    servantType: 'Leader',
    requiredPermissionLevel: 'Governorship',
    action: 'remove',
  },
  {
    name: 'MakeGovernorshipLeader',
    churchType: 'Governorship',
    servantType: 'Leader',
    requiredPermissionLevel: 'Council',
    action: 'make',
  },
  {
    name: 'RemoveGovernorshipLeader',
    churchType: 'Governorship',
    servantType: 'Leader',
    requiredPermissionLevel: 'Council',
    action: 'remove',
  },
  {
    name: 'MakeCouncilLeader',
    churchType: 'Council',
    servantType: 'Leader',
    requiredPermissionLevel: 'Stream',
    action: 'make',
  },
  {
    name: 'RemoveCouncilLeader',
    churchType: 'Council',
    servantType: 'Leader',
    requiredPermissionLevel: 'Stream',
    action: 'remove',
  },
  {
    name: 'MakeStreamLeader',
    churchType: 'Stream',
    servantType: 'Leader',
    requiredPermissionLevel: 'Campus',
    action: 'make',
  },
  {
    name: 'RemoveStreamLeader',
    churchType: 'Stream',
    servantType: 'Leader',
    requiredPermissionLevel: 'Campus',
    action: 'remove',
  },
  {
    name: 'MakeCampusLeader',
    churchType: 'Campus',
    servantType: 'Leader',
    requiredPermissionLevel: 'Oversight',
    action: 'make',
  },
  {
    name: 'RemoveCampusLeader',
    churchType: 'Campus',
    servantType: 'Leader',
    requiredPermissionLevel: 'Oversight',
    action: 'remove',
  },
  {
    name: 'MakeOversightLeader',
    churchType: 'Oversight',
    servantType: 'Leader',
    requiredPermissionLevel: 'Denomination',
    action: 'make',
  },
  {
    name: 'RemoveOversightLeader',
    churchType: 'Oversight',
    servantType: 'Leader',
    requiredPermissionLevel: 'Denomination',
    action: 'remove',
  },
  {
    name: 'MakeDenominationLeader',
    churchType: 'Denomination',
    servantType: 'Leader',
    requiredPermissionLevel: 'Denomination',
    action: 'make',
  },
  {
    name: 'RemoveDenominationLeader',
    churchType: 'Denomination',
    servantType: 'Leader',
    requiredPermissionLevel: 'Denomination',
    action: 'remove',
  },
]

/**
 * Permission rules: which roles can make which mutations?
 * Key insight: Use permitAdmin(level) which already knows the hierarchy
 */
export const getPermittedRoles = (churchLevel: ChurchLevel): string[] => {
  // This delegates to existing permitAdmin logic
  // No need to reinvent the wheel—reuse what works
  return [`admin${churchLevel}`]
}
