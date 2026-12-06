import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MockedProvider } from '@apollo/client/testing'
import i18n from 'lib/i18n'
import { MemberWithoutBioData } from 'global-types'
import { DISPLAY_GOVERNORSHIP } from 'pages/directory/display/ReadQueries'
import {
  ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
  PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
  REMOVE_GOVERNORSHIP_ADMIN,
  REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
} from './AdminMutations'
import ManageAdminsDialog from './ManageAdminsDialog'

vi.mock('global-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('global-utils')>()
  return {
    ...actual,
    alertSuccess: vi.fn(),
    throwToSentry: vi.fn(),
  }
})

vi.mock('components/formik/SearchMember', () => ({
  default: ({
    name,
    label,
    placeholder,
    setFieldValue,
    error,
  }: {
    name: string
    label?: string
    placeholder?: string
    setFieldValue: (field: string, value: string) => void
    error?: string
  }) => (
    <div>
      {label && <label htmlFor={name}>{label}</label>}
      <input
        id={name}
        aria-label={label ?? name}
        placeholder={placeholder}
        onChange={(e) => setFieldValue(name, e.target.value)}
      />
      {error && <span>{error}</span>}
    </div>
  ),
}))

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

const makeMember = (
  id: string,
  firstName: string,
  lastName: string
): MemberWithoutBioData => ({
  __typename: 'Member',
  id,
  firstName,
  lastName,
  fullName: `${firstName} ${lastName}`,
  nameWithTitle: `${firstName} ${lastName}`,
  pictureUrl: '',
  currentTitle: 'Pastor',
  phoneNumber: '',
  whatsappNumber: '',
})

const primary = makeMember('primary-1', 'Kofi', 'Boateng')
const assistant1 = makeMember('asst-1', 'Esi', 'Owusu')

const govRefetchMock = {
  request: {
    query: DISPLAY_GOVERNORSHIP,
    variables: { id: 'gov-1' },
  },
  result: {
    data: {
      governorships: [
        {
          __typename: 'Governorship',
          id: 'gov-1',
          name: 'Test Gov',
          bacentaCount: 1,
          vacationBacentaCount: 0,
          bacentas: [],
          admin: primary,
          assistantAdmins: [assistant1],
          council: { __typename: 'Council', id: 'c-1', name: 'Council 1' },
          leader: makeMember('l-1', 'Leader', 'One'),
          history: [],
          memberCount: 10,
          pastorCount: 1,
        },
      ],
    },
  },
}

