import { createServer, Server } from 'net'
import neo4j, { Driver } from 'neo4j-driver'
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

const member = { id: 'm-1', firstName: 'Jane', lastName: 'Doe' }

// A session whose managed read runs the work function against a stub tx, the
// way the driver does. `run` on the session itself is the auto-commit path the
// resolver must not use (SYN-297).
const makeSession = (txRun?: jest.Mock) => {
  const tx = {
    run:
      txRun ??
      jest.fn().mockResolvedValue({
        records: [{ get: () => ({ properties: member }) }],
      }),
  }
  return {
    tx,
    run: jest.fn(),
    executeRead: jest.fn((work: (t: typeof tx) => unknown) => work(tx)),
    close: jest.fn().mockResolvedValue(undefined),
  }
}

const makeContext = (session = makeSession()) =>
  ({
    jwt: { userId: 'm-1' },
    executionContext: { session: () => session },
  } as any)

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

describe('generatePresignedUrl Neo4j session (SYN-297)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockedLoadSecrets.mockResolvedValue(baseSecrets)
  })

  it('reads the caller in a managed read transaction, not an auto-commit run', async () => {
    const session = makeSession()

    await uploadMutations.generatePresignedUrl(null, args, makeContext(session))

    // Only executeRead gets the driver's transient-error retries.
    expect(session.executeRead).toHaveBeenCalledTimes(1)
    expect(session.run).not.toHaveBeenCalled()
    expect(session.tx.run).toHaveBeenCalledWith(
      'MATCH (member:Active:Member {id: $id}) RETURN member',
      { id: 'm-1' }
    )
  })

  it('closes the session after a successful upload URL', async () => {
    const session = makeSession()

    await uploadMutations.generatePresignedUrl(null, args, makeContext(session))

    expect(session.close).toHaveBeenCalledTimes(1)
  })

  it('closes the session when Neo4j is unreachable and surfaces the error', async () => {
    const unavailable = Object.assign(
      new Error('Could not perform discovery. No routing servers available.'),
      { code: 'ServiceUnavailable', retriable: true }
    )
    const session = makeSession(jest.fn().mockRejectedValue(unavailable))

    await expect(
      uploadMutations.generatePresignedUrl(null, args, makeContext(session))
    ).rejects.toThrow('No routing servers available')
    expect(session.close).toHaveBeenCalledTimes(1)
  })

  it('closes the session when the caller is not an active member', async () => {
    const session = makeSession(jest.fn().mockResolvedValue({ records: [] }))

    await expect(
      uploadMutations.generatePresignedUrl(null, args, makeContext(session))
    ).rejects.toThrow('User not found')
    expect(session.close).toHaveBeenCalledTimes(1)
  })
})

// The real driver against a socket that drops every bolt connection — what
// the Lambda saw while prod Neo4j restarted. No database needed.
describe('generatePresignedUrl during a Neo4j outage (SYN-297, real driver)', () => {
  let server: Server
  let driver: Driver
  let connects = 0

  beforeAll(async () => {
    server = createServer((socket) => {
      connects += 1
      socket.destroy()
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
  })

  afterAll(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  })

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockedLoadSecrets.mockResolvedValue(baseSecrets)
    connects = 0
    const { port } = server.address() as { port: number }
    driver = neo4j.driver(
      `neo4j://127.0.0.1:${port}`,
      neo4j.auth.basic('neo4j', 'unused'),
      { maxTransactionRetryTime: 1500 }
    )
  })

  afterEach(async () => {
    await driver.close()
  })

  it('retries the refused connection instead of failing on the first one', async () => {
    const context = {
      jwt: { userId: 'm-1' },
      executionContext: driver,
    } as any

    await expect(
      uploadMutations.generatePresignedUrl(null, args, context)
    ).rejects.toThrow('No routing servers available')

    // An auto-commit session.run() connects exactly once and fails; the
    // managed read keeps retrying for maxTransactionRetryTime.
    expect(connects).toBeGreaterThan(1)
  }, 15000)
})
