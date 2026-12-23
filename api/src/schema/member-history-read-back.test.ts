/**
 * The SYN-299 bug, in the other custom resolvers that return a Member.
 *
 * Each of these mutations returned the plain map its own write Cypher
 * projected (or a hand-built object for the Apollo cache, for the servant
 * mutations). @neo4j/graphql only fills `@cypher` and relationship fields for
 * operations it translates itself, so selecting the non-null `history` failed
 * with "Cannot return null for non-nullable field Member.history." after the
 * write had already committed.
 *
 * Like src/schema/reactivate-member-history.test.ts, these tests run each
 * mutation through the schema the API serves (full SDL + root resolvers +
 * `formatError`) with no database, and pin that the member is read back
 * through the generated `members` query so the whole selection set is
 * answered, and that a missing or failed read-back falls back to the write.
 */
import { ApolloServer } from '@apollo/server'
import { Neo4jGraphQL } from '@neo4j/graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'
import { formatError } from '../resolvers/utils/error-reference'
import {
  MakeServant,
  RemoveServant,
} from '../resolvers/directory/make-remove-servants'

// The servant mutations' own write paths are covered by their unit tests;
// here they only need to hand back the cache-shaped member they build.
jest.mock('../resolvers/directory/make-remove-servants', () => ({
  ...jest.requireActual('../resolvers/directory/make-remove-servants'),
  MakeServant: jest.fn(),
  RemoveServant: jest.fn(),
}))
jest.mock('../resolvers/utils/notify', () => ({
  ...jest.requireActual('../resolvers/utils/notify'),
  sendServantPromotionEmail: jest.fn(),
}))

const MEMBER_ID = 'member_1'
const BACENTA_ID = 'bacenta_1'

const jwt = {
  userId: 'user_admin_1',
  roles: ['adminCampus', 'adminStream', 'arrivalsAdminCampus'],
  allowedChurchIds: ['campus_1'],
  servantTrees: [],
}

const writeRow = {
  id: MEMBER_ID,
  firstName: 'Test',
  middleName: null,
  lastName: 'Member',
  email: null,
  phoneNumber: '0000000000',
  whatsappNumber: '0000000000',
  pictureUrl: 'picture',
}

const historyRows = [
  { id: 'log_2', historyRecord: 'Second entry' },
  { id: 'log_1', historyRecord: 'First entry' },
]

// What the generated `members` read returns for HISTORY_SELECTION below.
const readBackRow = {
  id: MEMBER_ID,
  surname: 'Member',
  history: historyRows,
  historyCount: 2,
}

// The failing shape: history (with a variable), an alias and a fragment.
const HISTORY_SELECTION = `{
  id
  surname: lastName
  history(limit: $limit) {
    id
    historyRecord
  }
  ...Counted
}`
const COUNTED = `fragment Counted on Member { historyCount }`

type ReadBack = Record<string, unknown> | null | 'fail'

