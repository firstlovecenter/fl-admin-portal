// SYN-308: cold-start verifyConnectivity() for the GraphQL Lambda, retried on
// transient refusals (a Neo4j restart: "Could not perform discovery. No routing
// servers available"). Mirrors background/service-graph-aggregator/
// connect-with-retry.js (SYN-225/265) — copied, not required, because each
// Lambda directory is packaged on its own and that file is not shipped here.
// The GraphQL budget is far smaller than the aggregator's ~3 min: API Gateway
// cuts the request off at 29s, so callers pass a tight `deadline`.

const TRANSIENT_CODES = ['ServiceUnavailable', 'SessionExpired']

const isTransientNeo4jError = (error) =>
  Boolean(error) &&
  (error.retriable === true || TRANSIENT_CODES.includes(error.code))

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/**
 * Verify Neo4j connectivity, retrying transient failures with capped backoff,
 * stopping early if the next wait plus attempt would pass `deadline`.
 * Auth/config errors are not retried.
 * @param {Object} driver - Neo4j driver instance
 * @param {Object} [options]
 * @param {number} [options.attempts=5] - total attempts, including the first
 * @param {number} [options.baseDelayMs=1000] - delay before the 2nd attempt
 * @param {number} [options.maxDelayMs=8000] - cap on any single wait
 * @param {number} [options.deadline=Infinity] - epoch ms the next attempt must finish by
 * @param {number} [options.attemptTimeoutMs=0] - expected duration of one attempt
 * @param {Function} [options.now] - injectable clock, for tests
 * @param {Function} [options.wait] - injectable sleep, for tests
 * @returns {Promise<void>}
 */
const connectWithRetry = async (
  driver,
  {
    attempts = 5,
    baseDelayMs = 1000,
    maxDelayMs = 8000,
    deadline = Infinity,
    attemptTimeoutMs = 0,
    now = Date.now,
    wait = sleep,
  } = {}
) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await driver.verifyConnectivity()
      return
    } catch (error) {
      if (attempt >= attempts || !isTransientNeo4jError(error)) throw error

      const delayMs = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs)
      if (now() + delayMs + attemptTimeoutMs > deadline) {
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
