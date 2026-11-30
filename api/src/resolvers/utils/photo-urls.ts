import type { ApolloServerPlugin, BaseContext } from '@apollo/server'

// Photos live in the `fl-admin-apps` S3 bucket and are served through a
// CloudFront distribution in front of it (fl-infrastructure, envs/prod).
// Rows written before the switch hold direct S3 URLs; rather than rewriting
// the database, every GraphQL response is passed through `toCdnUrl` so old
// and new rows both reach the browser as CloudFront URLs. The web app picks
// the screen-size display copy (`displayKeyFor`) when it renders.
//
// Config: `VITE_PHOTOS_CDN_DOMAIN` (bare hostname, e.g. d123.cloudfront.net)
// and optional `VITE_PHOTOS_S3_BUCKET` (default fl-admin-apps), read from the
// app secret with a process.env fallback. The same keys feed the web build.
// With no CDN domain set, nothing is rewritten.

export const DEFAULT_PHOTOS_BUCKET = 'fl-admin-apps'
export const DISPLAY_PREFIX = 'display/'
export const DISPLAY_SUFFIX = '.webp'

const DISPLAYABLE_EXT = /\.(jpe?g|png|webp)$/i
// Query parameters of a presigned S3 URL (SigV4 and legacy SigV2).
const SIGNED_QUERY =
  /[?&](?:X-Amz-Signature|X-Amz-Credential|Signature|AWSAccessKeyId)=/i

export type PhotoConfig = {
  cdnDomain?: string | null
  bucket?: string | null
}

export const resolvePhotoConfig = (
  secrets: Record<string, string | undefined> = {},
  env: Record<string, string | undefined> = process.env
): { cdnDomain: string | undefined; bucket: string } => {
  const rawDomain =
    secrets.VITE_PHOTOS_CDN_DOMAIN || env.VITE_PHOTOS_CDN_DOMAIN || ''
  const cdnDomain = rawDomain
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
  return {
    cdnDomain: cdnDomain || undefined,
    bucket:
      secrets.VITE_PHOTOS_S3_BUCKET ||
      env.VITE_PHOTOS_S3_BUCKET ||
      DEFAULT_PHOTOS_BUCKET,
  }
}

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const s3UrlPattern = (bucket: string) => {
  const b = escapeRegExp(bucket)
  // Virtual-hosted (<bucket>.s3.amazonaws.com, <bucket>.s3.<region>…,
  // <bucket>.s3-<region>…) and path-style (s3[.-]<region>.amazonaws.com/<bucket>).
  return new RegExp(
    `^https://(?:${b}\\.s3(?:[.-][a-z0-9-]+)?\\.amazonaws\\.com/|s3(?:[.-][a-z0-9-]+)?\\.amazonaws\\.com/${b}/)(.+)$`
  )
}

const patternCache = new Map<string, RegExp>()
const patternFor = (bucket: string) => {
  let pattern = patternCache.get(bucket)
  if (!pattern) {
    pattern = s3UrlPattern(bucket)
    patternCache.set(bucket, pattern)
  }
  return pattern
}

/** The object key (plus any query string) of an S3 URL for `bucket`, else null. */
export const s3KeyFromUrl = (
  url: string,
  bucket: string = DEFAULT_PHOTOS_BUCKET
): string | null => {
  if (typeof url !== 'string' || !url.startsWith('https://')) return null
  // A presigned URL (generatePresignedUrl's upload PUT, or any signed GET)
  // must reach S3 itself: CloudFront rejects the PUT, and the signature is
  // only valid for the S3 host.
  if (SIGNED_QUERY.test(url)) return null
  const match = patternFor(bucket).exec(url)
  return match ? match[1] : null
}

/** Rewrite an S3 URL of the photos bucket to the CloudFront domain. */
export const toCdnUrl = (url: string, config: PhotoConfig): string => {
  const { cdnDomain } = config
  if (!cdnDomain) return url
  const key = s3KeyFromUrl(url, config.bucket || DEFAULT_PHOTOS_BUCKET)
  return key === null ? url : `https://${cdnDomain}/${key}`
}

/** Public URL for a freshly uploaded key: CloudFront when set, else S3. */
export const publicUrlForKey = (
  key: string,
  config: PhotoConfig & { region?: string }
): string => {
  const bucket = config.bucket || DEFAULT_PHOTOS_BUCKET
  if (config.cdnDomain) return `https://${config.cdnDomain}/${key}`
  return `https://${bucket}.s3.${config.region || 'eu-west-2'}.amazonaws.com/${key}`
}

export const isDisplayableKey = (key: string): boolean =>
  typeof key === 'string' &&
  !key.startsWith(DISPLAY_PREFIX) &&
  DISPLAYABLE_EXT.test(key)

/** Key of the screen-size copy for an original key, or null if none is made. */
export const displayKeyFor = (key: string): string | null =>
  isDisplayableKey(key) ? `${DISPLAY_PREFIX}${key}${DISPLAY_SUFFIX}` : null

/**
 * Walk a response payload and rewrite photo URLs in place. Only strings that
 * start with https:// are tested against the bucket pattern, so the walk is a
 * cheap pass over the result tree.
 */
export const rewritePhotoUrls = (value: unknown, config: PhotoConfig) => {
  if (!config.cdnDomain || value === null || typeof value !== 'object') {
    return value
  }
  const stack: any[] = [value]
  while (stack.length) {
    const node = stack.pop()
    const keys: (string | number)[] = Array.isArray(node)
      ? node.map((_: unknown, i: number) => i)
      : Object.keys(node)
    for (const k of keys) {
      const child = node[k]
      if (typeof child === 'string') {
        if (child.startsWith('https://')) {
          const next = toCdnUrl(child, config)
          if (next !== child) node[k] = next
        }
      } else if (child !== null && typeof child === 'object') {
        stack.push(child)
      }
    }
  }
  return value
}

export const createPhotoUrlPlugin = (
  config: PhotoConfig
): ApolloServerPlugin<BaseContext> => ({
  async requestDidStart() {
    if (!config.cdnDomain) return {}
    return {
      async willSendResponse({ response }) {
        if (response.body.kind !== 'single') return
        const { data } = response.body.singleResult
        if (data) rewritePhotoUrls(data, config)
      },
    }
  },
})
