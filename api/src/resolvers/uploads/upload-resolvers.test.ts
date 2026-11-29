import { loadSecrets } from '../secrets'
import uploadMutations from './upload-resolvers'

jest.mock('../secrets', () => ({ loadSecrets: jest.fn() }))
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn().mockResolvedValue('https://signed.example/put'),
}))
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(),
  PutObjectCommand: jest.fn().mockImplementation((input) => ({ input })),
}))

const mockedLoadSecrets = loadSecrets as jest.MockedFunction<typeof loadSecrets>

const makeContext = () => {
  const member = { id: 'm-1', firstName: 'Jane', lastName: 'Doe' }
  return {
    jwt: { userId: 'm-1' },
    executionContext: {
      session: () => ({
        run: jest.fn().mockResolvedValue({
          records: [{ get: () => ({ properties: member }) }],
        }),
      }),
    },
  } as any
}

const args = {
  fileName: 'My Photo.jpg',
  fileType: 'image/jpeg',
  fileSize: 1000,
}

const baseSecrets = {
  AWS_REGION: 'eu-west-2',
  AWS_ACCESS_KEY_ID: 'x',
  AWS_SECRET_ACCESS_KEY: 'y',
  AWS_S3_BUCKET_NAME: 'fl-admin-apps',
}

describe('generatePresignedUrl publicUrl', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('returns a CloudFront URL when VITE_PHOTOS_CDN_DOMAIN is set', async () => {
    mockedLoadSecrets.mockResolvedValue({
      ...baseSecrets,
      VITE_PHOTOS_CDN_DOMAIN: 'd111abcdef8.cloudfront.net',
    })

    const result = await uploadMutations.generatePresignedUrl(
      null,
      args,
      makeContext()
    )

    expect(result.key).toMatch(
      /^uploads\/jane-doe-m-1\/\d{4}-\d{2}-\d{2}_\w{8}_my-photo\.jpg$/
    )
    expect(result.publicUrl).toBe(
      `https://d111abcdef8.cloudfront.net/${result.key}`
    )
    // The upload itself still goes to S3 through the presigned PUT.
    expect(result.presignedUrl).toBe('https://signed.example/put')
  })

  it('keeps the direct S3 URL when no CDN domain is configured', async () => {
    const saved = process.env.VITE_PHOTOS_CDN_DOMAIN
    delete process.env.VITE_PHOTOS_CDN_DOMAIN
    mockedLoadSecrets.mockResolvedValue(baseSecrets)

    const result = await uploadMutations.generatePresignedUrl(
      null,
      args,
      makeContext()
    )

    expect(result.publicUrl).toBe(
      `https://fl-admin-apps.s3.eu-west-2.amazonaws.com/${result.key}`
    )
    if (saved !== undefined) process.env.VITE_PHOTOS_CDN_DOMAIN = saved
  })

  it('keeps the S3 URL for a bucket the CDN does not front', async () => {
    mockedLoadSecrets.mockResolvedValue({
      ...baseSecrets,
      AWS_S3_BUCKET_NAME: 'fl-admin-apps-dev',
      VITE_PHOTOS_CDN_DOMAIN: 'd111abcdef8.cloudfront.net',
    })

    const result = await uploadMutations.generatePresignedUrl(
      null,
      args,
      makeContext()
    )

    expect(result.publicUrl).toBe(
      `https://fl-admin-apps-dev.s3.eu-west-2.amazonaws.com/${result.key}`
    )
  })

  it('still rejects disallowed file types', async () => {
    mockedLoadSecrets.mockResolvedValue(baseSecrets)
    await expect(
      uploadMutations.generatePresignedUrl(
        null,
        { ...args, fileType: 'application/pdf' },
        makeContext()
      )
    ).rejects.toThrow('File type not allowed')
  })
})
