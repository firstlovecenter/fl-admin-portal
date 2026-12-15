/**
 * Multiple admins per church level: IS_ADMIN_FOR edges now carry an
 * `isPrimary` flag. Edges written before that change have no `isPrimary`
 * property at all, and no data migration backfills them.
 *
 * These tests pin the guarantee that makes that safe: on every multi-admin
 * level the `admin` field treats a missing flag as Primary
 * (`coalesce(r.isPrimary, true) = true`), while `assistantAdmins` only picks
 * edges explicitly marked `isPrimary = false` — so a legacy admin shows up
 * as the Primary Admin and never as an Assistant.
 */
import fs from 'fs'
import path from 'path'

const sdl = fs.readFileSync(path.join(__dirname, 'directory.graphql'), 'utf8')

const LEVELS = [
  'Governorship',
  'Council',
  'Stream',
  'Campus',
  'Oversight',
] as const

/** The body of `type <name> implements Church ... { ... }`. */
const typeBlock = (typeName: string): string => {
  const header = new RegExp(`^type ${typeName} implements Church\\b[^\\n]*$`, 'm')
  const match = header.exec(sdl)
  expect(match).not.toBeNull()
  const start = match!.index
  const end = sdl.indexOf('\n}', start)
  expect(end).toBeGreaterThan(start)
  return sdl.slice(start, end)
}

/** The @cypher statement of a top-level field (`  <field>: ...`) on a type. */
const fieldCypher = (typeName: string, fieldName: string): string => {
  const block = typeBlock(typeName)
  const field = new RegExp(`^  ${fieldName}:`, 'm').exec(block)
  expect(field).not.toBeNull()
  const statement = block
    .slice(field!.index)
    .match(/statement:\s*"""([\s\S]*?)"""/)
  expect(statement).not.toBeNull()
  return statement![1]
}

const normalise = (cypher: string) => cypher.replace(/\s+/g, ' ').trim()

describe('legacy IS_ADMIN_FOR edges resolve as the Primary Admin', () => {
  describe.each(LEVELS)('%s', (level) => {
    it('admin treats a missing isPrimary as Primary', () => {
      const cypher = normalise(fieldCypher(level, 'admin'))
      expect(cypher).toContain('MATCH (this)<-[r:IS_ADMIN_FOR]-(admin:Member)')
      expect(cypher).toContain('WHERE coalesce(r.isPrimary, true) = true')
      expect(cypher).toContain('LIMIT 1')
    })

    it('assistantAdmins only matches edges explicitly marked non-primary', () => {
      const cypher = normalise(fieldCypher(level, 'assistantAdmins'))
      expect(cypher).toContain('MATCH (this)<-[r:IS_ADMIN_FOR]-(admin:Member)')
      expect(cypher).toContain('WHERE r.isPrimary = false')
      // A coalesce here would sweep legacy (flag-less) edges into Assistants.
      expect(cypher).not.toMatch(/coalesce\(\s*r\.isPrimary/)
    })
  })
})
