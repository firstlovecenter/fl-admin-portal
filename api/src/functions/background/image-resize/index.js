'use strict'
/**
 * fl-synago-image-resize — writes one screen-size display copy beside each
 * photo uploaded to the fl-admin-apps bucket.
 *
 *   original: uploads/<member>/<date>_<rand>_<name>.jpg   (never modified)
 *   copy:     display/uploads/<member>/<date>_<rand>_<name>.jpg.webp
 *
 * The copy is WebP at quality 80, at most 1600px on the long side (never
 * enlarged), with EXIF orientation applied by rotate() and all metadata
 * (EXIF, GPS) dropped — sharp strips metadata unless withMetadata() is called.
 *
 * Triggered by S3 ObjectCreated events on the uploads/ prefix (Terraform in
 * fl-infrastructure) and invoked directly by
 * api/src/scripts/backfill-display-copies.js with the same event shape. The
 * key rules here must match api/src/resolvers/utils/photo-urls.ts and the web
 * helper; this folder is zipped on its own, so they are restated, not shared.
 */

const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3')
const { createHash } = require('crypto')
const sharp = require('sharp')

const DISPLAY_PREFIX = 'display/'
const DISPLAY_SUFFIX = '.webp'
const DISPLAYABLE_EXT = /\.(jpe?g|png|webp)$/i
const MAX_EDGE = 1600
const QUALITY = 80
const CACHE_CONTROL = 'public, max-age=31536000, immutable'
// Uploads are capped at 20 MB by the presigned PUT; anything bigger is not a
// photo the app made, so it is refused before it is read into memory.
const MAX_INPUT_BYTES = 25 * 1024 * 1024
// sharp's default is ~268 MP; 50 MP is well above any phone camera and stops a
// small file that decodes to an enormous image.
const MAX_INPUT_PIXELS = 50000000
// The extension is the uploader's file name; the bytes decide what is decoded.
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp'])

// Keys carry the member's name and id (uploads/<first>-<last>-<id>/...), so
// logs and errors use a short hash instead (CLAUDE.md: no PII in logs). The
// backfill knows which keys it sent, so it can still name them locally.
const keyRef = (key) =>
  createHash('sha256').update(String(key)).digest('hex').slice(0, 12)

const isDisplayableKey = (key) =>
  typeof key === 'string' &&
  !key.startsWith(DISPLAY_PREFIX) &&
  DISPLAYABLE_EXT.test(key)

const displayKeyFor = (key) =>
  isDisplayableKey(key) ? `${DISPLAY_PREFIX}${key}${DISPLAY_SUFFIX}` : null

// S3 event keys are URL-encoded with '+' for spaces.
const decodeKey = (key) => decodeURIComponent(String(key).replace(/\+/g, ' '))

let s3
const client = () => {
  if (!s3) s3 = new S3Client({ region: process.env.AWS_REGION || 'eu-west-2' })
  return s3
}

const readBody = async (body) => {
  if (body && typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray())
  }
  const chunks = []
  for await (const chunk of body) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const makeDisplayCopy = async (input) => {
  const options = { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }
  const { format } = await sharp(input, options).metadata()
  if (!ALLOWED_FORMATS.has(format)) {
    throw new Error(`unsupported image format ${format || 'unknown'}`)
  }
  return sharp(input, options)
    .rotate()
    .resize({
      width: MAX_EDGE,
      height: MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: QUALITY })
    .toBuffer()
}

const processRecord = async (record) => {
  const bucket = record?.s3?.bucket?.name
  const key = decodeKey(record?.s3?.object?.key || '')
  const target = displayKeyFor(key)
  if (!bucket || !target) {
    console.log(`[image-resize] skip ${key ? keyRef(key) : '(no key)'}`)
    return { key, status: 'skipped' }
  }

  const original = await client().send(
    new GetObjectCommand({ Bucket: bucket, Key: key })
  )
  if (Number(original.ContentLength) > MAX_INPUT_BYTES) {
    throw new Error(`original is ${original.ContentLength} bytes, over the limit`)
  }
  const output = await makeDisplayCopy(await readBody(original.Body))
  await client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: target,
      Body: output,
      ContentType: 'image/webp',
      CacheControl: CACHE_CONTROL,
    })
  )
  console.log(`[image-resize] wrote ${keyRef(key)} (${output.length} bytes)`)
  return { key, status: 'written', target, bytes: output.length }
}

exports.handler = async (event) => {
  const records = Array.isArray(event?.Records) ? event.Records : []
  const results = []
  const failures = []

  // Sequential on purpose: one image in memory at a time.
  for (const record of records) {
    try {
      results.push(await processRecord(record))
    } catch (error) {
      const key = decodeKey(record?.s3?.object?.key || '')
      console.error(`[image-resize] failed ${keyRef(key)}: ${error.message}`)
      failures.push({ ref: keyRef(key), error: error.message })
      results.push({ key, status: 'failed', error: error.message })
    }
  }

  if (failures.length) {
    const error = new Error(
      `image-resize: ${failures.length} of ${records.length} failed: ${failures
        .map((f) => `${f.ref} (${f.error})`)
        .join(', ')}`
    )
    error.results = results
    throw error
  }
  return { results }
}

exports._internal = {
  isDisplayableKey,
  displayKeyFor,
  decodeKey,
  keyRef,
  MAX_INPUT_BYTES,
  MAX_INPUT_PIXELS,
  makeDisplayCopy,
  MAX_EDGE,
  QUALITY,
  CACHE_CONTROL,
}
