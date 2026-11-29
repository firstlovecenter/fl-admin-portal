import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import LazyImage, { LAZY_IMAGE_PLACEHOLDER } from './CloudinaryImage'

const CDN = 'cdn.test'
const S3 =
  'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/uploads/j-1/bus.png'

describe('LazyImage (CloudinaryImage)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('shows the display copy, then the original on error', () => {
    render(<LazyImage src={S3} alt="bus" className="h-4" />)
    const img = screen.getByAltText('bus')
    expect(img).toHaveAttribute(
      'src',
      `https://${CDN}/display/uploads/j-1/bus.png.webp`
    )
    expect(img.parentElement).toHaveClass('image-container', 'h-4')
    fireEvent.error(img)
    expect(screen.getByAltText('bus')).toHaveAttribute(
      'src',
      `https://${CDN}/uploads/j-1/bus.png`
    )
  })

  it('keeps the placeholder when there is no src', () => {
    render(<LazyImage src="" alt="none" />)
    expect(screen.getByAltText('none')).toHaveAttribute(
      'src',
      LAZY_IMAGE_PLACEHOLDER
    )
  })

  it('leaves Cloudinary URLs alone', () => {
    const url = 'https://res.cloudinary.com/firstlovecenter/image/upload/x.png'
    render(<LazyImage src={url} alt="pin" />)
    expect(screen.getByAltText('pin')).toHaveAttribute('src', url)
  })
})