describe('ManageAdminsDialog', () => {
  it('hides Add Assistant form and shows cap notice when 4 Assistants exist', () => {
    const fourAssistants = [
      makeMember('a1', 'One', 'Admin'),
      makeMember('a2', 'Two', 'Admin'),
      makeMember('a3', 'Three', 'Admin'),
      makeMember('a4', 'Four', 'Admin'),
    ]

    render(
      <MockedProvider mocks={[]}>
        <ManageAdminsDialog
          open
          onClose={vi.fn()}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={fourAssistants}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )

    expect(screen.getByText('Assistant Admins (4/4)')).toBeInTheDocument()
    expect(
      screen.getByText('Maximum of 4 Assistant Admins reached')
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Add Assistant Admin/i })
    ).not.toBeInTheDocument()
  })

  it('prevents adding a member who is already an admin', async () => {
    render(
      <MockedProvider mocks={[]}>
        <ManageAdminsDialog
          open
          onClose={vi.fn()}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={[assistant1]}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )

    fireEvent.change(screen.getByLabelText('Assistant Admin'), {
      target: { value: 'asst-1' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: /Add Assistant Admin/i })
    )

    expect(
      await screen.findByText(
        'This member is already an admin for this church'
      )
    ).toBeInTheDocument()
  })

  it('calls Add, Promote, Remove Assistant, and Remove Primary mutations with churchId', async () => {
    let added = false
    let promoted = false
    let removedAssistant = false
    let removedPrimary = false

    const mocks = [
      {
        request: {
          query: ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
          variables: { governorshipId: 'gov-1', adminId: 'new-asst' },
        },
        result: () => {
          added = true
          return {
            data: {
              AddGovernorshipAssistantAdmin: {
                __typename: 'Member',
                id: 'new-asst',
                firstName: 'New',
                lastName: 'Asst',
              },
            },
          }
        },
      },
      {
        request: {
          query: PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
          variables: { governorshipId: 'gov-1', adminId: 'asst-1' },
        },
        result: () => {
          promoted = true
          return {
            data: {
              PromoteGovernorshipAssistantAdmin: {
                __typename: 'Member',
                id: 'asst-1',
                firstName: 'Esi',
                lastName: 'Owusu',
              },
            },
          }
        },
      },
      {
        request: {
          query: REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
          variables: { governorshipId: 'gov-1', adminId: 'asst-1' },
        },
        result: () => {
          removedAssistant = true
          return {
            data: {
              RemoveGovernorshipAssistantAdmin: {
                __typename: 'Member',
                id: 'asst-1',
                firstName: 'Esi',
                lastName: 'Owusu',
              },
            },
          }
        },
      },
      {
        request: {
          query: REMOVE_GOVERNORSHIP_ADMIN,
          variables: { governorshipId: 'gov-1', adminId: 'primary-1' },
        },
        result: () => {
          removedPrimary = true
          return {
            data: {
              RemoveGovernorshipAdmin: {
                __typename: 'Member',
                id: 'primary-1',
                firstName: 'Kofi',
                lastName: 'Boateng',
              },
            },
          }
        },
      },
      govRefetchMock,
      govRefetchMock,
      govRefetchMock,
      govRefetchMock,
    ]

    render(
      <MockedProvider mocks={mocks}>
        <ManageAdminsDialog
          open
          onClose={vi.fn()}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={[assistant1]}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )

    // Add Assistant
    fireEvent.change(screen.getByLabelText('Assistant Admin'), {
      target: { value: 'new-asst' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: /Add Assistant Admin/i })
    )
    await waitFor(() => expect(added).toBe(true))

    // Promote Assistant
    fireEvent.click(screen.getByRole('button', { name: /Make Primary/i }))
    await waitFor(() => expect(promoted).toBe(true))

    // Remove Assistant (two-step confirm)
    const removeButtons = screen.getAllByRole('button', { name: /^Remove$/i })
    fireEvent.click(removeButtons[1])
    fireEvent.click(screen.getByRole('button', { name: /Confirm Remove/i }))
    await waitFor(() => expect(removedAssistant).toBe(true))

    // Remove Primary (two-step confirm)
    fireEvent.click(screen.getAllByRole('button', { name: /^Remove$/i })[0])
    fireEvent.click(screen.getByRole('button', { name: /Confirm Remove/i }))
    await waitFor(() => expect(removedPrimary).toBe(true))
  })

  it('renders accessible labels on Primary and Assistant search inputs and resets confirm state on Close button', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <MockedProvider mocks={[]}>
        <ManageAdminsDialog
          open
          onClose={onClose}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={[assistant1]}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )

    expect(screen.getByLabelText('Primary Admin')).toBeInTheDocument()
    expect(screen.getByLabelText('Assistant Admin')).toBeInTheDocument()

    // Trigger Remove confirmation, then close via footer Close button
    fireEvent.click(screen.getAllByRole('button', { name: /^Remove$/i })[0])
    expect(
      screen.getByRole('button', { name: /Confirm Remove/i })
    ).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: /^Close$/i })[0])
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(
      <MockedProvider mocks={[]}>
        <ManageAdminsDialog
          open={false}
          onClose={onClose}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={[assistant1]}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )
    rerender(
      <MockedProvider mocks={[]}>
        <ManageAdminsDialog
          open
          onClose={onClose}
          churchId="gov-1"
          churchType="Governorship"
          admin={primary}
          assistantAdmins={[assistant1]}
          canManagePrimary
          canManageAssistants
        />
      </MockedProvider>
    )

    expect(
      screen.queryByRole('button', { name: /Confirm Remove/i })
    ).not.toBeInTheDocument()
  })
})
