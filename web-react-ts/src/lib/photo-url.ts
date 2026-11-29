// Photos live in the `fl-admin-apps` S3 bucket and are served through a
// CloudFront distribution. Stored URLs (in Neo4j) may still be in any of the
// direct-S3 forms, so every helper here accepts both S3 and CDN URLs.
//
// Each uploaded image also gets a screen-size "display copy" (about 1600px on
// the long side, WebP) made by a Lambda after upload, stored at
// `display/<original key>.webp`. The copy may not exist yet (fresh upload, or
// an old photo not yet backfilled), so callers that show it must fall back to
// the original on image error.
//
// When VITE_PHOTOS_CDN_DOMAIN is unset every helper returns its input
// unchanged, which is the pre-CloudFront behaviour.

const DISPLAY_PREFIX = 'display/'
const DISPLAY_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']

export type PhotoEnv = {
  cdnDomain?: string
  bucket?: string
}

const readEnv = (): Required<PhotoEnv> => ({
  cdnDomain:
    (import.meta.env.VITE_PHOTOS_CDN_DOMAIN as string | undefined) ?? '',
  bucket:
    (import.meta.env.VITE_PHOTOS_S3_BUCKET as string | undefined) ||
    'fl-admin-apps',
})

const resolveEnv = (env?: PhotoEnv): Required<PhotoEnv> => {
  const base = readEnv()
  return {
    cdnDomain: (env?.cdnDomain ?? base.cdnDomain)
      .trim()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, ''),
    bucket: env?.bucket || base.bucket,
  }
}

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type ParsedPhoto = { key: string; suffix: string }

/**
 * Pulls the object key (and any query/hash suffix) out of an S3 or CDN URL
 * for our bucket. Returns null for anything else.
 */
const parsePhotoUrl = (
  url: string,
  { cdnDomain, bucket }: Required<PhotoEnv>
): ParsedPhoto | null => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  // Presigned S3 URLs (the upload PUT, signed GETs) only work on the S3 host.
  if (
    /[?&](?:X-Amz-Signature|X-Amz-Credential|Signature|AWSAccessKeyId)=/i.test(
      parsed.search
    )
  ) {
    return null
  }

  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.replace(/^\/+/, '')
  const suffix = `${parsed.search}${parsed.hash}`
  const b = escapeRegExp(bucket.toLowerCase())

  // Virtual-hosted style: <bucket>.s3.amazonaws.com, <bucket>.s3.<region>.amazonaws.com,
  // <bucket>.s3-<region>.amazonaws.com
  const virtualHosted = new RegExp(
    `^${b}\\.s3(?:[.-][a-z0-9-]+)?\\.amazonaws\\.com$`
  )
  if (virtualHosted.test(host)) {
    return path ? { key: path, suffix } : null
  }

  // Path style: s3.amazonaws.com/<bucket>/<key>, s3.<region>.amazonaws.com/<bucket>/<key>,
  // s3-<region>.amazonaws.com/<bucket>/<key>
  if (/^s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host)) {
    const prefix = `${bucket}/`
    if (path.startsWith(prefix) && path.length > prefix.length) {
      return { key: path.slice(prefix.length), suffix }
    }
    return null
  }

  if (cdnDomain && host === cdnDomain.toLowerCase()) {
    return path ? { key: path, suffix } : null
  }

  return null
}

const decodeKey = (key: string) => {
  try {
    return decodeURIComponent(key)
  } catch {
    return key
  }
}

const hasDisplayableExtension = (key: string) => {
  const lower = decodeKey(key).toLowerCase()
  return DISPLAY_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

const cdnUrl = (cdnDomain: string, key: string, suffix = '') =>
  `https://${cdnDomain}/${key}${suffix}`

/** S3 URL for our bucket → the same object through CloudFront. */
export const toCdnUrl = <T extends string | null | undefined>(
  url: T,
  env?: PhotoEnv
): T => {
  if (!url) return url
  const resolved = resolveEnv(env)
  if (!resolved.cdnDomain) return url
  const parsed = parsePhotoUrl(url, resolved)
  if (!parsed) return url
  return cdnUrl(resolved.cdnDomain, parsed.key, parsed.suffix) as T
}

/**
 * The screen-size display copy for a photo, through CloudFront. Returns the
 * input unchanged for non-images, other hosts, data:/blob: previews, or when
 * the CDN is not configured.
 */
export const toDisplayUrl = <T extends string | null | undefined>(
  url: T,
  env?: PhotoEnv
): T => {
  if (!url) return url
  const resolved = resolveEnv(env)
  if (!resolved.cdnDomain) return url
  const parsed = parsePhotoUrl(url, resolved)
  if (!parsed) return url
  if (parsed.key.startsWith(DISPLAY_PREFIX)) {
    return cdnUrl(resolved.cdnDomain, parsed.key, parsed.suffix) as T
  }
  if (!hasDisplayableExtension(parsed.key)) {
    return cdnUrl(resolved.cdnDomain, parsed.key, parsed.suffix) as T
  }
  return cdnUrl(
    resolved.cdnDomain,
    `${DISPLAY_PREFIX}${parsed.key}.webp`,
    parsed.suffix
  ) as T
}

/**
 * The full-resolution original for an S3, CDN or display-copy URL, through
 * CloudFront. Returns the input unchanged when it is not one of ours.
 */
export const originalUrlFor = <T extends string | null | undefined>(
  url: T,
  env?: PhotoEnv
): T => {
  if (!url) return url
  const resolved = resolveEnv(env)
  if (!resolved.cdnDomain) return url
  const parsed = parsePhotoUrl(url, resolved)
  if (!parsed) return url
  let { key } = parsed
  if (key.startsWith(DISPLAY_PREFIX) && key.toLowerCase().endsWith('.webp')) {
    const inner = key.slice(DISPLAY_PREFIX.length, -'.webp'.length)
    if (hasDisplayableExtension(inner)) key = inner
  }
  return cdnUrl(resolved.cdnDomain, key, parsed.suffix) as T
}

/**
 * Ordered list of URLs to try when showing a photo: the display copy first,
 * then the original. De-duplicated, empty entries dropped.
 */
export const photoSources = (
  url: string | null | undefined,
  env?: PhotoEnv
): string[] => {
  if (!url) return []
  const display = toDisplayUrl(url, env)
  const original = originalUrlFor(url, env)
  return Array.from(new Set([display, original].filter(Boolean)))
}