// A driver-shaped stub, as in the SYN-299 test: every query goes through one
// `run` so the test can see exactly which Cypher was sent.
const buildContext = (readBack: ReadBack) => {
  const run = jest.fn(async (cypher: string) => {
    if (cypher.includes('dbms.components')) {
      return { records: [['5.26.0', 'enterprise']] }
    }
    // assertChurchScope / assertScopeViaMember: the caller is in scope.
    if (
      cypher.includes('RETURN church.id AS id') ||
      cypher.includes('RETURN member.id AS id')
    ) {
      return { records: [{ get: () => MEMBER_ID }] }
    }
    // CreateMember: no inactive member and no duplicate to collide with.
    if (cypher.includes('count(member) AS count')) {
      return { records: [{ keys: ['count', 'id'], _fields: [0, null] }] }
    }
    if (cypher.includes('member IS NOT NULL AS predicate')) {
      return {
        records: [{ keys: ['predicate', 'member'], _fields: [false, null] }],
      }
    }
    // MakeMemberInactive: no active roles block the deactivation.
    if (cypher.includes('AS relationshipCount')) {
      return {
        records: [
          {
            keys: ['relationshipCount', 'activeRoles'],
            _fields: [{ low: 0 }, []],
          },
        ],
      }
    }
    // The writes. Map-projection writes come back as a row; node writes
    // (UpdateMemberBacenta, SetMemberStickyNote, MakeMemberInactive) as a node.
    if (
      cypher.includes('was registered on') ||
      cypher.includes('Details were updated')
    ) {
      return { records: [{ keys: ['member'], _fields: [writeRow] }] }
    }
    if (cypher.includes('apoc.create.removeLabels')) {
      return {
        records: [{ keys: ['member'], _fields: [{ properties: writeRow }] }],
      }
    }
    if (
      cypher.includes('MERGE (member)-[:BELONGS_TO]-> (bacenta)') ||
      cypher.includes('SET member.stickyNote')
    ) {
      return { records: [{ get: () => ({ properties: writeRow }) }] }
    }
    // UpdateMemberDetails' contact collision pre-check: no clash.
    if (cypher.includes('member.id <> $id')) {
      return { records: [] }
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

let server: ApolloServer

beforeAll(async () => {
  const schema = await new Neo4jGraphQL({ typeDefs, resolvers }).getSchema()
  server = new ApolloServer({ schema, formatError })
}, 60000)

afterAll(async () => {
  await server?.stop()
})

beforeEach(() => {
  // A cache-shaped servant row, like parseForCache builds: no history.
  ;(MakeServant as jest.Mock).mockResolvedValue({
    ...writeRow,
    leadsBacenta: [{ id: BACENTA_ID, name: 'Test' }],
  })
  ;(RemoveServant as jest.Mock).mockResolvedValue({ ...writeRow })
})

afterEach(() => {
  jest.restoreAllMocks()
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

type Case = {
  name: string
  // The mutation field with its arguments, e.g. `X(id: $id)`.
  call: string
  // Extra variable declarations and values the call needs.
  varDefs: string
  variables: Record<string, unknown>
  // Cypher fragment that proves the write ran.
  writeFragment?: string
}

const memberDetails = {
  firstName: 'Test',
  lastName: 'Member',
  phoneNumber: '0000000000',
  whatsappNumber: '0000000000',
  maritalStatus: 'Single',
  gender: 'Male',
  bacenta: BACENTA_ID,
  pictureUrl: 'picture',
}

const cases: Case[] = [
  {
    name: 'CreateMember',
    call: `CreateMember(
      firstName: $firstName, lastName: $lastName, phoneNumber: $phoneNumber,
      whatsappNumber: $whatsappNumber, dob: $dob, maritalStatus: $maritalStatus,
      gender: $gender, visitationArea: $visitationArea, bacenta: $bacenta,
      pictureUrl: $pictureUrl
    )`,
    varDefs: `$firstName: String!, $lastName: String!, $phoneNumber: String!,
      $whatsappNumber: String!, $dob: String!, $maritalStatus: String!,
      $gender: String!, $visitationArea: String!, $bacenta: String!,
      $pictureUrl: String!`,
    variables: { ...memberDetails, dob: '2000-01-01', visitationArea: 'Area' },
    writeFragment: 'was registered on',
  },
  {
    name: 'UpdateMemberDetails',
    call: `UpdateMemberDetails(
      id: $id, firstName: $firstName, lastName: $lastName,
      phoneNumber: $phoneNumber, whatsappNumber: $whatsappNumber,
      maritalStatus: $maritalStatus, gender: $gender, bacenta: $bacenta,
      pictureUrl: $pictureUrl
    )`,
    varDefs: `$id: ID!, $firstName: String!, $lastName: String!,
      $phoneNumber: String!, $whatsappNumber: String, $maritalStatus: String!,
      $gender: String!, $bacenta: String!, $pictureUrl: String!`,
    variables: { ...memberDetails, id: MEMBER_ID },
    writeFragment: 'Details were updated',
  },
  {
    name: 'UpdateMemberBacenta',
    call: 'UpdateMemberBacenta(memberId: $memberId, bacentaId: $bacentaId)',
    varDefs: '$memberId: ID!, $bacentaId: ID!',
    variables: { memberId: MEMBER_ID, bacentaId: BACENTA_ID },
    writeFragment: 'MERGE (member)-[:BELONGS_TO]-> (bacenta)',
  },
  {
    name: 'SetMemberStickyNote',
    call: 'SetMemberStickyNote(memberId: $memberId, stickyNote: $note)',
    varDefs: '$memberId: ID!, $note: String!',
    variables: { memberId: MEMBER_ID, note: 'note' },
    writeFragment: 'SET member.stickyNote',
  },
  {
    name: 'MakeMemberInactive',
    call: 'MakeMemberInactive(id: $id, reason: $reason)',
    varDefs: '$id: ID!, $reason: String!',
    variables: { id: MEMBER_ID, reason: 'Moved away' },
    writeFragment: 'apoc.create.removeLabels',
  },
  // Servant mutations: one per place they are wired up.
  {
    name: 'MakeBacentaLeader',
    call: 'MakeBacentaLeader(leaderId: $leaderId, bacentaId: $bacentaId)',
    varDefs: '$leaderId: ID!, $bacentaId: ID!',
    variables: { leaderId: MEMBER_ID, bacentaId: BACENTA_ID },
  },
  {
    name: 'RemoveCouncilLeader',
    call: `RemoveCouncilLeader(
      leaderId: $leaderId, newLeaderId: $newLeaderId, councilId: $councilId
    )`,
    varDefs: '$leaderId: ID!, $newLeaderId: ID!, $councilId: ID!',
    variables: {
      leaderId: MEMBER_ID,
      newLeaderId: 'member_2',
      councilId: 'council_1',
    },
  },
  {
    name: 'MakeStreamArrivalsCounter',
    call: `MakeStreamArrivalsCounter(
      arrivalsCounterId: $counterId, streamId: $streamId
    )`,
    varDefs: '$counterId: ID!, $streamId: ID!',
    variables: { counterId: MEMBER_ID, streamId: 'stream_1' },
  },
  {
    name: 'MakeStreamTeller',
    call: 'MakeStreamTeller(tellerId: $tellerId, streamId: $streamId)',
    varDefs: '$tellerId: ID!, $streamId: ID!',
    variables: { tellerId: MEMBER_ID, streamId: 'stream_1' },
  },
]

const historyDocument = ({ call, varDefs }: Case) => `
  mutation (${varDefs}, $limit: Int!) {
    result: ${call} ${HISTORY_SELECTION}
  }
  ${COUNTED}
`

const plainDocument = ({ call, varDefs }: Case) => `
  mutation (${varDefs}) {
    result: ${call} { id firstName lastName }
  }
`

describe.each(cases)('$name through the served schema', (testCase) => {
  it('selecting history returns the member history, not a null error', async () => {
    const { calls, contextValue } = buildContext(readBackRow)

    const result = await execute(
      historyDocument(testCase),
      { ...testCase.variables, limit: 5 },
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual(readBackRow)

    if (testCase.writeFragment) {
      expect(calls(testCase.writeFragment)).toHaveLength(1)
    }
    // The member was read back once, by id, through the generated query,
    // carrying the history @cypher statement and the caller's `limit`.
    const reads = calls('MATCH (this:Member)')
    expect(reads).toHaveLength(1)
    const [readCypher, readParams] = reads[0] as unknown as [
      string,
      Record<string, unknown>,
    ]
    expect(readCypher).toContain('HAS_HISTORY|OLD_HISTORY')
    expect(Object.values(readParams)).toContain(MEMBER_ID)
    expect(Object.values(readParams)).toContainEqual(
      expect.objectContaining({ low: 5, high: 0 })
    )
  }, 30000)

  it('a member the read-back cannot see falls back to the write row', async () => {
    const { contextValue } = buildContext(null)

    const result = await execute(
      plainDocument(testCase),
      testCase.variables,
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
    })
  }, 30000)

  it('a failed read-back after the committed write still returns the member', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { contextValue } = buildContext('fail')

    const result = await execute(
      plainDocument(testCase),
      testCase.variables,
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.result).toEqual({
      id: MEMBER_ID,
      firstName: 'Test',
      lastName: 'Member',
    })
    expect(warn).toHaveBeenCalledWith(
      `${testCase.name}: read-back failed, returning write row`,
      'read-back unavailable'
    )
  }, 30000)
})

describe('fields built from unselected scalars', () => {
  it('fullName is right when firstName and lastName are not selected', async () => {
    // The generated read projects what fullName requires; the mutation then
    // resolves fullName again on the result, which needs those scalars too.
    const { contextValue } = buildContext({
      fullName: 'Test Member',
      firstName: 'Test',
      lastName: 'Member',
    })

    const result = await execute(
      `mutation ($memberId: ID!, $note: String!) {
        SetMemberStickyNote(memberId: $memberId, stickyNote: $note) { fullName }
      }`,
      { memberId: MEMBER_ID, note: 'note' },
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.SetMemberStickyNote).toEqual({
      fullName: 'Test Member',
    })
  }, 30000)
})

describe('servant removal that returns nothing', () => {
  it('still returns null, with no read-back', async () => {
    ;(RemoveServant as jest.Mock).mockResolvedValue(null)
    const { calls, contextValue } = buildContext(readBackRow)

    const result = await execute(
      `mutation ($leaderId: ID!, $newLeaderId: ID!, $councilId: ID!) {
        RemoveCouncilLeader(
          leaderId: $leaderId, newLeaderId: $newLeaderId, councilId: $councilId
        ) { id }
      }`,
      { leaderId: MEMBER_ID, newLeaderId: 'member_2', councilId: 'council_1' },
      contextValue
    )

    expect(result.errors).toBeUndefined()
    expect((result.data as any)?.RemoveCouncilLeader).toBeNull()
    expect(calls('MATCH (this:Member)')).toHaveLength(0)
  }, 30000)
})
