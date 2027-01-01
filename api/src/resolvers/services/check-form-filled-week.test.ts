/**
 * SYN-310 — checkFormFilledThisWeek must bucket by ISO week + weekYear. With
 * calendar year, a form filled Thu 2026-12-31 (2026-W53) looked unfilled on
 * Fri 2027-01-01 (also 2026-W53), and the re-submit fell through to
 * recordService's MERGE and a misleading INTERNAL_SERVER_ERROR.
 */
import { checkFormFilledThisWeek } from './service-cypher'

describe('SYN-310 — checkFormFilledThisWeek Cypher', () => {
  it('matches the current week on ISO weekYear, not calendar year', () => {
    expect(checkFormFilledThisWeek).toMatch(
      /date\(date\.date\)\.week = date\(\)\.week AND date\(date\.date\)\.weekYear = date\(\)\.weekYear/
    )
    expect(checkFormFilledThisWeek).not.toMatch(/\.year = date\(\)\.year/)
  })

  it('collapses to one alreadyFilled row per church', () => {
    expect(checkFormFilledThisWeek).toMatch(
      /WITH church, count\(record\) > 0 AS alreadyFilled/
    )
    expect(checkFormFilledThisWeek).toMatch(
      /RETURN church\.id AS id, church\.name AS name, labels\(church\) AS labels, alreadyFilled/
    )
  })

  it('only depends on $churchId, so every caller’s args still satisfy it', () => {
    const params = checkFormFilledThisWeek.match(/\$\w+/g) ?? []
    expect(new Set(params)).toEqual(new Set(['$churchId']))
  })
})
