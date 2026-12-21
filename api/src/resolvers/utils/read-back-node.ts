import {
  DocumentNode,
  execute,
  FieldNode,
  GraphQLError,
  GraphQLResolveInfo,
  Kind,
  OperationTypeNode,
} from 'graphql'

/**
 * Re-reads a node a custom resolver just wrote through the generated list
 * query (e.g. `members`), so @cypher / relationship fields the write Cypher
 * did not project are not null (SYN-299). The id is an AST literal, never
 * document text. Returns null when no node matches.
 */
export const readBackNode = async <T = Record<string, unknown>>(
  info: GraphQLResolveInfo,
  context: unknown,
  listQueryField: string,
  id: string
): Promise<T | null> => {
  // A response key selected twice arrives as several field nodes; keep all.
  const selections = info.fieldNodes.flatMap(
    (node) => node.selectionSet?.selections ?? []
  )
  if (!selections.length) return null

  const readField: FieldNode = {
    kind: Kind.FIELD,
    name: { kind: Kind.NAME, value: listQueryField },
    arguments: [
      {
        kind: Kind.ARGUMENT,
        name: { kind: Kind.NAME, value: 'where' },
        value: {
          kind: Kind.OBJECT,
          fields: [
            {
              kind: Kind.OBJECT_FIELD,
              name: { kind: Kind.NAME, value: 'id' },
              value: {
                kind: Kind.OBJECT,
                fields: [
                  {
                    kind: Kind.OBJECT_FIELD,
                    name: { kind: Kind.NAME, value: 'eq' },
                    value: { kind: Kind.STRING, value: id },
                  },
                ],
              },
            },
          ],
        },
      },
    ],
    selectionSet: { kind: Kind.SELECTION_SET, selections },
  }

  const document: DocumentNode = {
    kind: Kind.DOCUMENT,
    definitions: [
      {
        kind: Kind.OPERATION_DEFINITION,
        operation: OperationTypeNode.QUERY,
        // Nested fields may use the caller's variables (history(limit: $n)).
        variableDefinitions: info.operation.variableDefinitions,
        selectionSet: { kind: Kind.SELECTION_SET, selections: [readField] },
      },
      ...Object.values(info.fragments),
    ],
  }

  const result = await execute({
    schema: info.schema,
    document,
    contextValue: context,
    variableValues: info.variableValues,
  })

  if (result.errors?.length) {
    const [first] = result.errors
    throw new GraphQLError(first.message, {
      originalError: first.originalError ?? first,
      extensions: first.extensions,
    })
  }

  const rows = (result.data?.[listQueryField] ?? []) as T[]
  return rows[0] ?? null
}
