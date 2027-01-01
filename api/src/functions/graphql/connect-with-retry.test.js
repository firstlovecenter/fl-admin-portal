const { createServer } = require('net')
const neo4j = require('neo4j-driver')
const {
  connectWithRetry,
  isTransientNeo4jError,
} = require('./connect-with-retry')

// The shape the Lambda logged in SYN-307 (ECONNREFUSED during a Neo4j restart).
const serviceUnavailable = () =>
  Object.assign(
    new Error('Could not perform discovery. No routing servers available.'),
    { code: 'ServiceUnavailable', retriable: true }
  )

const authError = () =>
  Object.assign(new Error('The client is unauthorized'), {
    code: 'Neo.ClientError.Security.Unauthorized',
    retriable: false,
  })

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('isTransientNeo4jError', () => {
  it.each([
    [serviceUnavailable(), true],
    [{ code: 'SessionExpired' }, true],
    [{ code: 'Other', retriable: true }, true],
    [authError(), false],
    [new Error('boom'), false],
    [undefined, false],
  ])('classifies %p as %p', (error, expected) => {
    expect(isTransientNeo4jError(error)).toBe(expected)
  })
})

describe('connectWithRetry (SYN-307)', () => {
  const wait = jest.fn().mockResolvedValue(undefined)

  it('connects on the first attempt without waiting', async () => {
    const driver = { verifyConnectivity: jest.fn().mockResolvedValue({}) }

    await connectWithRetry(driver, { wait })

    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })

  it('rides out a refused connection and succeeds once Neo4j is back', async () => {
    const driver = {
      verifyConnectivity: jest
        .fn()
        .mockRejectedValueOnce(serviceUnavailable())
        .mockRejectedValueOnce(serviceUnavailable())
        .mockResolvedValue({}),
    }

    await connectWithRetry(driver, { wait })

    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(3)
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000])
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('attempt 1/6 failed (ServiceUnavailable)')
    )
  })

  it('caps the backoff and gives up after the attempt budget', async () => {
    const driver = {
      verifyConnectivity: jest.fn().mockRejectedValue(serviceUnavailable()),
    }

    await expect(connectWithRetry(driver, { wait })).rejects.toThrow(
      'No routing servers available'
    )
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(6)
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([
      1000, 2000, 4000, 8000, 8000,
    ])
  })

  it('fails fast on a non-transient error such as bad credentials', async () => {
    const driver = {
      verifyConnectivity: jest.fn().mockRejectedValue(authError()),
    }

    await expect(connectWithRetry(driver, { wait })).rejects.toThrow(
      'unauthorized'
    )
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })

  it('stops instead of waiting past the deadline', async () => {
    const driver = {
      verifyConnectivity: jest.fn().mockRejectedValue(serviceUnavailable()),
    }
    let clock = 0
    const advancingWait = jest.fn(async (ms) => {
      clock += ms
    })

    // 1s + 2s fit inside 5s; the next 4s wait would end at 7s.
    await expect(
      connectWithRetry(driver, {
        deadline: 5000,
        now: () => clock,
        wait: advancingWait,
      })
    ).rejects.toThrow('No routing servers available')
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(3)
    expect(advancingWait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000])
    expect(console.warn).toHaveBeenLastCalledWith(
      expect.stringContaining('giving up')
    )
  })

  it('does not retry past the deadline after an attempt that hung', async () => {
    // An unreachable host (dropped packets, not a refusal) hangs for the
    // driver's connectionTimeout. A second 15s hang would overrun the deadline.
    let clock = 0
    const driver = {
      verifyConnectivity: jest.fn(async () => {
        clock += 15000
        throw serviceUnavailable()
      }),
    }

    await expect(
      connectWithRetry(driver, { deadline: 20000, now: () => clock, wait })
    ).rejects.toThrow('No routing servers available')
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })
})

describe('connectWithRetry (SYN-308)', () => {
  const wait = jest.fn().mockResolvedValue(undefined)

  it('caps each wait at a caller-supplied maxDelayMs', async () => {
    const driver = {
      verifyConnectivity: jest
        .fn()
        .mockRejectedValueOnce(serviceUnavailable())
        .mockRejectedValueOnce(serviceUnavailable())
        .mockRejectedValueOnce(serviceUnavailable())
        .mockRejectedValueOnce(serviceUnavailable())
        .mockResolvedValue({}),
    }

    await connectWithRetry(driver, { wait, maxDelayMs: 3000 })

    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 3000, 3000])
  })

  it('never logs the routing-table message body', async () => {
    // The ticket's error text carries the driver's routing-table dump; the
    // retry WARN names only the error code.
    const routingError = Object.assign(
      new Error(
        'Could not perform discovery. No routing servers available. Known routing table: RoutingTable[...]'
      ),
      { code: 'ServiceUnavailable', retriable: true }
    )
    const driver = {
      verifyConnectivity: jest
        .fn()
        .mockRejectedValueOnce(routingError)
        .mockResolvedValue({}),
    }

    await connectWithRetry(driver, { wait })

    const logged = console.warn.mock.calls.flat().join(' ')
    expect(logged).toContain('ServiceUnavailable')
    expect(logged).not.toContain('RoutingTable')
  })
})

// The real driver against a socket that drops every bolt connection — what
// the Lambda saw while Neo4j restarted. No database needed.
describe('connectWithRetry with the real neo4j driver (SYN-307)', () => {
  let server
  let connects = 0

  beforeAll(async () => {
    server = createServer((socket) => {
      connects += 1
      socket.destroy()
    })
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
  })

  afterAll(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
    })
  })

  it('treats the outage as transient and reconnects instead of failing once', async () => {
    connects = 0
    const { port } = server.address()
    const driver = neo4j.driver(
      `neo4j://127.0.0.1:${port}`,
      neo4j.auth.basic('neo4j', 'unused')
    )

    try {
      await expect(
        connectWithRetry(driver, { attempts: 3, baseDelayMs: 10 })
      ).rejects.toMatchObject({ code: 'ServiceUnavailable' })
    } finally {
      await driver.close()
    }

    // A single verifyConnectivity() — the pre-SYN-307 cold start — reaches the
    // socket once per attempt; the retry reaches it on every attempt.
    expect(connects).toBeGreaterThanOrEqual(3)
  }, 15000)
})
