import { describe, expect, it } from 'vitest'
import { MemberWithoutBioData } from 'global-types'
import {
  DISPLAY_CAMPUS,
  DISPLAY_COUNCIL,
  DISPLAY_GOVERNORSHIP,
  DISPLAY_OVERSIGHT,
  DISPLAY_STREAM,
} from 'pages/directory/display/ReadQueries'
import {
  ADMIN_LEVEL_CONFIG,
  MAX_ASSISTANT_ADMINS,
  MultiAdminChurchLevel,
  getMemberInitials,
  getMemberName,
  isMultiAdminChurchLevel,
} from './admin-level-config'

const member = (
  firstName?: string,
  lastName?: string
): MemberWithoutBioData =>
  ({ id: 'm-1', firstName, lastName } as unknown as MemberWithoutBioData)

describe('isMultiAdminChurchLevel', () => {
  it.each(['Governorship', 'Council', 'Stream', 'Campus', 'Oversight'])(
    'is true for %s',
    (level) => {
      expect(isMultiAdminChurchLevel(level)).toBe(true)
    }
  )

  it.each(['Bacenta', 'Denomination', '', 'council', 'Fellowship'])(
    'is false for %j',
    (level) => {
      expect(isMultiAdminChurchLevel(level)).toBe(false)
    }
  )

  it.each(['toString', 'constructor', 'hasOwnProperty', '__proto__'])(
    'is false for the inherited key %s',
    (level) => {
      expect(isMultiAdminChurchLevel(level)).toBe(false)
    }
  )
})

describe('ADMIN_LEVEL_CONFIG', () => {
  const expected: Record<
    MultiAdminChurchLevel,
    { idKey: string; refetchQuery: unknown }
  > = {
    Governorship: { idKey: 'governorshipId', refetchQuery: DISPLAY_GOVERNORSHIP },
    Council: { idKey: 'councilId', refetchQuery: DISPLAY_COUNCIL },
    Stream: { idKey: 'streamId', refetchQuery: DISPLAY_STREAM },
    Campus: { idKey: 'campusId', refetchQuery: DISPLAY_CAMPUS },
    Oversight: { idKey: 'oversightId', refetchQuery: DISPLAY_OVERSIGHT },
  }

  it('covers exactly the five multi-admin levels', () => {
    expect(Object.keys(ADMIN_LEVEL_CONFIG).sort()).toEqual(
      Object.keys(expected).sort()
    )
  })

  it.each(Object.entries(expected))(
    '%s uses the right idKey and refetch query',
    (level, { idKey, refetchQuery }) => {
      const config = ADMIN_LEVEL_CONFIG[level as MultiAdminChurchLevel]
      expect(config.idKey).toBe(idKey)
      expect(config.refetchQuery).toBe(refetchQuery)
    }
  )

  it.each(Object.keys(expected))(
    '%s has six distinct mutation documents',
    (level) => {
      const config = ADMIN_LEVEL_CONFIG[level as MultiAdminChurchLevel]
      const docs = [
        config.makePrimary,
        config.replacePrimary,
        config.removePrimary,
        config.addAssistant,
        config.removeAssistant,
        config.promoteAssistant,
      ]
      docs.forEach((doc) => expect(doc).toBeDefined())
      expect(new Set(docs).size).toBe(6)
    }
  )

  it('caps assistant admins at 4', () => {
    expect(MAX_ASSISTANT_ADMINS).toBe(4)
  })
})

describe('getMemberName', () => {
  it('joins first and last name', () => {
    expect(getMemberName(member('Kofi', 'Boateng'))).toBe('Kofi Boateng')
  })

  it('drops a missing part without stray spaces', () => {
    expect(getMemberName(member('Kofi', undefined))).toBe('Kofi')
    expect(getMemberName(member(undefined, 'Boateng'))).toBe('Boateng')
    expect(getMemberName(member('', 'Boateng'))).toBe('Boateng')
  })

  it('returns an empty string for no member or no names', () => {
    expect(getMemberName(undefined)).toBe('')
    expect(getMemberName(member())).toBe('')
  })
})

describe('getMemberInitials', () => {
  it('uses the first letter of each name', () => {
    expect(getMemberInitials(member('Kofi', 'Boateng'))).toBe('KB')
  })

  it('uses whichever initial is available', () => {
    expect(getMemberInitials(member('Kofi', undefined))).toBe('K')
    expect(getMemberInitials(member(undefined, 'Boateng'))).toBe('B')
  })

  it("falls back to '?' when there are no names", () => {
    expect(getMemberInitials(undefined)).toBe('?')
    expect(getMemberInitials(member())).toBe('?')
    expect(getMemberInitials(member('', ''))).toBe('?')
  })
})
