import { assertArrivalsExportScope, assertChurchScope } from './scope-utils'

/**
 * SYN-253 — a failed church-scope check is a permission refusal the user
 * sees as FORBIDDEN, not a server failure. Its diagnostic line goes to WARN
 * so CloudWatch ERROR stays for real failures (SYN-230, SYN-250/251).
 */
const contextWithRows = (rows: number) => {
  const session = {
    executeRead: jest.fn().mockResolvedValue({
      records: Array.from({ length: rows }, () => ({})),
    }),
    close: jest.fn().mockResolvedValue(undefined),
  }
  return {
    session,
    context: {
      jwt: { userId: 'user_1' },
      executionContext: { session: () => session },
    } as never,
  }
}

describe('assertChurchScope logging (SYN-253)', () => {
  let errorSpy: jest.SpyInstance
  let warnSpy: jest.SpyInstance

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  it('SYN-253: logs a failed scope check at warn and refuses with FORBIDDEN', async () => {
    const { context, session } = contextWithRows(0)

    await expect(assertChurchScope(context, 'church_1')).rejects.toMatchObject(
      { extensions: { code: 'FORBIDDEN' } }
    )
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0][0]).toBe('❌ Church-scope check failed')
    expect(session.close).toHaveBeenCalled()
  })

  it('SYN-253: logs nothing when the caller is in scope', async () => {
    const { context } = contextWithRows(1)

    await expect(assertChurchScope(context, 'church_1')).resolves.toBeUndefined()
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
  })
})

/**
 * SYN-294 — the arrivals export's own scope check. The any-edge
 * `assertChurchScope` let a member who pays for Council A and counts for
 * Stream S export every Council in S (payer role for `isAuth`, counter edge
 * for scope). Checked on the Cypher text, as no database runs in Jest.
 */
const contextCapturingCypher = (rows: number) => {
  const run = jest.fn().mockResolvedValue({
    records: Array.from({ length: rows }, () => ({})),
  })
  const session = {
    executeRead: jest.fn((work: (tx: { run: typeof run }) => unknown) =>
      work({ run })
    ),
    close: jest.fn().mockResolvedValue(undefined),
  }
  return {
    run,
    context: {
      jwt: { userId: 'user_1' },
      executionContext: { session: () => session },
    } as never,
  }
}

const exportScopeCypher = async (): Promise<string> => {
  const { context, run } = contextCapturingCypher(1)
  await assertArrivalsExportScope(context, 'council_1')
  return run.mock.calls[0][0] as string
}

describe('assertArrivalsExportScope (SYN-294)', () => {
  let warnSpy: jest.SpyInstance

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warnSpy.mockRestore()
  })

  it('never counts a counter or teller edge', async () => {
    const cypher = await exportScopeCypher()

    expect(cypher).not.toContain('COUNTS_ARRIVALS_FOR')
    expect(cypher).not.toContain('IS_TELLER_FOR')
  })

  it('counts leader, admin and arrivals-admin edges on the church or an ancestor', async () => {
    const cypher = await exportScopeCypher()

    expect(cypher).toMatch(
      /\(church\)<-\[:HAS\*0\.\.6\]-\(scoped\)\s*<-\[:LEADS\|DEPUTY_LEADS\|IS_ADMIN_FOR\|DOES_ARRIVALS_FOR\]-\(:Active:Member \{id: \$userId\}\)/
    )
  })

  it('counts the payer edge only on the requested Council itself', async () => {
    const cypher = await exportScopeCypher()

    expect(cypher).toMatch(
      /church:Council\s+AND EXISTS \{\s*MATCH \(church\)<-\[:IS_ARRIVALS_PAYER_FOR\]-\(:Active:Member \{id: \$userId\}\)\s*\}/
    )
    // Never through an ancestor walk, which would reach other Councils.
    expect(cypher).not.toMatch(/HAS\*[^\]]*\][^}]*IS_ARRIVALS_PAYER_FOR/)
  })

  it('anchors on the requested church and requires a qualifying edge for it', async () => {
    const cypher = await exportScopeCypher()

    // An unanchored MATCH, or an OR in place of this AND, would let any
    // qualifying edge anywhere open any church.
    expect(cypher).toMatch(/MATCH \(church \{id: \$churchId\}\)/)
    expect(cypher).toMatch(
      /WHERE any\(l IN labels\(church\) WHERE l IN \[[^\]]+\]\)\s+AND \(\s*EXISTS \{/
    )
  })

  it('admits on either branch, so leaders and admins need no payer edge', async () => {
    const cypher = await exportScopeCypher()

    // OR, not AND: an AND here would refuse every leader, admin and arrivals
    // admin who is not also that Council's payer.
    expect(cypher).toMatch(/\}\s*OR\s*\(\s*church:Council\s+AND EXISTS/)
  })

  it('binds the church and the caller as parameters', async () => {
    const { context, run } = contextCapturingCypher(1)

    await expect(
      assertArrivalsExportScope(context, 'council_1')
    ).resolves.toBeUndefined()
    expect(run.mock.calls[0][1]).toEqual({
      churchId: 'council_1',
      userId: 'user_1',
    })
  })

  it('refuses with FORBIDDEN, logged at WARN, when no edge qualifies', async () => {
    const { context } = contextCapturingCypher(0)

    await expect(
      assertArrivalsExportScope(context, 'council_1')
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } })
    expect(warnSpy.mock.calls[0][0]).toBe('❌ Church-scope check failed')
  })

  it('refuses without a churchId before querying', async () => {
    const { context, run } = contextCapturingCypher(1)

    await expect(assertArrivalsExportScope(context, '')).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('is narrower than the any-edge check the other resolvers keep', async () => {
    const { context, run } = contextCapturingCypher(1)
    await assertChurchScope(context, 'council_1')
    const anyEdge = run.mock.calls[0][0] as string

    expect(anyEdge).toContain('COUNTS_ARRIVALS_FOR')
    expect(await exportScopeCypher()).not.toBe(anyEdge)
  })
})
