import {
  createPhotoUrlPlugin,
  displayKeyFor,
  isDisplayableKey,
  publicUrlForKey,
  resolvePhotoConfig,
  rewritePhotoUrls,
  s3KeyFromUrl,
  toCdnUrl,
} from './photo-urls'

const CDN = 'd111abcdef8.cloudfront.net'
const config = { cdnDomain: CDN, bucket: 'fl-admin-apps' }
const KEY = 'uploads/jane-doe-123/2026-11-01_AbCdEfGh_photo.jpg'

describe('s3KeyFromUrl / toCdnUrl', () => {
  it.each([
    `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`,
    `https://fl-admin-apps.s3.amazonaws.com/${KEY}`,
    `https://fl-admin-apps.s3-eu-west-2.amazonaws.com/${KEY}`,
    `https://s3.eu-west-2.amazonaws.com/fl-admin-apps/${KEY}`,
  ])('rewrites %s to the CloudFront domain', (url) => {
    expect(s3KeyFromUrl(url)).toBe(KEY)
    expect(toCdnUrl(url, config)).toBe(`https://${CDN}/${KEY}`)
  })

  it('keeps the query string', () => {
    expect(
      toCdnUrl(
        'https://fl-admin-apps.s3.eu-west-2.amazonaws.com/cloudinary/a.png?v=2',
        config
      )
    ).toBe(`https://${CDN}/cloudinary/a.png?v=2`)
  })

  it.each([
    `https://fl-admin-apps-dev.s3.eu-west-2.amazonaws.com/${KEY}`,
    `https://other.s3.eu-west-2.amazonaws.com/${KEY}`,
    `https://res.cloudinary.com/firstlovecenter/image/upload/v1/x.jpg`,
    `http://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`,
    `https://evil.com/fl-admin-apps.s3.amazonaws.com/${KEY}`,
    'not a url',
  ])('leaves %s untouched', (url) => {
    expect(toCdnUrl(url, config)).toBe(url)
  })

  it('is a no-op when no CDN domain is configured', () => {
    const url = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`
    expect(toCdnUrl(url, { cdnDomain: undefined })).toBe(url)
  })

  it('honours a non-default bucket', () => {
    const url = `https://fl-admin-apps-dev.s3.eu-west-2.amazonaws.com/${KEY}`
    expect(toCdnUrl(url, { cdnDomain: CDN, bucket: 'fl-admin-apps-dev' })).toBe(
      `https://${CDN}/${KEY}`
    )
  })
})

describe('display copies', () => {
  it.each(['a.jpg', 'a.JPEG', 'b/c.png', 'x.webp'])('%s gets a copy', (key) => {
    expect(isDisplayableKey(key)).toBe(true)
    expect(displayKeyFor(key)).toBe(`display/${key}.webp`)
  })

  it.each([
    'a.pdf',
    'a.gif',
    'a',
    'display/uploads/a.jpg.webp',
    'display/a.jpg',
  ])('%s gets none', (key) => {
    expect(isDisplayableKey(key)).toBe(false)
    expect(displayKeyFor(key)).toBeNull()
  })
})

describe('publicUrlForKey', () => {
  it('returns the CloudFront URL when a domain is set', () => {
    expect(publicUrlForKey(KEY, config)).toBe(`https://${CDN}/${KEY}`)
  })

  it('falls back to the S3 URL as before', () => {
    expect(
      publicUrlForKey(KEY, { bucket: 'fl-admin-apps', region: 'eu-west-2' })
    ).toBe(`https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`)
  })
})

