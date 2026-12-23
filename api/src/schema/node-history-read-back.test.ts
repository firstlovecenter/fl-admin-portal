/**
 * The SYN-299 bug, in the custom mutations that return a church or a service
 * record rather than a member.
 *
 * CreateBacenta, CloseDownBacenta, ConfirmBanking, SetCouncilHRAmount,
 * UpdateBusPaymentDetails and SubmitBankingSlip each returned the row their
 * own write Cypher projected. @neo4j/graphql only fills `@cypher` and
 * relationship fields for operations it translates itself, so selecting a
 * non-null one (`history`, `bankingHistory`) failed with "Cannot return null
 * for non-nullable field ..." after the write had already committed.
 *
 * Like src/schema/member-history-read-back.test.ts, these run each mutation
 * through the schema the API serves (full SDL + root resolvers +
 * `formatError`) with no database, and pin that the node is read back
 * through the generated list query for its type, and that a missing or failed
 * read-back falls back to the write. One mutation per resolver file; every
 * other node-returning mutation is held to the same wrapper by
 * src/schema/node-read-back-coverage.test.ts.
 *
 * The last block covers MakeMemberInactive with a "duplicate" reason, which
 * deletes the member: it now answers with the member as it was just before
 * the delete instead of null.
 */
import { ApolloServer } from '@apollo/server'
import { Neo4jGraphQL } from '@neo4j/graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'
import { formatError } from '../resolvers/utils/error-reference'
import { RemoveServant } from '../resolvers/directory/make-remove-servants'
import {
  createBacenta,
  checkMemberHasNoActiveRelationships,
  removeDuplicateMember,
} from '../resolvers/cypher/resolver-cypher'
import {
  checkBacentaHasNoMembers,
  closeDownBacenta,
} from '../resolvers/cypher/close-church-cypher'
import treasury from '../resolvers/manual-banking/treasury-cypher'
import { setCouncilHRAmount } from '../resolvers/accounts/accounts-cypher'
import { updateBusPaymentDetails } from '../resolvers/arrivals/arrivals-cypher'
import { submitBankingSlip } from '../resolvers/banking/banking-cypher'

// Scope and per-church role checks have their own tests; here the caller is
// always in scope.
jest.mock('../resolvers/utils/scope-utils', () => ({
  ...jest.requireActual('../resolvers/utils/scope-utils'),
  assertChurchScope: jest.fn(),
  assertScopeViaMember: jest.fn(),
  assertScopeViaServiceRecord: jest.fn(),
}))
jest.mock('../resolvers/utils/assert-can', () => ({
  assertCan: jest.fn(),
}))
jest.mock('../resolvers/directory/make-remove-servants', () => ({
  ...jest.requireActual('../resolvers/directory/make-remove-servants'),
  RemoveServant: jest.fn(),
}))
jest.mock('../resolvers/utils/notify', () => ({
  ...jest.requireActual('../resolvers/utils/notify'),
  sendServantPromotionEmail: jest.fn(),
}))

const jwt = {
  userId: 'user_admin_1',
  roles: [
    'adminGovernorship',
    'adminCouncil',
    'adminStream',
    'adminCampus',
    'tellerStream',
    'leaderBacenta',
  ],
  allowedChurchIds: ['campus_1'],
  servantTrees: [],
}

// A driver record: rearrangeCypherObject reads keys/_fields, others get().
const record = (row: Record<string, unknown>) => ({
  keys: Object.keys(row),
  _fields: Object.values(row),
  get: (key: string) => row[key],
})

type ReadBack = Record<string, unknown> | null | 'fail'

