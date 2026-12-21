import fs from 'fs'
import path from 'path'
import { ApolloServer } from '@apollo/server'
import { Neo4jGraphQL } from '@neo4j/graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'

// SYN-305: the report resolvers run their Cypher on the parent church's id.
// Without `@customResolver(requires: "id")` the library only projects `id`
// when the query selects it, so `{ streams { subChurchesReport(...) } }` sent
// no $id and Neo4j refused with "Expected parameter(s): id".

const sdl = fs.readFileSync(path.join(__dirname, 'reports.graphql'), 'utf8')

// Every field declared inside an `extend type X { ... }` block of reports.graphql.
const reportFields = (): { type: string; field: string; decl: string }[] =>
  [...sdl.matchAll(/^extend type (\w+) \{\n([\s\S]*?)^\}/gm)].flatMap(
    ([, type, body]) =>
      [...body.matchAll(/^ {2}(\w+)(\([\s\S]*?\))?: \[\w+!\]![^\n]*/gm)].map(
        ([decl, field]) => ({ type, field, decl })
      )
  )

describe('reports.graphql requires id (SYN-305)', () => {
  it('finds the report fields on every church level', () => {
    const types = new Set(reportFields().map(({ type }) => type))
    expect([...types].sort()).toEqual(
      ['Bacenta', 'Campus', 'Council', 'Governorship', 'Oversight', 'Stream']
    )
    expect(reportFields()).toHaveLength(29)
  })

  it.each(reportFields().map(({ type, field, decl }) => [type, field, decl]))(
    '%s.%s declares @customResolver(requires: "id")',
    (_type, _field, decl) => {
      expect(decl).toContain('@customResolver(requires: "id")')
    }
  )
})

// Drives the real schema and the real resolvers with a driver-shaped stub
// (no database) and records every Cypher call with its parameters.
const runQuery = async (query: string) => {
  const calls: { cypher: string; params: Record<string, unknown> }[] = []
  const run = jest.fn((cypher: string, params: Record<string, unknown>) => {
    calls.push({ cypher, params })
    if (cypher.includes('dbms.components')) {
      return Promise.resolve({ records: [['5.26.0', 'enterprise']] })
    }
    // The library's own read: one Stream row carrying only what the
    // generated Cypher projected, as a real database would.
    const projectsId = /RETURN this \{[^}]*\.id\b/.test(cypher)
    const row = { name: 'Stream One', ...(projectsId && { id: 'stream-1' }) }
    return Promise.resolve({
      records: [
        {
          toObject: () => ({ this: row }),
          get: () => [],
          keys: ['this'],
          _fields: [row],
        },
      ],
      summary: { counters: { updates: () => ({}) } },
    })
  })
  const tx = { run }
  const session = () => ({
    run,
    executeRead: (fn: (t: typeof tx) => unknown) => fn(tx),
    executeWrite: (fn: (t: typeof tx) => unknown) => fn(tx),
    close: jest.fn().mockResolvedValue(undefined),
  })
  const driver = { session, executeQuery: run }

  const neoSchema = new Neo4jGraphQL({
    typeDefs,
    resolvers,
    driver: driver as never,
  })
  const server = new ApolloServer({ schema: await neoSchema.getSchema() })
  const response = await server.executeOperation(
    { query },
    {
      contextValue: {
        jwt: { roles: ['adminStream'], userId: 'user-1' },
        executionContext: driver,
      },
    }
  )
  await server.stop()
  return { calls, response }
}

describe('Stream.subChurchesReport without `id` in the selection', () => {
  it('projects id and passes it to the report Cypher', async () => {
    const { calls, response } = await runQuery(`
      {
        streams {
          name
          subChurchesReport(startWeekKey: 202501, endWeekKey: 202502) {
            churchName
          }
        }
      }
    `)
    const body = response.body as {
      kind: string
      singleResult: { errors?: { message: string }[] }
    }
    expect(body.singleResult.errors).toBeUndefined()

    const libraryRead = calls.find(({ cypher }) =>
      /MATCH \(this:Stream\)/.test(cypher)
    )
    expect(libraryRead?.cypher).toMatch(/RETURN this \{[^}]*\.id\b[^}]*\}/)

    const reportCall = calls.find(
      ({ params }) => params && 'startWeekKey' in params
    )
    expect(reportCall?.params).toEqual({
      id: 'stream-1',
      startWeekKey: 202501,
      endWeekKey: 202502,
    })
  }, 30000)
})
