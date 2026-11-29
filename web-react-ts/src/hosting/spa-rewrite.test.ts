import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * SYN-289 — guards the Amplify hosting config that keeps deep links on 200 and
 * the portal out of search. Both files are config, not code: these tests read
 * them straight off disk so a careless edit (dropping an extension, adding a
 * new public/ asset type, removing the noindex header) fails CI instead of
 * silently breaking the PWA manifest or re-exposing routes to Google.
 */

const repoRoot = path.resolve(__dirname, '../../..')
const webRoot = path.resolve(__dirname, '../..')

const read = (p: string) => fs.readFileSync(p, 'utf8')

// The SPA rewrite is infrastructure and lives in fl-infrastructure
// (envs/_global/main.tf, module "amplify" custom_rules); it is no longer in
// this repo. CI here cannot read that repo, so the rule is mirrored below.
// KEEP IT IN STEP with fl-infrastructure: when a new static file type ships,
// add its extension in BOTH places (these tests flag the miss here; the fl-infra
// rule is what Amplify actually serves).
const REWRITE_RULE = {
  source:
    '</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|webmanifest|html|xml)$)([^.]+$)/>',
  target: '/index.html',
  status: '200',
}

const loadRewriteRule = () => {
  const inner = REWRITE_RULE.source.match(/^<\/(.*)\/>$/)
  if (!inner)
    throw new Error(`rewrite source is not a </regex/>: ${REWRITE_RULE.source}`)
  return {
    regex: new RegExp(inner[1]),
    target: REWRITE_RULE.target,
    status: REWRITE_RULE.status,
  }
}

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? walk(p) : [p]
  })

describe('Amplify SPA rewrite (mirrors fl-infrastructure envs/_global)', () => {
  const rule = loadRewriteRule()

  it('rewrites to /index.html with a 200, not the old 404-200 fallback', () => {
    expect(rule.target).toBe('/index.html')
    expect(rule.status).toBe('200')
  })

  // The routes behind the 14 URLs (two hosts) in the Search Console "Not found (404)" report, with and
  // without the trailing slash the old 301 added.
  const reportedRoutes = [
    '/arrivals',
    '/arrivals/bacenta',
    '/arrivals/submit-vehicle-record',
    '/arrivals/submit-mobilisation-picture',
    '/arrivals/governorship',
    '/bacenta/vehicle-details',
    '/bacenta/bussing-details',
    '/bacenta/service-details',
  ]
  it.each(reportedRoutes.flatMap((r) => [r, `${r}/`]))(
    'serves app route %s from index.html',
    (route) => {
      expect(rule.regex.test(route)).toBe(true)
    }
  )

  it('serves every declared app route from index.html', () => {
    const routeFiles = walk(path.join(webRoot, 'src')).filter((f) =>
      /Routes\.tsx?$/.test(f)
    )
    const paths = routeFiles.flatMap((f) =>
      Array.from(read(f).matchAll(/path:\s*['"]([^'"]+)['"]/g), (m) => m[1])
    )
    expect(paths.length).toBeGreaterThan(50)

    const misses = paths
      .map((p) => p.replace(/:[^/]+/g, '0b3c8e2a-1f4d-4c1e-9a7b-6d5e4f3a2b1c'))
      .filter((p) => p !== '*' && !rule.regex.test(p))
    expect(misses).toEqual([])
  })

  it.each([
    '/assets/does-not-exist.js',
    '/assets/index-abc123.css',
    '/assets/index-abc123.js.map',
    '/sw.js',
    '/index.html',
    '/manifest.json',
    '/site.webmanifest',
    '/robots.txt',
    // emitted by vite-plugin-pwa, not present in public/
    '/manifest.webmanifest',
    '/registerSW.js',
    '/workbox-abc123.js',
  ])('leaves static file %s to the origin (real 404 when missing)', (file) => {
    expect(rule.regex.test(file)).toBe(false)
  })

  // A 200 rewrite fires even when the file exists, so an extension missing
  // from the exclusion list would turn that asset into index.html.
  it('excludes every file type shipped from public/', () => {
    const publicDir = path.join(webRoot, 'public')
    const rewritten = walk(publicDir)
      .map((f) => `/${path.relative(publicDir, f).split(path.sep).join('/')}`)
      .filter((url) => rule.regex.test(url))
    expect(rewritten).toEqual([])
  })

  // Assets imported from src/ (images, fonts, media) are emitted into
  // dist/assets with their original extension.
  it('excludes every asset type imported from src/', () => {
    const sourceExt = /\.(tsx?|jsx?|css|md|snap|graphql)$/
    const rewritten = walk(path.join(webRoot, 'src'))
      .filter((f) => !sourceExt.test(f) && path.extname(f))
      .map((f) => `/assets/x${path.extname(f)}`)
      .filter((url) => rule.regex.test(url))
    expect(rewritten).toEqual([])
  })
})

describe('Amplify custom headers (customHttp.yml)', () => {
  const yml = read(path.join(repoRoot, 'customHttp.yml'))

  it('sends X-Robots-Tag: noindex, nofollow on every path', () => {
    const block = yml.match(
      /-\s*pattern:\s*'\*\*'\s*\n\s*headers:([\s\S]*?)(?=\n\s*-\s*pattern:|$)/
    )
    expect(block).not.toBeNull()
    expect(block![1]).toMatch(
      /key:\s*'X-Robots-Tag'\s*\n\s*value:\s*'noindex, nofollow'/
    )
  })

  it('keeps robots.txt permissive so crawlers can read the noindex', () => {
    const robots = read(path.join(webRoot, 'public/robots.txt'))
    // Any non-empty Disallow hides the noindex header on the paths it covers.
    expect(robots).not.toMatch(/^Disallow:[ \t]*\S/im)
  })
})
