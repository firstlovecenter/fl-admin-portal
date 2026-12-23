import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MockedProvider, MockedResponse } from '@apollo/client/testing'
import { DocumentNode } from '@apollo/client'
import i18n from 'lib/i18n'
import { MemberWithoutBioData } from 'global-types'
import { DISPLAY_GOVERNORSHIP } from 'pages/directory/display/ReadQueries'
import { displayError } from 'utils/errorHandler'
import {
  ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
  MAKE_GOVERNORSHIP_ADMIN,
  PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
  REMOVE_GOVERNORSHIP_ADMIN,
  REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
  REPLACE_GOVERNORSHIP_ADMIN,
} from './AdminMutations'
import ManageAdminsDialog from './ManageAdminsDialog'

const mobile = vi.hoisted(() => ({ value: false }))

vi.mock('hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }))

vi.mock('global-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('global-utils')>()
  return { ...actual, alertSuccess: vi.fn(), throwToSentry: vi.fn() }
})

vi.mock('utils/errorHandler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/errorHandler')>()
  return { ...actual, displayError: vi.fn() }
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
        placeholder={placeholder}
        onChange={(e) => setFieldValue(name, e.target.value)}
      />
      {error && <span>{error}</span>}
    </div>
  ),
}))

beforeEach(() => {
  mobile.value = false
  vi.clearAllMocks()
})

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
const assistant2 = makeMember('asst-2', 'Yaw', 'Mensah')

const refetchMock: MockedResponse = {
  request: { query: DISPLAY_GOVERNORSHIP, variables: { id: 'gov-1' } },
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

/** A mutation mock that records the call and is followed by its refetch. */
const mutationMock = (
  query: DocumentNode,
  variables: Record<string, string>,
  onCall: () => void,
  delay = 0
): MockedResponse[] => [
  {
    request: { query, variables },
    delay,
    result: () => {
      onCall()
      return { data: {} }
    },
  },
  refetchMock,
]

type RenderOptions = {
  admin?: MemberWithoutBioData
  assistantAdmins?: MemberWithoutBioData[]
  canManagePrimary?: boolean
  canManageAssistants?: boolean
  mocks?: MockedResponse[]
  onClose?: () => void
}

const renderDialog = (options: RenderOptions = {}) => {
  const {
    assistantAdmins = [assistant1],
    canManagePrimary = true,
    canManageAssistants = true,
    mocks = [],
    onClose = vi.fn(),
  } = options
  // `admin: undefined` must mean "no Primary", so it cannot use a default.
  const admin = 'admin' in options ? options.admin : primary
  const ui = (open: boolean) => (
    <MockedProvider mocks={mocks}>
      <ManageAdminsDialog
        open={open}
        onClose={onClose}
        churchId="gov-1"
        churchType="Governorship"
        admin={admin}
        assistantAdmins={assistantAdmins}
        canManagePrimary={canManagePrimary}
        canManageAssistants={canManageAssistants}
      />
    </MockedProvider>
  )
  const utils = render(ui(true))
  return { ...utils, reopen: () => utils.rerender(ui(true)), hide: () => utils.rerender(ui(false)) }
}

const openRowMenu = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string
) => {
  await user.click(screen.getByRole('button', { name: `Actions for ${name}` }))
}

const confirmDialog = () => screen.getByRole('alertdialog')

