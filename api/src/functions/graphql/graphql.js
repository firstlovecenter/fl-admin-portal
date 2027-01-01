const { Neo4jGraphQL } = require('@neo4j/graphql')
const { ApolloServer } = require('@apollo/server')
// Removed startServerAndCreateLambdaHandler import
const neo4j = require('neo4j-driver')
const { typeDefs } = require('./schema/graphql-schema')
const { loadSecrets } = require('./resolvers/secrets')
const resolvers = require('./resolvers/resolvers').default
const { verifyJwt } = require('./resolvers/utils/verify-jwt')
const { computeUserAuthority } = require('./resolvers/utils/allowed-church-ids')
const {
  requireAuthForMutationsPlugin,
} = require('./resolvers/utils/require-auth-for-mutations')
const { depthLimit } = require('./resolvers/utils/depth-limit')
const {
  errorReferencePlugin,
  formatError,
} = require('./resolvers/utils/error-reference')
const {
  createPhotoUrlPlugin,
  resolvePhotoConfig,
} = require('./resolvers/utils/photo-urls')
const {
  isDownloadEvent,
  handleDownloadLambdaEvent,
} = require('./resolvers/downloads/downloads-lambda')
const {
  connectWithRetry,
  isTransientNeo4jError,
} = require('./connect-with-retry')

// SYN-307 — how long a cold start may wait out a Neo4j restart before failing
// the request. API Gateway cuts a request off at ~29s, so stay well inside it.
const CONNECT_RETRY_BUDGET_MS = 20000
// After a failed init, later requests on this instance try once and fail fast
// for this long instead of each spending the full budget: during a minutes-long
// outage the web client's RetryLink would otherwise multiply the full retry
// budget (1+2+4+8s of backoff) on every request.
const INIT_FAILURE_COOLDOWN_MS = 30000
// SYN-308 — cap on opening the TCP connection (driver default 30s). A host that
// drops packets instead of refusing them hangs each attempt this long, so one
// started inside the retry budget ends at most 5s past it (~25s), not 30s past.
const CONNECTION_TIMEOUT_MS = 5000

// Server state
let isInitialized = false
let driver
let server
let schema
let SECRETS
let lastInitFailureAt = -Infinity

// The Neo4j connect retry must finish before both the API Gateway cut-off and
// the Lambda's own timeout (5s margin for the rest of the request).
const connectDeadline = (context) => {
  const start = Date.now()
  if (start - lastInitFailureAt < INIT_FAILURE_COOLDOWN_MS) return start
  const remainingMs =
    typeof context?.getRemainingTimeInMillis === 'function'
      ? context.getRemainingTimeInMillis() - 5000
      : CONNECT_RETRY_BUDGET_MS
  return start + Math.min(CONNECT_RETRY_BUDGET_MS, remainingMs)
}

