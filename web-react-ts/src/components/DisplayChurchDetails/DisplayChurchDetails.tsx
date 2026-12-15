import RoleView from 'auth/RoleView'
import useAuth from 'auth/useAuth'
import { Button } from 'components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from 'components/ui/dialog'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Separator } from 'components/ui/separator'
import { ChurchContext } from 'contexts/ChurchContext'
import { MemberContext } from 'contexts/MemberContext'
import {
  Church,
  ChurchIdAndName,
  ChurchLevel,
  MemberWithoutBioData,
  Role,
  VacationStatusOptions,
} from 'global-types'
import { directoryLock } from 'global-utils'
import useModal from 'hooks/useModal'
import { ArrowRightLeft, ChevronRight, MapPin, Pencil, PencilLine, XCircle } from 'lucide-react'
import TransferChurchSheet, { TransferableLevel } from 'components/directory/TransferChurchSheet'
import { BacentaWithArrivals } from 'pages/arrivals/arrivals-types'
import { DetailsArray } from 'pages/directory/display/DetailsBacenta'
import UpdateBusPaymentDialog from 'pages/directory/update/UpdateBusPaymentDialog'
import {
  permitAdmin,
  permitAdminArrivals,
  permitBacentaBussingAdmin,
} from 'permission-utils'
import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import Breadcrumb, { BreadcrumbType } from './Breadcrumb'
import ManageAdminsDialog from './ManageAdminsDialog'
import {
  MultiAdminChurchLevel,
  isMultiAdminChurchLevel,
} from './admin-level-config'
import EditButton from 'components/buttons/EditButton'
import CloseDownBacentaButton from 'components/buttons/CloseDownBacentaButton'
import {
  StickyPageHeader,
  StickyPageHeaderActions,
} from 'components/shell/StickyPageHeader'
import LeaderAvatar from 'components/LeaderAvatar/LeaderAvatar'
import MemberAvatarWithName from 'components/LeaderAvatar/MemberAvatarWithName'
import Last3WeeksCard, {
  Last3WeeksCardProps,
  shouldFill,
} from 'components/Last3WeeksCard'
import DetailsCard from 'components/card/DetailsCard'
import Timeline, { TimelineElement } from 'components/Timeline/Timeline'
import ViewAll from 'components/buttons/ViewAll'
import ChurchButton from 'components/buttons/ChurchButton/ChurchButton'
import ChurchRow from 'components/buttons/ChurchButton/ChurchRow'

type DisplayChurchDetailsProps = {
  details: DetailsArray
  loading: boolean
  church?: BacentaWithArrivals
  name: string
  leaderTitle: string
  leader: MemberWithoutBioData
  admin?: MemberWithoutBioData
  assistantAdmins?: MemberWithoutBioData[]
  deputyLeader?: MemberWithoutBioData
  churchId: string
  churchType: ChurchLevel
  subChurch?: ChurchLevel
  editlink: string
  editPermitted: Role[]
  history: TimelineElement[]
  breadcrumb: BreadcrumbType[]
  buttons: Church[]
  vacation?: VacationStatusOptions
  momoNumber?: string
  location?: {
    longitude: number
    latitude: number
  }
  last3Weeks?: Last3WeeksCardProps['last3Weeks']
  parentChurchId?: string
}

