import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Trash2, UserPlus } from 'lucide-react'
import i18n from 'lib/i18n'
import { MemberWithoutBioData } from 'global-types'
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminRow,
  AdminRowAction,
  AdminSearchForm,
} from './AdminDialogParts'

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

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

const member = {
  __typename: 'Member',
  id: 'm-1',
  firstName: 'Esi',
  lastName: 'Owusu',
  fullName: 'Esi Owusu',
  nameWithTitle: 'Esi Owusu',
  pictureUrl: '',
  currentTitle: 'Pastor',
  phoneNumber: '',
  whatsappNumber: '',
} as MemberWithoutBioData

const trigger = () => screen.queryByRole('button', { name: 'Actions for Esi Owusu' })

describe('AdminRow', () => {
  const renderRow = (
    props: Partial<{
      isPrimary: boolean
      actions: AdminRowAction[]
      busy: boolean
      disabled: boolean
    }> = {}
  ) =>
    render(
      <ul>
        <AdminRow
          member={member}
          isPrimary={props.isPrimary}
          actions={
            props.actions ?? [
              { key: 'remove', label: 'Remove', icon: Trash2, onSelect: vi.fn() },
            ]
          }
          busy={props.busy ?? false}
          disabled={props.disabled ?? false}
        />
      </ul>
    )

  it('shows the name and initials', () => {
    renderRow()
    expect(screen.getByText('Esi Owusu')).toBeInTheDocument()
    expect(screen.getByText('EO')).toBeInTheDocument()
  })

  it('shows the Primary badge only for the Primary Admin', () => {
    const { unmount } = renderRow({ isPrimary: true })
    expect(screen.getByText('Primary')).toBeInTheDocument()
    unmount()

    renderRow()
    expect(screen.queryByText('Primary')).not.toBeInTheDocument()
  })

  it('renders no menu trigger when there are no actions', () => {
    renderRow({ actions: [] })
    expect(trigger()).not.toBeInTheDocument()
  })

  it('shows a saving status and keeps the menu trigger mounted but disabled while busy', () => {
    // The trigger must survive the busy state so Radix can return focus to it
    // when the confirm dialog closes.
    renderRow({ busy: true })
    expect(screen.getByRole('status')).toHaveTextContent('Saving admin change…')
    expect(screen.getByRole('listitem')).toHaveAttribute('aria-busy', 'true')
    expect(trigger()).toBeDisabled()
  })

  it('still shows a spinner for a busy row that has no actions', () => {
    const { container } = renderRow({ busy: true, actions: [] })
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(container.querySelector('.animate-spin')).not.toBeNull()
  })

  it('disables the menu trigger when disabled', () => {
    renderRow({ disabled: true })
    expect(trigger()).toBeDisabled()
  })

  it('calls onSelect for the chosen menu item only', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    const onPromote = vi.fn()
    renderRow({
      actions: [
        { key: 'promote', label: 'Make Primary', icon: UserPlus, onSelect: onPromote },
        {
          key: 'remove',
          label: 'Remove',
          icon: Trash2,
          destructive: true,
          onSelect: onRemove,
        },
      ],
    })

    await user.click(trigger() as HTMLElement)
    expect(screen.getByRole('menuitem', { name: 'Make Primary' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }))

    expect(onRemove).toHaveBeenCalledTimes(1)
    expect(onPromote).not.toHaveBeenCalled()
  })
})

