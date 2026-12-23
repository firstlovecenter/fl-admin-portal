import { DocumentNode } from '@apollo/client'
import { MemberWithoutBioData } from 'global-types'
import {
  DISPLAY_CAMPUS,
  DISPLAY_COUNCIL,
  DISPLAY_GOVERNORSHIP,
  DISPLAY_OVERSIGHT,
  DISPLAY_STREAM,
} from 'pages/directory/display/ReadQueries'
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

export type LevelMutationConfig = {
  idKey: string
  refetchQuery: DocumentNode
  makePrimary: DocumentNode
  replacePrimary: DocumentNode
  removePrimary: DocumentNode
  addAssistant: DocumentNode
  removeAssistant: DocumentNode
  promoteAssistant: DocumentNode
}

export const ADMIN_LEVEL_CONFIG: Record<
  MultiAdminChurchLevel,
  LevelMutationConfig
> = {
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
): churchType is MultiAdminChurchLevel =>
  Object.prototype.hasOwnProperty.call(ADMIN_LEVEL_CONFIG, churchType)

export const getMemberName = (member?: MemberWithoutBioData) =>
  [member?.firstName, member?.lastName].filter(Boolean).join(' ')

export const getMemberInitials = (member?: MemberWithoutBioData) =>
  `${member?.firstName?.[0] ?? ''}${member?.lastName?.[0] ?? ''}` || '?'
