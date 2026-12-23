import { useMutation } from '@apollo/client'
import { useTranslation } from 'react-i18next'
import { alertSuccess, throwToSentry } from 'global-utils'
import { displayError, isPermissionError } from 'utils/errorHandler'
import { ADMIN_LEVEL_CONFIG, MultiAdminChurchLevel } from './admin-level-config'

/**
 * Wraps the six admin mutations for one church level. Every action resolves
 * to `true` on success and `false` on failure; failures are already surfaced
 * as a toast (and reported to Sentry unless they are permission refusals), so
 * callers only decide what to do with the dialog state.
 */
const useAdminMutations = (
  churchType: MultiAdminChurchLevel,
  churchId: string
) => {
  const { t } = useTranslation()
  const config = ADMIN_LEVEL_CONFIG[churchType]
  const levelLabel = t(`shared.churchLevel.${churchType}`)

  const refetchOptions = {
    refetchQueries: [
      { query: config.refetchQuery, variables: { id: churchId } },
    ],
    awaitRefetchQueries: true,
  }

  const [makePrimaryMutation] = useMutation(config.makePrimary, refetchOptions)
  const [replacePrimaryMutation] = useMutation(
    config.replacePrimary,
    refetchOptions
  )
  const [removePrimaryMutation] = useMutation(
    config.removePrimary,
    refetchOptions
  )
  const [addAssistantMutation] = useMutation(
    config.addAssistant,
    refetchOptions
  )
  const [removeAssistantMutation] = useMutation(
    config.removeAssistant,
    refetchOptions
  )
  const [promoteAssistantMutation] = useMutation(
    config.promoteAssistant,
    refetchOptions
  )

  const run = async (
    sentryLabel: string,
    action: () => Promise<unknown>,
    successMessage: string
  ) => {
    try {
      await action()
      alertSuccess(successMessage)
      return true
    } catch (error) {
      if (!isPermissionError(error)) {
        throwToSentry(sentryLabel, error)
      }
      displayError(
        t('directory.displayChurchDetails.manageAdminErrorToast'),
        error
      )
      return false
    }
  }

  const primaryAssigned = t(
    'directory.displayChurchDetails.primaryAdminAssignedSuccess',
    { churchType: levelLabel }
  )

  return {
    makePrimary: (adminId: string) =>
      run(
        'Error updating primary admin',
        () =>
          makePrimaryMutation({
            variables: { [config.idKey]: churchId, adminId },
          }),
        primaryAssigned
      ),
    replacePrimary: (newAdminId: string, oldAdminId: string) =>
      run(
        'Error updating primary admin',
        () =>
          replacePrimaryMutation({
            variables: { [config.idKey]: churchId, newAdminId, oldAdminId },
          }),
        primaryAssigned
      ),
    removePrimary: (adminId: string) =>
      run(
        'Error removing primary admin',
        () =>
          removePrimaryMutation({
            variables: { [config.idKey]: churchId, adminId },
          }),
        t('directory.displayChurchDetails.primaryAdminRemovedSuccess', {
          churchType: levelLabel,
        })
      ),
    addAssistant: (adminId: string) =>
      run(
        'Error adding assistant admin',
        () =>
          addAssistantMutation({
            variables: { [config.idKey]: churchId, adminId },
          }),
        t('directory.displayChurchDetails.assistantAdminAddedSuccess')
      ),
    removeAssistant: (adminId: string) =>
      run(
        'Error removing assistant admin',
        () =>
          removeAssistantMutation({
            variables: { [config.idKey]: churchId, adminId },
          }),
        t('directory.displayChurchDetails.assistantAdminRemovedSuccess')
      ),
    promoteAssistant: (adminId: string) =>
      run(
        'Error promoting assistant admin',
        () =>
          promoteAssistantMutation({
            variables: { [config.idKey]: churchId, adminId },
          }),
        t('directory.displayChurchDetails.assistantAdminPromotedSuccess')
      ),
  }
}

export type AdminMutations = ReturnType<typeof useAdminMutations>

export default useAdminMutations
