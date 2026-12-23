import { TFunction } from 'i18next'
import { MemberWithoutBioData } from 'global-types'
import { getMemberName } from './admin-level-config'
import type { AdminConfirmation } from './AdminDialogParts'

/**
 * A role change that waits for the user to confirm it. Promote and replace
 * snapshot the Primary at the moment the user asked: the refetch that follows
 * the mutation updates props before the confirm closes, and the copy (and the
 * replaced admin's id) must keep describing what the user agreed to.
 */
export type PendingAdminAction =
  | { kind: 'removePrimary'; member: MemberWithoutBioData }
  | { kind: 'removeAssistant'; member: MemberWithoutBioData }
  | {
      kind: 'promote'
      member: MemberWithoutBioData
      currentPrimary?: MemberWithoutBioData
    }
  | {
      kind: 'replacePrimary'
      newAdminId: string
      currentPrimary: MemberWithoutBioData
    }

export const buildAdminConfirmation = (
  pending: PendingAdminAction | null,
  churchTypeLabel: string,
  t: TFunction
): AdminConfirmation | null => {
  if (!pending) return null

  switch (pending.kind) {
    case 'removePrimary':
      return {
        title: t('directory.displayChurchDetails.confirmRemovePrimaryTitle'),
        body: t('directory.displayChurchDetails.confirmRemovePrimaryBody', {
          name: getMemberName(pending.member),
          churchType: churchTypeLabel,
        }),
        confirmLabel: t('directory.displayChurchDetails.confirmRemove'),
        destructive: true,
      }
    case 'removeAssistant':
      return {
        title: t('directory.displayChurchDetails.confirmRemoveAssistantTitle'),
        body: t('directory.displayChurchDetails.confirmRemoveAssistantBody', {
          name: getMemberName(pending.member),
          churchType: churchTypeLabel,
        }),
        confirmLabel: t('directory.displayChurchDetails.confirmRemove'),
        destructive: true,
      }
    case 'promote': {
      const name = getMemberName(pending.member)
      return {
        title: t('directory.displayChurchDetails.confirmPromoteTitle', {
          name,
        }),
        body: pending.currentPrimary
          ? t('directory.displayChurchDetails.confirmPromoteBody', {
              name,
              current: getMemberName(pending.currentPrimary),
            })
          : t('directory.displayChurchDetails.confirmPromoteBodyNoCurrent', {
              name,
              churchType: churchTypeLabel,
            }),
        confirmLabel: t('directory.displayChurchDetails.makePrimary'),
        destructive: false,
      }
    }
    case 'replacePrimary':
      return {
        title: t('directory.displayChurchDetails.confirmReplaceTitle'),
        body: t('directory.displayChurchDetails.confirmReplaceBody', {
          current: getMemberName(pending.currentPrimary),
          churchType: churchTypeLabel,
        }),
        confirmLabel: t('directory.displayChurchDetails.confirmReplaceAction'),
        destructive: true,
      }
    default:
      return null
  }
}
