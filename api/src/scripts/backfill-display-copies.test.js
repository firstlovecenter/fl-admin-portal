const mockS3Send = jest.fn()
const mockLambdaSend = jest.fn()
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({ send: mockS3Send })),
  ListObjectsV2Command: jest.fn((input) => ({ input })),
}))
jest.mock('@aws-sdk/client-lambda', () => ({
  LambdaClient: jest.fn(() => ({ send: mockLambdaSend })),
  InvokeCommand: jest.fn((input) => ({ input })),
}))

const {
  parseArgs,
  planBackfill,
  toBatches,
  s3EventFor,
  estimateCost,
  runBatches,
  makeInvoker,
  main,
} = require('./backfill-display-copies')

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('parseArgs', () => {
  it('is a dry run by default with the documented defaults', () => {
    expect(parseArgs([])).toEqual(
      expect.objectContaining({
        execute: false,
        bucket: 'fl-admin-apps',
        prefixes: ['uploads/', 'cloudinary/'],
        functionName: 'fl-synago-image-resize',
        region: 'eu-west-2',
        batch: 5,
        concurrency: 4,
      })
    )
  })

  it('takes flags, and --prefix replaces the defaults', () => {
    const o = parseArgs([
      '--execute',
      '--prefix',
      'uploads/',
      '--concurrency',
      '8',
      '--limit',
      '100',
      '--pause-ms',
      '50',
    ])
    expect(o).toEqual(
      expect.objectContaining({
        execute: true,
        prefixes: ['uploads/'],
        concurrency: 8,
        limit: 100,
        pauseMs: 50,
      })
    )
  })

  it('lets a later --dry-run win', () => {
    expect(parseArgs(['--execute', '--dry-run']).execute).toBe(false)
  })

  it('rejects unknown flags, bad numbers and display/ prefixes', () => {
    expect(() => parseArgs(['--force'])).toThrow('Unknown option')
    expect(() => parseArgs(['--limit', 'x'])).toThrow('whole number')
    expect(() => parseArgs(['--prefix', 'display/uploads/'])).toThrow(
      'display/'
    )
  })
})

describe('planBackfill', () => {
  const originals = [
    { key: 'uploads/a/1.jpg', size: 100 },
    { key: 'uploads/a/2.PNG', size: 200 },
    { key: 'uploads/a/3.pdf', size: 300 },
    { key: 'cloudinary/service-pictures/4.webp', size: 400 },
    { key: 'cloudinary/x/', size: 0 },
  ]

  it('counts and skips keys that already have a copy', () => {
    const plan = planBackfill(
      originals,
      new Set(['display/uploads/a/1.jpg.webp'])
    )
    expect(plan).toEqual({
      totalOriginals: 5,
      displayable: 3,
      alreadyDone: 1,
      pendingTotal: 2,
      pending: ['uploads/a/2.PNG', 'cloudinary/service-pictures/4.webp'],
      pendingBytes: 600,
    })
  })

  it('is empty once every copy exists (idempotent)', () => {
    const plan = planBackfill(originals, [
      'display/uploads/a/1.jpg.webp',
      'display/uploads/a/2.PNG.webp',
      'display/cloudinary/service-pictures/4.webp.webp',
    ])
    expect(plan.pending).toEqual([])
    expect(plan.pendingTotal).toBe(0)
  })

  it('applies --limit to this run only', () => {
    const plan = planBackfill(originals, new Set(), 1)
    expect(plan.pending).toEqual(['uploads/a/1.jpg'])
    expect(plan.pendingTotal).toBe(3)
  })
})

describe('batching and events', () => {
  it('splits keys into batches', () => {
    expect(toBatches(['a', 'b', 'c', 'd', 'e', 'f'], 5)).toEqual([
      ['a', 'b', 'c', 'd', 'e'],
      ['f'],
    ])
  })

  it('builds S3-shaped events the Lambda decodes back to the key', () => {
    const event = s3EventFor('fl-admin-apps', ['uploads/a/my photo(1).jpg'])
    const { key } = event.Records[0].s3.object
    expect(event.Records[0].s3.bucket.name).toBe('fl-admin-apps')
    expect(decodeURIComponent(key.replace(/\+/g, ' '))).toBe(
      'uploads/a/my photo(1).jpg'
    )
  })
})

