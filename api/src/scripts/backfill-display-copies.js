#!/usr/bin/env node
/* eslint-disable no-console */

/**
 * Backfill: make the screen-size display copy for every existing photo in the
 * fl-admin-apps bucket, by invoking the fl-synago-image-resize Lambda.
 *
 * New uploads get their copy from the S3 event trigger. This covers the photos
 * that were there before it (uploads/ and the cloudinary/ folders).
 *
 * How it works:
 *   1. Lists the bucket: the original prefixes (default uploads/ and
 *      cloudinary/) and display/, to build the set of copies already made.
 *   2. Keeps keys the resizer handles (.jpg .jpeg .png .webp, never display/)
 *      that have no copy yet.
 *   3. Invokes the Lambda synchronously (RequestResponse) with synthetic S3
 *      events of --batch keys each, --concurrency invokes at a time, waiting
 *      --pause-ms between invokes on each worker.
 *
 * Nothing is downloaded to this machine: the Lambda reads the original inside
 * AWS, so there is no internet egress. Originals are never modified.
 *
 * Safety:
 *   - DRY RUN BY DEFAULT. Without --execute it only lists and prints counts
 *     and an estimated cost. Listing is read-only.
 *   - Idempotent: keys that already have a display copy are skipped, so a run
 *     that stops part way can simply be started again.
 *   - Failures are reported per key at the end; the run carries on.
 *
 * Usage:
 *   node api/src/scripts/backfill-display-copies.js              # dry run
 *   node api/src/scripts/backfill-display-copies.js --execute --concurrency 4
 *
 * Options:
 *   --execute             Invoke the Lambda. Without it: dry run.
 *   --dry-run             Explicit dry run (the default).
 *   --bucket NAME         Default fl-admin-apps.
 *   --prefix P            Original prefix to scan; repeatable. Default
 *                         uploads/ and cloudinary/.
 *   --function-name NAME  Default fl-synago-image-resize.
 *   --region R            Default eu-west-2.
 *   --batch N             Keys per invoke (default 5).
 *   --concurrency N       Parallel invokes (default 4).
 *   --pause-ms N          Wait after each invoke, per worker (default 0).
 *   --limit N             Process at most N pending keys.
 *
 * Uses the default AWS credential chain (AWS_PROFILE etc.). Needs
 * s3:ListBucket on the bucket and lambda:InvokeFunction on the function.
 */

const DISPLAY_PREFIX = 'display/'
const DISPLAY_SUFFIX = '.webp'
const DISPLAYABLE_EXT = /\.(jpe?g|png|webp)$/i

const DEFAULTS = {
  execute: false,
  bucket: 'fl-admin-apps',
  prefixes: ['uploads/', 'cloudinary/'],
  functionName: 'fl-synago-image-resize',
  region: 'eu-west-2',
  batch: 5,
  concurrency: 4,
  pauseMs: 0,
  limit: undefined,
}

// Prices (USD, eu-west-2) used for the dry-run estimate.
const PRICES = {
  lambdaGbSecond: 0.0000166667, // x86
  lambdaRequest: 0.2 / 1e6,
  s3Get: 0.00042 / 1000,
  s3Put: 0.0053 / 1000,
  s3List: 0.0053 / 1000,
  storageGbMonth: 0.024,
}
const ASSUMED = {
  secondsPerImage: 1.5,
  memoryGb: 2,
  copyBytes: 200 * 1024,
}

const isDisplayableKey = (key) =>
  typeof key === 'string' &&
  !key.startsWith(DISPLAY_PREFIX) &&
  DISPLAYABLE_EXT.test(key)

const displayKeyFor = (key) =>
  isDisplayableKey(key) ? `${DISPLAY_PREFIX}${key}${DISPLAY_SUFFIX}` : null

