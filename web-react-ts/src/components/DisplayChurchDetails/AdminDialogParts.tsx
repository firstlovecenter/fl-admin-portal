import { Form, Formik, FormikHelpers } from 'formik'
import { Loader2, MoreVertical, type LucideIcon } from 'lucide-react'
import { ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import * as Yup from 'yup'
import SearchMember from 'components/formik/SearchMember'
import SubmitButton from 'components/formik/SubmitButton'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from 'components/ui/alert-dialog'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Badge } from 'components/ui/badge'
import { Button } from 'components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from 'components/ui/dropdown-menu'
import { MemberWithoutBioData } from 'global-types'
import { getMemberInitials, getMemberName } from './admin-level-config'

/* ── Row ─────────────────────────────────────────────────────────────── */

export type AdminRowAction = {
  key: string
  label: string
  icon: LucideIcon
  destructive?: boolean
  onSelect: () => void
}

type AdminRowProps = {
  member: MemberWithoutBioData
  isPrimary?: boolean
  actions: AdminRowAction[]
  busy: boolean
  disabled: boolean
}

export const AdminRow = ({
  member,
  isPrimary = false,
  actions,
  busy,
  disabled,
}: AdminRowProps) => {
  const { t } = useTranslation()
  const name = getMemberName(member)
  const spinner = (
    <span className="flex size-11 shrink-0 items-center justify-center">
      <Loader2
        className="size-5 animate-spin text-muted-foreground"
        aria-hidden="true"
      />
    </span>
  )

  return (
    <li
      className="flex min-h-16 items-center gap-3 px-4 py-2.5"
      aria-busy={busy}
    >
      <Avatar className="size-10 shrink-0">
        <AvatarImage src={member.pictureUrl} alt={name} />
        <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
          {getMemberInitials(member)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{name}</p>
        {isPrimary && (
          <Badge
            variant="secondary"
            className="mt-0.5 bg-members/15 text-foreground"
          >
            {t('directory.displayChurchDetails.primaryBadge')}
          </Badge>
        )}
      </div>

      {busy && (
        <span className="sr-only" role="status">
          {t('directory.displayChurchDetails.savingAdminChange')}
        </span>
      )}

      {busy && actions.length === 0 && spinner}

      {/* The trigger stays mounted (disabled, showing the spinner) while busy
          so focus can return to it after a cancel or a failed save. */}
      {actions.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={disabled || busy}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={t('directory.displayChurchDetails.adminActionsFor', {
                name,
              })}
            >
              {busy ? (
                <Loader2
                  className="size-5 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              ) : (
                <MoreVertical className="size-5" aria-hidden="true" />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            {actions.map(({ key, label, icon: Icon, destructive, onSelect }) => (
              <DropdownMenuItem
                key={key}
                variant={destructive ? 'destructive' : 'default'}
                className="min-h-11 gap-2"
                onSelect={onSelect}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}

/* ── Empty state ─────────────────────────────────────────────────────── */

type AdminEmptyStateProps = {
  icon: LucideIcon
  title: string
  body: string
  action?: ReactNode
}

export const AdminEmptyState = ({
  icon: Icon,
  title,
  body,
  action,
}: AdminEmptyStateProps) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center">
    <div className="flex size-11 items-center justify-center rounded-full bg-members/10 text-members">
      <Icon className="size-5" aria-hidden="true" />
    </div>
    <p className="text-sm font-medium text-foreground">{title}</p>
    <p className="max-w-xs text-xs text-muted-foreground">{body}</p>
    {action && <div className="pt-2">{action}</div>}
  </div>
)

/* ── Search form ─────────────────────────────────────────────────────── */

type AdminSearchFormProps = {
  name: string
  label: string
  placeholder: string
  submitLabel: string
  submitIcon?: LucideIcon
  /** Returns an error message when the chosen member is not allowed. */
  rejectMember?: (memberId: string) => string | undefined
  /** Resolve `true` to clear the field. The parent may also unmount the form. */
  onSubmit: (memberId: string) => Promise<boolean>
  onCancel: () => void
  disabled: boolean
}

type SearchValues = Record<string, string>

export const AdminSearchForm = ({
  name,
  label,
  placeholder,
  submitLabel,
  submitIcon: SubmitIcon,
  rejectMember,
  onSubmit,
  onCancel,
  disabled,
}: AdminSearchFormProps) => {
  const { t } = useTranslation()

  const validationSchema = Yup.object({
    [name]: Yup.string()
      .required(t('directory.displayChurchDetails.adminRequired'))
      .test('allowed-member', (value, ctx) => {
        const message = value ? rejectMember?.(value) : undefined
        return message ? ctx.createError({ message }) : true
      }),
  })

  const handleSubmit = async (
    values: SearchValues,
    helpers: FormikHelpers<SearchValues>
  ) => {
    try {
      const done = await onSubmit(values[name])
      if (done) helpers.resetForm({ values: { [name]: '' } })
    } finally {
      helpers.setSubmitting(false)
    }
  }

  return (
    <Formik<SearchValues>
      initialValues={{ [name]: '' }}
      validationSchema={validationSchema}
      onSubmit={handleSubmit}
    >
      {(formik) => (
        <Form className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
          <SearchMember
            name={name}
            label={label}
            placeholder={placeholder}
            setFieldValue={formik.setFieldValue}
            error={formik.errors[name]}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              disabled={formik.isSubmitting}
              onClick={onCancel}
            >
              {t('directory.displayChurchDetails.cancel')}
            </Button>
            <SubmitButton
              formik={formik}
              disabled={disabled}
              className="min-h-11 sm:min-w-0"
            >
              {SubmitIcon && <SubmitIcon className="size-4" aria-hidden="true" />}
              {submitLabel}
            </SubmitButton>
          </div>
        </Form>
      )}
    </Formik>
  )
}

/* ── Confirmation ────────────────────────────────────────────────────── */

export type AdminConfirmation = {
  title: string
  body: string
  confirmLabel: string
  destructive: boolean
}

type AdminConfirmDialogProps = {
  confirmation: AdminConfirmation | null
  working: boolean
  onConfirm: () => void
  onCancel: () => void
}

export const AdminConfirmDialog = ({
  confirmation,
  working,
  onConfirm,
  onCancel,
}: AdminConfirmDialogProps) => {
  const { t } = useTranslation()
  // Keep rendering the last copy while the dialog animates closed, otherwise
  // the title, body and button go blank during the fade-out.
  const lastShown = useRef(confirmation)
  if (confirmation) lastShown.current = confirmation
  const shown = lastShown.current

  return (
    <AlertDialog
      open={confirmation !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen && !working) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown?.title}</AlertDialogTitle>
          <AlertDialogDescription>{shown?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="min-h-11 w-full sm:w-auto"
            disabled={working}
          >
            {t('directory.displayChurchDetails.cancel')}
          </AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: the dialog must stay open
              while the mutation runs so a failure can be retried. */}
          <Button
            type="button"
            variant={shown?.destructive ? 'destructive' : 'default'}
            className="min-h-11 w-full gap-2 sm:w-auto"
            disabled={working}
            onClick={onConfirm}
          >
            {working && (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            )}
            {shown?.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