describe('estimateCost', () => {
  it('prices compute, requests and new storage', () => {
    const est = estimateCost({
      images: 1_000_000,
      batch: 5,
      listedObjects: 1_000_000,
      concurrency: 4,
    })
    expect(est.invokes).toBe(200_000)
    expect(est.lambdaCompute).toBeCloseTo(50, 0) // 1e6 x 1.5 s x 2 GB x 1.67e-5
    expect(est.lambdaRequests).toBeCloseTo(0.04, 2)
    expect(est.s3Requests).toBeCloseTo(5.72, 2)
    expect(est.listRequests).toBeCloseTo(0.0053, 4)
    expect(est.newStorageGb).toBeCloseTo(190.7, 0)
    expect(est.storagePerMonth).toBeCloseTo(4.58, 1)
    expect(est.hours).toBeCloseTo(104.2, 0)
  })
})

describe('runBatches', () => {
  it('keeps going after a failed batch and reports it', async () => {
    const invoke = jest
      .fn()
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce()
    const result = await runBatches({
      batches: [['a'], ['b', 'c'], ['d']],
      invoke,
      concurrency: 1,
    })
    expect(invoke).toHaveBeenCalledTimes(3)
    expect(result).toEqual({
      processed: 4,
      failures: [{ keys: ['b', 'c'], error: 'boom' }],
    })
  })

  it('never runs more than the concurrency at once', async () => {
    let running = 0
    let peak = 0
    const invoke = async () => {
      running += 1
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 5))
      running -= 1
    }
    await runBatches({
      batches: toBatches([...Array(20).keys()], 1),
      invoke,
      concurrency: 3,
    })
    expect(peak).toBe(3)
  })
})

describe('makeInvoker', () => {
  it('invokes synchronously and surfaces a function error', async () => {
    mockLambdaSend.mockResolvedValueOnce({}).mockResolvedValueOnce({
      FunctionError: 'Unhandled',
      Payload: Buffer.from(JSON.stringify({ errorMessage: '1 of 1 failed' })),
    })
    const { InvokeCommand } = require('@aws-sdk/client-lambda')
    const invoke = makeInvoker(
      { send: mockLambdaSend },
      InvokeCommand,
      'fl-synago-image-resize',
      'fl-admin-apps'
    )
    await invoke(['uploads/a.jpg'])
    expect(mockLambdaSend.mock.calls[0][0].input).toEqual(
      expect.objectContaining({
        FunctionName: 'fl-synago-image-resize',
        InvocationType: 'RequestResponse',
      })
    )
    await expect(invoke(['uploads/b.jpg'])).rejects.toThrow('1 of 1 failed')
  })
})

describe('main', () => {
  it('dry run lists the bucket and never invokes the Lambda', async () => {
    mockS3Send.mockImplementation(async ({ input }) => {
      if (input.Prefix === 'uploads/') {
        return {
          Contents: [{ Key: 'uploads/a/1.jpg', Size: 10 }],
          IsTruncated: false,
        }
      }
      if (input.Prefix === 'display/') {
        return { Contents: [], IsTruncated: false }
      }
      return { Contents: [], IsTruncated: false }
    })
    await main([])
    expect(mockLambdaSend).not.toHaveBeenCalled()
    const out = console.log.mock.calls.map((c) => c[0]).join('\n')
    expect(out).toMatch(/Pending:\s+1/)
    expect(out).toMatch(/Dry run: nothing invoked/)
  })

  it('follows list pagination', async () => {
    mockS3Send
      .mockResolvedValueOnce({
        Contents: [{ Key: 'uploads/a/1.jpg', Size: 1 }],
        IsTruncated: true,
        NextContinuationToken: 't1',
      })
      .mockResolvedValueOnce({
        Contents: [{ Key: 'uploads/a/2.jpg', Size: 1 }],
        IsTruncated: false,
      })
      .mockResolvedValue({ Contents: [], IsTruncated: false })
    await main(['--prefix', 'uploads/'])
    expect(mockS3Send.mock.calls[1][0].input.ContinuationToken).toBe('t1')
    const out = console.log.mock.calls.map((c) => c[0]).join('\n')
    expect(out).toMatch(/Pending:\s+2/)
  })
})
