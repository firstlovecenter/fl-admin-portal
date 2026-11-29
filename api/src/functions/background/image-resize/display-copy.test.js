/**
 * Runs the REAL sharp pipeline (index.test.js mocks it) to prove the display
 * copy applies EXIF orientation, caps the long edge at 1600px without
 * enlarging, and drops EXIF/GPS.
 *
 * sharp is a per-function dependency that backend CI does not install, so
 * this suite skips when it is missing; run `npm install` in this folder to
 * include it. It runs in a child process because sharp's native addon and the
 * virtual sharp mock in index.test.js do not mix inside one Jest worker.
 */
const path = require('path')
const { spawnSync } = require('child_process')

const DIR = __dirname
let hasSharp = true
try {
  require.resolve('sharp', { paths: [DIR] })
} catch (e) {
  hasSharp = false
}
const describeIfSharp = hasSharp ? describe : describe.skip

const PROBE = `
const sharp = require('sharp')
const { _internal } = require(${JSON.stringify(path.join(DIR, 'index.js'))})
const fixture = (width, height, orientation) =>
  sharp({ create: { width, height, channels: 3, background: '#808080' } })
    .withExif({
      IFD0: { Make: 'TestCam' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '5/1 33/1 0/1' },
    })
    .withMetadata({ orientation })
    .jpeg()
    .toBuffer()
const describe = async (buf) => {
  const m = await sharp(buf).metadata()
  return {
    format: m.format,
    width: m.width,
    height: m.height,
    orientation: m.orientation,
    hasExif: Boolean(m.exif),
  }
}
;(async () => {
  const rotatedIn = await fixture(400, 200, 6)
  const out = {
    fixture: await describe(rotatedIn),
    rotated: await describe(await _internal.makeDisplayCopy(rotatedIn)),
    large: await describe(await _internal.makeDisplayCopy(await fixture(4000, 3000, 1))),
    small: await describe(await _internal.makeDisplayCopy(await fixture(640, 480, 1))),
  }
  process.stdout.write(JSON.stringify(out))
})().catch((e) => { console.error(e); process.exit(1) })
`

describeIfSharp('makeDisplayCopy (real sharp)', () => {
  let result
  beforeAll(() => {
    const run = spawnSync(process.execPath, ['-e', PROBE], {
      cwd: DIR,
      encoding: 'utf8',
      timeout: 60000,
    })
    if (run.status !== 0) throw new Error(run.stderr || 'probe failed')
    result = JSON.parse(run.stdout)
  })

  it('starts from a fixture that carries EXIF (incl. GPS) and orientation 6', () => {
    expect(result.fixture.hasExif).toBe(true)
    expect(result.fixture.orientation).toBe(6)
  })

  it('applies orientation, writes WebP, and strips all metadata', () => {
    // Orientation 6 = rotate 90deg: a 400x200 sensor image displays 200x400.
    expect(result.rotated).toMatchObject({
      format: 'webp',
      width: 200,
      height: 400,
      hasExif: false,
    })
    expect(result.rotated.orientation).toBeUndefined()
  })

  it('caps the long edge at 1600px and keeps the aspect ratio', () => {
    expect(result.large).toMatchObject({ width: 1600, height: 1200 })
  })

  it('never enlarges a small photo', () => {
    expect(result.small).toMatchObject({ width: 640, height: 480 })
  })
})
