import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Avatar, AvatarFallback, AvatarImage } from './avatar'

const CDN = 'cdn.test'
const S3 = 'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/uploads/j-1/me.jpg'

const renderAvatar = (src?: string) =>
  render(
    <Avatar>
      <AvatarImage src={src} alt="Jane" />
      <AvatarFallback>JD</AvatarFallback>
    </Avatar>
  )

describe('AvatarImage', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('shows the display copy through the CDN', () => {
    renderAvatar(S3)
    expect(screen.getByAltText('Jane')).toHaveAttribute(
      'src',
      `https://${CDN}/display/uploads/j-1/me.jpg.webp`
    )
  })

  it('falls back to the original, then hides for the fallback', () => {
    renderAvatar(S3)
    fireEvent.error(screen.getByAltText('Jane'))
    expect(screen.getByAltText('Jane')).toHaveAttribute(
      'src',
      `https://${CDN}/uploads/j-1/me.jpg`
    )
    fireEvent.error(screen.getByAltText('Jane'))
    expect(screen.queryByAltText('Jane')).not.toBeInTheDocument()
    expect(screen.getByText('JD')).toBeInTheDocument()
  })

  it('renders nothing without a src', () => {
    renderAvatar(undefined)
    expect(screen.queryByAltText('Jane')).not.toBeInTheDocument()
  })

  it('hides after one error when there is no display copy', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', '')
    renderAvatar(S3)
    expect(screen.getByAltText('Jane')).toHaveAttribute('src', S3)
    fireEvent.error(screen.getByAltText('Jane'))
    expect(screen.queryByAltText('Jane')).not.toBeInTheDocument()
  })
})