// Every query goes through one `run`, so the test sees exactly which Cypher
// was sent. `writes` answers the resolver's own Cypher by identity; anything
// @neo4j/graphql translates (the read-back) starts with MATCH (this:Label).
const buildContext = (
  label: string,
  writes: Map<string, Record<string, unknown>[]>,
  readBack: ReadBack
) => {
  const run = jest.fn(async (cypher: string) => {
    if (cypher.includes('dbms.components')) {
      return { records: [['5.26.0', 'enterprise']] }
    }
    const rows = writes.get(cypher)
    if (rows) return { records: rows.map(record) }
    if (cypher.includes(`MATCH (this:${label})`)) {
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

let server: ApolloServer

beforeAll(async () => {
  const schema = await new Neo4jGraphQL({ typeDefs, resolvers }).getSchema()
  server = new ApolloServer({ schema, formatError })
}, 60000)

afterAll(async () => {
  await server?.stop()
})

beforeEach(() => {
  ;(RemoveServant as jest.Mock).mockResolvedValue(null)
})

const execute = async (
  query: string,
  variables: Record<string, unknown>,
  contextValue: unknown
) => {
  const response = await server.executeOperation(
    { query, variables },
    { contextValue: contextValue as any }
  )
  if (response.body.kind !== 'single') throw new Error('expected single')
  return response.body.singleResult
}

const NODE_ID = 'node_1'
const leader = {
  id: 'member_1',
  firstName: 'Test',
  lastName: 'Leader',
  email: null,
}

const historyRows = [
  { id: 'log_2', historyRecord: 'Second entry' },
  { id: 'log_1', historyRecord: 'First entry' },
]

type Case = {
  name: string
  // The type the mutation returns, and the label the read-back matches.
  label: string
  call: string
  varDefs: string
  variables: Record<string, unknown>
  // The resolver's own Cypher, answered with these rows.
  writes: [string, Record<string, unknown>[]][]
  // The write that proves the mutation ran.
  writeCypher: string
  // The failing selection and what the read-back returns for it.
  selection: string
  fragment: string
  readBackRow: Record<string, unknown>
  // Cypher the read-back must carry for the computed field.
  readCypherFragment: string
}

// Churches: history (with a variable), an alias and a fragment, the shape
// that failed for members.
const churchCase = (
  label: string
): Pick<
  Case,
  'label' | 'selection' | 'fragment' | 'readBackRow' | 'readCypherFragment'
> => ({
  label,
  selection: `{
    id
    title: name
    history(limit: $limit) {
      id
      historyRecord
    }
    ...Counted
  }`,
  fragment: `fragment Counted on ${label} { historyCount }`,
  readBackRow: {
    id: NODE_ID,
    title: 'Test',
    history: historyRows,
    historyCount: 2,
  },
  readCypherFragment: 'HAS_HISTORY|OLD_HISTORY',
})

const churchRow = { id: NODE_ID, name: 'Test' }

const cases: Case[] = [
  {
    name: 'CreateBacenta',
    ...churchCase('Bacenta'),
    call: `CreateBacenta(
      name: $name, governorshipId: $governorshipId, leaderId: $leaderId,
      meetingDay: $meetingDay
    )`,
    varDefs:
      '$name: String!, $governorshipId: ID!, $leaderId: ID!, $meetingDay: String!',
    variables: {
      name: 'Test',
      governorshipId: 'governorship_1',
      leaderId: leader.id,
      meetingDay: 'Friday',
    },
    writes: [
      [
        createBacenta,
        [
          {
            bacenta: churchRow,
            leader,
            governorship: { id: 'governorship_1', name: 'Test' },
          },
        ],
      ],
    ],
    writeCypher: createBacenta,
  },
  {
    name: 'CloseDownBacenta',
    ...churchCase('Governorship'),
    call: 'CloseDownBacenta(bacentaId: $bacentaId, leaderId: $leaderId)',
    varDefs: '$bacentaId: ID!, $leaderId: ID!',
    variables: { bacentaId: 'bacenta_1', leaderId: leader.id },
    writes: [
      [
        checkBacentaHasNoMembers,
        [{ name: 'Closed', memberCount: 0, hasGovernorship: true }],
      ],
      [closeDownBacenta, [{ governorship: { ...churchRow, bacentas: [] } }]],
    ],
    writeCypher: closeDownBacenta,
  },
  {
    name: 'ConfirmBanking',
    ...churchCase('Governorship'),
    call: 'ConfirmBanking(governorshipId: $governorshipId)',
    varDefs: '$governorshipId: ID!',
    variables: { governorshipId: NODE_ID },
    writes: [
      [
        treasury.formDefaultersCount,
        [{ defaulters: { low: 0 }, defaultersNames: [] }],
      ],
      [
        treasury.confirmBanking,
        [
          {
            governorship: { properties: churchRow },
            affectedCount: { low: 1 },
          },
        ],
      ],
    ],
    writeCypher: treasury.confirmBanking,
  },
  {
    name: 'SetCouncilHRAmount',
    ...churchCase('Council'),
    call: 'SetCouncilHRAmount(councilId: $councilId, amount: $amount)',
    varDefs: '$councilId: ID!, $amount: Float!',
    variables: { councilId: NODE_ID, amount: 100 },
    writes: [[setCouncilHRAmount, [{ council: { properties: churchRow } }]]],
    writeCypher: setCouncilHRAmount,
  },
  {
    name: 'UpdateBusPaymentDetails',
    ...churchCase('Bacenta'),
    call: `UpdateBusPaymentDetails(
      bacentaId: $bacentaId, mobileNetwork: $network, momoName: $momoName,
      momoNumber: $momoNumber
    )`,
    varDefs:
      '$bacentaId: ID!, $network: String!, $momoName: String!, $momoNumber: String!',
    variables: {
      bacentaId: NODE_ID,
      network: 'MTN',
      momoName: 'Test',
      momoNumber: '0000000000',
    },
    writes: [[updateBusPaymentDetails, [{ bacenta: churchRow }]]],
    writeCypher: updateBusPaymentDetails,
  },
  {
    name: 'SubmitBankingSlip',
    label: 'ServiceRecord',
    call: 'SubmitBankingSlip(serviceRecordId: $id, bankingSlip: $slip)',
    varDefs: '$id: ID!, $slip: String!',
    variables: { id: NODE_ID, slip: 'slip' },
    writes: [
      [
        submitBankingSlip,
        [{ record: { properties: { id: NODE_ID, bankingSlip: 'slip' } } }],
      ],
    ],
    writeCypher: submitBankingSlip,
    selection: `{
      id
      bankingHistory {
        id
        method
      }
      ...Slip
    }`,
    fragment: 'fragment Slip on ServiceRecord { bankingSlip }',
    readBackRow: {
      id: NODE_ID,
      bankingHistory: [{ id: 'bh_1', method: 'slip' }],
      bankingSlip: 'slip',
    },
    readCypherFragment: 'HAS_BANKING_HISTORY',
  },
]

const historyDocument = ({ call, varDefs, selection, fragment }: Case) => `
  mutation (${varDefs}${selection.includes('$limit') ? ', $limit: Int!' : ''}) {
    result: ${call} ${selection}
  }
  ${fragment}
`

const plainDocument = ({ call, varDefs }: Case) => `
  mutation (${varDefs}) {
    result: ${call} { id }
  }
`

describe.each(cases)('$name through the served schema', (testCase) => {
  const writes = new Map(testCase.writes)

  it('selecting a non-null computed field returns it, not a null error', async () => {
    const { calls, contextValue } = buildContext(
      testCase.label,
      writes,
      testCase.readBackRow
    )

    const result = await execute(
      historyDocument(testCase),
      testCase.selection.includes('$limit')
        ? { ...testCase.variables, limit: 5 }
        : testCase.variables,
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual(testCase.readBackRow)

    expect(calls(testCase.writeCypher)).toHaveLength(1)
    // Read back once, by id, through the generated query for the type,
    // carrying the computed field's Cypher (and the caller's `limit`).
    const reads = calls(`MATCH (this:${testCase.label})`)
    expect(reads).toHaveLength(1)
    const [readCypher, readParams] = reads[0] as unknown as [
      string,
      Record<string, unknown>,
    ]
    expect(readCypher).toContain(testCase.readCypherFragment)
    expect(Object.values(readParams)).toContain(NODE_ID)
  }, 30000)

  it('a node the read-back cannot see falls back to the write row', async () => {
    const { contextValue } = buildContext(testCase.label, writes, null)

    const result = await execute(
      plainDocument(testCase),
      testCase.variables,
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual({ id: NODE_ID })
  }, 30000)

  it('a failed read-back after the committed write still returns the node', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { contextValue } = buildContext(testCase.label, writes, 'fail')

    const result = await execute(
      plainDocument(testCase),
      testCase.variables,
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual({ id: NODE_ID })
    expect(warn).toHaveBeenCalledWith(
      `${testCase.name}: read-back failed, returning write row`,
      'read-back unavailable'
    )
  }, 30000)
})

describe('the history limit reaches the read-back', () => {
  it('passes the caller variable through to the @cypher statement', async () => {
    const [testCase] = cases
    const { calls, contextValue } = buildContext(
      testCase.label,
      new Map(testCase.writes),
      testCase.readBackRow
    )

    await execute(
      historyDocument(testCase),
      { ...testCase.variables, limit: 5 },
      contextValue
    )

    const [, readParams] = calls(`MATCH (this:${testCase.label})`)[0] as [
      string,
      Record<string, unknown>,
    ]
    expect(Object.values(readParams)).toContainEqual(
      expect.objectContaining({ low: 5, high: 0 })
    )
  }, 30000)
})

describe('MakeMemberInactive with a "duplicate" reason', () => {
  const MEMBER_ID = 'member_dup_1'
  // What removeDuplicateMember returns: the member's properties as they were
  // just before the delete.
  const snapshot = {
    id: MEMBER_ID,
    firstName: 'Test',
    lastName: 'Duplicate',
    phoneNumber: '0000000000',
  }

  const run = (rows: Record<string, unknown>[]) => {
    const writes = new Map<string, Record<string, unknown>[]>([
      [
        checkMemberHasNoActiveRelationships,
        [{ relationshipCount: { low: 0 }, activeRoles: [] }],
      ],
      [removeDuplicateMember, rows],
    ])
    // The member is gone, so the read-back finds nothing.
    return buildContext('Member', writes, null)
  }

  const document = `
    mutation ($id: ID!, $reason: String!) {
      MakeMemberInactive(id: $id, reason: $reason) { id firstName lastName }
    }
  `
  const variables = {
    id: MEMBER_ID,
    reason: 'Test Duplicate was deleted: Duplicate - entered twice',
  }

  it('answers with the member as it was before the delete', async () => {
    const { calls, contextValue } = run([{ member: snapshot }])

    const result = await execute(document, variables, contextValue)

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.MakeMemberInactive).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Duplicate',
    })
    expect(calls(removeDuplicateMember)).toHaveLength(1)
  }, 30000)

  it('still answers null when nothing matched', async () => {
    const { contextValue } = run([])

    const result = await execute(document, variables, contextValue)

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.MakeMemberInactive).toBeNull()
  }, 30000)

  it('takes the snapshot before the labels change and returns it after the delete', () => {
    const cypher = removeDuplicateMember
    const snapshotAt = cypher.indexOf('properties(member) AS snapshot')
    expect(snapshotAt).toBeGreaterThan(-1)
    expect(snapshotAt).toBeLessThan(cypher.indexOf('SET member:Inactive'))
    expect(cypher.indexOf('DETACH DELETE member')).toBeLessThan(
      cypher.indexOf('RETURN snapshot AS member')
    )
  })
})
