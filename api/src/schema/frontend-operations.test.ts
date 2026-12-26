/**
 * SYN-281 / SYN-282 / SYN-284: GRAPHQL_VALIDATION_FAILED on the served API
 * ("argument is required, but it was not provided", "must not have a
 * selection since type has no subfields", "Unknown argument").
 *
 * Those logged requests were unnamed probe traffic, not the web app (SYN-280
 * sends that to WARN). This guard makes sure the app itself can never be the
 * source: every `gql` operation in web-react-ts/src is validated against the
 * schema the API actually serves, so a renamed or removed argument, a field
 * that became a scalar, or a newly required argument fails here instead of
 * in production.
 */
import fs from 'fs'
import path from 'path'
import ts from 'typescript'
import { Neo4jGraphQL } from '@neo4j/graphql'
import { GraphQLSchema, Kind, parse, validate } from 'graphql'
import { typeDefs } from './graphql-schema'
import resolvers from '../resolvers/resolvers'

const WEB_SRC = path.resolve(__dirname, '../../../web-react-ts/src')

// Files whose queries are built by functions at runtime, so their text cannot
// be read statically. Keep this list short.
const BUILT_AT_RUNTIME: Record<string, string> = {
  'pages/reports/_shared/reports.gql.ts':
    'church level and selection are function parameters',
}

type Operation = { where: string; text: string }

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' || entry.name === '__tests__'
        ? []
        : sourceFiles(full)
    }
    return /\.(tsx?|jsx?)$/.test(entry.name) &&
      !/\.(test|spec)\.[jt]sx?$/.test(entry.name)
      ? [full]
      : []
  })

// Reads every gql`...` template in a file. `${NAME}` is filled in when NAME is
// a template or string constant declared in the same file; anything else is
// reported as unresolved.
export const extractOperations = (
  file: string,
  source: string
): { operations: Operation[]; unresolved: string[] } => {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const constants: Record<string, ts.Expression> = {}
  const operations: Operation[] = []
  const unresolved: string[] = []

  const collect = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      constants[node.name.text] = node.initializer
    }
    ts.forEachChild(node, collect)
  }
  collect(sf)

  const textOf = (expr: ts.Expression, seen: Set<string>): string | null => {
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      return expr.text
    }
    if (ts.isTemplateExpression(expr)) {
      let out = expr.head.text
      for (const span of expr.templateSpans) {
        const part = textOf(span.expression, seen)
        if (part === null) return null
        out += part + span.literal.text
      }
      return out
    }
    if (ts.isIdentifier(expr) && constants[expr.text] && !seen.has(expr.text)) {
      return textOf(constants[expr.text], new Set(seen).add(expr.text))
    }
    return null
  }

  const visit = (node: ts.Node) => {
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'gql') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1
      const where = `${file}:${line}`
      const text = textOf(node.template, new Set())
      if (text === null) unresolved.push(where)
      else operations.push({ where, text })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { operations, unresolved }
}

// The schema options both bootstraps pass. Fields these flags remove are not
// served, so validating against a schema built without them would pass
// operations that fail in production. The drift check below keeps this in
// step with src/index.js and src/functions/graphql/graphql.js.
const EXCLUDE_DEPRECATED_FIELDS = {
  bookmark: true,
  negationFilters: true,
  arrayFilters: true,
  stringAggregation: true,
  aggregationFilters: true,
}

const BOOTSTRAPS = ['../index.js', '../functions/graphql/graphql.js']

