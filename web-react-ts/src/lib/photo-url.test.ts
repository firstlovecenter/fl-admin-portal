import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  originalUrlFor,
  photoSources,
  toCdnUrl,
  toDisplayUrl,
} from './photo-url'

const CDN = 'd111abcdef8.cloudfront.net'
const env = { cdnDomain: CDN, bucket: 'fl-admin-apps' }
const KEY = 'uploads/jane-doe-123/2026-11-29_ab12CD34_photo.jpg'
const CDN_ORIGINAL = `https://${CDN}/${KEY}`
const CDN_DISPLAY = `https://${CDN}/display/${KEY}.webp`

const S3_FORMS = [
  `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`,
  `https://fl-admin-apps.s3.amazonaws.com/${KEY}`,
  `https://s3.eu-west-2.amazonaws.com/fl-admin-apps/${KEY}`,
  `https://fl-admin-apps.s3-eu-west-2.amazonaws.com/${KEY}`,
  `https://fl-admin-apps.s3.us-east-1.amazonaws.com/${KEY}`,
  `https://s3.amazonaws.com/fl-admin-apps/${KEY}`,
]

describe('toCdnUrl', () => {
  it.each(S3_FORMS)('rewrites %s to the CDN', (url) => {
    expect(toCdnUrl(url, env)).toBe(CDN_ORIGINAL)
  })

  it('never rewrites a presigned S3 URL (upload PUT or signed GET)', () => {
    const v4 = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKID%2F20261129%2Feu-west-2%2Fs3%2Faws4_request&X-Amz-Signature=abc`
    const v2 = `https://fl-admin-apps.s3.amazonaws.com/${KEY}?AWSAccessKeyId=A&Signature=s&Expires=1`
    expect(toCdnUrl(v4, env)).toBe(v4)
    expect(toDisplayUrl(v4, env)).toBe(v4)
    expect(toCdnUrl(v2, env)).toBe(v2)
  })

  it('leaves a CDN URL as it is', () => {
    expect(toCdnUrl(CDN_ORIGINAL, env)).toBe(CDN_ORIGINAL)
  })

  it('keeps query strings and fragments', () => {
    expect(
      toCdnUrl(
        `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}?v=2#x`,
        env
      )
    ).toBe(`${CDN_ORIGINAL}?v=2#x`)
  })

  it('accepts a CDN domain given with a scheme or trailing slash', () => {
    expect(toCdnUrl(S3_FORMS[0], { cdnDomain: `https://${CDN}/` })).toBe(
      CDN_ORIGINAL
    )
  })

  it.each([
    'https://res.cloudinary.com/firstlovecenter/image/upload/v1/x.jpg',
    'https://other-bucket.s3.eu-west-2.amazonaws.com/uploads/x.jpg',
    'https://s3.eu-west-2.amazonaws.com/other-bucket/uploads/x.jpg',
    'https://fl-admin-apps-dev.s3.eu-west-2.amazonaws.com/uploads/x.jpg',
    'https://evil.com/fl-admin-apps.s3.amazonaws.com/x.jpg',
    'data:image/png;base64,AAAA',
    'blob:https://synago.firstlovecenter.com/1234',
    'not a url',
    'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/',
  ])('leaves %s unchanged', (url) => {
    expect(toCdnUrl(url, env)).toBe(url)
  })

  it('passes empty values through', () => {
    expect(toCdnUrl(undefined, env)).toBeUndefined()
    expect(toCdnUrl(null, env)).toBeNull()
    expect(toCdnUrl('', env)).toBe('')
  })

  it('returns the input unchanged when the CDN is not configured', () => {
    expect(toCdnUrl(S3_FORMS[0], { cdnDomain: '' })).toBe(S3_FORMS[0])
  })

  it('honours a different bucket', () => {
    expect(
      toCdnUrl('https://fl-admin-apps-dev.s3.eu-west-2.amazonaws.com/a.png', {
        cdnDomain: CDN,
        bucket: 'fl-admin-apps-dev',
      })
    ).toBe(`https://${CDN}/a.png`)
  })
})

