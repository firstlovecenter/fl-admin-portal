/**
 * SYN-276 — the counter's attendance form must refuse an out-of-range count
 * itself. ConfirmVehicleByAdmin only accepts whole numbers 0–200; without the
 * matching Yup rule a count of 250 reached the API and came back as a server
 * error instead of a field message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from 'lib/i18n'
import { ChurchContext } from 'contexts/ChurchContext'
import { ServiceContext } from 'contexts/ServiceContext'

import FormAttendanceConfirmation from './FormAttendanceConfirmation'

const confirmVehicle = vi.fn()
const navigate = vi.fn()
// The vehicle picture the mocked query returns; set per test.
const vehicleState = vi.hoisted(() => ({ picture: '' }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return {
    ...actual,
    useQuery: () => ({
      data: {
        vehicleRecords: [
          {
            id: 'vr_1',
            vehicle: 'Sprinter',
            leaderDeclaration: 30,
            picture: vehicleState.picture,
            createdAt: new Date().toISOString(),
            created_by: { fullName: 'Test Leader' },
          },
        ],
        bacentas: [{ id: 'b_1', name: 'Test', __typename: 'Bacenta' }],
      },
      loading: false,
      error: undefined,
    }),
    useMutation: () => [confirmVehicle],
  }
})

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>()
  return { ...actual, useNavigate: () => navigate }
})

vi.mock('contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}))

vi.mock('components/base-component/ApolloWrapper', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const renderForm = () =>
  render(
    <MemoryRouter>
      <ChurchContext.Provider value={{ bacentaId: 'b_1' }}>
        <ServiceContext.Provider value={{ vehicleRecordId: 'vr_1' }}>
          <FormAttendanceConfirmation />
        </ServiceContext.Provider>
      </ChurchContext.Provider>
    </MemoryRouter>
  )

// The form submits in two steps (confirmation preview, PR #669): "Review &
// Submit" opens a dialog, and only its Submit button sends ConfirmVehicleByAdmin.
// "Review & Submit" stays disabled while the form is invalid, so an
// out-of-range count is stopped there. Its message shows once the counter
// leaves the field (Formik only shows errors on touched fields).
const fillAttendance = (attendance: string) => {
  const attendanceInput = screen.getByLabelText(/Attendance \(from Picture\)/)
  fireEvent.change(attendanceInput, { target: { value: attendance } })
  fireEvent.blur(attendanceInput)
  fireEvent.change(screen.getByLabelText(i18n.t('arrivals.common.comments')), {
    target: { value: 'Counted from the picture' },
  })
}

const reviewButton = () =>
  screen.getByRole('button', { name: /review.*submit/i })

beforeEach(async () => {
  await i18n.changeLanguage('en')
  confirmVehicle.mockResolvedValue({
    data: { ConfirmVehicleByAdmin: { id: 'vr_1' } },
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vehicleState.picture = ''
})

describe('FormAttendanceConfirmation — attendance range (SYN-276)', () => {
  it('refuses an attendance over 200 on the form and never calls the API', async () => {
    renderForm()
    fillAttendance('250')

    expect(
      await screen.findByText('Attendance cannot exceed 200')
    ).toBeInTheDocument()
    await waitFor(() => expect(reviewButton()).toBeDisabled())
    fireEvent.click(reviewButton())

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(confirmVehicle).not.toHaveBeenCalled()
  })

  it('refuses a negative attendance on the form and never calls the API', async () => {
    renderForm()
    fillAttendance('-3')

    expect(
      await screen.findByText('Please enter a valid number')
    ).toBeInTheDocument()
    await waitFor(() => expect(reviewButton()).toBeDisabled())
    fireEvent.click(reviewButton())

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(confirmVehicle).not.toHaveBeenCalled()
  })

  it('submits an attendance of exactly 200', async () => {
    renderForm()
    fillAttendance('200')

    await waitFor(() => expect(reviewButton()).toBeEnabled())
    fireEvent.click(reviewButton())
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^submit$/i }))

    await waitFor(() => expect(confirmVehicle).toHaveBeenCalledTimes(1))
    expect(confirmVehicle.mock.calls[0][0].variables).toMatchObject({
      vehicleRecordId: 'vr_1',
      attendance: 200,
      vehicle: 'Sprinter',
    })
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/bacenta/vehicle-details')
    )
  })
})

// The counter reads the attendance off the vehicle picture, so it is shown
// as the screen-size display copy with the full-resolution original a tap away.
describe('FormAttendanceConfirmation vehicle picture', () => {
  const S3 =
    'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/uploads/l-1/bus.jpg'

  it('shows the display copy and falls back to the original', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', 'cdn.test')
    vehicleState.picture = S3
    renderForm()

    const picture = screen.getByAltText('Vehicle Picture')
    expect(picture).toHaveAttribute(
      'src',
      'https://cdn.test/display/uploads/l-1/bus.jpg.webp'
    )
    fireEvent.error(picture)
    expect(screen.getByAltText('Vehicle Picture')).toHaveAttribute(
      'src',
      'https://cdn.test/uploads/l-1/bus.jpg'
    )
  })

  it('opens the original in an in-app viewer', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', 'cdn.test')
    vehicleState.picture = S3
    renderForm()

    fireEvent.click(screen.getByRole('button', { name: /open original/i }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('img')).toHaveAttribute(
      'src',
      'https://cdn.test/uploads/l-1/bus.jpg'
    )
  })
})
