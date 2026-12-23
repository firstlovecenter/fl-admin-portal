/**
 * SYN-295: the weekly "Accra New Members" job is retired. Its Google Sheet was
 * deleted from Drive, so every weekly run failed with "Error clearing google
 * sheet: Requested entity was not found". The report is no longer wanted, so
 * the job was retired rather than repointed at a new sheet or restored from
 * the Drive trash.
 *
 * The Lambda (fl-synago-accra-new-members) and its EventBridge schedule are
 * infrastructure and live in fl-infrastructure (envs/prod), not here. This
 * file keeps the checks that are about this repo: no code is left to deploy
 * over that Lambda, and the sibling jobs that write the other report sheet
 * are left alone.
 */

const fs = require('fs')
const path = require('path')

const BACKGROUND_DIR = __dirname
const REPO_ROOT = path.resolve(__dirname, '../../../..')

const functionDirs = fs
  .readdirSync(BACKGROUND_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const SPREADSHEET_ID = /const SPREADSHEET_ID = '([^']+)'/

const readSpreadsheetId = (functionDir) => {
  const source = fs.readFileSync(
    path.join(BACKGROUND_DIR, functionDir, 'utils/writeToGSheet.js'),
    'utf8'
  )
  return source.match(SPREADSHEET_ID)?.[1]
}

describe('accra-new-members is retired (SYN-295)', () => {
  it('has no function folder, so the deploy workflow ships nothing to it', () => {
    expect(functionDirs).not.toContain('accra-new-members')
  })

  it('has no secrets file built for it or its gsheets- predecessor', () => {
    const encryptSecrets = fs.readFileSync(
      path.join(REPO_ROOT, 'scripts/encrypt-secrets.js'),
      'utf8'
    )
    expect(encryptSecrets).toContain('secrets.build(')
    expect(encryptSecrets).not.toMatch(/accra-new-members/)
  })

  // The retirement covers the New Members job only — the weekly report sheet
  // these two jobs write still exists and must keep being written.
  it.each(['accra-campus-weekly', 'outside-accra-weekly'])(
    'leaves %s and its report sheet in place',
    (functionDir) => {
      expect(functionDirs).toContain(functionDir)
      expect(readSpreadsheetId(functionDir)).toEqual(expect.any(String))
    }
  )
})
