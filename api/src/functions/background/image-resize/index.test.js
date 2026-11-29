'use strict'
/**
 * Unit tests for the image-resize Lambda. sharp is a per-function dependency
 * that backend CI does not install, so it is a virtual mock here; the S3
 * client is mocked so nothing touches AWS. The real sharp pipeline is checked
 * by hand (see README "Checking a change").
 */

const mockSend = jest.fn()
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({ send: mockSend })),
  GetObjectCommand: jest.fn((input) => ({ type: 'get', input })),
  PutObjectCommand: jest.fn((input) => ({ type: 'put', input })),
}))

const mockPipeline = {
  rotate: jest.fn(),
  resize: jest.fn(),
  webp: jest.fn(),
  toBuffer: jest.fn(),
  metadata: jest.fn(),
}
jest.mock('sharp', () => jest.fn(() => mockPipeline), { virtual: true })

const { handler, _internal } = require('./index')
const sharp = require('sharp')

const record = (key, bucket = 'fl-admin-apps') => ({
  s3: { bucket: { name: bucket }, object: { key } },
})

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockPipeline.rotate.mockReturnValue(mockPipeline)
  mockPipeline.resize.mockReturnValue(mockPipeline)
  mockPipeline.webp.mockReturnValue(mockPipeline)
  mockPipeline.toBuffer.mockResolvedValue(Buffer.from('webp-bytes'))
  mockPipeline.metadata.mockResolvedValue({ format: 'jpeg' })
  sharp.mockImplementation(() => mockPipeline)
  mockSend.mockImplementation(async (command) => {
    if (command.type === 'get') {
      return {
        Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
      }
    }
    return {}
  })
})

describe('key rules', () => {
  it('maps originals to display/<key>.webp', () => {
    expect(_internal.displayKeyFor('uploads/a/b.JPG')).toBe(
      'display/uploads/a/b.JPG.webp'
    )
    expect(_internal.displayKeyFor('cloudinary/service-pictures/x.png')).toBe(
      'display/cloudinary/service-pictures/x.png.webp'
    )
  })

  it('skips non-images and display copies', () => {
    expect(_internal.displayKeyFor('uploads/a/b.pdf')).toBeNull()
    expect(_internal.displayKeyFor('display/uploads/a/b.jpg.webp')).toBeNull()
  })

  it('decodes S3 event keys', () => {
    expect(_internal.decodeKey('uploads/a/my+photo%281%29.jpg')).toBe(
      'uploads/a/my photo(1).jpg'
    )
  })
})

describe('handler', () => {
  it('reads the original and writes one WebP copy beside it', async () => {
    const result = await handler({
      Records: [record('uploads/jane-1/2026-11-01_Ab_photo.jpg')],
    })

    expect(result.results).toEqual([
      expect.objectContaining({
        status: 'written',
        target: 'display/uploads/jane-1/2026-11-01_Ab_photo.jpg.webp',
      }),
    ])

    const [get, put] = mockSend.mock.calls.map(([command]) => command)
    expect(get).toEqual({
      type: 'get',
      input: {
        Bucket: 'fl-admin-apps',
        Key: 'uploads/jane-1/2026-11-01_Ab_photo.jpg',
      },
    })
    expect(put.type).toBe('put')
    expect(put.input).toEqual(
      expect.objectContaining({
        Bucket: 'fl-admin-apps',
        Key: 'display/uploads/jane-1/2026-11-01_Ab_photo.jpg.webp',
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    )
    // Only one PUT, and never to the original key.
    expect(mockSend).toHaveBeenCalledTimes(2)
  })

  it('applies orientation, caps the long edge at 1600 without enlarging, q80', async () => {
    await handler({ Records: [record('uploads/a/b.png')] })

    expect(mockPipeline.rotate).toHaveBeenCalledWith()
    expect(mockPipeline.resize).toHaveBeenCalledWith({
      width: 1600,
      height: 1600,
      fit: 'inside',
      withoutEnlargement: true,
    })
    expect(mockPipeline.webp).toHaveBeenCalledWith({ quality: 80 })
    // Metadata is stripped by default; withMetadata must never be called.
    expect(mockPipeline.withMetadata).toBeUndefined()
  })

  it('skips non-images and display copies without touching S3', async () => {
    const result = await handler({
      Records: [
        record('uploads/a/doc.pdf'),
        record('display/uploads/a/b.jpg.webp'),
      ],
    })

    expect(result.results.map((r) => r.status)).toEqual(['skipped', 'skipped'])
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('keeps going after a failure, then throws so callers see it', async () => {
    mockPipeline.toBuffer
      .mockRejectedValueOnce(
        new Error('Input buffer contains unsupported image format')
      )
      .mockResolvedValueOnce(Buffer.from('ok'))

    await expect(
      handler({
        Records: [record('uploads/a/bad.jpg'), record('uploads/a/good.jpg')],
      })
    ).rejects.toThrow(
      `1 of 2 failed: ${_internal.keyRef('uploads/a/bad.jpg')}`
    )

    const puts = mockSend.mock.calls.filter(([c]) => c.type === 'put')
    expect(puts).toHaveLength(1)
    expect(puts[0][0].input.Key).toBe('display/uploads/a/good.jpg.webp')
  })

  it('never puts a key (member name + id) in logs or the thrown error', async () => {
    mockPipeline.toBuffer.mockRejectedValueOnce(new Error('boom'))
    const key = 'uploads/jane-doe-m-1/2026-11-01_Ab_photo.jpg'
    const error = await handler({ Records: [record(key)] }).catch((e) => e)

    expect(error.message).not.toContain('jane')
    const logged = [...console.log.mock.calls, ...console.error.mock.calls]
      .flat()
      .join('\n')
    expect(logged).not.toContain('jane')
    expect(logged).toContain(_internal.keyRef(key))
  })

  it('refuses a file whose bytes are not jpeg/png/webp, whatever its name', async () => {
    mockPipeline.metadata.mockResolvedValueOnce({ format: 'svg' })
    await expect(
      handler({ Records: [record('uploads/a/sneaky.jpg')] })
    ).rejects.toThrow('unsupported image format svg')
    expect(mockSend.mock.calls.filter(([c]) => c.type === 'put')).toHaveLength(0)
  })

  it('refuses an original over the size limit before decoding it', async () => {
    mockSend.mockImplementation(async (command) =>
      command.type === 'get'
        ? {
            ContentLength: _internal.MAX_INPUT_BYTES + 1,
            Body: { transformToByteArray: async () => new Uint8Array([1]) },
          }
        : {}
    )
    await expect(
      handler({ Records: [record('uploads/a/huge.jpg')] })
    ).rejects.toThrow('over the limit')
    expect(sharp).not.toHaveBeenCalled()
  })

  it('caps decoded pixels', async () => {
    await handler({ Records: [record('uploads/a/b.jpg')] })
    expect(sharp).toHaveBeenCalledWith(expect.anything(), {
      failOn: 'none',
      limitInputPixels: _internal.MAX_INPUT_PIXELS,
    })
  })

  it('handles an empty event', async () => {
    await expect(handler({})).resolves.toEqual({ results: [] })
  })
})
