import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from 'lib/i18n'
import { MemberWithoutBioData } from 'global-types'
import { AssistantAdminsSection, PrimaryAdminSection } from './AdminSections'

vi.mock('components/formik/SearchMember', () => ({
  default: ({ name, label }: { name: string; label?: string }) => (
    <div>
      <label htmlFor={name}>{label}</label>
      <input id={name} />
    </div>
  ),
}))

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

const member = (id: string, firstName: string, lastName: string) =>
  ({ id, firstName, lastName, pictureUrl: '' } as unknown as MemberWithoutBioData)

const kofi = member('p-1', 'Kofi', 'Boateng')
const esi = member('a-1', 'Esi', 'Owusu')

const common = {
  busyMemberId: null,
  working: false,
  formOpen: false,
  onOpenForm: vi.fn(),
  onCancelForm: vi.fn(),
  onSubmitMember: vi.fn(async () => true),
}

describe('PrimaryAdminSection', () => {
  const renderPrimary = (
    props: Partial<Parameters<typeof PrimaryAdminSection>[0]> = {}
  ) =>
    render(
      <PrimaryAdminSection
        {...common}
        admin={kofi}
        churchTypeLabel="Council"
        canManagePrimary
        onRemove={vi.fn()}
        {...props}
      />
    )

  it('shows the Primary with a badge and a Change button for a manager', () => {
    renderPrimary()
    expect(screen.getByText('Kofi Boateng')).toBeInTheDocument()
    expect(screen.getByText('Primary')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change Primary Admin' })).toBeInTheDocument()
  })

  it('passes the Primary to onRemove from the row menu', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    renderPrimary({ onRemove })
    await user.click(screen.getByRole('button', { name: 'Actions for Kofi Boateng' }))
    await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
    expect(onRemove).toHaveBeenCalledWith(kofi)
  })

  it('is read-only without canManagePrimary', () => {
    renderPrimary({ canManagePrimary: false })
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change Primary Admin' })).not.toBeInTheDocument()
    expect(
      screen.getByText('Only a higher-level admin can change the Primary Admin.')
    ).toBeInTheDocument()
  })

  it('shows the empty state, then the form labelled "Assign" when there is no Primary', () => {
    const { rerender } = renderPrimary({ admin: undefined })
    expect(screen.getByText('No Primary Admin yet')).toBeInTheDocument()
    expect(
      screen.getByText('The Primary Admin looks after this Council and its Assistant Admins.')
    ).toBeInTheDocument()

    rerender(
      <PrimaryAdminSection
        {...common}
        formOpen
        churchTypeLabel="Council"
        canManagePrimary
        onRemove={vi.fn()}
      />
    )
    expect(screen.queryByText('No Primary Admin yet')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign Primary Admin' })).toHaveAttribute(
      'type',
      'submit'
    )
  })

  it('disables its actions while working', () => {
    renderPrimary({ working: true })
    expect(screen.getByRole('button', { name: 'Change Primary Admin' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actions for Kofi Boateng' })).toBeDisabled()
  })
})

describe('AssistantAdminsSection', () => {
  const renderAssistants = (
    props: Partial<Parameters<typeof AssistantAdminsSection>[0]> = {}
  ) =>
    render(
      <AssistantAdminsSection
        {...common}
        assistantAdmins={[esi]}
        existingAdminIds={new Set(['p-1', 'a-1'])}
        canManagePrimary
        canManageAssistants
        onPromote={vi.fn()}
        onRemove={vi.fn()}
        {...props}
      />
    )

  it('offers Make Primary and Remove to a manager of both levels', async () => {
    const user = userEvent.setup()
    const onPromote = vi.fn()
    renderAssistants({ onPromote })
    await user.click(screen.getByRole('button', { name: 'Actions for Esi Owusu' }))
    expect(screen.getByRole('menuitem', { name: /Remove/i })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: /Make Primary/i }))
    expect(onPromote).toHaveBeenCalledWith(esi)
  })

  it('offers only Remove when the Primary cannot be managed', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    renderAssistants({ canManagePrimary: false, onRemove })
    await user.click(screen.getByRole('button', { name: 'Actions for Esi Owusu' }))
    expect(screen.queryByRole('menuitem', { name: /Make Primary/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: /Remove/i }))
    expect(onRemove).toHaveBeenCalledWith(esi)
  })

  it('shows no row menu or add action without canManageAssistants', () => {
    renderAssistants({ canManageAssistants: false })
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Assistant Admin/ })).not.toBeInTheDocument()
  })

  it('reports slot usage on the heading and progress bar', () => {
    renderAssistants()
    expect(screen.getByText('Assistant Admins (1/4)')).toBeInTheDocument()
    expect(
      screen.getByRole('progressbar', { name: '1 of 4 Assistant Admin slots used' })
    ).toBeInTheDocument()
  })

  it('replaces the add action with a cap notice at 4 Assistants', () => {
    renderAssistants({
      assistantAdmins: ['1', '2', '3', '4'].map((n) => member(`a-${n}`, 'Admin', n)),
    })
    expect(screen.getByText('Maximum of 4 Assistant Admins reached')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Assistant Admin/ })).not.toBeInTheDocument()
  })

  it('shows the empty state with an add action, then the form when opened', async () => {
    const user = userEvent.setup()
    const onOpenForm = vi.fn()
    const { rerender } = renderAssistants({ assistantAdmins: [], onOpenForm })
    expect(screen.getByText('No Assistant Admins yet')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Add Assistant Admin/ }))
    expect(onOpenForm).toHaveBeenCalledTimes(1)

    rerender(
      <AssistantAdminsSection
        {...common}
        formOpen
        assistantAdmins={[]}
        existingAdminIds={new Set()}
        canManagePrimary
        canManageAssistants
        onPromote={vi.fn()}
        onRemove={vi.fn()}
      />
    )
    expect(screen.queryByText('No Assistant Admins yet')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Assistant Admin' })).toBeInTheDocument()
  })
})
