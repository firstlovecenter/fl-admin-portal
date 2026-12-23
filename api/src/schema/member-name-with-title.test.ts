import fs from 'fs'
import path from 'path'
import { ApolloServer } from '@apollo/server'
import { Neo4jGraphQL } from '@neo4j/graphql'
import resolvers from '../resolvers/resolvers'

// SYN-298: runs the real library with a stub transaction (no database) and
// asserts the generated Cypher projects `id` for `nameWithTitle`.

const sdl = fs.readFileSync(path.join(__dirname, 'directory.graphql'), 'utf8')

const nameWithTitleRequires = (): string => {
  const match = sdl.match(
    /^\s*nameWithTitle: String @customResolver\(requires: "([^"]+)"\)/m
  )
  if (!match) throw new Error('nameWithTitle field not found in SDL')
  return match[1]
}

// Translates `query` against a minimal Member type carrying the given
// `requires` and returns the data Cypher the library sends.
const translatedCypher = async (requires: string, query: string) => {
  const neoSchema = new Neo4jGraphQL({
    typeDefs: `
      type Member @node {
        id: ID!
        firstName: String
        lastName: String
        nameWithTitle: String @customResolver(requires: "${requires}")
      }
    `,
    resolvers: { Member: { nameWithTitle: () => 'unused' } },
  })
  const server = new ApolloServer({ schema: await neoSchema.getSchema() })
  const run = jest.fn().mockImplementation((cypher: string) =>
    Promise.resolve({
      records: cypher.includes('dbms.components')
        ? [['5.26.0', 'enterprise']]
        : [],
    })
  )
  await server.executeOperation(
    { query },
    { contextValue: { executionContext: { run } } }
  )
  await server.stop()
  const dataCalls = run.mock.calls
    .map(([cypher]) => cypher as string)
    .filter((cypher) => !cypher.includes('dbms.components'))
  expect(dataCalls).toHaveLength(1)
  return dataCalls[0]
}

const projectsId = (cypher: string) =>
  /RETURN this \{[^}]*\.id\b[^}]*\}/.test(cypher)

describe('Member.nameWithTitle requires (SYN-298)', () => {
  it('lists id in the SDL requires', () => {
    expect(
      nameWithTitleRequires()
        .split(/[\s,]+/)
        .filter(Boolean)
    ).toEqual(expect.arrayContaining(['id', 'firstName', 'lastName']))
  })

  it('reproduces the bug: without id in requires, id is not projected', async () => {
    const cypher = await translatedCypher(
      'firstName, lastName',
      '{ members { nameWithTitle } }'
    )
    expect(projectsId(cypher)).toBe(false)
  })

  it('projects id when nameWithTitle is selected without id', async () => {
    const cypher = await translatedCypher(
      nameWithTitleRequires(),
      '{ members { nameWithTitle } }'
    )
    expect(projectsId(cypher)).toBe(true)
  })
})

describe('Member.nameWithTitle resolver', () => {
  const makeContext = (records: { get: (k: string) => unknown }[]) => {
    const session = {
      run: jest.fn().mockResolvedValue({ records }),
      close: jest.fn().mockResolvedValue(undefined),
    }
    return {
      session,
      context: { executionContext: { session: () => session } },
    }
  }
  const record = (values: Record<string, unknown>) => ({
    get: (key: string) => values[key],
  })
  const nameWithTitle = resolvers.Member.nameWithTitle as (
    source: unknown,
    args: unknown,
    context: unknown
  ) => Promise<string>

  it('queries by the member id and closes the session', async () => {
    const { session, context } = makeContext([
      record({ gender: 'Female', title: 'Pastor' }),
    ])
    const result = await nameWithTitle(
      { id: 'member-1', firstName: 'Ama', lastName: 'Owusu' },
      {},
      context
    )
    expect(result).toBe('LP Ama Owusu')
    expect(session.run.mock.calls[0][1]).toEqual({ id: 'member-1' })
    expect(session.close).toHaveBeenCalledTimes(1)
  })

  it('closes the session when the query throws', async () => {
    const { session, context } = makeContext([])
    session.run.mockRejectedValueOnce(new Error('boom'))
    await expect(
      nameWithTitle(
        { id: 'member-1', firstName: 'A', lastName: 'B' },
        {},
        context
      )
    ).rejects.toThrow('boom')
    expect(session.close).toHaveBeenCalledTimes(1)
  })

  // Records existing behaviour: an untitled name keeps a leading space.
  it('returns the bare name when the member has no title', async () => {
    const { context } = makeContext([])
    const result = await nameWithTitle(
      { id: 'member-1', firstName: 'Kofi', lastName: 'Mensah' },
      {},
      context
    )
    expect(result).toBe(' Kofi Mensah')
  })
})