describe('resolvePhotoConfig', () => {
  it('prefers the secret over the environment and strips a scheme', () => {
    expect(
      resolvePhotoConfig(
        { VITE_PHOTOS_CDN_DOMAIN: `https://${CDN}/` },
        { VITE_PHOTOS_CDN_DOMAIN: 'env.cloudfront.net' }
      )
    ).toEqual({ cdnDomain: CDN, bucket: 'fl-admin-apps' })
  })

  it('falls back to the environment', () => {
    expect(
      resolvePhotoConfig(
        {},
        { VITE_PHOTOS_CDN_DOMAIN: CDN, VITE_PHOTOS_S3_BUCKET: 'b' }
      )
    ).toEqual({ cdnDomain: CDN, bucket: 'b' })
  })

  it('is unset when neither has a domain', () => {
    expect(resolvePhotoConfig({}, {}).cdnDomain).toBeUndefined()
  })
})

describe('rewritePhotoUrls', () => {
  it('rewrites nested objects and arrays in place', () => {
    const s3 = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`
    const data = {
      members: [{ pictureUrl: s3, name: 'Jane', age: 3, nested: null }],
      bussing: { bussingPictures: [s3, 'https://example.com/x.jpg'] },
    }
    rewritePhotoUrls(data, config)
    expect(data.members[0].pictureUrl).toBe(`https://${CDN}/${KEY}`)
    expect(data.members[0].name).toBe('Jane')
    expect(data.bussing.bussingPictures).toEqual([
      `https://${CDN}/${KEY}`,
      'https://example.com/x.jpg',
    ])
  })

  it('never rewrites a presigned upload URL (the PUT must reach S3)', async () => {
    // A real SDK-shaped presigned PUT, as generatePresignedUrl returns it.
    const { S3Client, PutObjectCommand } = jest.requireActual(
      '@aws-sdk/client-s3'
    )
    const { getSignedUrl } = jest.requireActual('@aws-sdk/s3-request-presigner')
    const client = new S3Client({
      region: 'eu-west-2',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' },
    })
    const presignedUrl = await getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: 'fl-admin-apps', Key: KEY }),
      { expiresIn: 900 }
    )
    expect(presignedUrl).toMatch(
      /^https:\/\/fl-admin-apps\.s3\.eu-west-2\.amazonaws\.com\//
    )
    const publicUrl = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`
    const data = { generatePresignedUrl: { presignedUrl, publicUrl } }
    rewritePhotoUrls(data, config)
    expect(data.generatePresignedUrl.presignedUrl).toBe(presignedUrl)
    expect(data.generatePresignedUrl.publicUrl).toBe(`https://${CDN}/${KEY}`)
    // SigV2-style signed GETs are left alone too.
    const v2 = `https://fl-admin-apps.s3.amazonaws.com/${KEY}?AWSAccessKeyId=A&Signature=s&Expires=1`
    expect(toCdnUrl(v2, config)).toBe(v2)
  })

  it('does nothing without a CDN domain', () => {
    const s3 = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`
    const data = { pictureUrl: s3 }
    rewritePhotoUrls(data, { cdnDomain: undefined })
    expect(data.pictureUrl).toBe(s3)
  })
})

describe('createPhotoUrlPlugin', () => {
  const s3 = `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${KEY}`

  it('rewrites single-result response data', async () => {
    const hooks: any = await (
      createPhotoUrlPlugin(config) as any
    ).requestDidStart()
    const response = {
      body: {
        kind: 'single',
        singleResult: { data: { member: { pictureUrl: s3 } } },
      },
    }
    await hooks.willSendResponse({ response })
    expect(response.body.singleResult.data.member.pictureUrl).toBe(
      `https://${CDN}/${KEY}`
    )
  })

  it('ignores incremental responses and empty data', async () => {
    const hooks: any = await (
      createPhotoUrlPlugin(config) as any
    ).requestDidStart()
    await expect(
      hooks.willSendResponse({ response: { body: { kind: 'incremental' } } })
    ).resolves.toBeUndefined()
    await expect(
      hooks.willSendResponse({
        response: { body: { kind: 'single', singleResult: { data: null } } },
      })
    ).resolves.toBeUndefined()
  })

  it('registers no hooks when the CDN domain is unset', async () => {
    const hooks = await (
      createPhotoUrlPlugin({ cdnDomain: undefined }) as any
    ).requestDidStart()
    expect(hooks).toEqual({})
  })
})
