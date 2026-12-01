/**
 * SYN-294 — who may run the arrivals export.
 *
 * Runs the real `handleArrivalsDownload` (isAuth + assertArrivalsExportScope
 * + the export queries) against a stub driver, so the gate is checked end to
 * end: the Council Arrivals Payer downloads their own Council, a payer is
 * refused at Stream, the Stream Arrivals Counter is refused at every level,
 * and the scope check, which ignores counter and teller edges, still confines
 * an admitted payer to their own Council.
 */
import type { Driver } from 'neo4j-driver'
import type { Role } from '../utils/types'
import type { ArrivalsDownloadLevel } from './arrivals-cypher'
import { handleArrivalsDownload } from './arrivals-handler'

type Row = Record<string, unknown>

const record = (row: Row) => ({
  keys: Object.keys(row),
  get: (key: string) => row[key],
})

// Answers each query by its parameters: the church-scope check is the only
// one sent a `userId`, the church-name lookup the only one without
// `arrivalDate`. The detail / vehicle / summary queries come back empty.
const stubDriver = ({ inScope }: { inScope: boolean }) => {
  const run = jest.fn(async (_cypher: string, params: Row) => {
    if ('userId' in params) {
      return { records: inScope ? [record({ id: params.churchId })] : [] }
    }
    if (!('arrivalDate' in params)) {
      return { records: [record({ name: 'Test Council' })] }
    }
    return { records: [] }
  })
  const session = jest.fn(() => ({
    executeRead: (work: (tx: { run: typeof run }) => unknown) => work({ run }),
    close: jest.fn().mockResolvedValue(undefined),
  }))
  return { driver: { session } as unknown as Driver, run, session }
}

const download = (
  driver: Driver,
  level: ArrivalsDownloadLevel,
  roles: Role[]
) =>
  handleArrivalsDownload({
    driver,
    level,
    churchId: 'council-1',
    arrivalDate: '2026-11-29',
    targetLevel: null,
    roles,
    userId: 'payer-1',
  })

describe('handleArrivalsDownload role gate (SYN-294)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('lets the Council Arrivals Payer download their own Council', async () => {
    const { driver, run } = stubDriver({ inScope: true })

    const payload = await download(driver, 'Council', ['arrivalsPayerCouncil'])

    expect(payload).toMatchObject({
      level: 'Council',
      churchId: 'council-1',
      churchName: 'Test Council',
      detail: [],
      vehicles: [],
    })
    // The church-scope check ran for the payer on the requested Council.
    expect(run).toHaveBeenCalledWith(expect.any(String), {
      churchId: 'council-1',
      userId: 'payer-1',
    })
  })

  it('still confines the payer to their own Council via the church-scope check', async () => {
    const { driver, run } = stubDriver({ inScope: false })

    await expect(
      download(driver, 'Council', ['arrivalsPayerCouncil'])
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } })
    // Refused after the scope check — no export query ran.
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each(['Stream', 'Governorship'] as const)(
    'refuses the payer at %s before touching the database',
    async (level) => {
      const { driver, session } = stubDriver({ inScope: true })

      await expect(
        download(driver, level, ['arrivalsPayerCouncil'])
      ).rejects.toThrow('You are not permitted to run this mutation')
      expect(session).not.toHaveBeenCalled()
    }
  )

  it.each(['Governorship', 'Council', 'Stream', 'Campus'] as const)(
    'refuses the Stream Arrivals Counter at %s',
    async (level) => {
      const { driver, session } = stubDriver({ inScope: true })

      await expect(
        download(driver, level, ['arrivalsCounterStream'])
      ).rejects.toThrow('You are not permitted to run this mutation')
      expect(session).not.toHaveBeenCalled()
    }
  )

  it('still admits a Council leader as before', async () => {
    const { driver } = stubDriver({ inScope: true })

    await expect(
      download(driver, 'Council', ['leaderCouncil'])
    ).resolves.toMatchObject({ churchName: 'Test Council' })
  })

  // The security-review case: payer of Council A + counter of Stream S asks
  // for Council B in S. `isAuth` passes on the payer role, so only the scope
  // check stands between them and Council B — it must not count the counter
  // edge, and its refusal must stop every export query.
  it('scopes a payer who also counts for a Stream without the counter edge', async () => {
    const { driver, run } = stubDriver({ inScope: false })

    await expect(
      download(driver, 'Council', [
        'arrivalsPayerCouncil',
        'arrivalsCounterStream',
      ])
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } })

    expect(run).toHaveBeenCalledTimes(1)
    const [scopeCypher, scopeParams] = run.mock.calls[0]
    expect(scopeParams).toEqual({ churchId: 'council-1', userId: 'payer-1' })
    expect(scopeCypher).toContain('IS_ARRIVALS_PAYER_FOR')
    expect(scopeCypher).not.toContain('COUNTS_ARRIVALS_FOR')
    expect(scopeCypher).not.toContain('IS_TELLER_FOR')
  })
})
