import { beforeAll, describe, expect, it } from 'vitest'
import i18n from 'lib/i18n'
import { MemberWithoutBioData } from 'global-types'
import { buildAdminConfirmation } from './admin-confirmation'

const member = (
  id: string,
  firstName: string,
  lastName: string
): MemberWithoutBioData =>
  ({ id, firstName, lastName } as unknown as MemberWithoutBioData)

const primary = member('p-1', 'Kofi', 'Boateng')
const assistant = member('a-1', 'Esi', 'Owusu')

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

const build = (pending: Parameters<typeof buildAdminConfirmation>[0]) =>
  buildAdminConfirmation(pending, 'Council', i18n.t)

describe('buildAdminConfirmation', () => {
  it('returns null when nothing is pending', () => {
    expect(build(null)).toBeNull()
  })

  it('removePrimary is destructive and names the member and level', () => {
    expect(build({ kind: 'removePrimary', member: primary })).toEqual({
      title: 'Remove Primary Admin?',
      body: 'Kofi Boateng will no longer be the Primary Admin of this Council and will lose admin access.',
      confirmLabel: 'Confirm Remove',
      destructive: true,
    })
  })

  it('removeAssistant is destructive and names the member and level', () => {
    expect(build({ kind: 'removeAssistant', member: assistant })).toEqual({
      title: 'Remove Assistant Admin?',
      body: 'Esi Owusu will lose admin access to this Council.',
      confirmLabel: 'Confirm Remove',
      destructive: true,
    })
  })

  it('promote with a current primary says the current one stays on', () => {
    expect(
      build({ kind: 'promote', member: assistant, currentPrimary: primary })
    ).toEqual({
      title: 'Make Esi Owusu Primary Admin?',
      body: 'Esi Owusu becomes the Primary Admin. Kofi Boateng stays on as an Assistant Admin.',
      confirmLabel: 'Make Primary',
      destructive: false,
    })
  })

  it('promote without a current primary names the level instead', () => {
    expect(
      build({ kind: 'promote', member: assistant, currentPrimary: undefined })
    ).toEqual({
      title: 'Make Esi Owusu Primary Admin?',
      body: 'Esi Owusu becomes the Primary Admin of this Council.',
      confirmLabel: 'Make Primary',
      destructive: false,
    })
  })

  it('replacePrimary is destructive and warns who loses access', () => {
    expect(
      build({
        kind: 'replacePrimary',
        newAdminId: 'new-1',
        currentPrimary: primary,
      })
    ).toEqual({
      title: 'Replace Primary Admin?',
      body: 'The selected member becomes the Primary Admin. Kofi Boateng will lose admin access to this Council.',
      confirmLabel: 'Replace',
      destructive: true,
    })
  })

  it('names the snapshotted Primary, so the copy cannot drift after a refetch', () => {
    // The pending action carries the Primary the user confirmed against; the
    // builder takes no live `admin`, so a mid-save prop change cannot reach it.
    const confirmation = build({
      kind: 'replacePrimary',
      newAdminId: 'new-1',
      currentPrimary: member('p-old', 'Ama', 'Asante'),
    })
    expect(confirmation?.body).toContain('Ama Asante will lose admin access')
  })
})