describe('ManageAdminsDialog', () => {
  describe('layout', () => {
    it('renders as a centred dialog on desktop and a bottom drawer on mobile', () => {
      const { unmount } = renderDialog()
      expect(screen.getByTestId('responsive-sheet-dialog')).toBeInTheDocument()
      unmount()

      mobile.value = true
      renderDialog()
      expect(screen.getByTestId('responsive-sheet-drawer')).toBeInTheDocument()
      expect(screen.getByText('Kofi Boateng')).toBeInTheDocument()
    })

    it('shows an existing admin as the Primary Admin with a Primary badge', () => {
      // Legacy IS_ADMIN_FOR edges resolve through the `admin` field, so the
      // dialog receives them here and must label them Primary.
      renderDialog({ assistantAdmins: [] })
      const primarySection = screen
        .getByRole('heading', { name: 'Primary Admin' })
        .closest('section') as HTMLElement
      expect(within(primarySection).getByText('Kofi Boateng')).toBeInTheDocument()
      expect(within(primarySection).getByText('Primary')).toBeInTheDocument()
    })

    it('keeps the search forms collapsed until asked for', async () => {
      const user = userEvent.setup()
      renderDialog()
      expect(screen.queryByRole('textbox', { name: 'Primary Admin' })).not.toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'Assistant Admin' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      expect(screen.getByRole('textbox', { name: 'Assistant Admin' })).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('textbox', { name: 'Assistant Admin' })).not.toBeInTheDocument()
    })
  })

  describe('empty states', () => {
    it('invites a manager to assign a Primary Admin when there is none', async () => {
      const user = userEvent.setup()
      renderDialog({ admin: undefined })
      expect(screen.getByText('No Primary Admin yet')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Assign Primary Admin' }))
      expect(screen.getByRole('textbox', { name: 'Primary Admin' })).toBeInTheDocument()
      expect(screen.queryByText('No Primary Admin yet')).not.toBeInTheDocument()
    })

    it('shows a read-only hint and no Primary controls to a Primary Admin', () => {
      renderDialog({ admin: undefined, canManagePrimary: false })
      expect(screen.getByText('No Primary Admin yet')).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Assign Primary Admin' })
      ).not.toBeInTheDocument()
      expect(
        screen.getByText('Only a higher-level admin can change the Primary Admin.')
      ).toBeInTheDocument()
    })

    it('hides the Primary row menu and Make Primary when Primary is read-only', async () => {
      const user = userEvent.setup()
      renderDialog({ canManagePrimary: false })
      expect(
        screen.queryByRole('button', { name: 'Actions for Kofi Boateng' })
      ).not.toBeInTheDocument()

      await openRowMenu(user, 'Esi Owusu')
      expect(screen.queryByRole('menuitem', { name: /Make Primary/i })).not.toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: /Remove/i })).toBeInTheDocument()
    })

    it('invites adding an Assistant Admin when there are none', async () => {
      const user = userEvent.setup()
      renderDialog({ assistantAdmins: [] })
      expect(screen.getByText('No Assistant Admins yet')).toBeInTheDocument()
      expect(
        screen.getByText('Assistant Admins help the Primary Admin. You can add up to 4.')
      ).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      expect(screen.getByRole('textbox', { name: 'Assistant Admin' })).toBeInTheDocument()
    })

    it('replaces the add action with a cap notice when 4 Assistants exist', () => {
      renderDialog({
        assistantAdmins: [
          makeMember('a1', 'One', 'Admin'),
          makeMember('a2', 'Two', 'Admin'),
          makeMember('a3', 'Three', 'Admin'),
          makeMember('a4', 'Four', 'Admin'),
        ],
      })
      expect(screen.getByText('Assistant Admins (4/4)')).toBeInTheDocument()
      expect(screen.getByText('Maximum of 4 Assistant Admins reached')).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: /Add Assistant Admin/i })
      ).not.toBeInTheDocument()
    })
  })

  describe('validation', () => {
    it('rejects adding a member who is already an admin', async () => {
      const user = userEvent.setup()
      renderDialog()
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      await user.type(screen.getByRole('textbox', { name: 'Assistant Admin' }), 'asst-1')
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      expect(
        await screen.findByText('This member is already an admin for this church')
      ).toBeInTheDocument()
    })

    it('rejects choosing the current Primary Admin as the new Primary', async () => {
      const user = userEvent.setup()
      renderDialog()
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      await user.type(screen.getByRole('textbox', { name: 'Primary Admin' }), 'primary-1')
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      expect(
        await screen.findByText('This member is already the Primary Admin')
      ).toBeInTheDocument()
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
  })

  describe('changes that need no confirmation', () => {
    it('adds an Assistant Admin straight away and collapses the form', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        mocks: mutationMock(
          ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'new-asst' },
          onCall
        ),
      })
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      await user.type(screen.getByRole('textbox', { name: 'Assistant Admin' }), 'new-asst')
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))

      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      await waitFor(() =>
        expect(screen.queryByRole('textbox', { name: 'Assistant Admin' })).not.toBeInTheDocument()
      )
    })

    it('assigns a Primary Admin into an empty slot straight away', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        admin: undefined,
        mocks: mutationMock(
          MAKE_GOVERNORSHIP_ADMIN,
          { governorshipId: 'gov-1', adminId: 'new-1' },
          onCall
        ),
      })
      await user.click(screen.getByRole('button', { name: 'Assign Primary Admin' }))
      await user.type(screen.getByRole('textbox', { name: 'Primary Admin' }), 'new-1')
      await user.click(screen.getByRole('button', { name: 'Assign Primary Admin' }))

      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
  })

  describe('confirmations', () => {
    it('confirms before promoting an Assistant and names both people', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      const onClose = vi.fn()
      renderDialog({
        onClose,
        mocks: mutationMock(
          PROMOTE_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'asst-1' },
          onCall
        ),
      })
      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Make Primary/i }))

      const dialog = confirmDialog()
      expect(within(dialog).getByText('Make Esi Owusu Primary Admin?')).toBeInTheDocument()
      expect(
        within(dialog).getByText(
          'Esi Owusu becomes the Primary Admin. Kofi Boateng stays on as an Assistant Admin.'
        )
      ).toBeInTheDocument()
      expect(onCall).not.toHaveBeenCalled()

      await user.click(within(dialog).getByRole('button', { name: 'Make Primary' }))
      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(onClose).not.toHaveBeenCalled()
    })

    it('confirms promotion when the chosen Primary is already an Assistant', async () => {
      const user = userEvent.setup()
      renderDialog()
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      await user.type(screen.getByRole('textbox', { name: 'Primary Admin' }), 'asst-1')
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))

      expect(
        await screen.findByText('Make Esi Owusu Primary Admin?')
      ).toBeInTheDocument()
    })

    it('confirms before replacing the Primary and warns who loses access', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        mocks: mutationMock(
          REPLACE_GOVERNORSHIP_ADMIN,
          { governorshipId: 'gov-1', newAdminId: 'new-1', oldAdminId: 'primary-1' },
          onCall
        ),
      })
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      await user.type(screen.getByRole('textbox', { name: 'Primary Admin' }), 'new-1')
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))

      const dialog = await screen.findByRole('alertdialog')
      expect(within(dialog).getByText('Replace Primary Admin?')).toBeInTheDocument()
      expect(
        within(dialog).getByText(
          'The selected member becomes the Primary Admin. Kofi Boateng will lose admin access to this Governorship.'
        )
      ).toBeInTheDocument()
      expect(onCall).not.toHaveBeenCalled()

      await user.click(within(dialog).getByRole('button', { name: 'Replace' }))
      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      await waitFor(() =>
        expect(screen.queryByRole('textbox', { name: 'Primary Admin' })).not.toBeInTheDocument()
      )
    })

    it('removes an Assistant only after confirming', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        mocks: mutationMock(
          REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'asst-1' },
          onCall
        ),
      })
      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))

      const dialog = confirmDialog()
      expect(within(dialog).getByText('Remove Assistant Admin?')).toBeInTheDocument()
      expect(
        within(dialog).getByText('Esi Owusu will lose admin access to this Governorship.')
      ).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: 'Confirm Remove' }))
      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
    })

    it('removes the Primary Admin only after confirming', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        mocks: mutationMock(
          REMOVE_GOVERNORSHIP_ADMIN,
          { governorshipId: 'gov-1', adminId: 'primary-1' },
          onCall
        ),
      })
      await openRowMenu(user, 'Kofi Boateng')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))

      const dialog = confirmDialog()
      expect(within(dialog).getByText('Remove Primary Admin?')).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: 'Confirm Remove' }))
      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
    })

    it('does nothing when the confirmation is cancelled', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        mocks: mutationMock(
          REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'asst-1' },
          onCall
        ),
      })
      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
      await user.click(within(confirmDialog()).getByRole('button', { name: 'Cancel' }))

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(onCall).not.toHaveBeenCalled()
    })

    it('keeps the confirmation open and shows an error when the change fails', async () => {
      const user = userEvent.setup()
      renderDialog({
        mocks: [
          {
            request: {
              query: REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
              variables: { governorshipId: 'gov-1', adminId: 'asst-1' },
            },
            error: new Error('network down'),
          },
        ],
      })
      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
      await user.click(within(confirmDialog()).getByRole('button', { name: 'Confirm Remove' }))

      await waitFor(() => expect(displayError).toHaveBeenCalledTimes(1))
      expect(confirmDialog()).toBeInTheDocument()
      expect(
        within(confirmDialog()).getByRole('button', { name: 'Confirm Remove' })
      ).toBeEnabled()
    })

    it('locks every row action while a change is saving', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      renderDialog({
        assistantAdmins: [assistant1, assistant2],
        mocks: mutationMock(
          REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'asst-1' },
          onCall,
          200
        ),
      })
      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
      await user.click(within(confirmDialog()).getByRole('button', { name: 'Confirm Remove' }))

      // The open alert dialog hides the sheet from the accessibility tree.
      expect(
        screen.getByRole('button', { name: 'Actions for Yaw Mensah', hidden: true })
      ).toBeDisabled()
      expect(
        screen.getByRole('button', { name: 'Actions for Kofi Boateng', hidden: true })
      ).toBeDisabled()
      expect(
        within(confirmDialog()).getByRole('button', { name: 'Confirm Remove' })
      ).toBeDisabled()

      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
    })
  })

  describe('while a change is saving', () => {
    it('keeps the replace copy and old admin id fixed when props refetch mid-save', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      const newPrimary = makeMember('new-1', 'Ama', 'Asante')
      // The mock only matches oldAdminId: 'primary-1', so a request built from
      // the refetched prop (new-1) would fail the test.
      const mocks = mutationMock(
        REPLACE_GOVERNORSHIP_ADMIN,
        { governorshipId: 'gov-1', newAdminId: 'new-1', oldAdminId: 'primary-1' },
        onCall,
        200
      )
      const ui = (current: MemberWithoutBioData) => (
        <MockedProvider mocks={mocks}>
          <ManageAdminsDialog
            open
            onClose={vi.fn()}
            churchId="gov-1"
            churchType="Governorship"
            admin={current}
            assistantAdmins={[assistant1]}
            canManagePrimary
            canManageAssistants
          />
        </MockedProvider>
      )
      const { rerender } = render(ui(primary))

      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      await user.type(screen.getByRole('textbox', { name: 'Primary Admin' }), 'new-1')
      await user.click(screen.getByRole('button', { name: 'Change Primary Admin' }))
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Replace' }))

      // Simulate the awaited refetch landing before the mutation resolves.
      rerender(ui(newPrimary))
      expect(
        within(confirmDialog()).getByText(
          'The selected member becomes the Primary Admin. Kofi Boateng will lose admin access to this Governorship.'
        )
      ).toBeInTheDocument()

      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
    })

    it('blocks Close and Escape until the save finishes', async () => {
      const user = userEvent.setup()
      const onCall = vi.fn()
      const onClose = vi.fn()
      renderDialog({
        onClose,
        mocks: mutationMock(
          ADD_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'new-asst' },
          onCall,
          200
        ),
      })
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
      await user.type(screen.getByRole('textbox', { name: 'Assistant Admin' }), 'new-asst')
      await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))

      const close = screen.getByRole('button', { name: 'Close' })
      await waitFor(() => expect(close).toBeDisabled())
      await user.keyboard('{Escape}')
      expect(onClose).not.toHaveBeenCalled()

      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(close).toBeEnabled())
    })

    it('has no extra built-in close button on desktop, only the footer Close', () => {
      renderDialog()
      expect(screen.getAllByRole('button', { name: /close/i })).toHaveLength(1)
    })
  })

  describe('on mobile', () => {
    // jsdom computes no layout, so `getComputedStyle(el).transform` is
    // undefined and vaul's pointer-up handler (`transform.match(...)`) throws
    // an unhandled error. Report "none", as a real browser would for an
    // untransformed element. Environment gap — shim, don't mock behaviour.
    beforeEach(() => {
      const realGetComputedStyle = window.getComputedStyle.bind(window)
      vi.spyOn(window, 'getComputedStyle').mockImplementation(
        (element: Element, pseudo?: string | null) => {
          const style = realGetComputedStyle(element, pseudo)
          return new Proxy(style, {
            get(target, prop) {
              if (prop === 'transform') return target.transform || 'none'
              const value = Reflect.get(target, prop)
              return typeof value === 'function' ? value.bind(target) : value
            },
          })
        }
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('opens the confirmation over the drawer and keeps the drawer open after cancel and confirm', async () => {
      mobile.value = true
      const user = userEvent.setup()
      const onCall = vi.fn()
      const onClose = vi.fn()
      renderDialog({
        onClose,
        mocks: mutationMock(
          REMOVE_GOVERNORSHIP_ASSISTANT_ADMIN,
          { governorshipId: 'gov-1', adminId: 'asst-1' },
          onCall
        ),
      })
      expect(screen.getByTestId('responsive-sheet-drawer')).toBeInTheDocument()

      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
      await user.click(within(confirmDialog()).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      expect(screen.getByTestId('responsive-sheet-drawer')).toBeInTheDocument()

      await openRowMenu(user, 'Esi Owusu')
      await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
      await user.click(within(confirmDialog()).getByRole('button', { name: 'Confirm Remove' }))
      await waitFor(() => expect(onCall).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

      expect(screen.getByTestId('responsive-sheet-drawer')).toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })
  })

  it('resets open forms and confirmations when the dialog is closed', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { hide, reopen } = renderDialog({ onClose })

    await user.click(screen.getByRole('button', { name: /Add Assistant Admin/i }))
    expect(screen.getByRole('textbox', { name: 'Assistant Admin' })).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: /^Close$/i })[0])
    expect(onClose).toHaveBeenCalledTimes(1)

    hide()
    reopen()
    expect(screen.queryByRole('textbox', { name: 'Assistant Admin' })).not.toBeInTheDocument()
  })
})