const DisplayChurchDetails = (props: DisplayChurchDetailsProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  let needsAdmin = false
  let roles: Role[] = []

  switch (props.churchType) {
    case 'Governorship':
      needsAdmin = true
      roles = permitAdmin('Council')
      break
    case 'Council':
      needsAdmin = true
      roles = permitAdmin('Stream')
      break
    case 'Stream':
      needsAdmin = true
      roles = permitAdmin('Campus')
      break
    case 'Campus':
      needsAdmin = true
      roles = permitAdmin('Oversight')
      break
    case 'Oversight':
      needsAdmin = true
      roles = permitAdmin('Denomination')
      break
    case 'Denomination':
      needsAdmin = true
      roles = []
      break
    default:
      needsAdmin = false
      break
  }

  const { currentUser } = useContext(MemberContext)
  const { isAuthorised } = useAuth()
  const { show, handleShow, handleClose } = useModal()
  const [editBussingOpen, setEditBussingOpen] = useState(false)
  const [recordDialogOpen, setRecordDialogOpen] = useState(false)
  const [isTransferOpen, setIsTransferOpen] = useState(false)

  const transferableLevels: ChurchLevel[] = ['Bacenta', 'Governorship', 'Council', 'Stream']
  const isTransferable =
    transferableLevels.includes(props.churchType) && !!props.parentChurchId
  const { clickCard } = useContext(ChurchContext)

  const assistantAdmins = props.assistantAdmins ?? []
  const isMultiAdmin = isMultiAdminChurchLevel(props.churchType)
  const canManagePrimary = roles.length > 0 && isAuthorised(roles)
  const isPrimaryAdmin =
    isMultiAdmin &&
    Boolean(props.admin?.id && currentUser?.id && props.admin.id === currentUser.id)
  const canManageAssistants = isMultiAdmin && (canManagePrimary || isPrimaryAdmin)

  const adminInitials = props.admin
    ? `${props.admin?.firstName?.[0] ?? ''}${props.admin?.lastName?.[0] ?? ''}`
    : ''

  const identityBlock = (
    <>
      <div>
        <LeaderAvatar leader={props.leader} leaderTitle={props.leaderTitle} />

        {needsAdmin && (props.admin || assistantAdmins.length > 0 || canManageAssistants) && (
          <div className="space-y-1 -mt-2">
            <div className="flex flex-wrap items-center gap-2">
              {props.admin && (
                <Link
                  to="/member/displaydetails"
                  onClick={() => clickCard(props.admin)}
                  className="flex min-h-11 min-w-0 items-center gap-2 no-underline transition-opacity hover:opacity-80"
                >
                  <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {assistantAdmins.length > 0
                      ? t('directory.displayChurchDetails.primaryAdmin')
                      : t('directory.displayChurchDetails.admin')}
                  </span>
                  <Avatar className="h-6 w-6 shrink-0">
                    <AvatarImage
                      src={props.admin.pictureUrl}
                      alt={`${props.admin.firstName} ${props.admin.lastName}`}
                    />
                    <AvatarFallback className="bg-muted text-[10px] font-medium text-muted-foreground">
                      {adminInitials}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate text-xs font-medium text-foreground">
                    {props.admin.firstName} {props.admin.lastName}
                  </span>
                </Link>
              )}
              {canManageAssistants && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11 gap-1 px-2.5 text-xs"
                  onClick={handleShow}
                >
                  <Pencil className="h-3 w-3" />
                  {props.admin || assistantAdmins.length > 0
                    ? t('directory.displayChurchDetails.manageAdmins')
                    : t('directory.displayChurchDetails.addAdmin')}
                </Button>
              )}
            </div>

            {assistantAdmins.length > 0 && (
              <div className="space-y-0.5 pl-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {t('directory.displayChurchDetails.assistantAdmins')}
                </p>
                <div className="flex flex-col">
                  {assistantAdmins.map((assistant) => {
                    const initials = `${assistant.firstName?.[0] ?? ''}${
                      assistant.lastName?.[0] ?? ''
                    }`
                    return (
                      <Link
                        key={assistant.id}
                        to="/member/displaydetails"
                        onClick={() => clickCard(assistant)}
                        className="flex min-h-11 min-w-0 items-center gap-2 no-underline transition-opacity hover:opacity-80"
                      >
                        <Avatar className="h-6 w-6 shrink-0">
                          <AvatarImage
                            src={assistant.pictureUrl}
                            alt={`${assistant.firstName} ${assistant.lastName}`}
                          />
                          <AvatarFallback className="bg-muted text-[10px] font-medium text-muted-foreground">
                            {initials}
                          </AvatarFallback>
                        </Avatar>
                        <span className="truncate text-xs font-medium text-foreground">
                          {assistant.firstName} {assistant.lastName}
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {props.churchType === 'Bacenta' && (
        <div className="space-y-2">
          {props.deputyLeader && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground w-24 shrink-0">
                {t('directory.displayChurchDetails.deputyLeader')}
              </span>
              <MemberAvatarWithName member={props.deputyLeader} />
            </div>
          )}
          {props.admin && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground w-24 shrink-0">
                {t('directory.displayChurchDetails.bacentaAdmin')}
              </span>
              <MemberAvatarWithName member={props.admin} />
            </div>
          )}
        </div>
      )}
    </>
  )

  // Arrivals admins set the urvan/sprinter top-up amounts; the bacenta leader
  // sets the momo number. The dialog shows each their own fields — the trigger
  // just needs to be visible to either.
  const canEditBusPayment =
    isAuthorised(permitBacentaBussingAdmin()) ||
    (isAuthorised(['leaderBacenta']) && currentUser.id === props?.leader?.id)

  const busPaymentBlock =
    props.churchType === 'Bacenta' && canEditBusPayment ? (
      <>
        {!props.momoNumber && !props.loading && (
          <p className="text-sm font-semibold text-destructive text-center">
            {t('directory.displayChurchDetails.noMomoWarning')}
          </p>
        )}
        <Button
          className="w-full"
          variant="outline"
          onClick={() => setEditBussingOpen(true)}
        >
          {t('directory.displayChurchDetails.busPaymentDetails')}
        </Button>
      </>
    ) : null

  const actionButtonsBlock = (
    <div className="space-y-3">
      <Button
        className="w-full"
        size="lg"
        onClick={() => {
          navigate('/trends', {
            state: {
              overrideChurch: {
                id: props.churchId,
                name: props.name,
                __typename: props.churchType,
              } satisfies ChurchIdAndName,
            },
          })
        }}
      >
        {t('directory.displayChurchDetails.viewTrends')}
      </Button>

      {shouldFill({
        last3Weeks: props.last3Weeks ?? [],
        vacation: props.vacation ?? 'Active',
      }) && (
        <Button
          className="w-full"
          size="lg"
          onClick={() => {
            if (props.churchType === 'Bacenta') {
              clickCard({
                id: props.churchId,
                name: props.name,
                __typename: props.churchType,
              })
              setRecordDialogOpen(true)
              return
            }
            navigate('/services', {
              state: {
                overrideChurch: {
                  id: props.churchId,
                  name: props.name,
                  __typename: props.churchType,
                } satisfies ChurchIdAndName,
              },
            })
          }}
        >
          {props.churchType === 'Bacenta'
            ? t('directory.displayChurchDetails.fillServiceForm')
            : t('directory.displayChurchDetails.serviceForms')}
        </Button>
      )}
    </div>
  )

  const locationBlock =
    props?.location && props.location?.latitude !== 0 ? (
      <div className="text-center py-4">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          {t('directory.displayChurchDetails.location')}
        </h3>
        <p className="text-xs text-muted-foreground mb-3">
          {t('directory.displayChurchDetails.clickForDirections')}
        </p>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${props?.location?.latitude}%2C${props?.location?.longitude}`}
          className="inline-flex items-center justify-center h-16 w-16 rounded-full bg-muted hover:bg-muted/80 active:bg-muted/80 transition-colors"
        >
          <MapPin className="h-8 w-8 text-[hsl(var(--maps))]" />
        </a>
      </div>
    ) : null

  const last3WeeksBlock =
    props.last3Weeks && props.details[2]?.number === 'Active' ? (
      <Last3WeeksCard last3Weeks={props.last3Weeks} />
    ) : null

  return (
    <div className="min-h-svh bg-background pb-[env(safe-area-inset-bottom)]">
      {isTransferable && (
        <TransferChurchSheet
          open={isTransferOpen}
          onClose={() => setIsTransferOpen(false)}
          churchId={props.churchId}
          churchName={props.name}
          churchLevel={props.churchType as TransferableLevel}
          oldParentId={props.parentChurchId!}
        />
      )}

      {/* Header */}
      <StickyPageHeader>
        <Breadcrumb breadcrumb={props.breadcrumb} />
        <div className="flex items-center justify-between mt-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground lg:text-3xl">
            {props.name}{' '}
            <span className="text-members">
              {t(`shared.churchLevel.${props.churchType}`)}
            </span>
          </h1>
          {directoryLock(currentUser, props.churchType) && (
            <RoleView roles={props.editPermitted} directoryLock>
              <StickyPageHeaderActions>
                <EditButton link={props.editlink} />
                {isTransferable && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsTransferOpen(true)}
                    className="min-h-[44px] gap-1.5 text-violet-500 border-violet-500/30 hover:bg-violet-500/10 hover:text-violet-500"
                  >
                    <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Transfer</span>
                  </Button>
                )}
                {props.churchType === 'Bacenta' && props.leader?.id && (
                  <CloseDownBacentaButton
                    bacentaId={props.churchId}
                    bacentaName={props.name}
                    leaderId={props.leader.id}
                    memberCount={props.church?.memberCount}
                  />
                )}
              </StickyPageHeaderActions>
            </RoleView>
          )}
        </div>
      </StickyPageHeader>

      {/* Bus payment details dialog */}
      {props.churchType === 'Bacenta' && (
        <UpdateBusPaymentDialog
          open={editBussingOpen}
          onOpenChange={setEditBussingOpen}
        />
      )}

      {/* Fill Service Form dialog (Bacenta only) */}
      {props.churchType === 'Bacenta' && (
        <Dialog open={recordDialogOpen} onOpenChange={setRecordDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t('dashboard.userDashboard.dialog.title')}</DialogTitle>
              <DialogDescription>
                {t('dashboard.userDashboard.dialog.description')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRecordDialogOpen(false)
                  navigate('/bacenta/record-service')
                }}
                className="group flex min-h-[64px] w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent active:scale-[0.99]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-members/10 text-members">
                  <PencilLine className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {t('dashboard.userDashboard.dialog.recordService.title')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'dashboard.userDashboard.dialog.recordService.subtitle'
                    )}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecordDialogOpen(false)
                  navigate('/services/bacenta/no-service')
                }}
                className="group flex min-h-[64px] w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent active:scale-[0.99]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                  <XCircle className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {t('dashboard.userDashboard.dialog.cancelService.title')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'dashboard.userDashboard.dialog.cancelService.subtitle'
                    )}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Manage Admins Dialog */}
      {isMultiAdmin && canManageAssistants && (
        <ManageAdminsDialog
          open={show}
          onClose={handleClose}
          churchId={props.churchId}
          churchType={props.churchType as MultiAdminChurchLevel}
          admin={props.admin}
          assistantAdmins={assistantAdmins}
          canManagePrimary={canManagePrimary}
          canManageAssistants={canManageAssistants}
        />
      )}

      <div className="max-w-6xl mx-auto px-4 lg:px-6 py-5 lg:py-8">
        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[320px_1fr] lg:gap-8 lg:items-start">
          {/* LEFT — identity panel (desktop only) */}
          <aside className="hidden lg:flex lg:flex-col lg:gap-5 lg:sticky lg:top-40 lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-6">
            {identityBlock}
            {busPaymentBlock}
            {actionButtonsBlock}
            {locationBlock}
          </aside>

          {/* MAIN content */}
          <div className="space-y-5 min-w-0">
            {/* Mobile-only identity */}
            <div className="space-y-5 lg:hidden">{identityBlock}</div>

            {/* Detail stat cards */}
            {props.details?.length > 0 && (
              <div className="grid grid-cols-2 gap-0">
                {props.details.map((detail, i) => (
                  <div
                    key={i}
                    className={detail.width === 12 ? 'col-span-2' : 'col-span-1'}
                  >
                    <DetailsCard
                      onClick={detail.onClick ?? (() => navigate(detail.link))}
                      heading={detail.title}
                      detail={
                        !props.loading ? detail?.number?.toString() || '0' : ''
                      }
                      vacationCount={
                        !props.loading
                          ? detail?.vacationCount?.toString() || '0'
                          : ''
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Last 3 weeks — desktop placement (alongside stats) */}
            <div className="hidden lg:block">{last3WeeksBlock}</div>

            {/* Mobile-only actions + location */}
            <div className="space-y-5 lg:hidden">
              {busPaymentBlock}
              {actionButtonsBlock}
              {locationBlock}
            </div>

            {/* Last 3 weeks — mobile placement (after location, original order) */}
            <div className="lg:hidden">{last3WeeksBlock}</div>
          </div>
        </div>

        {/* Bottom section — sub-churches (left) + history (right) on lg+ */}
        {!props.loading && (props.subChurch || props.history?.length > 0) && (
          <div className="mt-8 lg:mt-10">
            <Separator className="mb-6" />
            <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[320px_1fr] lg:gap-8 lg:items-start">
              {/* LEFT — sub-churches (empty on Bacenta) */}
              <div>
                {props.subChurch && props.buttons?.length > 0 && (
                  <>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('directory.displayChurchDetails.subChurchLocations', {
                          subChurch: t(`shared.churchLevel.${props.subChurch}`),
                        })}
                      </h3>
                      <ViewAll
                        to={`/${props.subChurch.toLowerCase()}/displayall`}
                        label={t(
                          'directory.displayChurchDetails.viewAllSubChurch',
                          {
                            subChurchPlural: t(
                              `shared.churchLevelPlural.${props.subChurch}`
                            ),
                          }
                        )}
                      />
                    </div>
                    {(() => {
                      const PREVIEW_LIMIT = 3
                      const visible = props.buttons.slice(0, PREVIEW_LIMIT)
                      const remaining = Math.max(
                        0,
                        props.buttons.length - PREVIEW_LIMIT
                      )
                      const moreHref = `/${props.subChurch?.toLowerCase()}/displayall`

                      return (
                        <>
                          {/* Mobile: chip buttons */}
                          <div className="flex flex-wrap gap-2 lg:hidden">
                            {visible.map((church, index) => (
                              <ChurchButton key={index} church={church} />
                            ))}
                            {remaining > 0 && (
                              <Link to={moreHref}>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="gap-1 border-dashed text-nowrap text-members hover:bg-members/10 hover:text-members"
                                >
                                  {t('directory.displayChurchDetails.moreCount', {
                                    count: remaining,
                                  })}
                                  <ChevronRight className="size-3.5" />
                                </Button>
                              </Link>
                            )}
                          </div>
                          {/* Desktop: stacked rows */}
                          <div className="hidden lg:block divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
                            {visible.map((church, index) => (
                              <ChurchRow key={index} church={church} />
                            ))}
                            {remaining > 0 && (
                              <Link
                                to={moreHref}
                                className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/50 active:bg-muted"
                              >
                                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-members/10">
                                  <span className="text-xs font-semibold text-members">
                                    +{remaining}
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-base font-semibold text-members">
                                    {t(
                                      'directory.displayChurchDetails.moreSubChurches',
                                      {
                                        count: remaining,
                                        subChurch:
                                          remaining === 1
                                            ? t(
                                                `shared.churchLevel.${props.subChurch}`
                                              )
                                            : t(
                                                `shared.churchLevelPlural.${props.subChurch}`
                                              ),
                                      }
                                    )}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {t('directory.displayChurchDetails.showAll')}
                                  </p>
                                </div>
                                <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                              </Link>
                            )}
                          </div>
                        </>
                      )
                    })()}
                  </>
                )}

                {props.subChurch && !props.buttons?.length && (
                  <RoleView
                    roles={
                      props.subChurch === 'Bacenta'
                        ? permitAdminArrivals('Council')
                        : permitAdmin(props.churchType)
                    }
                  >
                    <Button
                      className="w-full sm:w-auto"
                      variant="outline"
                      onClick={() =>
                        navigate(
                          `/${props.subChurch?.toLowerCase()}/add${props.subChurch?.toLowerCase()}`
                        )
                      }
                    >
                      {t('directory.displayChurchDetails.addNewSubChurch', {
                        subChurch: t(`shared.churchLevel.${props.subChurch}`),
                      })}
                    </Button>
                  </RoleView>
                )}
              </div>

              {/* RIGHT — church history */}
              <div>
                {props.history?.length > 0 && (
                  <>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('directory.displayChurchDetails.churchHistory')}
                      </h3>
                      <ViewAll
                        to={`/${props.churchType.toLowerCase()}/history`}
                      />
                    </div>
                    <Timeline entries={(props.history ?? []).slice(0, 5)} />
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default DisplayChurchDetails
