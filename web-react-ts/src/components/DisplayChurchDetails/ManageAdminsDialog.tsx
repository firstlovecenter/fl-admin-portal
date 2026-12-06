import { DocumentNode, useMutation } from '@apollo/client'
import { Form, Formik, FormikHelpers } from 'formik'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Yup from 'yup'
import SearchMember from 'components/formik/SearchMember'
import SubmitButton from 'components/formik/SubmitButton'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'
import { Badge } from 'components/ui/badge'
import { Button } from 'components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'components/ui/dialog'
import { Separator } from 'components/ui/separator'
import { MemberWithoutBioData } from 'global-types'
import { alertSuccess, throwToSentry } from 'global-utils'
import { ArrowUpCircle, Trash2, UserPlus } from 'lucide-react'
import {
  DISPLAY_CAMPUS,
  DISPLAY_COUNCIL,
  DISPLAY_GOVERNORSHIP,
  DISPLAY_OVERSIGHT,
  DISPLAY_STREAM,
} from 'pages/directory/display/ReadQueries'
import { displayError, isPermissionError } from 'utils/errorHandler'
import {
  ADD_CAMPUS_ASSISTANT_ADMIN,
  ADD_COUNCIL_ASSISTANT_ADMIN,
  ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
  ADD_OVERSIGHT_ASSISTANT_ADMIN,
  ADD_STREAM_ASSISTANT_ADMIN,
  MAKE_CAMPUS_ADMIN,
  MAKE_COUNCIL_ADMIN,
  MAKE_GOVERNORSHIP_ADMIN,
  MAKE_OVERSIGHT_ADMIN,
  MAKE_STREAM_ADMIN,
  PROMOTE_CAMPUS_ASSISTANT_ADMIN,
  PROMOTE_COUNCIL_ASSISTANT_ADMIN,
  PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
  PROMOTE_OVERSIGHT_ASSISTANT_ADMIN,
  PROMOTE_STREAM_ASSISTANT_ADMIN,
  REMOVE_CAMPUS_ADMIN,
  REMOVE_CAMPUS_ASSISTANT_ADMIN,
  REMOVE_COUNCIL_ADMIN,
  REMOVE_COUNCIL_ASSISTANT_ADMIN,
  REMOVE_GOVERNORSHIP_ADMIN,
  REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
  REMOVE_OVERSIGHT_ADMIN,
  REMOVE_OVERSIGHT_ASSISTANT_ADMIN,
  REMOVE_STREAM_ADMIN,
  REMOVE_STREAM_ASSISTANT_ADMIN,
  REPLACE_CAMPUS_ADMIN,
  REPLACE_COUNCIL_ADMIN,
  REPLACE_GOVERNORSHIP_ADMIN,
  REPLACE_OVERSIGHT_ADMIN,
  REPLACE_STREAM_ADMIN,
} from './AdminMutations'

export const MAX_ASSISTANT_ADMINS = 4

export type MultiAdminChurchLevel =
  | 'Governorship'
  | 'Council'
  | 'Stream'
  | 'Campus'
  | 'Oversight'

type LevelMutationConfig = {
  idKey: string
  refetchQuery: DocumentNode
  makePrimary: DocumentNode
  replacePrimary: DocumentNode
  removePrimary: DocumentNode
  addAssistant: DocumentNode
  removeAssistant: DocumentNode
  promoteAssistant: DocumentNode
}

