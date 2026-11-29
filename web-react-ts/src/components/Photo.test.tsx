import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import 'lib/i18n'
import Photo, { OpenOriginalButton } from './Photo'

const CDN = 'cdn.test'
const S3 =
  'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/uploads/jane-1/slip.jpg'
const ORIGINAL = `https://${CDN}/uploads/jane-1/slip.jpg`
const DISPLAY = `https://${CDN}/display/uploads/jane-1/slip.jpg.webp`

describe('Photo', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('shows the display copy first', () => {
    render(<Photo src={S3} alt="slip" className="h-10" />)
    const img = screen.getByAltText('slip')
    expect(img).toHaveAttribute('src', DISPLAY)
    expect(img).toHaveClass('h-10')
  })

  it('falls back to the original when the display copy is missing', () => {
    const onError = vi.fn()
    render(<Photo src={S3} alt="slip" onError={onError} />)
    fireEvent.error(screen.getByAltText('slip'))
    expect(screen.getByAltText('slip')).toHaveAttribute('src', ORIGINAL)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('stays on the original when that fails too', () => {
    render(<Photo src={S3} alt="slip" />)
    fireEvent.error(screen.getByAltText('slip'))
    fireEvent.error(screen.getByAltText('slip'))
    expect(screen.getByAltText('slip')).toHaveAttribute('src', ORIGINAL)
  })

  it('starts again at the display copy when the photo changes', () => {
    const { rerender } = render(<Photo src={S3} alt="slip" />)
    fireEvent.error(screen.getByAltText('slip'))
    const other = S3.replace('slip.jpg', 'other.png')
    rerender(<Photo src={other} alt="slip" />)
    expect(screen.getByAltText('slip')).toHaveAttribute(
      'src',
      `https://${CDN}/display/uploads/jane-1/other.png.webp`
    )
  })

  it('uses the stored URL as is when the CDN is not configured', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', '')
    render(<Photo src={S3} alt="slip" openOriginal />)
    expect(screen.getByAltText('slip')).toHaveAttribute('src', S3)
  })

  it('has no Open original control unless asked', () => {
    render(<Photo src={S3} alt="slip" />)
    expect(
      screen.queryByRole('button', { name: /open original/i })
    ).not.toBeInTheDocument()
  })

  it('opens the full-resolution original in an in-app viewer', () => {
    render(<Photo src={S3} alt="slip" openOriginal />)
    const open = screen.getByRole('button', { name: /open original/i })
    expect(open).toHaveClass('min-h-11')
    fireEvent.click(open)

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Original photo')
    const full = dialog.querySelector('img')
    expect(full).toHaveAttribute('src', ORIGINAL)
    expect(dialog.querySelector('a[target="_blank"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('toggles between fit and actual size', () => {
    render(<Photo src={S3} alt="slip" openOriginal />)
    fireEvent.click(screen.getByRole('button', { name: /open original/i }))
    const full = screen.getByRole('dialog').querySelector('img') as HTMLElement
    expect(full).toHaveClass('object-contain')
    fireEvent.click(full)
    expect(full).toHaveClass('max-w-none')
  })
})

describe('OpenOriginalButton', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('renders nothing without a photo', () => {
    const { container } = render(<OpenOriginalButton src={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens the original of a display-copy URL', () => {
    render(<OpenOriginalButton src={DISPLAY} alt="Jane" />)
    fireEvent.click(screen.getByRole('button', { name: /open original/i }))
    expect(screen.getByAltText('Jane')).toHaveAttribute('src', ORIGINAL)
  })
})
