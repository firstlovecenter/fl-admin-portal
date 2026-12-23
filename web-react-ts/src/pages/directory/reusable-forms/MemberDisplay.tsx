import { useContext, useEffect, useState } from 'react'
import { useMutation, useQuery } from '@apollo/client'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import Timeline from 'components/Timeline/Timeline'
import MemberRoleList, { getRank } from 'components/MemberRoleList'
import { throwToSentry, USER_PLACEHOLDER } from 'global-utils'
import { OpenOriginalButton } from 'components/Photo'
import { getMemberDob } from 'lib/date-utils'
import {
  DISPLAY_MEMBER_ADMIN,
  DISPLAY_MEMBER_BIO,
  DISPLAY_MEMBER_CHURCH,
  DISPLAY_MEMBER_LEADERSHIP,
} from 'pages/directory/display/ReadQueries'
import { Member, MemberWithChurches } from 'global-types'
import { permitAdmin, permitLeader, permitLeaderAdmin } from 'permission-utils'
import {
  Phone,
  Save,
  StickyNote,
  MessageCircle,
  Loader2,
  ChevronRight,
  Trash2,
  ArrowRightLeft,
  TrendingUp,
} from 'lucide-react'
import TransferMemberSheet from 'components/directory/TransferMemberSheet'
import { ChurchContext } from 'contexts/ChurchContext'
import { useNavigate } from 'react-router'
import useModal from 'hooks/useModal'
import usePopup from 'hooks/usePopup'
import useCanViewChurch from 'hooks/useCanViewChurch'
import MemberDeleteDialog from 'pages/directory/reusable-forms/MemberDeleteDialog'
import { Field, Form, Formik, FormikHelpers } from 'formik'
import * as Yup from 'yup'
import { Textarea } from 'components/ui/textarea'
import { Label } from 'components/ui/label'
import { UPDATE_MEMBER_STICKY_NOTE } from 'pages/directory/update/UpdateMutations'
import { displayError, isPermissionError } from 'utils/errorHandler'
import RoleView from 'auth/RoleView'
import EditButton from 'components/buttons/EditButton'
import ViewAll from 'components/buttons/ViewAll'
import {
  StickyPageHeader,
  StickyPageHeaderActions,
} from 'components/shell/StickyPageHeader'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Button } from 'components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'components/ui/dialog'
import { Separator } from 'components/ui/separator'
import { Skeleton } from 'components/ui/skeleton'
import { Badge } from 'components/ui/badge'
import { cn } from 'components/lib/utils'

// ── Utilities ────────────────────────────────────────────────────────────────

const escapeVCardText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')

const detectPhotoType = (contentType: string): string => {
  if (contentType.includes('png')) return 'PNG'
  if (contentType.includes('webp')) return 'WEBP'
  if (contentType.includes('gif')) return 'GIF'
  return 'JPEG'
}

const fetchMemberPhoto = async (
  pictureUrl: string | undefined
): Promise<string> => {
  if (!pictureUrl) return ''
  try {
    const response = await fetch(pictureUrl)
    if (!response.ok) return ''
    const buffer = await response.arrayBuffer()
    const uint8 = new Uint8Array(buffer)
    const chunkSize = 0x8000
    let binary = ''
    for (let i = 0; i < uint8.length; i += chunkSize) {
      binary += String.fromCharCode.apply(
        null,
        Array.from(uint8.subarray(i, i + chunkSize))
      )
    }
    const base64 = window.btoa(binary)
    const photoType = detectPhotoType(
      response.headers.get('content-type') ?? ''
    )
    return `PHOTO;ENCODING=b;TYPE=${photoType}:${base64}`
  } catch {
    return ''
  }
}