const ADMIN_LEVEL_CONFIG: Record<MultiAdminChurchLevel, LevelMutationConfig> = {
  Oversight: {
    idKey: 'oversightId',
    refetchQuery: DISPLAY_OVERSIGHT,
    makePrimary: MAKE_OVERSIGHT_ADMIN,
    replacePrimary: REPLACE_OVERSIGHT_ADMIN,
    removePrimary: REMOVE_OVERSIGHT_ADMIN,
    addAssistant: ADD_OVERSIGHT_ASSISTANT_ADMIN,
    removeAssistant: REMOVE_OVERSIGHT_ASSISTANT_ADMIN,
    promoteAssistant: PROMOTE_OVERSIGHT_ASSISTANT_ADMIN,
  },
  Campus: {
    idKey: 'campusId',
    refetchQuery: DISPLAY_CAMPUS,
    makePrimary: MAKE_CAMPUS_ADMIN,
    replacePrimary: REPLACE_CAMPUS_ADMIN,
    removePrimary: REMOVE_CAMPUS_ADMIN,
    addAssistant: ADD_CAMPUS_ASSISTANT_ADMIN,
    removeAssistant: REMOVE_CAMPUS_ASSISTANT_ADMIN,
    promoteAssistant: PROMOTE_CAMPUS_ASSISTANT_ADMIN,
  },
  Stream: {
    idKey: 'streamId',
    refetchQuery: DISPLAY_STREAM,
    makePrimary: MAKE_STREAM_ADMIN,
    replacePrimary: REPLACE_STREAM_ADMIN,
    removePrimary: REMOVE_STREAM_ADMIN,
    addAssistant: ADD_STREAM_ASSISTANT_ADMIN,
    removeAssistant: REMOVE_STREAM_ASSISTANT_ADMIN,
    promoteAssistant: PROMOTE_STREAM_ASSISTANT_ADMIN,
  },
  Council: {
    idKey: 'councilId',
    refetchQuery: DISPLAY_COUNCIL,
    makePrimary: MAKE_COUNCIL_ADMIN,
    replacePrimary: REPLACE_COUNCIL_ADMIN,
    removePrimary: REMOVE_COUNCIL_ADMIN,
    addAssistant: ADD_COUNCIL_ASSISTANT_ADMIN,
    removeAssistant: REMOVE_COUNCIL_ASSISTANT_ADMIN,
    promoteAssistant: PROMOTE_COUNCIL_ASSISTANT_ADMIN,
  },
  Governorship: {
    idKey: 'governorshipId',
    refetchQuery: DISPLAY_GOVERNORSHIP,
    makePrimary: MAKE_GOVERNORSHIP_ADMIN,
    replacePrimary: REPLACE_GOVERNORSHIP_ADMIN,
    removePrimary: REMOVE_GOVERNORSHIP_ADMIN,
    addAssistant: ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
    removeAssistant: REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
    promoteAssistant: PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
  },
}

export const isMultiAdminChurchLevel = (
  churchType: string
): churchType is MultiAdminChurchLevel => churchType in ADMIN_LEVEL_CONFIG

type ManageAdminsDialogProps = {
  open: boolean
  onClose: () => void
  churchId: string
  churchType: MultiAdminChurchLevel
  admin?: MemberWithoutBioData
  assistantAdmins?: MemberWithoutBioData[]
  canManagePrimary: boolean
  canManageAssistants: boolean
}

type PrimaryFormValues = {
  primaryAdminId: string
}

type AssistantFormValues = {
  assistantAdminId: string
}