describe('AdminEmptyState', () => {
  it('renders the title and body', () => {
    render(<AdminEmptyState icon={UserPlus} title="Nobody yet" body="Add someone." />)
    expect(screen.getByText('Nobody yet')).toBeInTheDocument()
    expect(screen.getByText('Add someone.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('renders the optional action', () => {
    render(
      <AdminEmptyState
        icon={UserPlus}
        title="Nobody yet"
        body="Add someone."
        action={<button type="button">Add one</button>}
      />
    )
    expect(screen.getByRole('button', { name: 'Add one' })).toBeInTheDocument()
  })
})

describe('AdminSearchForm', () => {
  const renderForm = (
    props: Partial<{
      rejectMember: (id: string) => string | undefined
      onSubmit: (id: string) => Promise<boolean>
      onCancel: () => void
    }> = {}
  ) => {
    const onSubmit = props.onSubmit ?? vi.fn(async () => true)
    const onCancel = props.onCancel ?? vi.fn()
    render(
      <AdminSearchForm
        name="assistantAdminSelect"
        label="Assistant Admin"
        placeholder="Start typing"
        submitLabel="Add Assistant"
        submitIcon={UserPlus}
        rejectMember={props.rejectMember}
        onSubmit={onSubmit}
        onCancel={onCancel}
        disabled={false}
      />
    )
    return { onSubmit, onCancel }
  }

  const input = () => screen.getByRole('textbox', { name: 'Assistant Admin' })
  const submit = () => screen.getByRole('button', { name: /Add Assistant/ })

  it('requires a member to be chosen', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await user.click(submit())
    expect(
      await screen.findByText('Please select an Admin from the dropdown')
    ).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows the rejectMember message and does not submit', async () => {
    const user = userEvent.setup()
    const rejectMember = vi.fn((id: string) =>
      id === 'taken' ? 'Already an admin' : undefined
    )
    const { onSubmit } = renderForm({ rejectMember })
    await user.type(input(), 'taken')
    await user.click(submit())

    expect(await screen.findByText('Already an admin')).toBeInTheDocument()
    expect(rejectMember).toHaveBeenCalledWith('taken')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits the chosen member id', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ rejectMember: () => undefined })
    await user.type(input(), 'new-1')
    await user.click(submit())

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith('new-1')
  })

  it('calls onCancel from the Cancel button', async () => {
    const user = userEvent.setup()
    const { onCancel, onSubmit } = renderForm()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('AdminConfirmDialog', () => {
  const confirmation = {
    title: 'Remove Assistant Admin?',
    body: 'Esi Owusu will lose admin access.',
    confirmLabel: 'Confirm Remove',
    destructive: true,
  }

  const renderDialog = (
    props: Partial<{
      confirmation: typeof confirmation | null
      working: boolean
    }> = {}
  ) => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <AdminConfirmDialog
        confirmation={'confirmation' in props ? props.confirmation ?? null : confirmation}
        working={props.working ?? false}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    )
    return { onConfirm, onCancel }
  }

  it('is closed when there is no confirmation', () => {
    renderDialog({ confirmation: null })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('shows the title, body and confirm label', () => {
    renderDialog()
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Remove Assistant Admin?')
    expect(dialog).toHaveTextContent('Esi Owusu will lose admin access.')
    expect(screen.getByRole('button', { name: 'Confirm Remove' })).toBeInTheDocument()
  })

  it('calls onCancel from the Cancel button', async () => {
    const user = userEvent.setup()
    const { onCancel, onConfirm } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('calls onConfirm from the confirm button', async () => {
    const user = userEvent.setup()
    const { onCancel, onConfirm } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Confirm Remove' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('disables both buttons while working', () => {
    renderDialog({ working: true })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Confirm Remove' })).toBeDisabled()
  })

  it('does not cancel on Escape while working', async () => {
    const user = userEvent.setup()
    const { onCancel } = renderDialog({ working: true })
    await user.keyboard('{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('styles the confirm button by the destructive flag', () => {
    const { unmount } = render(
      <AdminConfirmDialog
        confirmation={confirmation}
        working={false}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect(
      screen.getByRole('button', { name: 'Confirm Remove' })
    ).toHaveAttribute('data-variant', 'destructive')
    unmount()

    render(
      <AdminConfirmDialog
        confirmation={{ ...confirmation, destructive: false }}
        working={false}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect(
      screen.getByRole('button', { name: 'Confirm Remove' })
    ).toHaveAttribute('data-variant', 'default')
  })
})
