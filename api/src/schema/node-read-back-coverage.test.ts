/**
 * SYN-299 across the whole API: a custom mutation resolver that returns a
 * node builds it from its own write Cypher, and @neo4j/graphql only fills
 * `@cypher` and relationship fields for operations it translates itself. So
 * any non-null computed field on the returned type (Member.history,
 * Governorship.history, Bacenta.members, ServiceRecord.bankingHistory, ...)
 * fails with "Cannot return null for non-nullable field" when selected.
 *
 * This guard walks the served schema and requires every such mutation to be
 * wrapped in withReadBack, reading back through the generated list query for
 * the type it returns. A new mutation that returns a node fails here until it
 * is wrapped (or listed below with the reason it cannot be).
 */
import { Neo4jGraphQL } from '@neo4j/graphql'
import {
  getNamedType,
  GraphQLObjectType,
  GraphQLSchema,
  isListType,
  isNonNullType,
  isObjectType,
  Kind,
  parse,
} from 'graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'
import { READ_BACK_LIST_FIELD } from '../resolvers/utils/read-back-node'

// Mutations that return a node with non-null computed fields but cannot be
// read back by id, with the reason.
const NOT_READ_BACK: Record<string, string> = {
  // TimeGraph is keyed by `date`; its `id` is itself a @cypher field, so there
  // is no stored id to read it back by.
  SetSwellDate: 'TimeGraph has no stored id',
}

const mutationResolvers = (resolvers as any).Mutation as Record<string, unknown>

// Fields declared with @cypher or @relationship in the SDL, per type.
const computedFields = (() => {
  const fields: Record<string, Set<string>> = {}
  parse(typeDefs).definitions.forEach((definition: any) => {
    if (
      definition.kind !== Kind.OBJECT_TYPE_DEFINITION &&
      definition.kind !== Kind.OBJECT_TYPE_EXTENSION
    ) {
      return
    }
    const type = definition.name.value
    fields[type] = fields[type] ?? new Set()
    ;(definition.fields ?? []).forEach((field: any) => {
      const directives = (field.directives ?? []).map(
        (directive: any) => directive.name.value
      )
      if (
        directives.includes('cypher') ||
        directives.includes('relationship')
      ) {
        fields[type].add(field.name.value)
      }
    })
  })
  return fields
})()

const nonNullComputed = (type: GraphQLObjectType) => {
  const typeResolvers = (resolvers as any)[type.name] ?? {}
  return Object.values(type.getFields())
    .filter((field) => isNonNullType(field.type))
    .filter((field) => computedFields[type.name]?.has(field.name))
    .filter((field) => !typeResolvers[field.name])
    .map((field) => field.name)
}

let schema: GraphQLSchema

beforeAll(async () => {
  schema = await new Neo4jGraphQL({ typeDefs, resolvers }).getSchema()
}, 60000)

const nodeMutations = () =>
  Object.values(schema.getMutationType()!.getFields())
    .filter((field) => mutationResolvers[field.name])
    .map((field) => ({ field, type: getNamedType(field.type) }))
    .filter(
      (
        entry
      ): entry is { field: typeof entry.field; type: GraphQLObjectType } =>
        isObjectType(entry.type) && nonNullComputed(entry.type).length > 0
    )

describe('custom mutations that return a node', () => {
  it('are found (the walk is not vacuous)', () => {
    const names = nodeMutations().map(({ field }) => field.name)
    // One from each resolver file that returns a node.
    expect(names).toEqual(
      expect.arrayContaining([
        'CreateMember',
        'MakeBacentaLeader',
        'CreateBacenta',
        'CloseDownOversight',
        'ConfirmBanking',
        'UndoBussingTransaction',
        'UpdateBusPaymentDetails',
        'RecordService',
        'RecordServiceNoIncome',
        'SubmitBankingSlip',
      ])
    )
  })

  it('all read the node back through the list query for their type', () => {
    const problems: string[] = []

    nodeMutations().forEach(({ field, type }) => {
      if (NOT_READ_BACK[field.name]) return
      const listField = (mutationResolvers[field.name] as any)?.[
        READ_BACK_LIST_FIELD
      ]
      if (!listField) {
        problems.push(`${field.name} (${type.name}) is not wrapped`)
        return
      }
      const query = schema.getQueryType()!.getFields()[listField]
      const readsType =
        query &&
        getNamedType(query.type) === type &&
        isListType(
          isNonNullType(query.type) ? query.type.ofType : query.type
        ) &&
        query.args.some((arg) => arg.name === 'where')
      if (!readsType) {
        problems.push(
          `${field.name} reads back through "${listField}", not a ${type.name} list query`
        )
      }
    })

    expect(problems).toEqual([])
  })

  it('lists only real exceptions', () => {
    const names = nodeMutations().map(({ field }) => field.name)
    Object.keys(NOT_READ_BACK).forEach((name) => {
      expect(names).toContain(name)
    })
  })
})
