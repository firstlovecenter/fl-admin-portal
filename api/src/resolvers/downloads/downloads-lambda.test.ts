/**
 * SYN-294 — Arrivals export refusals must not log at ERROR.
 *
 * The real arrivals handler runs (only `verifyJwt` is stubbed), so the
 * FORBIDDEN case is the exact refusal error intake picked up: an arrivals
 * helper role asking for a Stream export that `permitLeaderAdminArrivals`
 * does not admit. A refusal maps to 403 + WARN; a server failure stays 500 +
 * ERROR so real faults still reach error intake.
 */
import type { Driver } from 'neo4j-driver'
import { handleDownloadLambdaEvent } from './downloads-lambda'
import { verifyJwt } from '../utils/verify-jwt'

jest.mock('../utils/verify-jwt', () => ({
  verifyJwt: jest.fn(),
}))

const mockedVerifyJwt = verifyJwt as jest.MockedFunction<typeof verifyJwt>

const arrivalsEvent = (level = 'Stream') => ({
  path: `/downloads/arrivals/${level}/stream-1.json`,
  httpMethod: 'GET',
  headers: { authorization: 'Bearer token' },
  queryStringParameters: { arrivalDate: '2026-11-29' },
})

const brokenDriver = {
  session: () => {
    throw new Error('connection refused')
  },
} as unknown as Driver

describe('SYN-294 — handleDownloadLambdaEvent arrivals logging', () => {
  let warnSpy: jest.SpyInstance
  let errorSpy: jest.SpyInstance

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
    mockedVerifyJwt.mockReset()
  })

  it('logs a role refusal at WARN and returns 403', async () => {
    mockedVerifyJwt.mockReturnValue({
      userId: 'u1',
      roles: ['arrivalsCounterStream'],
    })

    const res = await handleDownloadLambdaEvent(
      arrivalsEvent(),
      brokenDriver,
      {},
      'secret'
    )

    expect(res.statusCode).toBe(403)
    expect(JSON.parse(res.body as string)).toEqual({
      error: 'You are not permitted to run this mutation',
    })
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledWith(
      '[downloads] Arrivals export failed:',
      'You are not permitted to run this mutation'
    )
  })

  it('logs a 400 validation refusal at WARN', async () => {
    mockedVerifyJwt.mockReturnValue({ userId: 'u1', roles: ['leaderStream'] })

    const res = await handleDownloadLambdaEvent(
      {
        ...arrivalsEvent(),
        queryStringParameters: { arrivalDate: 'not-a-date' },
      },
      brokenDriver,
      {},
      'secret'
    )

    expect(res.statusCode).toBe(400)
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('keeps a server failure at ERROR and returns 500', async () => {
    mockedVerifyJwt.mockReturnValue({ userId: 'u1', roles: ['leaderStream'] })

    const res = await handleDownloadLambdaEvent(
      arrivalsEvent(),
      brokenDriver,
      {},
      'secret'
    )

    expect(res.statusCode).toBe(500)
    expect(JSON.parse(res.body as string)).toEqual({ error: 'Download failed' })
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledWith(
      '[downloads] Arrivals export failed:',
      'connection refused'
    )
  })

  it('applies the same rule to the defaulters export', async () => {
    mockedVerifyJwt.mockReturnValue({
      userId: 'u1',
      roles: ['arrivalsCounterStream'],
    })

    const res = await handleDownloadLambdaEvent(
      {
        path: '/downloads/defaulters/Stream/stream-1.json',
        httpMethod: 'GET',
        headers: { authorization: 'Bearer token' },
      },
      brokenDriver,
      {},
      'secret'
    )

    expect(res.statusCode).toBe(403)
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledWith(
      '[downloads] Defaulters export failed:',
      'You are not permitted to run this mutation'
    )
  })
})
