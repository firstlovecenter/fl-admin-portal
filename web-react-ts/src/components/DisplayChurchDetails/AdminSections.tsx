import { useTranslation } from 'react-i18next'
import {
  ArrowUpCircle,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRoundCog,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Button } from 'components/ui/button'
import { Progress } from 'components/ui/progress'
import { MemberWithoutBioData } from 'global-types'
import { MAX_ASSISTANT_ADMINS } from './admin-level-config'
import {
  AdminEmptyState,
  AdminRow,
  AdminRowAction,
  AdminSearchForm,
} from './AdminDialogParts'

const sectionLabel =
  'text-xs font-semibold uppercase tracking-wider text-muted-foreground'

type OutlineActionProps = {
  label: string
  icon: LucideIcon
  disabled: boolean
  onClick: () => void
}

const OutlineAction = ({
  label,
  icon: Icon,
  disabled,
  onClick,
}: OutlineActionProps) => (
  <Button
    type="button"
    variant="outline"
    className="min-h-11 w-full gap-2 sm:w-auto"
    disabled={disabled}
    onClick={onClick}
  >
    <Icon className="size-4" aria-hidden="true" />
    {label}
  </Button>
)

/** Shared by both sections: whatever is busy, and the form open/close/submit. */
type SectionCommonProps = {
  busyMemberId: string | null
  working: boolean
  formOpen: boolean
  onOpenForm: () => void
  onCancelForm: () => void
  onSubmitMember: (memberId: string) => Promise<boolean>
}

/* ── Primary ─────────────────────────────────────────────────────────── */

type PrimaryAdminSectionProps = SectionCommonProps & {
  admin?: MemberWithoutBioData
  churchTypeLabel: string
  canManagePrimary: boolean
  onRemove: (admin: MemberWithoutBioData) => void
}

export const PrimaryAdminSection = ({
  admin,
  churchTypeLabel,
  canManagePrimary,
  onRemove,
  busyMemberId,
  working,
  formOpen,
  onOpenForm,
  onCancelForm,
  onSubmitMember,
}: PrimaryAdminSectionProps) => {
  const { t } = useTranslation()
  const assignLabel = t('directory.displayChurchDetails.setPrimaryAdmin')
  const changeLabel = t('directory.displayChurchDetails.changePrimaryAdmin')

  return (
    <section className="space-y-3" aria-labelledby="primary-admin-heading">
      <h3 id="primary-admin-heading" className={sectionLabel}>
        {t('directory.displayChurchDetails.primaryAdmin')}
      </h3>

      {admin && (
        <ul className="overflow-hidden rounded-xl border border-border bg-card">
          <AdminRow
            member={admin}
            isPrimary
            busy={busyMemberId === admin.id}
            disabled={working}
            actions={
              canManagePrimary
                ? [
                    {
                      key: 'remove',
                      label: t('directory.displayChurchDetails.removeAdmin'),
                      icon: Trash2,
                      destructive: true,
                      onSelect: () => onRemove(admin),
                    },
                  ]
                : []
            }
          />
        </ul>
      )}

      {!admin && !formOpen && (
        <AdminEmptyState
          icon={ShieldCheck}
          title={t('directory.displayChurchDetails.noPrimaryAdminTitle')}
          body={t('directory.displayChurchDetails.noPrimaryAdminBody', {
            churchType: churchTypeLabel,
          })}
          action={
            canManagePrimary && (
              <OutlineAction
                label={assignLabel}
                icon={UserPlus}
                disabled={working}
                onClick={onOpenForm}
              />
            )
          }
        />
      )}

      {canManagePrimary && formOpen && (
        <AdminSearchForm
          name="primaryAdminId"
          label={t('directory.displayChurchDetails.primaryAdmin')}
          placeholder={t('directory.displayChurchDetails.selectAnAdmin')}
          submitLabel={admin ? changeLabel : assignLabel}
          rejectMember={(id) =>
            id === admin?.id
              ? t('directory.displayChurchDetails.alreadyPrimaryError')
              : undefined
          }
          onSubmit={onSubmitMember}
          onCancel={onCancelForm}
          disabled={working}
        />
      )}

      {canManagePrimary && admin && !formOpen && (
        <OutlineAction
          label={changeLabel}
          icon={UserRoundCog}
          disabled={working}
          onClick={onOpenForm}
        />
      )}

      {!canManagePrimary && (
        <p className="text-xs text-muted-foreground">
          {t('directory.displayChurchDetails.primaryReadOnlyHint')}
        </p>
      )}
    </section>
  )
}

