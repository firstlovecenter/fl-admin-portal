import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ResponsiveSheet from './ResponsiveSheet'

const mobile = vi.hoisted(() => ({ value: false }))

vi.mock('hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }))

beforeEach(() => {
  mobile.value = false
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

const renderSheet = (onOpenChange = vi.fn()) => {
  render(
    <ResponsiveSheet
      open
      onOpenChange={onOpenChange}
      title="Manage Admins"
      description="Choose who can manage this church."
      footer={<button type="button">Done</button>}
    >
      <p>Sheet body</p>
    </ResponsiveSheet>
  )
  return { onOpenChange }
}

describe.each([
  { label: 'desktop', isMobile: false, testId: 'responsive-sheet-dialog', absent: 'responsive-sheet-drawer' },
  { label: 'mobile', isMobile: true, testId: 'responsive-sheet-drawer', absent: 'responsive-sheet-dialog' },
])('ResponsiveSheet on $label', ({ isMobile, testId, absent }) => {
  beforeEach(() => {
    mobile.value = isMobile
  })

  it(`renders as ${testId}`, () => {
    renderSheet()
    expect(screen.getByTestId(testId)).toBeInTheDocument()
    expect(screen.queryByTestId(absent)).not.toBeInTheDocument()
  })

  it('renders the title, description, children and footer', () => {
    renderSheet()
    const sheet = screen.getByRole('dialog', { name: 'Manage Admins' })
    expect(sheet).toHaveAccessibleDescription('Choose who can manage this church.')
    expect(screen.getByText('Sheet body')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })

  it('calls onOpenChange(false) when Escape is pressed', async () => {
    const user = userEvent.setup()
    const { onOpenChange } = renderSheet()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
})

it('omits the built-in dialog X so the footer owns the only close action', () => {
  renderSheet()
  expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
})

it('does not let Escape dismiss a non-dismissible mobile drawer', async () => {
  mobile.value = true
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  render(
    <ResponsiveSheet
      open
      dismissible={false}
      onOpenChange={onOpenChange}
      title="Manage Admins"
      description="Choose who can manage this church."
      footer={<button type="button">Done</button>}
    >
      <p>Sheet body</p>
    </ResponsiveSheet>
  )
  await user.keyboard('{Escape}')
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByTestId('responsive-sheet-drawer')).toBeInTheDocument()
})

it('renders nothing when closed', () => {
  render(
    <ResponsiveSheet
      open={false}
      onOpenChange={vi.fn()}
      title="Manage Admins"
      description="Choose who can manage this church."
      footer={null}
    >
      <p>Sheet body</p>
    </ResponsiveSheet>
  )
  expect(screen.queryByTestId('responsive-sheet-dialog')).not.toBeInTheDocument()
  expect(screen.queryByText('Sheet body')).not.toBeInTheDocument()
})
