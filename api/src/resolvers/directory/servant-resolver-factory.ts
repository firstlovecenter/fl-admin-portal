/**
 * Servant Resolver Factory
 *
 * This is the MAGIC: A factory that generates all 40+ resolvers from a single
 * configuration. When you need to add a new mutation? Add one line to servant-config.ts.
 * That's it.
 *
 * Pattern: Higher-order function wrapping common logic.
 * Result: FROM 200+ lines → 50 lines
 */

import { Context } from '../utils/neo4j-types'
import { Member, Role } from '../utils/types'
import { permitAdmin, permitAdminArrivals } from '../permissions'
import { isAuth } from '../utils/utils'
import { withMemberReadBack } from '../utils/read-back-node'
import {
  AddAssistantAdmin,
  MakeServant,
  PromoteAssistantAdmin,
  RemoveAssistantAdmin,
  RemoveServant,
} from './make-remove-servants'
import { ServantMutationConfig, SERVANT_MUTATIONS } from './servant-config'

/**
 * Resolver factory: Creates a resolver for any servant mutation
 */
const createServantResolver = async (
  config: ServantMutationConfig,
  context: Context,
  args: Member
) => {
  // Denomination Leader make/remove is gated on adminDenomination at the
  // target church (the returned permitAdmin('Denomination') drives
  // validateMutation's isAuth + assertCan) PLUS the broad `fishers` marker.
  // `fishers` is coarse-only (maps to no servant edge), so it is asserted
  // separately below rather than returned here. Mirrors the FE gate (ADR-001):
  // DenominationForm's <RoleView roles={['fishers']}> + the
  // permitAdmin('Denomination') editdenomination route.
  const isDenominationLeader =
    config.churchType === 'Denomination' && config.servantType === 'Leader'

  const getPermittedRoles = (): Role[] => {
    if (isDenominationLeader) {
      return permitAdmin('Denomination')
    }

    // Arrivals Counter uses special permission
    if (config.servantType === 'Leader' && config.churchType === 'Bacenta') {
      return permitAdminArrivals(config.requiredPermissionLevel)
    }

    // Standard permission hierarchy
    return permitAdmin(config.requiredPermissionLevel)
  }

  // Coarse `fishers` guard (JWT-only), layered on top of the adminDenomination
  // gate. Throws FORBIDDEN before any handler/DB work runs.
  if (isDenominationLeader) {
    isAuth(['fishers'], context.jwt?.roles)
  }

  const mirrorOptions = config.mirrorStreamTeller
    ? { mirrorStreamTeller: true }
    : undefined

  if (config.action === 'addAssistant') {
    if (mirrorOptions) {
      return AddAssistantAdmin(
        context,
        args,
        getPermittedRoles(),
        config.churchType,
        mirrorOptions
      )
    }
    return AddAssistantAdmin(
      context,
      args,
      getPermittedRoles(),
      config.churchType
    )
  }
  if (config.action === 'removeAssistant') {
    if (mirrorOptions) {
      return RemoveAssistantAdmin(
        context,
        args,
        getPermittedRoles(),
        config.churchType,
        mirrorOptions
      )
    }
    return RemoveAssistantAdmin(
      context,
      args,
      getPermittedRoles(),
      config.churchType
    )
  }
  if (config.action === 'promoteAssistant') {
    return PromoteAssistantAdmin(
      context,
      args,
      getPermittedRoles(),
      config.churchType
    )
  }
  if (config.action === 'remove') {
    if (mirrorOptions) {
      return RemoveServant(
        context,
        args,
        getPermittedRoles(),
        config.churchType,
        config.servantType,
        undefined,
        mirrorOptions
      )
    }
    return RemoveServant(
      context,
      args,
      getPermittedRoles(),
      config.churchType,
      config.servantType
    )
  }

  if (mirrorOptions) {
    return MakeServant(
      context,
      args,
      getPermittedRoles(),
      config.churchType,
      config.servantType,
      mirrorOptions
    )
  }
  return MakeServant(
    context,
    args,
    getPermittedRoles(),
    config.churchType,
    config.servantType
  )
}

/**
 * Build resolver map from configuration
 *
 * This is the "factory floor"—takes SERVANT_MUTATIONS and produces
 * the complete resolver object. No manual mutation definitions needed.
 */
export const buildServantResolvers = () => {
  const resolvers: Record<string, any> = {}

  SERVANT_MUTATIONS.forEach((config) => {
    // Same as SYN-299: the servant row is built for the Apollo cache and has
    // no history; read the member back so every selected field is answered.
    resolvers[config.name] = withMemberReadBack(
      config.name,
      async (_obj: any, args: Member, context: Context) =>
        createServantResolver(config, context, args)
    )
  })

  return resolvers
}

/**
 * Export the complete resolver map
 */
export default buildServantResolvers()