const getInitials = (member?: MemberWithoutBioData) =>
  `${member?.firstName?.[0] ?? ''}${member?.lastName?.[0] ?? ''}` || '?'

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
  const config = ADMIN_LEVEL_CONFIG[churchType]
  const [confirmRemovePrimary, setConfirmRemovePrimary] = useState(false)
  const [confirmRemoveAssistantId, setConfirmRemoveAssistantId] = useState<
    string | null
  >(null)
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)

  const refetchOptions = {
    refetchQueries: [
      { query: config.refetchQuery, variables: { id: churchId } },
    ],
    awaitRefetchQueries: true,
  }

  const [makePrimary] = useMutation(config.makePrimary, refetchOptions)
  const [replacePrimary] = useMutation(config.replacePrimary, refetchOptions)
  const [removePrimary, { loading: removingPrimary }] = useMutation(
    config.removePrimary,
    refetchOptions
  )
  const [addAssistant] = useMutation(config.addAssistant, refetchOptions)
  const [removeAssistant] = useMutation(config.removeAssistant, refetchOptions)
  const [promoteAssistant] = useMutation(
    config.promoteAssistant,
    refetchOptions
  )

  const allExistingAdminIds = new Set(
    [admin?.id, ...assistantAdmins.map((a) => a.id)].filter(Boolean)
  )

  const handleMutationError = (contextLabel: string, error: unknown) => {
    if (!isPermissionError(error)) {
      throwToSentry(contextLabel, error)
    }
    displayError(t('directory.displayChurchDetails.manageAdminErrorToast'), error)
  }

  const handleRemovePrimary = async () => {
    if (!admin?.id) return
    try {
      await removePrimary({
        variables: {
          [config.idKey]: churchId,
          adminId: admin.id,
        },
      })
      alertSuccess(
        t('directory.displayChurchDetails.primaryAdminRemovedSuccess', {
          churchType: t(`shared.churchLevel.${churchType}`),
        })
      )
      setConfirmRemovePrimary(false)
    } catch (error) {
      handleMutationError('Error removing primary admin', error)
    }
  }

  const handlePrimarySubmit = async (
    values: PrimaryFormValues,
    helpers: FormikHelpers<PrimaryFormValues>
  ) => {
    if (!values.primaryAdminId || values.primaryAdminId === admin?.id) {
      helpers.setSubmitting(false)
      return
    }

    try {
      const isExistingAssistant = assistantAdmins.some(
        (a) => a.id === values.primaryAdminId
      )
      if (isExistingAssistant) {
        await promoteAssistant({
          variables: {
            [config.idKey]: churchId,
            adminId: values.primaryAdminId,
          },
        })
      } else if (admin?.id) {
        await replacePrimary({
          variables: {
            [config.idKey]: churchId,
            newAdminId: values.primaryAdminId,
            oldAdminId: admin.id,
          },
        })
      } else {
        await makePrimary({
          variables: {
            [config.idKey]: churchId,
            adminId: values.primaryAdminId,
          },
        })
      }
      alertSuccess(
        t('directory.displayChurchDetails.primaryAdminAssignedSuccess', {
          churchType: t(`shared.churchLevel.${churchType}`),
        })
      )
      helpers.resetForm({ values: { primaryAdminId: '' } })
      setConfirmRemovePrimary(false)
    } catch (error) {
      handleMutationError('Error updating primary admin', error)
    } finally {
      helpers.setSubmitting(false)
    }
  }

  const handleAddAssistant = async (
    values: AssistantFormValues,
    helpers: FormikHelpers<AssistantFormValues>
  ) => {
    if (!values.assistantAdminId) {
      helpers.setSubmitting(false)
      return
    }

    try {
      await addAssistant({
        variables: {
          [config.idKey]: churchId,
          adminId: values.assistantAdminId,
        },
      })
      alertSuccess(
        t('directory.displayChurchDetails.assistantAdminAddedSuccess')
      )
      helpers.resetForm({ values: { assistantAdminId: '' } })
    } catch (error) {
      handleMutationError('Error adding assistant admin', error)
    } finally {
      helpers.setSubmitting(false)
    }
  }

  const handleRemoveAssistant = async (assistantId: string) => {
    setBusyMemberId(assistantId)
    try {
      await removeAssistant({
        variables: {
          [config.idKey]: churchId,
          adminId: assistantId,
        },
      })
      alertSuccess(
        t('directory.displayChurchDetails.assistantAdminRemovedSuccess')
      )
      setConfirmRemoveAssistantId(null)
    } catch (error) {
      handleMutationError('Error removing assistant admin', error)
    } finally {
      setBusyMemberId(null)
    }
  }

  const handlePromoteAssistant = async (assistantId: string) => {
    setBusyMemberId(assistantId)
    try {
      await promoteAssistant({
        variables: {
          [config.idKey]: churchId,
          adminId: assistantId,
        },
      })
      alertSuccess(
        t('directory.displayChurchDetails.assistantAdminPromotedSuccess')
      )
      setConfirmRemoveAssistantId(null)
    } catch (error) {
      handleMutationError('Error promoting assistant admin', error)
    } finally {
      setBusyMemberId(null)
    }
  }

  const primaryValidationSchema = Yup.object({
    primaryAdminId: Yup.string().required(
      t('directory.displayChurchDetails.adminRequired')
    ),
  })

  const assistantValidationSchema = Yup.object({
    assistantAdminId: Yup.string()
      .required(t('directory.displayChurchDetails.adminRequired'))
      .test(
        'not-duplicate-admin',
        t('directory.displayChurchDetails.duplicateAdminError'),
        (value) => !value || !allExistingAdminIds.has(value)
      ),
  })

  const handleDialogClose = () => {
    setConfirmRemovePrimary(false)
    setConfirmRemoveAssistantId(null)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          handleDialogClose()
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('directory.displayChurchDetails.manageAdminsDialogTitle', {
              churchType: t(`shared.churchLevel.${churchType}`),
            })}
          </DialogTitle>
          <DialogDescription>
            {t('directory.displayChurchDetails.manageAdminsDialogDescription', {
              max: MAX_ASSISTANT_ADMINS,
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Primary Admin Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                {t('directory.displayChurchDetails.primaryAdmin')}
              </h3>
              {admin && (
                <Badge variant="secondary">
                  {t('directory.displayChurchDetails.primaryAdmin')}
                </Badge>
              )}
            </div>

            {admin ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar className="h-9 w-9 shrink-0">
                    <AvatarImage
                      src={admin.pictureUrl}
                      alt={`${admin.firstName} ${admin.lastName}`}
                    />
                    <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
                      {getInitials(admin)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm font-medium text-foreground">
                    {admin.firstName} {admin.lastName}
                  </span>
                </div>

                {canManagePrimary &&
                  (confirmRemovePrimary ? (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="min-h-11 px-3"
                        disabled={removingPrimary}
                        onClick={handleRemovePrimary}
                      >
                        {t('directory.displayChurchDetails.confirmRemove')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 px-3"
                        disabled={removingPrimary}
                        onClick={() => setConfirmRemovePrimary(false)}
                      >
                        {t('directory.displayChurchDetails.cancel')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 gap-1.5 text-destructive hover:text-destructive"
                      onClick={() => setConfirmRemovePrimary(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t('directory.displayChurchDetails.removePrimaryAdmin')}
                    </Button>
                  ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                {t('directory.displayChurchDetails.noPrimaryAdmin')}
              </p>
            )}

            {canManagePrimary && (
              <Formik<PrimaryFormValues>
                initialValues={{ primaryAdminId: '' }}
                validationSchema={primaryValidationSchema}
                onSubmit={handlePrimarySubmit}
              >
                {(formik) => (
                  <Form className="space-y-3">
                    <SearchMember
                      name="primaryAdminId"
                      label={t('directory.displayChurchDetails.primaryAdmin')}
                      placeholder={t(
                        'directory.displayChurchDetails.selectAnAdmin'
                      )}
                      setFieldValue={formik.setFieldValue}
                      aria-describedby="Primary Admin Search"
                      error={formik.errors.primaryAdminId}
                    />
                    <SubmitButton formik={formik} className="min-h-11 w-full">
                      {admin
                        ? t(
                            'directory.displayChurchDetails.changePrimaryAdmin'
                          )
                        : t('directory.displayChurchDetails.setPrimaryAdmin')}
                    </SubmitButton>
                  </Form>
                )}
              </Formik>
            )}
          </section>

          <Separator />

          {/* Assistant Admins Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                {t('directory.displayChurchDetails.assistantAdminsCount', {
                  count: assistantAdmins.length,
                  max: MAX_ASSISTANT_ADMINS,
                })}
              </h3>
            </div>

            {assistantAdmins.length > 0 ? (
              <ul className="space-y-2">
                {assistantAdmins.map((assistant) => {
                  const isConfirming = confirmRemoveAssistantId === assistant.id
                  const isBusy = busyMemberId === assistant.id
                  return (
                    <li
                      key={assistant.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarImage
                            src={assistant.pictureUrl}
                            alt={`${assistant.firstName} ${assistant.lastName}`}
                          />
                          <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
                            {getInitials(assistant)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="truncate text-sm font-medium text-foreground">
                          {assistant.firstName} {assistant.lastName}
                        </span>
                      </div>

                      {canManageAssistants && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canManagePrimary && !isConfirming && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-11 gap-1.5 px-3 text-xs"
                              disabled={isBusy}
                              onClick={() =>
                                handlePromoteAssistant(assistant.id)
                              }
                            >
                              <ArrowUpCircle className="h-4 w-4" />
                              {t('directory.displayChurchDetails.makePrimary')}
                            </Button>
                          )}
                          {isConfirming ? (
                            <>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="min-h-11 px-3 text-xs"
                                disabled={isBusy}
                                onClick={() =>
                                  handleRemoveAssistant(assistant.id)
                                }
                              >
                                {t(
                                  'directory.displayChurchDetails.confirmRemove'
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="min-h-11 px-3 text-xs"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmRemoveAssistantId(null)
                                }
                              >
                                {t('directory.displayChurchDetails.cancel')}
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11 gap-1 px-3 text-xs text-destructive hover:text-destructive"
                              disabled={isBusy}
                              onClick={() =>
                                setConfirmRemoveAssistantId(assistant.id)
                              }
                            >
                              <Trash2 className="h-4 w-4" />
                              {t(
                                'directory.displayChurchDetails.removePrimaryAdmin'
                              )}
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                {t('directory.displayChurchDetails.noAssistantAdmins')}
              </p>
            )}

            {canManageAssistants &&
              (assistantAdmins.length < MAX_ASSISTANT_ADMINS ? (
                <Formik<AssistantFormValues>
                  initialValues={{ assistantAdminId: '' }}
                  validationSchema={assistantValidationSchema}
                  onSubmit={handleAddAssistant}
                >
                  {(formik) => (
                    <Form className="space-y-3 pt-1">
                      <SearchMember
                        name="assistantAdminId"
                        label={t(
                          'directory.displayChurchDetails.assistantAdmin'
                        )}
                        placeholder={t(
                          'directory.displayChurchDetails.selectAssistantAdmin'
                        )}
                        setFieldValue={formik.setFieldValue}
                        aria-describedby="Assistant Admin Search"
                        error={formik.errors.assistantAdminId}
                      />
                      <SubmitButton
                        formik={formik}
                        className="min-h-11 w-full"
                      >
                        <UserPlus className="h-4 w-4" />
                        {t('directory.displayChurchDetails.addAssistantAdmin')}
                      </SubmitButton>
                    </Form>
                  )}
                </Formik>
              ) : (
                <p className="rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
                  {t('directory.displayChurchDetails.maxAssistantsReached', {
                    max: MAX_ASSISTANT_ADMINS,
                  })}
                </p>
              ))}
          </section>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            type="button"
            className="min-h-11"
            onClick={handleDialogClose}
          >
            {t('directory.common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default ManageAdminsDialog