const toPositiveInt = (flag, value) => {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${flag} needs a whole number, got ${value}`)
  }
  return n
}

const parseArgs = (argv) => {
  const options = { ...DEFAULTS, prefixes: [...DEFAULTS.prefixes] }
  let customPrefixes = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      i += 1
      if (i >= argv.length) throw new Error(`${arg} needs a value`)
      return argv[i]
    }
    switch (arg) {
      case '--execute':
        options.execute = true
        break
      case '--dry-run':
        options.execute = false
        break
      case '--bucket':
        options.bucket = next()
        break
      case '--prefix':
        if (!customPrefixes) options.prefixes = []
        customPrefixes = true
        options.prefixes.push(next())
        break
      case '--function-name':
        options.functionName = next()
        break
      case '--region':
        options.region = next()
        break
      case '--batch':
        options.batch = Math.max(1, toPositiveInt(arg, next()))
        break
      case '--concurrency':
        options.concurrency = Math.max(1, toPositiveInt(arg, next()))
        break
      case '--pause-ms':
        options.pauseMs = toPositiveInt(arg, next())
        break
      case '--limit':
        options.limit = toPositiveInt(arg, next())
        break
      case '--help':
      case '-h':
        options.help = true
        break
      default:
        throw new Error(`Unknown option: ${arg}`)
    }
  }
  if (options.prefixes.some((p) => p.startsWith(DISPLAY_PREFIX))) {
    throw new Error('--prefix must not be under display/')
  }
  // Last of --execute / --dry-run wins; with neither it is a dry run.
  return options
}

/** Split originals into the counts the report needs and the pending list. */
const planBackfill = (originals, displayKeys, limit) => {
  const done = displayKeys instanceof Set ? displayKeys : new Set(displayKeys)
  let displayable = 0
  let alreadyDone = 0
  let pendingBytes = 0
  const pending = []
  for (const { key, size } of originals) {
    const target = displayKeyFor(key)
    if (!target) continue
    displayable += 1
    if (done.has(target)) {
      alreadyDone += 1
      continue
    }
    if (limit === undefined || pending.length < limit) {
      pending.push(key)
      pendingBytes += size || 0
    }
  }
  return {
    totalOriginals: originals.length,
    displayable,
    alreadyDone,
    pendingTotal: displayable - alreadyDone,
    pending,
    pendingBytes,
  }
}

const toBatches = (keys, size) => {
  const batches = []
  for (let i = 0; i < keys.length; i += size) {
    batches.push(keys.slice(i, i + size))
  }
  return batches
}

const s3EventFor = (bucket, keys) => ({
  Records: keys.map((key) => ({
    eventSource: 'aws:s3',
    eventName: 'ObjectCreated:Backfill',
    s3: {
      bucket: { name: bucket },
      // Encoded the way S3 events encode keys; the Lambda decodes them.
      object: {
        key: encodeURIComponent(key).replace(/%2F/g, '/').replace(/%20/g, '+'),
      },
    },
  })),
})

const estimateCost = ({ images, batch, listedObjects, concurrency = 1 }) => {
  const invokes = Math.ceil(images / batch)
  const lambdaCompute =
    images * ASSUMED.secondsPerImage * ASSUMED.memoryGb * PRICES.lambdaGbSecond
  const lambdaRequests = invokes * PRICES.lambdaRequest
  const s3Requests = images * (PRICES.s3Get + PRICES.s3Put)
  const listRequests = Math.ceil((listedObjects || 0) / 1000) * PRICES.s3List
  const oneOff = lambdaCompute + lambdaRequests + s3Requests + listRequests
  const newStorageGb = (images * ASSUMED.copyBytes) / 1024 ** 3
  const storagePerMonth = newStorageGb * PRICES.storageGbMonth
  // Each invoke works through its batch in order, so throughput is
  // concurrency / secondsPerImage images a second.
  const hours =
    (images * ASSUMED.secondsPerImage) / Math.max(1, concurrency) / 3600
  return {
    invokes,
    lambdaCompute,
    lambdaRequests,
    s3Requests,
    listRequests,
    oneOff,
    newStorageGb,
    storagePerMonth,
    hours,
  }
}

const usd = (n) => `$${n.toFixed(2)}`
const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`

const listKeys = async (s3, ListObjectsV2Command, bucket, prefix) => {
  const out = []
  let ContinuationToken
  do {
    // eslint-disable-next-line no-await-in-loop
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken,
      })
    )
    for (const obj of page.Contents || [])
      out.push({ key: obj.Key, size: obj.Size })
    ContinuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined
  } while (ContinuationToken)
  return out
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Invoke the Lambda for each batch with a fixed worker pool. */
const runBatches = async ({
  batches,
  invoke,
  concurrency,
  pauseMs = 0,
  onProgress = () => {},
}) => {
  const failures = []
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next]
      next += 1
      try {
        // eslint-disable-next-line no-await-in-loop
        await invoke(batch)
      } catch (error) {
        failures.push({ keys: batch, error: error.message })
      }
      done += batch.length
      onProgress(done, failures.length)
      // eslint-disable-next-line no-await-in-loop
      if (pauseMs) await sleep(pauseMs)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, batches.length) }, worker)
  )
  return { processed: done, failures }
}

const makeInvoker =
  (lambda, InvokeCommand, functionName, bucket) => async (keys) => {
    const res = await lambda.send(
      new InvokeCommand({
        FunctionName: functionName,
        InvocationType: 'RequestResponse',
        Payload: Buffer.from(JSON.stringify(s3EventFor(bucket, keys))),
      })
    )
    if (res.FunctionError) {
      let message = res.FunctionError
      try {
        message =
          JSON.parse(Buffer.from(res.Payload).toString()).errorMessage ||
          message
      } catch (e) {
        // keep the bare FunctionError
      }
      throw new Error(message)
    }
  }

