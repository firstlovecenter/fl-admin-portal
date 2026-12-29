/**
 * SYN-308 — cold-start Neo4j connect retry for the GraphQL Lambda.
 * Clock and sleep are injected, so nothing here waits or touches a network.
 */
const {
  connectWithRetry,
  isTransientNeo4jError,
} = require('./connect-with-retry')

// Shape of the error in the ticket (neo4j-driver routing discovery failure).
const routingError = () =>
  Object.assign(
    new Error(
      'Could not perform discovery. No routing servers available. Known routing table: RoutingTable[...]'
    ),
    { name: 'Neo4jError', code: 'ServiceUnavailable', retriable: true }
  )

const authError = () =>
  Object.assign(new Error('The client is unauthorized'), {
    code: 'Neo.ClientError.Security.Unauthorized',
    retriable: false,
  })

const driverFailing = (failures, error = routingError) => {
  let calls = 0
  return {
    verifyConnectivity: jest.fn(async () => {
      calls += 1
      if (calls <= failures) throw error()
    }),
  }
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('isTransientNeo4jError', () => {
  it('treats the routing-discovery ServiceUnavailable as transient', () => {
    expect(isTransientNeo4jError(routingError())).toBe(true)
  })

  it('treats SessionExpired as transient even without the retriable flag', () => {
    expect(isTransientNeo4jError({ code: 'SessionExpired' })).toBe(true)
  })

  it('does not retry auth errors or empty values', () => {
    expect(isTransientNeo4jError(authError())).toBe(false)
    expect(isTransientNeo4jError(undefined)).toBe(false)
  })
})

describe('connectWithRetry', () => {
  it('connects on the first attempt without waiting', async () => {
    const driver = driverFailing(0)
    const wait = jest.fn()
    await connectWithRetry(driver, { wait })
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })

  it('rides out a Neo4j restart with 1s, 2s, 4s backoff', async () => {
    const driver = driverFailing(3)
    const wait = jest.fn().mockResolvedValue(undefined)
    await connectWithRetry(driver, { wait })
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(4)
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000])
  })

  it('caps each wait at maxDelayMs', async () => {
    const driver = driverFailing(4)
    const wait = jest.fn().mockResolvedValue(undefined)
    await connectWithRetry(driver, { wait, maxDelayMs: 3000 })
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 3000, 3000])
  })

  it('rethrows after the last attempt', async () => {
    const driver = driverFailing(Infinity)
    const wait = jest.fn().mockResolvedValue(undefined)
    await expect(connectWithRetry(driver, { wait })).rejects.toMatchObject({
      code: 'ServiceUnavailable',
    })
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(5)
  })

  it('fails fast on a non-transient error', async () => {
    const driver = driverFailing(Infinity, authError)
    const wait = jest.fn()
    await expect(connectWithRetry(driver, { wait })).rejects.toMatchObject({
      code: 'Neo.ClientError.Security.Unauthorized',
    })
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(1)
    expect(wait).not.toHaveBeenCalled()
  })

  it('gives up instead of waiting past the deadline', async () => {
    let clock = 0
    const now = () => clock
    const wait = jest.fn(async (ms) => {
      clock += ms
    })
    const driver = driverFailing(Infinity)
    // 1s + 2s fit inside 5s; the 4s wait would end at 7s, past the deadline.
    await expect(
      connectWithRetry(driver, { now, wait, deadline: 5000 })
    ).rejects.toMatchObject({ code: 'ServiceUnavailable' })
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000])
    expect(driver.verifyConnectivity).toHaveBeenCalledTimes(3)
  })

  it('never logs the routing-table message body', async () => {
    const driver = driverFailing(1)
    await connectWithRetry(driver, { wait: jest.fn().mockResolvedValue() })
    const logged = console.warn.mock.calls.flat().join(' ')
    expect(logged).toContain('ServiceUnavailable')
    expect(logged).not.toContain('RoutingTable')
  })
})
