import { gql } from '@apollo/client'

// Governorship Admin Mutations
export const MAKE_GOVERNORSHIP_ADMIN = gql`
  mutation MakeGovernorshipAdmin($governorshipId: ID!, $adminId: ID!) {
    MakeGovernorshipAdmin(governorshipId: $governorshipId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_GOVERNORSHIP_ADMIN = gql`
  mutation RemoveGovernorshipAdmin($governorshipId: ID!, $adminId: ID!) {
    RemoveGovernorshipAdmin(governorshipId: $governorshipId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REPLACE_GOVERNORSHIP_ADMIN = gql`
  mutation ReplaceGovernorshipAdmin(
    $governorshipId: ID!
    $newAdminId: ID!
    $oldAdminId: ID!
  ) {
    RemoveGovernorshipAdmin(
      governorshipId: $governorshipId
      adminId: $oldAdminId
      newAdminId: $newAdminId
    ) {
      id
      firstName
      lastName
    }
    MakeGovernorshipAdmin(
      governorshipId: $governorshipId
      adminId: $newAdminId
      oldAdminId: $oldAdminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const ADD_GOVERNORSHIP_ASSISTANT_ADMIN = gql`
  mutation AddGovernorshipAssistantAdmin($governorshipId: ID!, $adminId: ID!) {
    AddGovernorshipAssistantAdmin(
      governorshipId: $governorshipId
      adminId: $adminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN = gql`
  mutation RemoveGovernorshipAssistantAdmin(
    $governorshipId: ID!
    $adminId: ID!
  ) {
    RemoveGovernorshipAssistantAdmin(
      governorshipId: $governorshipId
      adminId: $adminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN = gql`
  mutation PromoteGovernorshipAssistantAdmin(
    $governorshipId: ID!
    $adminId: ID!
  ) {
    PromoteGovernorshipAssistantAdmin(
      governorshipId: $governorshipId
      adminId: $adminId
    ) {
      id
      firstName
      lastName
    }
  }
`

// Council Admin Mutations
export const MAKE_COUNCIL_ADMIN = gql`
  mutation MakeCouncilAdmin($councilId: ID!, $adminId: ID!) {
    MakeCouncilAdmin(councilId: $councilId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_COUNCIL_ADMIN = gql`
  mutation RemoveCouncilAdmin($councilId: ID!, $adminId: ID!) {
    RemoveCouncilAdmin(councilId: $councilId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REPLACE_COUNCIL_ADMIN = gql`
  mutation ReplaceCouncilAdmin(
    $councilId: ID!
    $newAdminId: ID!
    $oldAdminId: ID!
  ) {
    RemoveCouncilAdmin(
      councilId: $councilId
      adminId: $oldAdminId
      newAdminId: $newAdminId
    ) {
      id
      firstName
      lastName
    }
    MakeCouncilAdmin(
      councilId: $councilId
      adminId: $newAdminId
      oldAdminId: $oldAdminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const ADD_COUNCIL_ASSISTANT_ADMIN = gql`
  mutation AddCouncilAssistantAdmin($councilId: ID!, $adminId: ID!) {
    AddCouncilAssistantAdmin(councilId: $councilId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_COUNCIL_ASSISTANT_ADMIN = gql`
  mutation RemoveCouncilAssistantAdmin($councilId: ID!, $adminId: ID!) {
    RemoveCouncilAssistantAdmin(councilId: $councilId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const PROMOTE_COUNCIL_ASSISTANT_ADMIN = gql`
  mutation PromoteCouncilAssistantAdmin($councilId: ID!, $adminId: ID!) {
    PromoteCouncilAssistantAdmin(councilId: $councilId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

// Stream Admin Mutations
export const MAKE_STREAM_ADMIN = gql`
  mutation MakeStreamAdmin($streamId: ID!, $adminId: ID!) {
    MakeStreamAdmin(streamId: $streamId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_STREAM_ADMIN = gql`
  mutation RemoveStreamAdmin($streamId: ID!, $adminId: ID!) {
    RemoveStreamAdmin(streamId: $streamId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REPLACE_STREAM_ADMIN = gql`
  mutation ReplaceStreamAdmin(
    $streamId: ID!
    $newAdminId: ID!
    $oldAdminId: ID!
  ) {
    RemoveStreamAdmin(
      streamId: $streamId
      adminId: $oldAdminId
      newAdminId: $newAdminId
    ) {
      id
      firstName
      lastName
    }
    MakeStreamAdmin(
      streamId: $streamId
      adminId: $newAdminId
      oldAdminId: $oldAdminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const ADD_STREAM_ASSISTANT_ADMIN = gql`
  mutation AddStreamAssistantAdmin($streamId: ID!, $adminId: ID!) {
    AddStreamAssistantAdmin(streamId: $streamId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_STREAM_ASSISTANT_ADMIN = gql`
  mutation RemoveStreamAssistantAdmin($streamId: ID!, $adminId: ID!) {
    RemoveStreamAssistantAdmin(streamId: $streamId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const PROMOTE_STREAM_ASSISTANT_ADMIN = gql`
  mutation PromoteStreamAssistantAdmin($streamId: ID!, $adminId: ID!) {
    PromoteStreamAssistantAdmin(streamId: $streamId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

// Campus Admin Mutations
export const MAKE_CAMPUS_ADMIN = gql`
  mutation MakeCampusAdmin($campusId: ID!, $adminId: ID!) {
    MakeCampusAdmin(campusId: $campusId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_CAMPUS_ADMIN = gql`
  mutation RemoveCampusAdmin($campusId: ID!, $adminId: ID!) {
    RemoveCampusAdmin(campusId: $campusId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REPLACE_CAMPUS_ADMIN = gql`
  mutation ReplaceCampusAdmin(
    $campusId: ID!
    $newAdminId: ID!
    $oldAdminId: ID!
  ) {
    RemoveCampusAdmin(
      campusId: $campusId
      adminId: $oldAdminId
      newAdminId: $newAdminId
    ) {
      id
      firstName
      lastName
    }
    MakeCampusAdmin(
      campusId: $campusId
      adminId: $newAdminId
      oldAdminId: $oldAdminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const ADD_CAMPUS_ASSISTANT_ADMIN = gql`
  mutation AddCampusAssistantAdmin($campusId: ID!, $adminId: ID!) {
    AddCampusAssistantAdmin(campusId: $campusId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_CAMPUS_ASSISTANT_ADMIN = gql`
  mutation RemoveCampusAssistantAdmin($campusId: ID!, $adminId: ID!) {
    RemoveCampusAssistantAdmin(campusId: $campusId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const PROMOTE_CAMPUS_ASSISTANT_ADMIN = gql`
  mutation PromoteCampusAssistantAdmin($campusId: ID!, $adminId: ID!) {
    PromoteCampusAssistantAdmin(campusId: $campusId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

// Oversight Admin Mutations
export const MAKE_OVERSIGHT_ADMIN = gql`
  mutation MakeOversightAdmin($oversightId: ID!, $adminId: ID!) {
    MakeOversightAdmin(oversightId: $oversightId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_OVERSIGHT_ADMIN = gql`
  mutation RemoveOversightAdmin($oversightId: ID!, $adminId: ID!) {
    RemoveOversightAdmin(oversightId: $oversightId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REPLACE_OVERSIGHT_ADMIN = gql`
  mutation ReplaceOversightAdmin(
    $oversightId: ID!
    $newAdminId: ID!
    $oldAdminId: ID!
  ) {
    RemoveOversightAdmin(
      oversightId: $oversightId
      adminId: $oldAdminId
      newAdminId: $newAdminId
    ) {
      id
      firstName
      lastName
    }
    MakeOversightAdmin(
      oversightId: $oversightId
      adminId: $newAdminId
      oldAdminId: $oldAdminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const ADD_OVERSIGHT_ASSISTANT_ADMIN = gql`
  mutation AddOversightAssistantAdmin($oversightId: ID!, $adminId: ID!) {
    AddOversightAssistantAdmin(oversightId: $oversightId, adminId: $adminId) {
      id
      firstName
      lastName
    }
  }
`

export const REMOVE_OVERSIGHT_ASSISTANT_ADMIN = gql`
  mutation RemoveOversightAssistantAdmin($oversightId: ID!, $adminId: ID!) {
    RemoveOversightAssistantAdmin(
      oversightId: $oversightId
      adminId: $adminId
    ) {
      id
      firstName
      lastName
    }
  }
`

export const PROMOTE_OVERSIGHT_ASSISTANT_ADMIN = gql`
  mutation PromoteOversightAssistantAdmin($oversightId: ID!, $adminId: ID!) {
    PromoteOversightAssistantAdmin(
      oversightId: $oversightId
      adminId: $adminId
    ) {
      id
      firstName
      lastName
    }
  }
`
