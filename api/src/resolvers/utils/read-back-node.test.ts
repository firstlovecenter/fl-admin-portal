/**
 * SYN-299: readBackNode answers a custom mutation's selection set by
 * re-reading the written node through the schema's list query. These tests
 * use a plain graphql-js schema shaped like the generated one, so they pin
 * the helper's own contract: id filter, variables, fragments, the
 * "not found" fallback, and error propagation. Aliases rely on
 * @neo4j/graphql's alias-aware field resolver, so they are pinned against the
 * real library in src/schema/reactivate-member-history.test.ts.
 */
import {
  buildSchema,
  graphql,
  GraphQLError,
  GraphQLResolveInfo,
  GraphQLSchema,
} from 'graphql'
import { readBackNode } from './read-back-node'

const sdl = `
  type HistoryLog { id: ID! }
  type Member {
    id: ID!
    name: String
    history(limit: Int! = 3): [HistoryLog!]!
  }
  input IdEq { eq: ID }
  input MemberWhere { id: IdEq }
  type Query { members(where: MemberWhere): [Member!]! }
  type Mutation { Reactivate(id: ID!): Member }
`

type Row = { id: string; name: string; logs: string[] }

const makeSchema = (
  rows: Row[],
  opts: { failRead?: boolean } = {}
): { schema: GraphQLSchema; seenWhere: unknown[] } => {
  const schema = buildSchema(sdl)
  const seenWhere: unknown[] = []

  schema.getQueryType()!.getFields().members.resolve = (_s, args) => {
    seenWhere.push(args.where)
    if (opts.failRead) throw new GraphQLError('read refused')
    return rows.filter((r) => r.id === args.where?.id?.eq)
  }
  schema.getMutationType()!.getFields().Reactivate.resolve = (
    _s,
    args,
    context,
    info: GraphQLResolveInfo
  ) => readBackNode(info, context, 'members', args.id)
  // Like @neo4j/graphql: the read computes history; once it is on the
  // object (the mutation's own pass) the field just reads it back.
  ;(schema.getType('Member') as any).getFields().history.resolve = (
    m: Row & { history?: unknown },
    args: { limit: number }
  ) => m.history ?? m.logs.slice(0, args.limit).map((id) => ({ id }))

  return { schema, seenWhere }
}

const rows: Row[] = [
  { id: 'm1', name: 'One', logs: ['l1', 'l2', 'l3', 'l4'] },
  { id: 'm2', name: 'Two', logs: [] },
]

describe('readBackNode (SYN-299)', () => {
  it('reads the node by id and answers nested fields with their variables', async () => {
    const { schema, seenWhere } = makeSchema(rows)

    const result = await graphql({
      schema,
      source: `mutation ($id: ID!, $n: Int!) {
        Reactivate(id: $id) { id history(limit: $n) { id } }
      }`,
      variableValues: { id: 'm1', n: 2 },
    })

    expect(result.errors).toBeUndefined()
    expect(result.data?.Reactivate).toEqual({
      id: 'm1',
      history: [{ id: 'l1' }, { id: 'l2' }],
    })
    expect(seenWhere).toEqual([{ id: { eq: 'm1' } }])
  })

  it('keeps fragments from the caller', async () => {
    const { schema } = makeSchema(rows)

    const result = await graphql({
      schema,
      source: `mutation {
        Reactivate(id: "m1") { name ...Logs }
      }
      fragment Logs on Member { history { id } }`,
    })

    expect(result.errors).toBeUndefined()
    expect(result.data?.Reactivate).toEqual({
      name: 'One',
      history: [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }],
    })
  })

  it('merges a response key selected more than once', async () => {
    const { schema } = makeSchema(rows)

    const result = await graphql({
      schema,
      source: `mutation {
        Reactivate(id: "m2") { id }
        Reactivate(id: "m2") { history { id } }
      }`,
    })

    expect(result.errors).toBeUndefined()
    expect(result.data?.Reactivate).toEqual({ id: 'm2', history: [] })
  })

  it('treats the id as a literal value, not document text', async () => {
    const { schema, seenWhere } = makeSchema(rows)
    const hostile = 'm1" } }) { id } __typename #'

    const result = await graphql({
      schema,
      source: `mutation ($id: ID!) { Reactivate(id: $id) { id } }`,
      variableValues: { id: hostile },
    })

    expect(result.errors).toBeUndefined()
    expect(result.data?.Reactivate).toBeNull()
    expect(seenWhere).toEqual([{ id: { eq: hostile } }])
  })

  it('returns null when no node matches, so the caller can fall back', async () => {
    const { schema } = makeSchema(rows)
    const info = {
      fieldNodes: [{ selectionSet: undefined }],
    } as unknown as GraphQLResolveInfo

    await expect(readBackNode(info, {}, 'members', 'm1')).resolves.toBeNull()

    const result = await graphql({
      schema,
      source: `mutation { Reactivate(id: "missing") { id } }`,
    })
    expect(result.data?.Reactivate).toBeNull()
  })

  it('surfaces a read error instead of returning partial data', async () => {
    const { schema } = makeSchema(rows, { failRead: true })

    const result = await graphql({
      schema,
      source: `mutation { Reactivate(id: "m1") { id } }`,
    })

    expect(result.data?.Reactivate).toBeNull()
    expect(result.errors?.[0].message).toBe('read refused')
    expect(result.errors?.[0].path).toEqual(['Reactivate'])
  })
})
