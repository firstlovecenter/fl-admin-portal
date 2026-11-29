/**
 * SYN-279: the weekly "Services Not Banked" job is retired. Its Google Sheet
 * no longer exists, so every weekly run failed with "Requested entity was not
 * found". The report was retired, not repointed.
 *
 * The job's Lambda and EventBridge schedule are infrastructure and now live in
 * fl-infrastructure (envs/prod), not in this repo, so the Terraform
 * cross-checks that used to sit here (terraform-parity.test.js) went with
 * infra/terraform. This file keeps the checks that are about this repo.
 */

const fs = require('fs')
const path = require('path')

const BACKGROUND_DIR = __dirname
const REPO_ROOT = path.resolve(__dirname, '../../../..')

const functionDirs = fs
  .readdirSync(BACKGROUND_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

describe('services-not-banked is retired (SYN-279)', () => {
  it('has no function folder', () => {
    expect(functionDirs).not.toContain('services-not-banked')
  })

  it('has no secrets file built for it or its gsheets- predecessor', () => {
    const encryptSecrets = fs.readFileSync(
      path.join(REPO_ROOT, 'scripts/encrypt-secrets.js'),
      'utf8'
    )
    expect(encryptSecrets).toContain('secrets.build(')
    expect(encryptSecrets).not.toMatch(/services-not-banked/)
  })
})
