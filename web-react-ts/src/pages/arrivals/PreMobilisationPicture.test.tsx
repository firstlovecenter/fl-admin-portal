import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import 'lib/i18n'
import { ChurchContext } from 'contexts/ChurchContext'
import { ServiceContext } from 'contexts/ServiceContext'
import { LAZY_IMAGE_PLACEHOLDER } from 'components/CloudinaryImage'
import PreMobilisationPicture from './PreMobilisationPicture'

const queryState = vi.hoisted(() => ({ picture: '' as string | null }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return {
    ...actual,
    useQuery: () => ({
      data: {
        bussingRecords: [
          { id: 'br-1', mobilisationPicture: queryState.picture },
        ],
      },
      loading: false,
      error: undefined,
    }),
  }
})

vi.mock('contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}))

vi.mock('components/base-component/ApolloWrapper', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const renderPage = () =>
  render(
    <MemoryRouter>
      <ChurchContext.Provider value={{ bacentaId: 'b-1' }}>
        <ServiceContext.Provider value={{ bussingRecordId: 'br-1' }}>
          <PreMobilisationPicture />
        </ServiceContext.Provider>
      </ChurchContext.Provider>
    </MemoryRouter>
  )

describe('PreMobilisationPicture', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    queryState.picture = ''
  })

  it('shows the display copy and opens the original', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', 'cdn.test')
    queryState.picture =
      'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/cloudinary/bus-mobilisation/m.jpg'
    renderPage()

    const picture = screen.getByAltText('Mobilisation Picture')
    expect(picture).toHaveAttribute(
      'src',
      'https://cdn.test/display/cloudinary/bus-mobilisation/m.jpg.webp'
    )
    fireEvent.error(picture)
    expect(screen.getByAltText('Mobilisation Picture')).toHaveAttribute(
      'src',
      'https://cdn.test/cloudinary/bus-mobilisation/m.jpg'
    )

    fireEvent.click(screen.getByRole('button', { name: /open original/i }))
    expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.test/cloudinary/bus-mobilisation/m.jpg'
    )
  })

  it('keeps the placeholder and no Open original without a picture', () => {
    queryState.picture = null
    renderPage()

    expect(screen.getByAltText('Mobilisation Picture')).toHaveAttribute(
      'src',
      LAZY_IMAGE_PLACEHOLDER
    )
    expect(
      screen.queryByRole('button', { name: /open original/i })
    ).not.toBeInTheDocument()
  })
})
