import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from 'components/ui/button'
import { MemberWithoutBioData } from 'global-types'
import ResponsiveSheet from './ResponsiveSheet'
import { MAX_ASSISTANT_ADMINS, MultiAdminChurchLevel } from './admin-level-config'
import {
  PendingAdminAction,
  buildAdminConfirmation,
} from './admin-confirmation'
import { AdminConfirmDialog } from './AdminDialogParts'
import { AssistantAdminsSection, PrimaryAdminSection } from './AdminSections'
import useAdminMutations from './useAdminMutations'

type ManageAdminsDialogProps = {
  open: boolean
  onClose: () => void
  churchId: string
  churchType: MultiAdminChurchLevel
  /**
   * The Primary Admin. Legacy IS_ADMIN_FOR edges without an `isPrimary` flag
   * resolve here (the SDL `admin` field coalesces a missing flag to true), so
   * existing admins appear as Primary without any data migration.
   */
  admin?: MemberWithoutBioData
  assistantAdmins?: MemberWithoutBioData[]
  canManagePrimary: boolean
  canManageAssistants: boolean
}

const ManageAdminsDialog = ({
  open,
  onClose,
  churchId,
  churchType,
  admin,
  assistantAdmins = [],
  canManagePrimary,
  canManageAssistants,
}: ManageAdminsDialogProps) => {
  const { t } = useTranslation()
  const mutations = useAdminMutations(churchType, churchId)

  const [primaryFormOpen, setPrimaryFormOpen] = useState(false)
  const [assistantFormOpen, setAssistantFormOpen] = useState(false)
  const [pending, setPending] = useState<PendingAdminAction | null>(null)
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const levelLabel = t(`shared.churchLevel.${churchType}`)
  const existingAdminIds = new Set(
    [admin?.id, ...assistantAdmins.map((a) => a.id)].filter(
      (id): id is string => Boolean(id)
    )
  )

  const handleClose = () => {
    if (working) return
    setPrimaryFormOpen(false)
    setAssistantFormOpen(false)
    setPending(null)
    onClose()
  }

  const withBusy = async (memberId: string, action: () => Promise<boolean>) => {
    setWorking(true)
    setBusyMemberId(memberId)
    try {
      return await action()
    } finally {
      setWorking(false)
      setBusyMemberId(null)
    }
  }

  const runPending = async () => {
    if (!pending) return
    let ok = false
    switch (pending.kind) {
      case 'removePrimary':
        ok = await withBusy(pending.member.id, () =>
          mutations.removePrimary(pending.member.id)
        )
        break
      case 'removeAssistant':
        ok = await withBusy(pending.member.id, () =>
          mutations.removeAssistant(pending.member.id)
        )
        break
      case 'promote':
        ok = await withBusy(pending.member.id, () =>
          mutations.promoteAssistant(pending.member.id)
        )
        break
      case 'replacePrimary': {
        const oldAdminId = pending.currentPrimary.id
        ok = await withBusy(oldAdminId, () =>
          mutations.replacePrimary(pending.newAdminId, oldAdminId)
        )
        break
      }
      default:
        break
    }
    if (ok) {
      setPending(null)
      if (pending.kind === 'promote' || pending.kind === 'replacePrimary') {
        setPrimaryFormOpen(false)
      }
    }
  }

  const handlePrimarySelected = async (memberId: string) => {
    const assistant = assistantAdmins.find((a) => a.id === memberId)
    if (assistant) {
      setPending({ kind: 'promote', member: assistant, currentPrimary: admin })
      return false
    }
    if (admin) {
      setPending({
        kind: 'replacePrimary',
        newAdminId: memberId,
        currentPrimary: admin,
      })
      return false
    }
    // Assigning into an empty slot takes nobody's access away — no confirm.
    const ok = await withBusy(memberId, () => mutations.makePrimary(memberId))
    if (ok) setPrimaryFormOpen(false)
    return ok
  }

  const handleAssistantSelected = async (memberId: string) => {
    const ok = await withBusy(memberId, () => mutations.addAssistant(memberId))
    if (ok) setAssistantFormOpen(false)
    return ok
  }

  const common = { busyMemberId, working }

  return (
    <>
      <ResponsiveSheet
        open={open}
        dismissible={!working}
        onOpenChange={(isOpen) => {
          if (!isOpen) handleClose()
        }}
        title={t('directory.displayChurchDetails.manageAdminsDialogTitle', {
          churchType: levelLabel,
        })}
        description={t(
          'directory.displayChurchDetails.manageAdminsDialogDescription',
          { max: MAX_ASSISTANT_ADMINS }
        )}
        footer={
          <Button
            variant="outline"
            type="button"
            className="min-h-11 w-full sm:w-auto"
            disabled={working}
            onClick={handleClose}
          >
            {t('directory.common.close')}
          </Button>
        }
      >
        <div className="space-y-6">
          <PrimaryAdminSection
            {...common}
            admin={admin}
            churchTypeLabel={levelLabel}
            canManagePrimary={canManagePrimary}
            onRemove={(member) => setPending({ kind: 'removePrimary', member })}
            formOpen={primaryFormOpen}
            onOpenForm={() => setPrimaryFormOpen(true)}
            onCancelForm={() => setPrimaryFormOpen(false)}
            onSubmitMember={handlePrimarySelected}
          />
          <AssistantAdminsSection
            {...common}
            assistantAdmins={assistantAdmins}
            existingAdminIds={existingAdminIds}
            canManagePrimary={canManagePrimary}
            canManageAssistants={canManageAssistants}
            onPromote={(member) =>
              setPending({ kind: 'promote', member, currentPrimary: admin })
            }
            onRemove={(member) =>
              setPending({ kind: 'removeAssistant', member })
            }
            formOpen={assistantFormOpen}
            onOpenForm={() => setAssistantFormOpen(true)}
            onCancelForm={() => setAssistantFormOpen(false)}
            onSubmitMember={handleAssistantSelected}
          />
        </div>
      </ResponsiveSheet>
      <AdminConfirmDialog
        confirmation={buildAdminConfirmation(pending, levelLabel, t)}
        working={working}
        onConfirm={runPending}
        onCancel={() => setPending(null)}
      />
    </>
  )
}

export default ManageAdminsDialog
