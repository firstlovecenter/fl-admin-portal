/**
 * SYN-299: `ReactivateMemberToBacenta { history { … } }` failed with
 * "Cannot return null for non-nullable field Member.history."
 *
 * The mutation is a custom JS resolver. It returned the plain map its write
 * Cypher projected, and @neo4j/graphql only fills `@cypher` and relationship
 * fields (history, historyCount, bacenta.leader, …) for operations it
 * translates itself, so every field the map did not carry resolved to null.
 * The write had already committed, so the member was reactivated but the
 * caller saw an error.
 *
 * These tests run the mutation through the schema the API serves (full SDL +
 * root resolvers + `formatError`) with no database, and pin that the member
 * is read back through the generated `members` query, so the whole selection
 * set is answered.
 */
import { ApolloServer } from '@apollo/server'
import { Neo4jGraphQL } from '@neo4j/graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'
import { formatError } from '../resolvers/utils/error-reference'

const MEMBER_ID = 'member_inactive_1'
const BACENTA_ID = 'bacenta_1'

// The FE's document (web-react-ts/src/pages/directory/update/UpdateMutations.ts).
const FE_DOCUMENT = `
  mutation ReactivateMemberToBacenta($memberId: ID!, $bacentaId: ID!) {
    ReactivateMemberToBacenta(memberId: $memberId, bacentaId: $bacentaId) {
      id
      firstName
      lastName
      bacenta {
        id
        name
      }
    }
  }
`

// The shape of the failing request: an unnamed operation selecting history.
const HISTORY_DOCUMENT = `
  mutation ($memberId: ID!, $bacentaId: ID!, $limit: Int!) {
    ReactivateMemberToBacenta(memberId: $memberId, bacentaId: $bacentaId) {
      id
      surname: lastName
      history(limit: $limit) {
        id
        historyRecord
      }
      ...Counted
      bacentaAlias: bacenta {
        id
      }
    }
  }
  fragment Counted on Member {
    historyCount
  }
`

const variables = { memberId: MEMBER_ID, bacentaId: BACENTA_ID }

const jwt = {
  userId: 'user_admin_1',
  roles: ['adminCouncil'],
  allowedChurchIds: ['council_1'],
  servantTrees: [],
}

const reactivatedMember = {
  id: MEMBER_ID,
  firstName: 'Test',
  middleName: null,
  lastName: 'Member',
  email: null,
  phoneNumber: null,
  whatsappNumber: '0000000000',
  bacenta: { id: BACENTA_ID, name: 'Test' },
}

const historyRows = [
  { id: 'log_2', historyRecord: 'Test Member was reactivated' },
  { id: 'log_1', historyRecord: 'Test Member was deactivated' },
]

let server: ApolloServer

beforeAll(async () => {
  const schema = await new Neo4jGraphQL({ typeDefs, resolvers }).getSchema()
  server = new ApolloServer({ schema, formatError })
}, 60000)

afterAll(async () => {
  await server?.stop()
})

// A driver-shaped stub: every query, whichever session method sends it, goes
// through one `run` so the test can see exactly which Cypher was sent.
// `readBack` is the row @neo4j/graphql's generated `members` read returns.
const buildContext = (readBack: Record<string, unknown> | null | 'fail') => {
  const run = jest.fn(async (cypher: string) => {
    // @neo4j/graphql's one-off `dbms.components` version probe.
    if (cypher.includes('dbms.components')) {
      return { records: [['5.26.0', 'enterprise']] }
    }
    // assertChurchScope: the caller covers the destination bacenta.
    if (cypher.includes('RETURN church.id AS id')) {
      return { records: [{ get: () => BACENTA_ID }] }
    }
    // The reactivate write (resolver-cypher.ts reactivateMemberToBacenta).
    if (cypher.includes('was reactivated on')) {
      return {
        records: [{ keys: ['member'], _fields: [reactivatedMember] }],
      }
    }
    // Anything @neo4j/graphql translates itself (the `members` read-back).
    if (cypher.includes('MATCH (this:Member)')) {
      if (readBack === 'fail') throw new Error('read-back unavailable')
      return {
        records: readBack ? [{ toObject: () => ({ this: readBack }) }] : [],
        summary: { counters: { updates: () => ({}) } },
      }
    }
    return { records: [] }
  })
  const tx = { run }
  const session = {
    run,
    executeRead: (work: (t: typeof tx) => unknown) => work(tx),
    executeWrite: (work: (t: typeof tx) => unknown) => work(tx),
    close: jest.fn(),
  }
  const calls = (fragment: string) =>
    run.mock.calls.filter(([cypher]) => String(cypher).includes(fragment))
  return {
    calls,
    contextValue: { jwt, executionContext: { session: () => session } },
  }
}

const execute = async (
  query: string,
  vars: Record<string, unknown>,
  contextValue: unknown
) => {
  const response = await server.executeOperation(
    { query, variables: vars },
    { contextValue: contextValue as any }
  )
  if (response.body.kind !== 'single') throw new Error('expected single')
  return response.body.singleResult
}

describe('SYN-299 — ReactivateMemberToBacenta through the served schema', () => {
  it('SYN-299: selecting history returns the member history, not a null error', async () => {
    const { calls, contextValue } = buildContext({
      id: MEMBER_ID,
      surname: 'Member',
      history: historyRows,
      historyCount: 2,
      bacentaAlias: { id: BACENTA_ID },
    })

    const result = await execute(
      HISTORY_DOCUMENT,
      { ...variables, limit: 5 },
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.ReactivateMemberToBacenta).toEqual({
      id: MEMBER_ID,
      surname: 'Member',
      history: historyRows,
      historyCount: 2,
      bacentaAlias: { id: BACENTA_ID },
    })

    // The write ran once, then the member was read back by id through the
    // generated query, carrying the history @cypher statement and the
    // caller's `limit` variable.
    expect(calls('was reactivated on')).toHaveLength(1)
    const reads = calls('MATCH (this:Member)')
    expect(reads).toHaveLength(1)
    const [readCypher, readParams] = reads[0] as unknown as [
      string,
      Record<string, unknown>,
    ]
    expect(readCypher).toContain('HAS_HISTORY|OLD_HISTORY')
    expect(Object.values(readParams)).toContain(MEMBER_ID)
    // history(limit: $limit) arrives as a Neo4j integer parameter.
    expect(Object.values(readParams)).toContainEqual(
      expect.objectContaining({ low: 5, high: 0 })
    )
  }, 30000)

  it("SYN-299: the FE's document still returns the reactivated member", async () => {
    const { calls, contextValue } = buildContext({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
      bacenta: { id: BACENTA_ID, name: 'Test' },
    })

    const result = await execute(FE_DOCUMENT, variables, contextValue)

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.ReactivateMemberToBacenta).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
      bacenta: { id: BACENTA_ID, name: 'Test' },
    })
    expect(calls('was reactivated on')).toHaveLength(1)
  }, 30000)

  it('SYN-299: a member the read-back cannot see falls back to the write row', async () => {
    const { contextValue } = buildContext(null)

    const result = await execute(FE_DOCUMENT, variables, contextValue)

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.ReactivateMemberToBacenta).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
      bacenta: { id: BACENTA_ID, name: 'Test' },
    })
  }, 30000)

  it('SYN-299: a failed read-back after the committed write still returns the member', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { calls, contextValue } = buildContext('fail')

    const result = await execute(FE_DOCUMENT, variables, contextValue)

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.ReactivateMemberToBacenta).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
      bacenta: { id: BACENTA_ID, name: 'Test' },
    })
    expect(calls('was reactivated on')).toHaveLength(1)
  }, 30000)
})