describe('toDisplayUrl', () => {
  it.each(S3_FORMS)('maps %s to the display copy', (url) => {
    expect(toDisplayUrl(url, env)).toBe(CDN_DISPLAY)
  })

  it('maps a CDN original to the display copy', () => {
    expect(toDisplayUrl(CDN_ORIGINAL, env)).toBe(CDN_DISPLAY)
  })

  it.each(['a.jpg', 'a.JPG', 'a.jpeg', 'a.png', 'a.PNG', 'a.webp'])(
    'makes a display copy for %s',
    (name) => {
      expect(toDisplayUrl(`https://${CDN}/cloudinary/x/${name}`, env)).toBe(
        `https://${CDN}/display/cloudinary/x/${name}.webp`
      )
    }
  )

  it.each(['a.pdf', 'a.gif', 'a.heic', 'noextension'])(
    'serves %s as the CDN original (no display copy)',
    (name) => {
      expect(toDisplayUrl(`https://${CDN}/uploads/${name}`, env)).toBe(
        `https://${CDN}/uploads/${name}`
      )
    }
  )

  it('does not nest a display copy inside another', () => {
    expect(toDisplayUrl(CDN_DISPLAY, env)).toBe(CDN_DISPLAY)
  })

  it('keeps query strings after the .webp suffix', () => {
    expect(toDisplayUrl(`${CDN_ORIGINAL}?v=3`, env)).toBe(`${CDN_DISPLAY}?v=3`)
  })

  it('uses the decoded key to judge the extension', () => {
    expect(toDisplayUrl(`https://${CDN}/uploads/my%20pic.JPG`, env)).toBe(
      `https://${CDN}/display/uploads/my%20pic.JPG.webp`
    )
  })

  it('leaves other hosts and previews unchanged', () => {
    const cloudinary =
      'https://res.cloudinary.com/firstlovecenter/image/upload/x.jpg'
    expect(toDisplayUrl(cloudinary, env)).toBe(cloudinary)
    expect(toDisplayUrl('data:image/png;base64,AAAA', env)).toBe(
      'data:image/png;base64,AAAA'
    )
  })

  it('returns the input unchanged when the CDN is not configured', () => {
    expect(toDisplayUrl(S3_FORMS[0], { cdnDomain: '' })).toBe(S3_FORMS[0])
  })
})

describe('originalUrlFor', () => {
  it('maps a display copy back to its original', () => {
    expect(originalUrlFor(CDN_DISPLAY, env)).toBe(CDN_ORIGINAL)
  })

  it.each(S3_FORMS)('maps %s to the CDN original', (url) => {
    expect(originalUrlFor(url, env)).toBe(CDN_ORIGINAL)
  })

  it('keeps the original of a .webp upload', () => {
    expect(
      originalUrlFor(`https://${CDN}/display/uploads/a.webp.webp`, env)
    ).toBe(`https://${CDN}/uploads/a.webp`)
  })

  it('leaves a display/ key that is not a display copy alone', () => {
    expect(originalUrlFor(`https://${CDN}/display/readme.txt`, env)).toBe(
      `https://${CDN}/display/readme.txt`
    )
  })

  it('leaves other URLs unchanged', () => {
    expect(originalUrlFor('https://example.com/a.jpg', env)).toBe(
      'https://example.com/a.jpg'
    )
    expect(originalUrlFor(undefined, env)).toBeUndefined()
  })
})

describe('photoSources', () => {
  it('lists the display copy then the original', () => {
    expect(photoSources(S3_FORMS[0], env)).toEqual([CDN_DISPLAY, CDN_ORIGINAL])
  })

  it('lists one source when there is no display copy', () => {
    expect(photoSources(`https://${CDN}/uploads/a.pdf`, env)).toEqual([
      `https://${CDN}/uploads/a.pdf`,
    ])
    expect(photoSources(S3_FORMS[0], { cdnDomain: '' })).toEqual([S3_FORMS[0]])
  })

  it('is empty for no URL', () => {
    expect(photoSources(undefined, env)).toEqual([])
    expect(photoSources('', env)).toEqual([])
  })
})

describe('environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('reads VITE_PHOTOS_CDN_DOMAIN and VITE_PHOTOS_S3_BUCKET', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', CDN)
    expect(toDisplayUrl(S3_FORMS[0])).toBe(CDN_DISPLAY)

    vi.stubEnv('VITE_PHOTOS_S3_BUCKET', 'fl-admin-apps-dev')
    expect(toDisplayUrl(S3_FORMS[0])).toBe(S3_FORMS[0])
  })

  it('does nothing when VITE_PHOTOS_CDN_DOMAIN is unset', () => {
    vi.stubEnv('VITE_PHOTOS_CDN_DOMAIN', '')
    expect(toDisplayUrl(S3_FORMS[0])).toBe(S3_FORMS[0])
    expect(originalUrlFor(S3_FORMS[0])).toBe(S3_FORMS[0])
  })
})
