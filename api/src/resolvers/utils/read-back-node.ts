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

/**
 * The SYN-299 fix as one call: answer the caller's selection set by reading
 * the just-written node back, and fall back to the write row when there is
 * nothing to read (no id, no `info`, no selection, node not visible) or the
 * read fails. The write has already committed, so a failed read-back must
 * never turn a successful mutation into an error.
 */
export const readBackOrWritten = async <T>(
  info: GraphQLResolveInfo | undefined,
  context: unknown,
  listQueryField: string,
  written: T,
  label: string
): Promise<T> => {
  // Some writes hand back a driver Node (`RETURN record`) rather than a map;
  // its id and scalars live under `properties`, and that plain row is what
  // GraphQL can resolve, so it is also what the fallback returns.
  const row = written as
    { id?: unknown; properties?: { id?: unknown } } | null | undefined
  const base = (row?.properties ?? written) as T
  const id = row?.id ?? row?.properties?.id
  if (!info || typeof id !== 'string' || !id) return base

  try {
    const readBack = await readBackNode<Partial<T>>(
      info,
      context,
      listQueryField,
      id
    )
    if (!readBack) return base
    // The read-back is already-executed data holding only the selected
    // response keys, and the type's field resolvers run again on it. Keep the
    // write row underneath so resolvers built from scalars the caller did not
    // select (fullName needs firstName + lastName) still have them.
    //
    // The read runs in its own session, so on a cluster it can miss the write
    // that just committed. The write row's plain values (strings, numbers,
    // booleans, null) are what this mutation set, e.g. transactionStatus or
    // banked, so they win; the read-back supplies the computed and nested
    // fields (history, relationships) the write row never had.
    const writtenScalars = Object.fromEntries(
      Object.entries(base as Record<string, unknown>).filter(
        ([, value]) =>
          value === null || (value !== undefined && typeof value !== 'object')
      )
    )
    return { ...base, ...readBack, ...writtenScalars } as T
  } catch (error) {
    console.warn(
      `${label}: read-back failed, returning write row`,
      (error as Error)?.message
    )
    return base
  }
}

/**
 * Marks a resolver wrapped by withReadBack with the list query it reads back
 * through, so a test can check every custom mutation that returns a node is
 * covered and points at the right query.
 */
export const READ_BACK_LIST_FIELD = Symbol('readBackListField')

/**
 * Wraps a custom mutation resolver that returns a node built from its own
 * write Cypher (a member, a church, a service record, ...) so @cypher and
 * relationship fields such as the non-null `history` are answered from a
 * read-back through the generated list query (`members`, `bacentas`,
 * `councils`, ...). Errors from the resolver itself are untouched; only the
 * read-back is allowed to fall back to the write row.
 */
export const withReadBack = <O, A, C, T>(
  listQueryField: string,
  label: string,
  resolver: (object: O, args: A, context: C) => Promise<T> | T
) => {
  const wrapped = async (
    object: O,
    args: A,
    context: C,
    info?: GraphQLResolveInfo
  ): Promise<T> =>
    readBackOrWritten(
      info,
      context,
      listQueryField,
      await resolver(object, args, context),
      label
    )
  Object.defineProperty(wrapped, READ_BACK_LIST_FIELD, {
    value: listQueryField,
  })
  return wrapped
}

/** withReadBack for resolvers that return a Member (SYN-299). */
export const withMemberReadBack = <O, A, C, T>(
  label: string,
  resolver: (object: O, args: A, context: C) => Promise<T> | T
) => withReadBack('members', label, resolver)
