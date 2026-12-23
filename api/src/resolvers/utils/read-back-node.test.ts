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
import {
  READ_BACK_LIST_FIELD,
  readBackNode,
  readBackOrWritten,
  withMemberReadBack,
  withReadBack,
} from './read-back-node'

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

describe('readBackOrWritten', () => {
  const info = (schema: GraphQLSchema, source: string) =>
    new Promise<GraphQLResolveInfo>((resolve) => {
      schema.getMutationType()!.getFields().Reactivate.resolve = (
        _s,
        _a,
        _c,
        i
      ) => {
        resolve(i)
        return null
      }
      graphql({ schema, source })
    })

  it('fills in from the read-back what the write row does not have', async () => {
    const { schema } = makeSchema(rows)
    const i = await info(schema, 'mutation { Reactivate(id: "m1") { name } }')

    await expect(
      readBackOrWritten(i, {}, 'members', { id: 'm1' }, 'X')
    ).resolves.toEqual({ id: 'm1', name: 'One' })
  })

  it('keeps the values the write set when the read-back disagrees (a stale read)', async () => {
    const { schema } = makeSchema(rows)
    const i = await info(
      schema,
      'mutation { Reactivate(id: "m1") { name history { id } } }'
    )

    // name: the read says 'One', the write just set 'new', and a cleared
    // value stays cleared. A list on the write row (a cache-shaped partial
    // list) gives way to the read.
    await expect(
      readBackOrWritten(
        i,
        {},
        'members',
        { id: 'm1', name: 'new', note: null, history: [{ id: 'partial' }] },
        'X'
      )
    ).resolves.toEqual({
      id: 'm1',
      name: 'new',
      note: null,
      history: [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }],
    })
  })

  it('reads back a driver Node row by its properties id', async () => {
    const { schema, seenWhere } = makeSchema(rows)
    const i = await info(schema, 'mutation { Reactivate(id: "m1") { name } }')
    const node = { identity: 1, labels: ['Member'], properties: { id: 'm1' } }

    // The read-back lands on the node's properties, not the Node wrapper.
    await expect(
      readBackOrWritten(i, {}, 'members', node, 'X')
    ).resolves.toEqual({ id: 'm1', name: 'One' })
    expect(seenWhere).toEqual([{ id: { eq: 'm1' } }])

    // Nothing found: the Node's plain properties come back, which GraphQL can
    // resolve (the Node wrapper itself has no `id` to answer with).
    const missing = { ...node, properties: { id: 'missing' } }
    await expect(
      readBackOrWritten(i, {}, 'members', missing, 'X')
    ).resolves.toBe(missing.properties)
  })

  it('returns the write row when nothing can be read back', async () => {
    const { schema, seenWhere } = makeSchema(rows)
    const i = await info(schema, 'mutation { Reactivate(id: "m1") { name } }')
    const written = { id: 'missing', name: 'old' }

    await expect(
      readBackOrWritten(i, {}, 'members', written, 'X')
    ).resolves.toBe(written)
    // No info (a direct call) or no id: no read is attempted.
    await expect(
      readBackOrWritten(undefined, {}, 'members', written, 'X')
    ).resolves.toBe(written)
    await expect(
      readBackOrWritten(i, {}, 'members', null, 'X')
    ).resolves.toBeNull()
    await expect(
      readBackOrWritten(i, {}, 'members', { name: 'no id' }, 'X')
    ).resolves.toEqual({ name: 'no id' })
    expect(seenWhere).toEqual([{ id: { eq: 'missing' } }])
  })

  it('returns the write row and warns when the read fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { schema } = makeSchema(rows, { failRead: true })
    const i = await info(schema, 'mutation { Reactivate(id: "m1") { name } }')
    const written = { id: 'm1', name: 'old' }

    await expect(
      readBackOrWritten(i, {}, 'members', written, 'Label')
    ).resolves.toBe(written)
    expect(warn).toHaveBeenCalledWith(
      'Label: read-back failed, returning write row',
      'read refused'
    )
    warn.mockRestore()
  })
})

describe('withMemberReadBack', () => {
  it('passes object, args and context through and keeps resolver errors', async () => {
    const inner = jest.fn(async (_o: unknown, args: { fail?: boolean }) => {
      if (args.fail) throw new GraphQLError('refused')
      return { id: 'm1' }
    })
    const wrapped = withMemberReadBack('X', inner)

    await expect(wrapped('obj', {}, 'ctx')).resolves.toEqual({ id: 'm1' })
    expect(inner).toHaveBeenCalledWith('obj', {}, 'ctx')
    await expect(wrapped('obj', { fail: true }, 'ctx')).rejects.toThrow(
      'refused'
    )
  })
})

describe('withReadBack', () => {
  it('reads back through the list query it is given and marks the resolver', async () => {
    const inner = jest.fn(async () => ({ id: 'm1' }))
    const wrapped = withReadBack('members', 'X', inner)
    const { schema } = makeSchema(rows)
    schema.getMutationType()!.getFields().Reactivate.resolve = wrapped as any

    const result = await graphql({
      schema,
      source: 'mutation { Reactivate(id: "m1") { name } }',
      contextValue: 'ctx',
    })

    expect(result.data).toEqual({ Reactivate: { name: 'One' } })
    expect(inner).toHaveBeenCalledWith(undefined, { id: 'm1' }, 'ctx')
    expect((wrapped as any)[READ_BACK_LIST_FIELD]).toBe('members')
    expect((withMemberReadBack('Y', inner) as any)[READ_BACK_LIST_FIELD]).toBe(
      'members'
    )
  })
})