/* ── Assistants ──────────────────────────────────────────────────────── */

type AssistantAdminsSectionProps = SectionCommonProps & {
  assistantAdmins: MemberWithoutBioData[]
  existingAdminIds: Set<string>
  canManagePrimary: boolean
  canManageAssistants: boolean
  onPromote: (assistant: MemberWithoutBioData) => void
  onRemove: (assistant: MemberWithoutBioData) => void
}

export const AssistantAdminsSection = ({
  assistantAdmins,
  existingAdminIds,
  canManagePrimary,
  canManageAssistants,
  onPromote,
  onRemove,
  busyMemberId,
  working,
  formOpen,
  onOpenForm,
  onCancelForm,
  onSubmitMember,
}: AssistantAdminsSectionProps) => {
  const { t } = useTranslation()
  const count = assistantAdmins.length
  const atCap = count >= MAX_ASSISTANT_ADMINS
  const canAdd = canManageAssistants && !atCap
  const addLabel = t('directory.displayChurchDetails.addAssistantAdmin')
  const addButton = (
    <OutlineAction
      label={addLabel}
      icon={UserPlus}
      disabled={working}
      onClick={onOpenForm}
    />
  )

  const rowActions = (assistant: MemberWithoutBioData): AdminRowAction[] => {
    if (!canManageAssistants) return []
    const remove: AdminRowAction = {
      key: 'remove',
      label: t('directory.displayChurchDetails.removeAdmin'),
      icon: Trash2,
      destructive: true,
      onSelect: () => onRemove(assistant),
    }
    if (!canManagePrimary) return [remove]
    return [
      {
        key: 'promote',
        label: t('directory.displayChurchDetails.makePrimary'),
        icon: ArrowUpCircle,
        onSelect: () => onPromote(assistant),
      },
      remove,
    ]
  }

  return (
    <section className="space-y-3" aria-labelledby="assistant-admins-heading">
      <div className="space-y-2">
        <h3 id="assistant-admins-heading" className={sectionLabel}>
          {t('directory.displayChurchDetails.assistantAdminsCount', {
            count,
            max: MAX_ASSISTANT_ADMINS,
          })}
        </h3>
        <Progress
          value={(count / MAX_ASSISTANT_ADMINS) * 100}
          className="h-1.5"
          aria-label={t('directory.displayChurchDetails.assistantSlotsUsed', {
            count,
            max: MAX_ASSISTANT_ADMINS,
          })}
        />
      </div>

      {count > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {assistantAdmins.map((assistant) => (
            <AdminRow
              key={assistant.id}
              member={assistant}
              busy={busyMemberId === assistant.id}
              disabled={working}
              actions={rowActions(assistant)}
            />
          ))}
        </ul>
      )}

      {count === 0 && !formOpen && (
        <AdminEmptyState
          icon={Users}
          title={t('directory.displayChurchDetails.noAssistantAdminsTitle')}
          body={t('directory.displayChurchDetails.noAssistantAdminsBody', {
            max: MAX_ASSISTANT_ADMINS,
          })}
          action={canAdd && addButton}
        />
      )}

      {canManageAssistants && atCap && (
        <p className="rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
          {t('directory.displayChurchDetails.maxAssistantsReached', {
            max: MAX_ASSISTANT_ADMINS,
          })}
        </p>
      )}

      {canAdd && formOpen && (
        <AdminSearchForm
          name="assistantAdminId"
          label={t('directory.displayChurchDetails.assistantAdmin')}
          placeholder={t('directory.displayChurchDetails.selectAssistantAdmin')}
          submitLabel={addLabel}
          submitIcon={UserPlus}
          rejectMember={(id) =>
            existingAdminIds.has(id)
              ? t('directory.displayChurchDetails.duplicateAdminError')
              : undefined
          }
          onSubmit={onSubmitMember}
          onCancel={onCancelForm}
          disabled={working}
        />
      )}

      {canAdd && !formOpen && count > 0 && addButton}
    </section>
  )
}