const initializeServer = async (context) => {
  if (isInitialized) return

  console.log('[Initialization] Starting server initialization')
  const deadline = connectDeadline(context)

  try {
    // Load secrets
    SECRETS = await loadSecrets()

    const uri = SECRETS.NEO4J_URI || 'bolt://localhost:7687/'
    const hasEncryptionInUri =
      uri.includes('neo4j+s://') || uri.includes('neo4j+ssc://')
    const driverConfig = {
      connectionTimeout: CONNECTION_TIMEOUT_MS,
    }

    // Only add encryption config if not using secure URI scheme.
    // SYN-180: validate against the system CA store, not TRUST_ALL_CERTIFICATES
    // (blind trust defeats TLS → bolt MITM). All Neo4j hosts present CA-signed
    // (Let's Encrypt) certs. Mirror of api/src/index.js.
    if (!hasEncryptionInUri) {
      driverConfig.encrypted = 'ENCRYPTION_ON'
      driverConfig.trust = 'TRUST_SYSTEM_CA_SIGNED_CERTIFICATES'
    }

    console.log(
      `[Neo4j] Connecting to ${uri.replace(/:\/\/.*@/, '://[REDACTED]@')}`
    )
    console.log('[Neo4j] URI encryption scheme detected:', hasEncryptionInUri)
    console.log('[Neo4j] Driver config:', driverConfig)

    driver = neo4j.driver(
      uri,
      neo4j.auth.basic(SECRETS.NEO4J_USER, SECRETS.NEO4J_PASSWORD),
      driverConfig
    )

    // Verify connection. SYN-307 — retried: a single attempt turned every
    // Neo4j restart into a failed cold start ("No routing servers available").
    await connectWithRetry(driver, { deadline })
    console.log('[Neo4j] Connection established successfully!')

    const neoSchema = new Neo4jGraphQL({
      typeDefs,
      resolvers,
      driver,
      features: {
        authorization: {
          key: SECRETS.JWT_SECRET,
        },
        config: {
          debug: true,
        },
        excludeDeprecatedFields: {
          bookmark: true,
          negationFilters: true,
          arrayFilters: true,
          stringAggregation: true,
          aggregationFilters: true,
        },
      },
    })

    console.log('[Schema] Generating GraphQL schema')
    try {
      schema = await neoSchema.getSchema()
      console.log('[Schema] ✅ Schema generated successfully')
    } catch (error) {
      console.error('\x1b[31m[Schema] ######## 🚨SCHEMA ERROR🚨 #######\x1b[0m')
      console.error('[Schema] Error details:', error)
      console.error('[Schema] Error message:', error.message)
      console.error('[Schema] Error stack:', error.stack)
      console.log(
        '\x1b[31m[Schema] ########## 🚨END OF SCHEMA ERROR🚨 ##################\x1b[0m'
      )
      throw error
    }

    console.log('[Apollo] Creating Apollo Server instance')
    // SYN-177 — disable introspection outside development. Apollo enables it by
    // default; anything that is not explicitly the dev environment is treated
    // as production (secure default) so a mis-set ENVIRONMENT never exposes the
    // schema on the public endpoint.
    const isDevelopment = SECRETS?.ENVIRONMENT === 'development'
    server = new ApolloServer({
      schema,
      introspection: isDevelopment,
      // SYN-223 — no `status400ForVariableCoercionErrors` here. Apollo Server
      // v5 returns 400 for variable-coercion errors by default; passing `true`
      // has no effect and logs a deprecation WARN on every cold start.
      // SYN-177 — fail closed on the same ENVIRONMENT signal as introspection
      // (not process.env.NODE_ENV, which may be unset in the Lambda) so raw
      // stack traces / Neo4j error text never reach clients in production.
      includeStacktraceInErrorResponses: isDevelopment,
      // SYN-280 — strip graphql-js's "Did you mean ...?" field suggestions
      // outside development. With introspection off (SYN-177) they were the
      // remaining way to enumerate the schema: unnamed probe queries guessed
      // field names and read the suggestions back. Same ENVIRONMENT signal.
      hideSchemaDetailsFromClientErrors: !isDevelopment,
      // SYN-177 — depth guard on the auto-generated schema; blocks pathological
      // deep-traversal queries before execution in every environment.
      validationRules: [depthLimit()],
      // SYN-258 — codes @neo4j/graphql's auth errors before they are logged.
      formatError,
      // Stored S3 photo URLs leave as CloudFront URLs (no DB rewrite).
      plugins: [
        requireAuthForMutationsPlugin,
        errorReferencePlugin,
        createPhotoUrlPlugin(resolvePhotoConfig(SECRETS)),
      ],
      formatResponse: (response) => {
        console.log('[Response] Formatting GraphQL response')
        return {
          data: response.data || null,
          errors: response.errors || null,
          extensions: response.extensions || null,
        }
      },
    })

    console.log('[Apollo] Starting Apollo Server')
    await server.start()
    isInitialized = true
    console.log('[Apollo] ✅ Server initialized successfully')
  } catch (error) {
    // SYN-308 — a transient Neo4j outage is answered with a 503 by the handler
    // and logged there at WARN; anything else is a real initialization failure.
    if (!isTransientNeo4jError(error)) {
      console.error('[Initialization] Server initialization failed:', error)
    }
    lastInitFailureAt = Date.now()
    // SYN-307 — the next invocation builds a fresh driver; close this one so a
    // failed cold start does not leak its connection pool.
    if (driver) {
      await driver.close().catch(() => {})
      driver = undefined
    }
    throw error
  }
}

