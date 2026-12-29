// SYN-307: the GraphQL Lambda tried verifyConnectivity() once on cold start,
// so a Neo4j restart (ECONNREFUSED → "No routing servers available") failed
// the whole initialisation and the request with it. Same fix the aggregator
// got in SYN-225/SYN-265: retry only transient connection errors with capped
// backoff; auth/config errors still fail fast.
//
// Adapted from background/service-graph-aggregator/connect-with-retry.js. Each
// Lambda is packaged from its own directory (deploy-lambda.yml copies
// functions/graphql/* only), so the helper cannot be shared by require().
//
// Callers pass a `deadline`: a request-path retry must give up before API
// Gateway times the request out. Unlike the aggregator's fixed
// `attemptTimeoutMs`, the next attempt is assumed to take as long as the last
// one: a refused connection fails in milliseconds and keeps retrying, while an
// unreachable host that hung for the driver's connectionTimeout is not retried
// past the deadline. A fixed 30s bound would rule out every retry here.

const TRANSIENT_CODES = ['ServiceUnavailable', 'SessionExpired']

const isTransientNeo4jError = (error) =>
  Boolean(error) &&
  (error.retriable === true || TRANSIENT_CODES.includes(error.code))

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * Verify Neo4j connectivity, retrying transient failures with capped backoff.
 * @param {Object} driver - Neo4j driver instance
 * @param {Object} [options]
 * @param {number} [options.attempts=6] - total attempts, including the first
 * @param {number} [options.baseDelayMs=1000] - delay before the 2nd attempt
 * @param {number} [options.maxDelayMs=8000] - cap on any single wait
 * @param {number} [options.deadline=Infinity] - epoch ms the next attempt must finish by
 * @param {Function} [options.now] - injectable clock, for tests
 * @param {Function} [options.wait] - injectable sleep, for tests
 * @returns {Promise<void>}
 */
const connectWithRetry = async (
  driver,
  {
    attempts = 6,
    baseDelayMs = 1000,
    maxDelayMs = 8000,
    deadline = Infinity,
    now = Date.now,
    wait = sleep,
  } = {}
) => {
  for (let attempt = 1; ; attempt += 1) {
    const startedAt = now()
    try {
      // eslint-disable-next-line no-await-in-loop
      await driver.verifyConnectivity()
      return
    } catch (error) {
      if (attempt >= attempts || !isTransientNeo4jError(error)) throw error

      const delayMs = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs)
      const lastAttemptMs = now() - startedAt
      if (now() + delayMs + lastAttemptMs > deadline) {
        console.warn(
          `[Neo4j] Connection attempt ${attempt}/${attempts} failed (${error.code}); no time left before the deadline, giving up`
        )
        throw error
      }

      console.warn(
        `[Neo4j] Connection attempt ${attempt}/${attempts} failed (${error.code}); retrying in ${delayMs}ms`
      )
      // eslint-disable-next-line no-await-in-loop
      await wait(delayMs)
    }
  }
}

module.exports = { connectWithRetry, isTransientNeo4jError }