const generateVCard = async (member: Member, roles: string, t: TFunction) => {
  const middleName = member.middleName?.trim()
  const nameParts = [
    member.lastName ?? '',
    member.firstName ?? '',
    middleName ?? '',
    member.currentTitle ?? '',
    '',
  ]
    .map(escapeVCardText)
    .join(';')

  const councilName = member?.bacenta?.council?.name ?? ''
  const visitationArea = member.visitationArea ?? ''
  const occupation =
    member.occupation?.occupation || t('directory.memberDisplay.vcard.none')
  const maritalStatus =
    member.maritalStatus?.status ?? t('directory.memberDisplay.vcard.unknown')
  const dob = member.dob?.date
  const hasDistinctWhatsapp =
    !!member.whatsappNumber && member.whatsappNumber !== member.phoneNumber

  const photoLine = await fetchMemberPhoto(member.pictureUrl)

  const noteBody = [
    `${t('directory.memberDisplay.vcard.visitationLandmark')}: ${visitationArea}`,
    `${t('directory.memberDisplay.vcard.occupation')}: ${occupation}`,
    `${t('directory.memberDisplay.vcard.maritalStatus')}: ${maritalStatus}`,
    '',
    t('directory.memberDisplay.vcard.rolesInChurch'),
    roles,
  ]
    .map(escapeVCardText)
    .join('\\n')

  const lines: string[] = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${nameParts}`,
    `FN:${escapeVCardText(member.nameWithTitle ?? '')}`,
    `ORG:${escapeVCardText(
      t('directory.memberDisplay.vcard.org', { councilName })
    )}`,
  ]

  if (member.email) {
    lines.push(
      `EMAIL;type=INTERNET;type=HOME;type=pref:${escapeVCardText(member.email)}`
    )
  }
  if (member.phoneNumber) {
    lines.push(`TEL;type=CELL;type=VOICE;type=pref:+${member.phoneNumber}`)
  }
  if (hasDistinctWhatsapp) {
    lines.push(`TEL;type=HOME:+${member.whatsappNumber}`)
  }

  lines.push(`NOTE:${noteBody}`)

  if (photoLine) lines.push(photoLine)
  if (dob) lines.push(`BDAY:${dob}`)
  lines.push(`ADR;TYPE=HOME:;;;;${escapeVCardText(visitationArea)};;`)
  lines.push('END:VCARD')

  return lines.join('\r\n')
}

const returnStringMemberRoles = (
  memberLeader: MemberWithChurches | undefined,
  memberAdmin: MemberWithChurches | undefined
) => {
  const entries = getRank(memberLeader, memberAdmin)
  return entries
    .map((place) => `${place.__typename} ${place.kind}: ${place.name}`)
    .join('\\n')
}

// ── InfoRow ──────────────────────────────────────────────────────────────────

type InfoRowProps = {
  label: string
  value?: string | null
  loading?: boolean
  mono?: boolean
  /** Set true when InfoRow is inside a grid pair — border is on the wrapper */
  noBorder?: boolean
}

const InfoRow = ({ label, value, loading, mono, noBorder }: InfoRowProps) => {
  const rowClass = cn(
    'py-3',
    !noBorder && 'border-b border-border last:border-0'
  )

  if (loading) {
    return (
      <div className={rowClass}>
        <p className="text-xs text-muted-foreground mb-1">{label}</p>
        <Skeleton className="h-5 w-40" />
      </div>
    )
  }
  if (!value) return null

  return (
    <div className={rowClass}>
      <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
      <p
        className={cn(
          'text-sm font-medium text-foreground',
          mono && 'font-mono'
        )}
      >
        {value}
      </p>
    </div>
  )
}

// ── MemberDisplay ─────────────────────────────────────────────────────────────

const MemberDisplay = ({ memberId }: { memberId: string }) => {
  const { t } = useTranslation()
  const {
    data: bioData,
    loading: bioLoading,
    error,
  } = useQuery(DISPLAY_MEMBER_BIO, {
    variables: { id: memberId },
  })
  const { data: churchData, loading: churchLoading } = useQuery(
    DISPLAY_MEMBER_CHURCH,
    { variables: { id: memberId } }
  )

  // Per-instance scope check. The history-log → member-link drill exposes
  // basic Member info (allowed cross-scope per the design call), but the
  // sensitive sections — leadership / admin role lists, full church history
  // timeline, click-through to the foreign Bacenta — must hide when the
  // viewer holds no role at the target Member's Bacenta or any ancestor.
  // `useCanViewChurch` returns false while authority is still loading,
  // so the gated sections stay hidden during the fetch (deny-by-default).
  const memberBacentaId = churchData?.members[0]?.bacenta?.id
  const inScope = useCanViewChurch(memberBacentaId)

  const { data: leaderData, loading: leaderLoading } = useQuery(
    DISPLAY_MEMBER_LEADERSHIP,
    { variables: { id: memberId }, skip: !inScope || !memberId }
  )
  const { data: adminData, loading: adminLoading } = useQuery(
    DISPLAY_MEMBER_ADMIN,
    { variables: { id: memberId }, skip: !inScope || !memberId }
  )

  const loading = bioLoading || churchLoading || leaderLoading || adminLoading
  const { clickCard } = useContext(ChurchContext)
  const navigate = useNavigate()

  useEffect(() => {
    if (error) throwToSentry('Error loading member', error)
  }, [error])

  const member: Member = bioData?.members[0]
  const memberChurch = churchData?.members[0]
  const memberLeader = leaderData?.members[0]
  const memberAdmin = adminData?.members[0]
  const memberBirthday = getMemberDob(member)
  const roles = returnStringMemberRoles(memberLeader, memberAdmin)
  const hasRoles = getRank(memberLeader, memberAdmin).length > 0

  const [UpdateMemberStickyNote, { loading: noteLoading }] = useMutation(
    UPDATE_MEMBER_STICKY_NOTE
  )
  const { show, handleShow, handleClose } = useModal()
  const { isOpen: isDeleteOpen, togglePopup: toggleDelete } = usePopup()
  const [isTransferOpen, setIsTransferOpen] = useState(false)
  const initialValues = { note: member?.stickyNote ?? '' }
  const validationSchema = Yup.object({
    note: Yup.string().required(t('directory.memberDisplay.noteRequired')),
  })

  const onSubmit = async (
    values: typeof initialValues,
    onSubmitProps: FormikHelpers<typeof initialValues>
  ) => {
    onSubmitProps.setSubmitting(true)
    try {
      await UpdateMemberStickyNote({
        variables: {
          id: memberId,
          stickyNote: values.note,
          ids: [memberId],
          historyRecord: `Added Sticky Note: ${values.note}`,
        },
      })
    } catch (e) {
      if (!isPermissionError(e)) {
        throwToSentry('Error saving sticky note', e)
      }
      displayError(t('directory.memberDisplay.couldNotSaveNote'), e)
    } finally {
      onSubmitProps.setSubmitting(false)
      handleClose()
    }
  }

  const onDelete = async () => {
    try {
      await UpdateMemberStickyNote({
        variables: {
          id: memberId,
          stickyNote: '',
          ids: [memberId],
          historyRecord: `Deleted Sticky Note`,
        },
      })
    } catch (e) {
      if (!isPermissionError(e)) {
        throwToSentry('Error deleting sticky note', e)
      }
      displayError(t('directory.memberDisplay.couldNotDeleteNote'), e)
    } finally {
      handleClose()
    }
  }

  const initials = member
    ? `${member.firstName?.[0] ?? ''}${member.lastName?.[0] ?? ''}`
    : ''

  const hasStickyNote = member?.stickyNote && member.stickyNote.trim() !== ''

  return (
    <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
      {member && memberChurch?.bacenta && (
        <TransferMemberSheet
          open={isTransferOpen}
          onClose={() => setIsTransferOpen(false)}
          memberId={memberId}
          memberName={
            member.nameWithTitle ?? `${member.firstName} ${member.lastName}`
          }
          currentBacentaId={memberChurch.bacenta.id}
          currentBacentaName={memberChurch.bacenta.name ?? ''}
        />
      )}
      <MemberDeleteDialog
        open={isDeleteOpen}
        onClose={toggleDelete}
        memberFirstName={member?.firstName ?? ''}
        memberLastName={member?.lastName ?? ''}
        bacentaId={memberChurch?.bacenta?.id}
      />

      {/* Sticky Note Dialog */}
      <Dialog open={show} onOpenChange={(open) => !open && handleClose()}>
        <DialogContent>
          <Formik
            initialValues={initialValues}
            validationSchema={validationSchema}
            onSubmit={onSubmit}
          >
            {(formik) => (
              <Form>
                <DialogHeader>
                  <DialogTitle>
                    {t('directory.memberDisplay.stickyNoteDialogTitle')}
                  </DialogTitle>
                </DialogHeader>
                <div className="py-4 space-y-3">
                  <div className="space-y-1">
                    <p className="text-sm text-arrivals">
                      {t('directory.memberDisplay.stickyNoteVisibility')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('directory.memberDisplay.stickyNoteHint')}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="note">
                      {t('directory.memberDisplay.noteLabel')}
                    </Label>
                    <Field
                      as={Textarea}
                      id="note"
                      name="note"
                      rows={4}
                      placeholder={t('directory.memberDisplay.notePlaceholder')}
                      aria-invalid={
                        !!(formik.touched.note && formik.errors.note)
                      }
                    />
                    {formik.touched.note && formik.errors.note && (
                      <p className="text-xs text-destructive">
                        {formik.errors.note}
                      </p>
                    )}
                  </div>
                </div>
                <DialogFooter>
                  {hasStickyNote && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={onDelete}
                      disabled={noteLoading}
                      className="min-h-11 gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
                    >
                      {noteLoading ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      {t('directory.memberDisplay.deleteNote')}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    disabled={formik.isSubmitting}
                    className="min-h-11"
                  >
                    {formik.isSubmitting ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      t('directory.memberDisplay.saveNote')
                    )}
                  </Button>
                </DialogFooter>
              </Form>
            )}
          </Formik>
        </DialogContent>
      </Dialog>

      {/* ── Top action bar — full width, sticky ── */}
      <StickyPageHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RoleView
              roles={[
                ...permitAdmin('Governorship'),
                ...permitLeader('Bacenta'),
              ]}
            >
              <EditButton link="/member/editmember" />
            </RoleView>

            <RoleView roles={permitLeaderAdmin('Bacenta')}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsTransferOpen(true)}
                disabled={bioLoading || !member}
                className="min-h-[44px] gap-1.5 text-violet-500 border-violet-500/30 hover:bg-violet-500/10 hover:text-violet-500"
              >
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Transfer</span>
              </Button>
            </RoleView>

            <RoleView roles={permitLeaderAdmin('Governorship')}>
              <Button
                type="button"
                variant="outline"
                onClick={toggleDelete}
                disabled={bioLoading || !member}
                className="min-h-[44px] gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {t('directory.memberDisplay.delete')}
                </span>
              </Button>
            </RoleView>
          </div>

          <RoleView roles={['all']} verifyNotId={member?.id}>
            <StickyPageHeaderActions>
              <Button
                variant="outline"
                onClick={handleShow}
                disabled={bioLoading}
                className="min-h-[44px] gap-1.5"
              >
                <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
                {t('directory.memberDisplay.addStickyNote')}
              </Button>
            </StickyPageHeaderActions>
          </RoleView>
        </div>
      </StickyPageHeader>

      {/* ── Page body ── */}
      <div className="max-w-6xl mx-auto px-4 lg:px-6 py-5 lg:py-8">
        {/* ── 2-column grid (lg+) / single column (mobile) ── */}
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[300px_1fr] lg:items-stretch">
          {/* ── LEFT: Identity + contact + membership ── */}
          <aside className="rounded-xl border border-border bg-card overflow-hidden h-full">
            {/* Avatar + name */}
            <div className="flex flex-col items-center gap-4 p-6 pb-5">
              {loading ? (
                <>
                  <Skeleton className="h-36 w-36 rounded-full" />
                  <Skeleton className="h-6 w-48" />
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </>
              ) : (
                <>
                  <Avatar className="h-36 w-36 ring-2 ring-border ring-offset-2 ring-offset-card">
                    <AvatarImage
                      src={member?.pictureUrl || USER_PLACEHOLDER}
                      alt={member?.fullName}
                    />
                    <AvatarFallback className="text-4xl font-semibold bg-muted">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <OpenOriginalButton
                    src={member?.pictureUrl}
                    alt={member?.fullName}
                    className="-mt-2"
                  />

                  <div className="text-center space-y-1 w-full">
                    <h2 className="text-xl font-bold text-foreground leading-tight">
                      {member?.nameWithTitle}
                    </h2>
                    {member?.currentTitle && (
                      <Badge variant="outline" className="text-xs font-normal">
                        {member.currentTitle}
                      </Badge>
                    )}
                  </div>

                  <Button
                    variant="outline"
                    className="w-full gap-2 min-h-[44px]"
                    onClick={async () => {
                      if (!member) return
                      try {
                        const vCard = await generateVCard(
                          { ...member, ...memberChurch },
                          roles,
                          t
                        )
                        const blob = new Blob([vCard], { type: 'text/vcard' })
                        const url = window.URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = url
                        a.download = `${member.nameWithTitle}.vcf`
                        a.click()
                        window.URL.revokeObjectURL(url)
                      } catch (e) {
                        throwToSentry('Error generating vCard', e)
                        displayError(
                          t('directory.memberDisplay.couldNotSaveContact'),
                          e
                        )
                      }
                    }}
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    {t('directory.memberDisplay.saveContact')}
                  </Button>
                </>
              )}
            </div>

            {/* Contact rows */}
            <div className="border-t border-border divide-y divide-border">
              {loading ? (
                <>
                  {[...Array(2)].map((_, i) => (
                    <div key={i} className="flex items-center gap-3 px-4 py-3">
                      <Skeleton className="h-11 w-11 rounded-full shrink-0" />
                      <div className="space-y-1.5 flex-1">
                        <Skeleton className="h-3 w-12" />
                        <Skeleton className="h-4 w-32" />
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <a
                    href={`tel:${member?.phoneNumber}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 active:bg-muted transition-colors min-h-[64px]"
                  >
                    <div className="h-11 w-11 rounded-full bg-arrivals/10 flex items-center justify-center shrink-0">
                      <Phone
                        className="h-5 w-5 text-arrivals"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">
                        {t('directory.memberDisplay.phone')}
                      </p>
                      <p className="text-base font-mono font-bold tabular-nums truncate">
                        +{member?.phoneNumber}
                      </p>
                    </div>
                    <ChevronRight
                      className="h-4 w-4 text-muted-foreground shrink-0"
                      aria-hidden="true"
                    />
                  </a>

                  {/* whatsapp:// is intercepted by the OS and returns the user
                      to the PWA — safer than wa.me (HTTPS) in standalone mode */}
                  <a
                    href={`whatsapp://send?phone=${member?.whatsappNumber}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 active:bg-muted transition-colors min-h-[64px]"
                  >
                    <div className="h-11 w-11 rounded-full bg-banking/10 flex items-center justify-center shrink-0">
                      <MessageCircle
                        className="h-5 w-5 text-banking"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">
                        {t('directory.memberDisplay.whatsapp')}
                      </p>
                      <p className="text-base font-mono font-bold tabular-nums truncate">
                        +{member?.whatsappNumber}
                      </p>
                    </div>
                    <ChevronRight
                      className="h-4 w-4 text-muted-foreground shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                </>
              )}
            </div>

            {/* Church membership */}
            {/*
              Prefer the scoped `bacenta` relationship when the viewer has
              scope (richer data — leader, council). Fall back to the unscoped
              `bacentaSummary` when `bacenta` is null (foreign-member case)
              so the row still renders with the bacenta name as text. The
              fallback is read-only — `useCanViewChurch` returns false for
              the foreign bacenta id, so even if we wired a click it would
              be denied. Keeping it as plain text makes the affordance match
              the state.
            */}
            {(memberChurch?.bacenta ||
              memberChurch?.bacentaSummary ||
              memberChurch?.basonta ||
              churchLoading) && (
              <div className="border-t border-border">
                <div className="px-4 py-2.5 border-b border-border bg-muted/30">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('directory.memberDisplay.churchMembership')}
                  </p>
                </div>
                <div className="divide-y divide-border">
                  {churchLoading ? (
                    <div className="px-4 py-3">
                      <Skeleton className="h-3 w-16 mb-1.5" />
                      <Skeleton className="h-5 w-40" />
                    </div>
                  ) : (
                    <>
                      {memberChurch?.bacenta && inScope && (
                        <button
                          type="button"
                          className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 active:bg-muted transition-colors min-h-[56px]"
                          onClick={() => {
                            clickCard(memberChurch?.bacenta)
                            navigate('/bacenta/displaydetails')
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              {t('shared.churchLevel.Bacenta')}
                            </p>
                            <p className="text-sm font-medium text-foreground truncate">
                              {memberChurch?.bacenta?.name}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        </button>
                      )}
                      {!inScope && memberChurch?.bacentaSummary?.name && (
                        // Out-of-scope: name-only display via the unscoped
                        // `bacentaSummary` @cypher field. No click target,
                        // no chevron, no hover state — drilling into a
                        // foreign Bacenta detail page stays blocked (the
                        // David Dag Vanderpuije history-log → member →
                        // bacenta walk).
                        <div className="w-full flex items-center gap-3 px-4 py-3 min-h-[56px]">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-muted-foreground mb-0.5">
                              {t('shared.churchLevel.Bacenta')}
                            </p>
                            <p className="text-sm font-medium text-foreground truncate">
                              {memberChurch.bacentaSummary.name}
                            </p>
                          </div>
                        </div>
                      )}
                      {/* Basonta is informational — no navigation target */}
                      {memberChurch?.basonta && (
                        <div className="px-4 py-3">
                          <p className="text-xs text-muted-foreground mb-0.5">
                            Basonta
                          </p>
                          <p className="text-sm font-medium text-foreground">
                            {memberChurch?.basonta?.name}
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </aside>

          {/* ── RIGHT: Sticky note + bio data ── */}
          <div className="space-y-4">
            {/* Sticky note */}
            {bioLoading ? (
              <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            ) : hasStickyNote ? (
              <div className="rounded-xl border border-warning/40 bg-warning/5 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <StickyNote
                    className="h-4 w-4 text-warning"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-warning">
                    {t('directory.memberDisplay.stickyNote')}
                  </span>
                </div>
                <p className="text-sm text-foreground leading-relaxed">
                  {member.stickyNote}
                </p>
              </div>
            ) : null}

            {/* Personal Information */}
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="px-4 lg:px-5 py-3 border-b border-border">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('directory.memberDisplay.personalInformation')}
                </h3>
              </div>
              <div className="px-4 lg:px-5">
                {bioLoading ? (
                  <>
                    {[...Array(3)].map((_, i) => (
                      <div
                        key={i}
                        className="py-3 border-b border-border last:border-0"
                      >
                        <Skeleton className="h-3 w-20 mb-1.5" />
                        <Skeleton className="h-5 w-36" />
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    {/* Pair rows: border on wrapper, not on individual InfoRow */}
                    <div className="grid grid-cols-2 border-b border-border">
                      <InfoRow
                        label={t('directory.memberDisplay.firstName')}
                        value={member?.firstName}
                        noBorder
                      />
                      <InfoRow
                        label={t('directory.memberDisplay.lastName')}
                        value={member?.lastName}
                        noBorder
                      />
                    </div>
                    {member?.middleName && (
                      <InfoRow
                        label={t('directory.memberDisplay.middleName')}
                        value={member?.middleName}
                      />
                    )}
                    <div className="grid grid-cols-2 border-b border-border">
                      <InfoRow
                        label={t('directory.memberDisplay.gender')}
                        value={member?.gender?.gender}
                        noBorder
                      />
                      <InfoRow
                        label={t('directory.memberDisplay.maritalStatus')}
                        value={member?.maritalStatus?.status}
                        noBorder
                      />
                    </div>
                    <InfoRow
                      label={t('directory.memberDisplay.dateOfBirth')}
                      value={memberBirthday || undefined}
                    />
                    {member?.occupation?.occupation && (
                      <InfoRow
                        label={t('directory.memberDisplay.occupation')}
                        value={member?.occupation?.occupation}
                      />
                    )}
                    {member?.email && (
                      <InfoRow
                        label={t('directory.memberDisplay.emailAddress')}
                        value={member?.email}
                        mono
                      />
                    )}
                    {member?.visitationArea && (
                      <InfoRow
                        label={t('directory.memberDisplay.locationForIdl')}
                        value={member?.visitationArea.toString()}
                      />
                    )}
                    {member?.currentTitle && (
                      <InfoRow
                        label={t('directory.memberDisplay.pastoralRank')}
                        value={member.currentTitle}
                      />
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Leadership Roles — only rendered when:
                 1. The viewer holds a role at the member's Bacenta or an
                    ancestor (`inScope`). Cross-scope viewers must not see
                    which streams / governorships a foreign member leads —
                    that's the same drill-target enumeration the breadcrumb
                    fix closes. The LEADERSHIP/ADMIN queries are `skip`-ed
                    when `!inScope` so the data isn't even fetched.
                 2. The member actually holds a role (`hasRoles`).
                 Skeleton shows only when we're authorised AND fetching. */}
            {inScope &&
              (adminLoading || leaderLoading ? (
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border bg-muted/30">
                    <Skeleton className="h-3 w-28" />
                  </div>
                  <div className="px-4 py-1">
                    {[...Array(2)].map((_, i) => (
                      <div
                        key={i}
                        className="py-3 border-b border-border last:border-0"
                      >
                        <Skeleton className="h-2.5 w-24 mb-1.5" />
                        <Skeleton className="h-4 w-36" />
                      </div>
                    ))}
                  </div>
                </div>
              ) : hasRoles ? (
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-border bg-muted/30">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('directory.memberDisplay.leadershipRoles')}
                    </p>
                    <RoleView roles={permitAdmin('Oversight')}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 gap-1.5 text-xs text-churches"
                        onClick={() => {
                          clickCard({ id: memberId, __typename: 'Member' })
                          navigate(
                            `/member/trends?memberId=${encodeURIComponent(
                              memberId ?? ''
                            )}`
                          )
                        }}
                      >
                        <TrendingUp className="h-3.5 w-3.5" />
                        <span>{t('directory.memberDisplay.viewTrends')}</span>
                      </Button>
                    </RoleView>
                  </div>
                  <div className="px-2 py-2">
                    <MemberRoleList
                      memberLeader={memberLeader}
                      memberAdmin={memberAdmin}
                    />
                  </div>
                </div>
              ) : null)}
          </div>
        </div>

        {/* ── Church history — mirrors top 2-column grid; left column is intentional negative space.
             Gated by `inScope`: cross-scope viewers must not see another
             member's church history (it reveals leadership changes, audit
             timestamps, and other admin-shaped data the spine filter
             otherwise keeps hidden). The history-log → member-link entry
             point still works for basic Member info; this section is the
             cliff-edge that closes drill-target enumeration. */}
        {inScope && memberChurch?.history?.length > 0 && (
          <div className="mt-8 flex flex-col gap-6 lg:grid lg:grid-cols-[300px_1fr]">
            <div aria-hidden="true" className="hidden lg:block" />
            <div>
              <Separator className="mb-6" />
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('directory.memberDisplay.churchHistory')}
                </h3>
                <div className="flex items-center gap-2">
                  {!hasRoles && (
                    <RoleView roles={permitAdmin('Oversight')}>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[36px] gap-1.5 text-xs"
                        onClick={() => {
                          clickCard({ id: memberId, __typename: 'Member' })
                          navigate(
                            `/member/trends?memberId=${encodeURIComponent(
                              memberId ?? ''
                            )}`
                          )
                        }}
                      >
                        <TrendingUp className="h-3.5 w-3.5 text-churches" />
                        <span>{t('directory.memberDisplay.viewTrends')}</span>
                      </Button>
                    </RoleView>
                  )}
                  <ViewAll to="/member/history" />
                </div>
              </div>
              <Timeline entries={(memberChurch.history ?? []).slice(0, 3)} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default MemberDisplay