// Lambda handler function
exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false

  // Compute CORS + handle OPTIONS preflight BEFORE initializeServer().
  // Cold-start cost (secrets load, Neo4j verifyConnectivity, schema
  // generation) can run several seconds or throw; if any of that lands
  // on a preflight, API Gateway returns a non-2xx and the browser
  // surfaces it as a CORS failure even though origins are valid.
  // SECRETS may be unloaded here — optional chaining falls through to the
  // production list. That list shares the deployed hosts (admin/synago/
  // staging-synago), so preflights from those origins still resolve on a cold
  // start. The local loopback origins below are dev-only and are NOT in the
  // production list, so a preflight that lands on a cold Lambda will fail for
  // them until a subsequent (non-OPTIONS) request warms initializeServer() and
  // populates SECRETS — retry once and it clears. We deliberately keep loopback
  // origins out of the production list: the prod deployment must never reflect
  // Access-Control-Allow-Origin for a plaintext localhost origin.
  const allowedOrigins =
    SECRETS?.ENVIRONMENT === 'development'
      ? [
          'https://dev-synago.firstlovecenter.com',
          'https://staging-synago.firstlovecenter.com',
          // Local dev servers (both loopback hostnames) so developers can run
          // the FE locally against the deployed dev API. 5173 = Vite,
          // 3000 = docker-compose UI.
          'http://127.0.0.1:5173',
          'http://localhost:5173',
          'http://127.0.0.1:3000',
          'http://localhost:3000',
        ]
      : [
          'https://admin.firstlovecenter.com',
          'https://synago.firstlovecenter.com',
          'https://staging-synago.firstlovecenter.com',
        ]

  const requestOrigin = event.headers?.origin || event.headers?.Origin || null
  const matchedOrigin = allowedOrigins.includes(requestOrigin)
    ? requestOrigin
    : null

  console.log('[CORS Debug] Matched origin:', matchedOrigin)

  const corsHeaders = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
    ...(matchedOrigin && { 'Access-Control-Allow-Origin': matchedOrigin }),
  }

  if (
    event.httpMethod === 'OPTIONS' ||
    event.requestContext?.http?.method === 'OPTIONS'
  ) {
    return {
      statusCode: 204,
      headers: { ...corsHeaders },
      body: null,
    }
  }

  // Initialize on cold start to ensure SECRETS are loaded.
  // SYN-308 — Neo4j still unreachable after the retries (e.g. a restart that
  // outlasts the connect budget) is a temporary outage, not a code fault:
  // answer 503 with CORS so the app can show its error and retry, instead of
  // throwing an unhandled Invoke Error (which API Gateway turns into a bare
  // 502 the browser reports as a CORS failure). Other init errors still throw.
  try {
    await initializeServer(context)
  } catch (error) {
    if (!isTransientNeo4jError(error)) throw error
    console.warn(
      `[Neo4j] Database unavailable on cold start (${error.code}); answering 503`
    )
    return {
      statusCode: 503,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': '30',
        ...corsHeaders,
      },
      body: JSON.stringify({
        errors: [
          {
            message:
              'The database is temporarily unavailable. Please try again shortly.',
            extensions: { code: 'SERVICE_UNAVAILABLE' },
          },
        ],
      }),
    }
  }

  // Membership CSV downloads share this Lambda but do not go through Apollo
  // — they stream Cypher rows into a base64-encoded CSV body. Dispatched
  // here before the body-parsing path because GET requests have no body.
  if (isDownloadEvent(event)) {
    return handleDownloadLambdaEvent(
      event,
      driver,
      corsHeaders,
      SECRETS?.JWT_SECRET,
      {
        expectedIss: SECRETS?.JWT_ISSUER,
        expectedAud: SECRETS?.JWT_AUDIENCE,
      }
    )
  }

  const badRequest = (message, httpMethod) => {
    console.warn(
      `[Request] Rejected malformed ${httpMethod} request: ${message}`
    )
    return {
      statusCode: 400,
      headers: {
        'Content-Type': 'application/json',
        ...corsHeaders,
      },
      body: JSON.stringify({
        errors: [{ message, extensions: { code: 'BAD_REQUEST' } }],
      }),
    }
  }

  try {
    // Log only the event's top-level shape for debugging. SYN-177: the previous
    // `JSON.stringify(safeEvent)` dumped the entire request body on every
    // invocation — and the body carries the GraphQL `variables`, i.e. momo
    // numbers + member PII on banking/arrivals mutations and the leader's
    // free-text pastoral question on `sendChatMessage`. Authorization headers
    // were redacted but the body was not, so all of it landed in CloudWatch.
    // Log keys + header names only; never the body or variables.
    console.log('[Event Debug] Event keys:', Object.keys(event))
    console.log('[Event Debug] Header names:', Object.keys(event.headers || {}))

    // Parse and validate request (handle both API Gateway v1 and v2 formats)
    const body = event.body || event.rawBody || event.requestBody
    const headers = event.headers || {}
    const httpMethod =
      event.httpMethod || event.requestContext?.http?.method || 'POST'

    console.log('[Request Debug] Body exists:', !!body)
    console.log('[Request Debug] Body type:', typeof body)
    console.log('[Request Debug] HTTP Method:', httpMethod)

    // SYN-254 — an empty, non-JSON or non-object body is a malformed CLIENT
    // request (e.g. a stray `GET /graphql` probe; the app always POSTs JSON),
    // not a server failure: answer 400 and warn rather than console.error +
    // 500. Never log the body itself (SYN-177: it can carry PII).
    if (!body) {
      return badRequest('Request body is undefined or empty', httpMethod)
    }

    let parsedBody
    try {
      parsedBody = JSON.parse(body)
    } catch (error) {
      return badRequest('Invalid JSON in request body', httpMethod)
    }

    if (
      !parsedBody ||
      typeof parsedBody !== 'object' ||
      Array.isArray(parsedBody)
    ) {
      return badRequest('Request body must be a JSON object', httpMethod)
    }

    const { query, variables = {}, operationName } = parsedBody

    // Log request info
    console.log('[Request] Incoming request:', {
      path: event.path,
      httpMethod: event.httpMethod,
      headers: Object.keys(headers),
    })

    const token = headers.authorization || headers.Authorization
    // Leave `context.jwt` undefined on a verifier-rejected or absent
    // token. `@neo4j/graphql`'s `getAuthorizationContext` does
    // `if (context.jwt)` — a truthy sentinel like `{}` makes the library
    // treat the request as authenticated and silently bypasses
    // schema-level `@authentication` (the 2026-05-26 incident).
    // Resolvers read claims with `context.jwt?.roles` / `context.jwt?.userId`;
    // `isAuth(...)` already returns FORBIDDEN on undefined roles.
    const verifiedJwt = verifyJwt(token, SECRETS?.JWT_SECRET, {
      expectedIss: SECRETS?.JWT_ISSUER,
      expectedAud: SECRETS?.JWT_AUDIENCE,
    })

    // Enrich the JWT with the caller's authority graph (servantTrees +
    // allowedChurchIds), computed from their Neo4j servant edges. Without
    // this enrichment in the Lambda path:
    //   - `@churchScoped`/`@churchScopedVia` read filters return [] (the
    //     filter is `id IN null` which evaluates false in Cypher).
    //   - `assertCan` on mutations sees no servantTrees and FORBIDs every
    //     action — banking + servant mutations stop working in prod.
    //   - `myAuthority` returns empty arrays, so every breadcrumb on the
    //     FE renders as non-clickable text.
    // Mirrors `api/src/index.js`'s Apollo context builder; both must stay
    // in sync. The cache inside `computeUserAuthority` is module-level so
    // a warm Lambda instance reuses it across invocations.
    let servantTrees = []
    let allowedChurchIds = []
    if (verifiedJwt?.userId) {
      const authority = await computeUserAuthority(
        driver,
        verifiedJwt.userId,
        verifiedJwt.iat,
        verifiedJwt.exp
      )
      servantTrees = authority.servantTrees
      allowedChurchIds = authority.allowedChurchIds
    }

    const jwt = verifiedJwt
      ? { ...verifiedJwt, servantTrees, allowedChurchIds }
      : undefined

    const contextValue = {
      req: event,
      executionContext: driver,
      jwt,
    }

    // Execute GraphQL operation
    const result = await server.executeOperation(
      {
        query,
        variables,
        operationName,
        http: { method: httpMethod, headers: new Headers(headers) },
      },
      {
        contextValue,
      }
    )

    // Format response
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        ...corsHeaders,
      },
      body: JSON.stringify({
        data: result.body.singleResult.data,
        errors: result.body.singleResult.errors,
      }),
    }
  } catch (error) {
    console.error('[Request] Processing failed:', error)

    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json',
        ...corsHeaders,
      },
      body: JSON.stringify({
        errors: [
          {
            message: error.message || 'Internal server error',
            extensions: { code: 'INTERNAL_SERVER_ERROR' },
          },
        ],
      }),
    }
  }
}