// Reads the `excludeDeprecatedFields: { ... }` literal a bootstrap passes.
const excludedFieldsIn = (file: string) => {
  const sf = ts.createSourceFile(
    file,
    fs.readFileSync(path.resolve(__dirname, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  )
  const found: Record<string, unknown>[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText() === 'excludeDeprecatedFields' &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      const flags: Record<string, unknown> = {}
      node.initializer.properties.forEach((prop) => {
        if (ts.isPropertyAssignment(prop)) {
          flags[prop.name.getText()] =
            prop.initializer.kind === ts.SyntaxKind.TrueKeyword
              ? true
              : prop.initializer.kind === ts.SyntaxKind.FalseKeyword
                ? false
                : prop.initializer.getText()
        }
      })
      found.push(flags)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

let schema: GraphQLSchema
const operations: Operation[] = []
const unresolved: string[] = []

beforeAll(async () => {
  schema = await new Neo4jGraphQL({
    typeDefs,
    resolvers,
    features: {
      authorization: { key: 'frontend-operations-test' },
      excludeDeprecatedFields: EXCLUDE_DEPRECATED_FIELDS,
    },
  }).getSchema()
  sourceFiles(WEB_SRC).forEach((full) => {
    const source = fs.readFileSync(full, 'utf8')
    if (!source.includes('gql`')) return
    const file = path.relative(WEB_SRC, full).split(path.sep).join('/')
    const found = extractOperations(file, source)
    operations.push(...found.operations)
    if (!BUILT_AT_RUNTIME[file]) unresolved.push(...found.unresolved)
  })
}, 60000)

describe('web-react-ts GraphQL operations', () => {
  it.each(BOOTSTRAPS)(
    'are checked against the same schema options as %s',
    (file) => {
      expect(excludedFieldsIn(file)).toEqual([EXCLUDE_DEPRECATED_FIELDS])
    }
  )

  it('are found (the walk is not vacuous)', () => {
    expect(operations.length).toBeGreaterThan(300)
  })

  it('only allowlist files that still exist', () => {
    const missing = Object.keys(BUILT_AT_RUNTIME).filter(
      (file) => !fs.existsSync(path.join(WEB_SRC, file))
    )
    expect(missing).toEqual([])
  })

  it('can all be read statically', () => {
    expect(unresolved).toEqual([])
  })

  it('all validate against the served schema', () => {
    const problems: string[] = []
    operations.forEach(({ where, text }) => {
      let document
      try {
        document = parse(text)
      } catch (error) {
        problems.push(`${where} does not parse: ${(error as Error).message}`)
        return
      }
      validate(schema, document).forEach((error) =>
        problems.push(`${where} ${error.message}`)
      )
    })
    expect(problems).toEqual([])
  })

  it('are all named, so validation drift from the app logs at ERROR', () => {
    const unnamed = operations
      .filter(({ text }) => {
        try {
          return parse(text).definitions.some(
            (def) => def.kind === Kind.OPERATION_DEFINITION && !def.name
          )
        } catch {
          return false
        }
      })
      .map(({ where }) => where)
    expect(unnamed).toEqual([])
  })
})

describe('the guard itself', () => {
  const check = (text: string) =>
    validate(schema, parse(text)).map((error) => error.message)

  it('catches a required argument that is not provided (SYN-281)', () => {
    const required = Object.values(schema.getQueryType()!.getFields()).find(
      (field) => field.args.some((arg) => arg.type.toString().endsWith('!'))
    )!
    expect(check(`query Probe { ${required.name} { __typename } }`)).toEqual(
      expect.arrayContaining([expect.stringMatching(/is required/)])
    )
  })

  it('catches a selection on a scalar field (SYN-282)', () => {
    expect(
      check(
        'query Probe($id: ID!) { members(where: { id: { eq: $id } }) { id { x } } }'
      )
    ).toEqual(expect.arrayContaining([expect.stringMatching(/no subfields/)]))
  })

  it('catches an unknown argument (SYN-284)', () => {
    expect(check('query Probe { members(notAnArgument: 1) { id } }')).toEqual(
      expect.arrayContaining([expect.stringMatching(/Unknown argument/)])
    )
  })

  it('fills in same-file constants and flags anything else', () => {
    const source = [
      "const FIELDS = `id ${'name'}`",
      'const A = gql`query A { members { ${FIELDS} } }`',
      'const B = (x: string) => gql`query B { ${x} }`',
    ].join('\n')
    const { operations: ops, unresolved: missing } = extractOperations(
      'probe.ts',
      source
    )
    expect(ops.map((op) => op.text)).toEqual([
      'query A { members { id name } }',
    ])
    expect(missing).toEqual(['probe.ts:3'])
  })
})
