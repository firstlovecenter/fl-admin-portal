import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import 'lib/i18n'
import PhotoTile from './PhotoTile'

const CDN = 'cdn.test'
const S3 =
  'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/cloudinary/banking-slips/a.jpg'

describe('PhotoTile', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('shows the display copy in the tile and falls back to the original', () => {
    render(<PhotoTile src={S3} label="Banking slip" />)
    const tile = screen.getByAltText('Banking slip')
    expect(tile).toHaveAttribute(
      'src',
      `https://${CDN}/display/cloudinary/banking-slips/a.jpg.webp`
    )
    fireEvent.error(tile)
    expect(screen.getByAltText('Banking slip')).toHaveAttribute(
      'src',
      `https://${CDN}/cloudinary/banking-slips/a.jpg`
    )
  })

  it('opens the full-resolution original when tapped', () => {
    render(<PhotoTile src={S3} label="Banking slip" shape="square" />)
    fireEvent.click(screen.getByRole('button'))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('img')).toHaveAttribute(
      'src',
      `https://${CDN}/cloudinary/banking-slips/a.jpg`
    )
  })
})