const main = async (argv = process.argv.slice(2)) => {
  const options = parseArgs(argv)
  if (options.help) {
    console.log('See the header of api/src/scripts/backfill-display-copies.js')
    return
  }
  const { S3Client, ListObjectsV2Command } = require('@aws-sdk/client-s3')
  const s3 = new S3Client({ region: options.region })

  console.log(
    `${options.execute ? 'EXECUTE' : 'DRY RUN'}: s3://${options.bucket} [${options.prefixes.join(', ')}] -> ${options.functionName}`
  )
  const originals = []
  for (const prefix of options.prefixes) {
    // eslint-disable-next-line no-await-in-loop
    const keys = await listKeys(
      s3,
      ListObjectsV2Command,
      options.bucket,
      prefix
    )
    console.log(`  listed ${keys.length} objects under ${prefix}`)
    // Not push(...keys): spreading ~10^5 items overflows the call stack.
    for (const item of keys) originals.push(item)
  }
  const displayObjects = await listKeys(
    s3,
    ListObjectsV2Command,
    options.bucket,
    DISPLAY_PREFIX
  )
  console.log(`  listed ${displayObjects.length} existing display copies`)

  const plan = planBackfill(
    originals,
    new Set(displayObjects.map((o) => o.key)),
    options.limit
  )
  const est = estimateCost({
    images: plan.pending.length,
    batch: options.batch,
    listedObjects: originals.length + displayObjects.length,
    concurrency: options.concurrency,
  })

  console.log('')
  console.log(`Originals scanned:        ${plan.totalOriginals}`)
  console.log(`Displayable images:       ${plan.displayable}`)
  console.log(`Already have a copy:      ${plan.alreadyDone}`)
  console.log(`Pending:                  ${plan.pendingTotal}`)
  console.log(
    `This run:                 ${plan.pending.length} images, ${gb(plan.pendingBytes)} of originals, ${est.invokes} invokes`
  )
  console.log('')
  console.log('Estimated cost (USD, eu-west-2):')
  console.log(
    `  Lambda compute          ${usd(est.lambdaCompute)}  (${ASSUMED.secondsPerImage}s x ${ASSUMED.memoryGb} GB per image)`
  )
  console.log(`  Lambda requests         ${usd(est.lambdaRequests)}`)
  console.log(`  S3 GET + PUT            ${usd(est.s3Requests)}`)
  console.log(`  S3 LIST                 ${usd(est.listRequests)}`)
  console.log(`  One-off total           ${usd(est.oneOff)}`)
  console.log(
    `  New storage             ${est.newStorageGb.toFixed(1)} GB = ${usd(est.storagePerMonth)}/month (~200 KB per copy)`
  )
  console.log(
    `  Wall time               ~${est.hours.toFixed(1)} h at concurrency ${options.concurrency}`
  )

  if (!options.execute) {
    console.log('\nDry run: nothing invoked. Re-run with --execute to process.')
    return
  }

  const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda')
  // No request timeout is set: a sync invoke of a batch of large photos can
  // run up to the function timeout.
  const lambda = new LambdaClient({ region: options.region })
  const invoke = makeInvoker(
    lambda,
    InvokeCommand,
    options.functionName,
    options.bucket
  )
  const total = plan.pending.length
  const started = Date.now()
  let lastLog = 0
  const result = await runBatches({
    batches: toBatches(plan.pending, options.batch),
    invoke,
    concurrency: options.concurrency,
    pauseMs: options.pauseMs,
    onProgress: (done, failed) => {
      const now = Date.now()
      if (now - lastLog > 15000 || done === total) {
        lastLog = now
        const rate = done / Math.max(1, (now - started) / 1000)
        console.log(
          `  ${done}/${total} (${((done / Math.max(1, total)) * 100).toFixed(1)}%), ${failed} failed batches, ${rate.toFixed(1)}/s`
        )
      }
    },
  })

  const failedKeys = result.failures.flatMap((f) => f.keys)
  console.log('')
  console.log(
    `Processed ${result.processed} keys; ${failedKeys.length} in failed batches.`
  )
  for (const failure of result.failures) {
    console.log(`  FAILED ${failure.keys.join(', ')}: ${failure.error}`)
  }
  if (failedKeys.length) {
    console.log('Re-run to retry: keys with a copy are skipped.')
    process.exitCode = 1
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

module.exports = {
  parseArgs,
  planBackfill,
  toBatches,
  s3EventFor,
  estimateCost,
  runBatches,
  makeInvoker,
  listKeys,
  displayKeyFor,
  isDisplayableKey,
  main,
  DEFAULTS,
  PRICES,
}
