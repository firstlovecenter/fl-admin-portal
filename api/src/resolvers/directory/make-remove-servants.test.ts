/**
 * SYN-296 — the weekly directory lock is an expected refusal: it must reach
 * the client as BAD_USER_INPUT (logged at WARN, SYN-253), not as a plain
 * Error that Apollo stamps INTERNAL_SERVER_ERROR and logs at ERROR.
 */

jest.mock('./helper-functions', () => ({
  ...jest.requireActual('./helper-functions'),
  directoryLock: jest.fn(),
}))

jest.mock('../utils/assert-can', () => ({
  assertCan: jest.fn(),
}))

jest.mock('../utils/notify', () => ({
  sendServantPromotionEmail: jest.fn(),
  sendServantRemovalEmail: jest.fn(),
}))

import { GraphQLError } from 'graphql'
import { MakeServant, RemoveServant } from './make-remove-servants'
import { directoryLock } from './helper-functions'
import { assertCan } from '../utils/assert-can'
import { logLevelForError } from '../utils/error-reference'
import type { Context } from '../utils/neo4j-types'
import type { Role } from '../utils/types'

const LOCK_MESSAGE = 'Directory is locked till next Tuesday'
const PERMITTED: Role[] = ['adminGovernorship' as Role]

const makeContext = () => {
  const session = jest.fn(() => ({
    executeRead: jest.fn().mockRejectedValue(new Error('db reached')),
    close: jest.fn(),
  }))
  return {
    context: {
      jwt: { userId: 'user_test', roles: ['adminGovernorship'] },
      executionContext: { session },
    } as unknown as Context,
    session,
  }
}

const captureError = async (run: () => Promise<unknown>) => {
  try {
    await run()
  } catch (error) {
    return error as GraphQLError
  }
  throw new Error('expected the resolver to throw')
}

beforeEach(() => {
  ;(assertCan as jest.Mock).mockImplementation(() => undefined)
})

describe('SYN-296 — directory lock refusal', () => {
  beforeEach(() => {
    ;(directoryLock as jest.Mock).mockReturnValue(true)
  })

  it('SYN-296: RemoveServant refuses with BAD_USER_INPUT and the unchanged message', async () => {
    const { context, session } = makeContext()
    const error = await captureError(() =>
      RemoveServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_1' },
        PERMITTED,
        'Governorship',
        'Admin'
      )
    )

    expect(error).toBeInstanceOf(GraphQLError)
    expect(error.message).toBe(LOCK_MESSAGE)
    expect(error.extensions.code).toBe('BAD_USER_INPUT')
    expect(session).not.toHaveBeenCalled()
  })

  it('SYN-296: MakeServant refuses with BAD_USER_INPUT and the unchanged message', async () => {
    const { context, session } = makeContext()
    const error = await captureError(() =>
      MakeServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_1' },
        PERMITTED,
        'Governorship',
        'Admin'
      )
    )

    expect(error).toBeInstanceOf(GraphQLError)
    expect(error.message).toBe(LOCK_MESSAGE)
    expect(error.extensions.code).toBe('BAD_USER_INPUT')
    expect(session).not.toHaveBeenCalled()
  })

  it('SYN-296: the lock refusal is logged at WARN, not ERROR', async () => {
    const { context } = makeContext()
    const error = await captureError(() =>
      RemoveServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_1' },
        PERMITTED,
        'Governorship',
        'Admin'
      )
    )

    expect(
      logLevelForError(
        { message: error.message, extensions: error.extensions },
        'MakeGovernorshipAdmin'
      )
    ).toBe('warn')
  })

  it('SYN-296: an unpermitted caller gets FORBIDDEN before the lock state', async () => {
    const { context } = makeContext()
    context.jwt.roles = ['leaderBacenta' as Role]
    const error = await captureError(() =>
      RemoveServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_1' },
        PERMITTED,
        'Governorship',
        'Admin'
      )
    )

    expect(error.extensions.code).toBe('FORBIDDEN')
    expect(error.message).not.toBe(LOCK_MESSAGE)
  })

  it.each(['Teller', 'ArrivalsCounter'] as const)(
    'SYN-296: %s stays exempt from the lock',
    async (servantType) => {
      const { context, session } = makeContext()
      const servantLower =
        servantType === 'Teller' ? 'teller' : 'arrivalsCounter'
      const error = await captureError(() =>
        MakeServant(
          context,
          { streamId: 'stream_1', [`${servantLower}Id`]: 'member_1' },
          PERMITTED,
          'Stream',
          servantType
        )
      )

      expect(error.message).toBe('db reached')
      expect(session).toHaveBeenCalled()
    }
  )
})

describe('SYN-296 — unlocked directory', () => {
  it('SYN-296: an unlocked directory never raises the lock refusal', async () => {
    ;(directoryLock as jest.Mock).mockReturnValue(false)
    const { context, session } = makeContext()
    const error = await captureError(() =>
      RemoveServant(
        context,
        { governorshipId: 'gov_1', adminId: 'member_1' },
        PERMITTED,
        'Governorship',
        'Admin'
      )
    )

    expect(error.message).toBe('db reached')
    expect(session).toHaveBeenCalled()
  })
})
