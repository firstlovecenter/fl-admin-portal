import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import usePhotoSource from './usePhotoSource'

const CDN = 'd111abcdef8.cloudfront.net'
const S3 = (key: string) => `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${key}`

describe('usePhotoSource', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const setup = () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
    return renderHook(({ url }) => usePhotoSource(url), {
      initialProps: { url: S3('uploads/a/one.jpg') },
    })
  }

  it('starts on the display copy and falls back to the original', () => {
    const { result } = setup()
    expect(result.current.src).toBe(`https://${CDN}/display/uploads/a/one.jpg.webp`)

    act(() => result.current.next(result.current.src))
    expect(result.current.src).toBe(`https://${CDN}/uploads/a/one.jpg`)
    expect(result.current.failed).toBe(false)

    act(() => result.current.next(result.current.src))
    expect(result.current.failed).toBe(true)
    // Stays on the original so a plain <img> shows today's broken image.
    expect(result.current.src).toBe(`https://${CDN}/uploads/a/one.jpg`)
  })

  it('ignores a late error from the previous photo', () => {
    const { result, rerender } = setup()
    const oldDisplay = result.current.src as string

    rerender({ url: S3('uploads/a/two.jpg') })
    expect(result.current.src).toBe(`https://${CDN}/display/uploads/a/two.jpg.webp`)

    // The old image's error arrives after src changed: must not skip ahead.
    act(() => result.current.next(oldDisplay))
    expect(result.current.src).toBe(`https://${CDN}/display/uploads/a/two.jpg.webp`)

    act(() => result.current.next(result.current.src))
    expect(result.current.src).toBe(`https://${CDN}/uploads/a/two.jpg`)
  })

  it('still advances when called without a src', () => {
    const { result } = setup()
    act(() => result.current.next())
    expect(result.current.src).toBe(`https://${CDN}/uploads/a/one.jpg`)
  })
})
