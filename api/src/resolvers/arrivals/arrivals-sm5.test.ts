/**
 * SM5 — Characterization tests for the vehicle / bussing-record arrivals
 * state machine in arrivals-resolvers.ts and arrivals-cypher.ts.
 *
 * SM5 (kb/04-state-machines.md):
 *
 *    submitted (RecordVehicleFromBacenta — leaderBacenta)
 *        │  no arrivalTime, leaderDeclaration only
 *        ▼
 *    counted   (ConfirmVehicleByAdmin — arrivalsCounterStream)
 *        │  attendance, vehicle, arrivalTime set
 *        ▼
 *    approved  (SetVehicleSupport — arrivalsHelpers — counter OR payer)
 *        │  vehicleTopUp computed and written
 *        ▼
 *    paid      (SendVehicleSupport — permitArrivalsPayer — payer only)
 *               transactionStatus set from Paystack response
 *
 * The ticket (SYN-70) names the payer/teller for the approved/paid edges.
 * The approved edge (SetVehicleSupport) uses permitArrivalsHelpers('Stream')
 * — both counter and payer — because the counter triggers SetVehicleSupport
 * as part of confirming attendance. The paid edge (SendVehicleSupport, which
 * initiates the Paystack payout) is tightened to permitArrivalsPayer() only:
 * counters must never be able to trigger real-money transfers. The counted
 * edge (ConfirmVehicleByAdmin) uses ONLY 'arrivalsCounterStream'. tellerStream
 * has no role in the vehicle/bussing flow at all (it is the banking-side
 * confirmer per SM2). Tests below pin the actual behaviour per ADR-013 §4.
 *
 * Mocks: neo4j-driver is replaced by per-test mock sessions; axios is
 * mocked end-to-end so SendVehicleSupport never hits the network; secrets
 * are stubbed; sendBulkSMS is stubbed because SetVehicleSupport pairs
 * every DB write with a notification call inside Promise.all.
 *
 * All test names begin with "SM5:" for grep-ability (SYN-70):
 *   npm test -- arrivals-sm5 --testNamePattern="SM5:"
 */

jest.mock('../secrets', () => ({
  loadSecrets: jest.fn().mockResolvedValue({
    ENVIRONMENT: 'development',
    PAYSTACK_PRIVATE_KEY_WEEKDAY: 'Bearer jest_paystack_key',
  }),
}))

jest.mock('../utils/scope-utils', () => ({
  assertChurchScope: jest.fn().mockResolvedValue(undefined),
  assertScopeViaVehicleRecord: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('../utils/utils', () => ({
  ...jest.requireActual('../utils/utils'),
  isAuth: jest.fn(),
  throwToSentry: jest.fn((msg: string, err: unknown) => {
    // Match the non-mocked behaviour: throw a new Error so the resolver
    // promise rejects (instead of falling through to `return null`).
    throw err instanceof Error ? err : new Error(String(err))
  }),
}))

jest.mock('../utils/financial-utils', () => ({
  ...jest.requireActual('../utils/financial-utils'),
  getStreamFinancials: jest.fn().mockResolvedValue({
    auth: 'Bearer jest_paystack_key',
    subaccount: 'acct_test',
  }),
}))

jest.mock('../utils/notify', () => ({
  InvalidSmsRecipientError:
    jest.requireActual('../utils/notify').InvalidSmsRecipientError,
  sendBulkSMS: jest.fn().mockResolvedValue({ ok: true }),
  joinMessageStrings: (parts: string[]) => parts.join(''),
}))

jest.mock('../services/service-resolvers', () => ({
  checkServantHasCurrentHistory: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('../directory/make-remove-servants', () => ({
  MakeServant: jest.fn().mockResolvedValue({ id: 'servant_ok' }),
  RemoveServant: jest.fn().mockResolvedValue({ id: 'servant_ok' }),
}))

jest.mock('axios', () => jest.fn())

import axios from 'axios'
import { arrivalsMutation } from './arrivals-resolvers'
import {
  recordVehicleFromBacenta,
  confirmVehicleByAdmin,
  setVehicleTopUp,
  noVehicleTopUp,
  setVehicleRecordTransactionSuccessful,
} from './arrivals-cypher'
import type { Context } from '../utils/neo4j-types'
import { isAuth, throwToSentry } from '../utils/utils'
import { InvalidSmsRecipientError, sendBulkSMS } from '../utils/notify'
import {
  permitArrivalsCounter,
  permitArrivalsHelpers,
  permitArrivalsPayer,
} from '../permissions'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeMockQueryResult = (data: Record<string, unknown>) => ({
  records: [{ keys: Object.keys(data), _fields: Object.values(data) }],
})

const mockJwt = {
  userId: 'user_test',
  sub: 'user_test',
  roles: ['leaderBacenta'],
  iss: 'test',
  aud: ['test'],
  iat: 0,
  exp: 9999999999,
  scope: 'openid',
  azp: 'test',
  permissions: ['leaderBacenta'],
}

// Far-future date so arrivalEndTime checks always pass in the resolvers.
// arrivalEndTimeCalculator stitches today's date onto the time-of-day part
// of the supplied ISO string, so we need an hour-of-day late enough that
// `today > endTime` cannot fire during a normal jest run.
const FUTURE_ARRIVAL_END_TIME = '2024-01-07T23:59:00.000Z'

let mockSession: {
  run: jest.Mock
  executeRead: jest.Mock
  executeWrite: jest.Mock
  close: jest.Mock
}
let context: Context

beforeEach(() => {
  mockSession = {
    run: jest.fn(),
    executeRead: jest.fn(),
    executeWrite: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  }
  context = {
    jwt: mockJwt,
    executionContext: { session: jest.fn().mockReturnValue(mockSession) },
  } as unknown as Context
})

// ===========================================================================
// EDGE 1 — submitted → counted (ConfirmVehicleByAdmin)
// arrivalsCounterStream role.
// ===========================================================================
describe('SM5 — submitted → counted: ConfirmVehicleByAdmin (arrivalsCounter)', () => {
  const counterContext = (): Context =>
    ({
      ...context,
      jwt: { ...mockJwt, roles: ['arrivalsCounterStream'] },
    } as unknown as Context)

  const confirmArgs = {
    vehicleRecordId: 'vr_1',
    attendance: 25,
    vehicle: 'Sprinter' as const,
    comments: '',
  }

  // ConfirmVehicleByAdmin now records attendance AND derives the top-up in one
  // round trip (SYN-165): checkArrivalTimeFromVehicle → confirmVehicleByAdmin
  // (skipped on re-confirm) → getVehicleRecordWithDate → set/noVehicleTopUp →
  // aggregateVehicleBussingRecordData.
  const checkResult = (overrides: Record<string, unknown> = {}) =>
    makeMockQueryResult({
      arrivalEndTime: FUTURE_ARRIVAL_END_TIME,
      bacentaId: 'bacenta_1',
      numberOfVehicles: 0,
      totalAttendance: 0,
      leaderPhoneNumber: '0240000000',
      leaderFirstName: 'Kofi',
      bacentaName: 'Bacenta 1',
      isToday: true,
      alreadyCounted: false,
      ...overrides,
    })

  // getVehicleRecordWithDate payload read inside applyVehicleSupport.
  const supportData = (overrides: Record<string, unknown> = {}) =>
    makeMockQueryResult({
      attendance: 25,
      vehicle: 'Sprinter',
      outbound: false,
      bacentaSprinterTopUp: 30,
      bacentaUrvanTopUp: 50,
      arrivalTime: '2024-01-07T08:00:00Z',
      leaderPhoneNumber: '0240000000',
      leaderFirstName: 'Kofi',
      dateLabels: [],
      ...overrides,
    })

  const recordResult = (
    props: Record<string, unknown> = { id: 'vr_1', vehicleTopUp: 30 }
  ) => makeMockQueryResult({ record: { properties: props } })

  const confirmCypherResult = () =>
    makeMockQueryResult({ vehicleRecord: { properties: { id: 'vr_1' } } })

  const aggregateResult = () =>
    makeMockQueryResult({ vehicleRecord: { id: 'vr_1' } })

  it('SM5: isAuth is called with permitArrivalsCounter() === [arrivalsCounterStream]', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(confirmCypherResult())
      .mockResolvedValueOnce(supportData())
      .mockResolvedValueOnce(recordResult())
      .mockResolvedValueOnce(aggregateResult())

    await arrivalsMutation.ConfirmVehicleByAdmin(
      null as never,
      confirmArgs,
      counterContext()
    )

    expect(isAuth).toHaveBeenCalledWith(
      permitArrivalsCounter(),
      counterContext().jwt.roles
    )
    expect(isAuth).toHaveBeenCalledWith(
      ['arrivalsCounterStream'],
      counterContext().jwt.roles
    )
  })

  it('SM5: counted edge sets attendance, vehicle, arrivalTime — Cypher proves the counted_by relationship', () => {
    expect(confirmVehicleByAdmin).toMatch(/SET vehicleRecord\.attendance = \$attendance/)
    expect(confirmVehicleByAdmin).toMatch(/SET vehicleRecord\.attendance/)
    expect(confirmVehicleByAdmin).toMatch(/vehicleRecord\.arrivalTime = datetime\(\)/)
    expect(confirmVehicleByAdmin).toMatch(/MERGE \(vehicleRecord\)-\[:COUNTED_BY\]->\(admin\)/)
    expect(confirmVehicleByAdmin).toMatch(/\$jwt\.userId/)
  })

  it('SM5: ConfirmVehicleByAdmin counts then approves the top-up and returns the record', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(confirmCypherResult())
      .mockResolvedValueOnce(supportData())
      .mockResolvedValueOnce(
        recordResult({
          id: 'vr_1',
          attendance: 25,
          vehicle: 'Sprinter',
          arrivalTime: '2024-01-07T08:00:00Z',
          vehicleTopUp: 30,
        })
      )
      .mockResolvedValueOnce(aggregateResult())

    const result = await arrivalsMutation.ConfirmVehicleByAdmin(
      null as never,
      confirmArgs,
      counterContext()
    )

    // The single round trip writes the counted attendance AND the top-up.
    expect(result).toMatchObject({
      id: 'vr_1',
      attendance: 25,
      vehicle: 'Sprinter',
      arrivalTime: '2024-01-07T08:00:00Z',
      vehicleTopUp: 30,
    })
    const setCall = mockSession.run.mock.calls.find(
      ([cypher]) => cypher === setVehicleTopUp
    )
    expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 30 })
  })

  it('SYN-253: a failed bussing payment SMS is logged once at the fire-and-forget catch and does not fail the confirm', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(confirmCypherResult())
      .mockResolvedValueOnce(supportData())
      .mockResolvedValueOnce(recordResult())
      .mockResolvedValueOnce(aggregateResult())
    ;(sendBulkSMS as jest.Mock).mockRejectedValueOnce(
      new Error('Error sending notification via Lambda: status 402')
    )
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        confirmArgs,
        counterContext()
      )
    ).resolves.toMatchObject({ id: 'vr_1' })
    // Let the detached .catch run.
    await new Promise((resolve) => setImmediate(resolve))

    expect(sendBulkSMS).toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledWith(
      'There was an error sending the bussing payment SMS: Error sending notification via Lambda: status 402'
    )
    errorSpy.mockRestore()
  })

  it('SYN-309: a leader with no valid phone number is warned about, not logged as an error, and does not fail the confirm', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(confirmCypherResult())
      .mockResolvedValueOnce(supportData())
      .mockResolvedValueOnce(recordResult())
      .mockResolvedValueOnce(aggregateResult())
    ;(sendBulkSMS as jest.Mock).mockRejectedValueOnce(
      new InvalidSmsRecipientError(
        'Notification service rejected the SMS recipient: status 400'
      )
    )
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        confirmArgs,
        counterContext()
      )
    ).resolves.toMatchObject({ id: 'vr_1' })
    await new Promise((resolve) => setImmediate(resolve))

    expect(sendBulkSMS).toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalledWith(
      'Bussing payment SMS not sent: the bacenta leader has no valid phone number',
      { vehicleRecordId: confirmArgs.vehicleRecordId }
    )
    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  it('SM5: re-confirming an already-counted vehicle heals the top-up instead of throwing (SYN-165)', async () => {
    // A record orphaned by a dropped first response (counted server-side, but
    // the top-up never set) used to be stuck behind "already counted". Now a
    // resubmit skips the once-only count write and re-derives the top-up.
    mockSession.run
      .mockResolvedValueOnce(checkResult({ alreadyCounted: true }))
      .mockResolvedValueOnce(supportData())
      .mockResolvedValueOnce(recordResult())
      .mockResolvedValueOnce(aggregateResult())
    ;(sendBulkSMS as jest.Mock).mockClear()

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        confirmArgs,
        counterContext()
      )
    ).resolves.toMatchObject({ id: 'vr_1', vehicleTopUp: 30 })

    // once-only count cypher is skipped ...
    const confirmCall = mockSession.run.mock.calls.find(
      ([cypher]) => cypher === confirmVehicleByAdmin
    )
    expect(confirmCall).toBeUndefined()
    // ... but the top-up IS (re)written — this is the heal ...
    const setCall = mockSession.run.mock.calls.find(
      ([cypher]) => cypher === setVehicleTopUp
    )
    expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 30 })
    // ... and no duplicate "you'll receive money" SMS is sent on the heal.
    expect(sendBulkSMS).not.toHaveBeenCalled()
  })

  it('SM5: attendance below 8 is coerced to vehicle=Car (small-bus rule)', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(
        makeMockQueryResult({
          vehicleRecord: { properties: { id: 'vr_small' } },
        })
      )
      .mockResolvedValueOnce(supportData({ vehicle: 'Car', attendance: 0 }))
      .mockResolvedValueOnce(
        recordResult({ id: 'vr_small', vehicle: 'Car', vehicleTopUp: 0 })
      )
      .mockResolvedValueOnce(makeMockQueryResult({ vehicleRecord: { id: 'vr_small' } }))

    await arrivalsMutation.ConfirmVehicleByAdmin(
      null as never,
      { ...confirmArgs, vehicle: 'Sprinter', attendance: 5 },
      counterContext()
    )

    // The confirmVehicleByAdmin Cypher was called with vehicle='Car' (coerced)
    // and attendance=0 (because numberOfVehicles<1 AND attendance<8 → 0).
    const confirmCall = mockSession.run.mock.calls.find(
      ([cypher]) => cypher === confirmVehicleByAdmin
    )
    expect(confirmCall).toBeDefined()
    expect(confirmCall?.[1]).toMatchObject({
      vehicle: 'Car',
      attendance: 0,
    })
  })

  it('SM5: throws past arrival window (today > arrivalEndTime)', async () => {
    // Past time-of-day forces today > endTime irrespective of run date.
    const PAST_TIME = '2024-01-07T00:00:00.000Z'
    mockSession.run.mockResolvedValueOnce(
      checkResult({ arrivalEndTime: PAST_TIME })
    )

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        confirmArgs,
        counterContext()
      )
    ).rejects.toMatchObject({
      message: 'It is now past the time for arrivals. Thank you!',
      extensions: { code: 'BAD_USER_INPUT' },
    })
  })

  // SYN-276: an out-of-range count is a refusal the counter can fix, so it
  // must carry BAD_USER_INPUT (logged at WARN) rather than surface as a plain
  // Error that Apollo stamps INTERNAL_SERVER_ERROR. Rejected before any write.
  it.each([201, -1, 2.5])(
    'SYN-276: attendance %p is refused as BAD_USER_INPUT before any Cypher runs',
    async (attendance) => {
      await expect(
        arrivalsMutation.ConfirmVehicleByAdmin(
          null as never,
          { ...confirmArgs, attendance },
          counterContext()
        )
      ).rejects.toMatchObject({
        message: 'Attendance must be a whole number between 0 and 200.',
        extensions: { code: 'BAD_USER_INPUT' },
      })
      expect(mockSession.run).not.toHaveBeenCalled()
    }
  )

  it('SYN-276: attendance of exactly 200 is accepted', async () => {
    mockSession.run
      .mockResolvedValueOnce(checkResult())
      .mockResolvedValueOnce(confirmCypherResult())
      .mockResolvedValueOnce(supportData({ attendance: 200 }))
      .mockResolvedValueOnce(recordResult())
      .mockResolvedValueOnce(aggregateResult())

    await arrivalsMutation.ConfirmVehicleByAdmin(
      null as never,
      { ...confirmArgs, attendance: 200 },
      counterContext()
    )

    const confirmCall = mockSession.run.mock.calls.find(
      ([cypher]) => cypher === confirmVehicleByAdmin
    )
    expect(confirmCall?.[1]).toMatchObject({ attendance: 200 })
  })

  it('SYN-276: an unknown vehicle label is refused as BAD_USER_INPUT', async () => {
    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        { ...confirmArgs, vehicle: 'Bicycle' as never },
        counterContext()
      )
    ).rejects.toMatchObject({
      message: 'Vehicle must be Urvan, Sprinter, or Car.',
      extensions: { code: 'BAD_USER_INPUT' },
    })
    expect(mockSession.run).not.toHaveBeenCalled()
  })

  it('SYN-276: a bussing record from another day is refused as BAD_USER_INPUT', async () => {
    mockSession.run.mockResolvedValueOnce(checkResult({ isToday: false }))

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        confirmArgs,
        counterContext()
      )
    ).rejects.toMatchObject({
      message:
        'This bussing record is not for today. You can only count vehicles for today.',
      extensions: { code: 'BAD_USER_INPUT' },
    })
    expect(mockSession.run).toHaveBeenCalledTimes(1)
  })

  // SYN-277 — these refusals are shown to the counter on purpose. They must
  // reach Apollo as BAD_USER_INPUT so error-reference.ts logs them at WARN,
  // not as INTERNAL_SERVER_ERROR tickets (SYN-253).
  it.each([
    [
      'past the arrival window',
      {},
      { arrivalEndTime: '2024-01-07T00:00:00.000Z' },
      'It is now past the time for arrivals. Thank you!',
    ],
    [
      'bussing record not for today',
      {},
      { isToday: false },
      'This bussing record is not for today. You can only count vehicles for today.',
    ],
    [
      'attendance out of range',
      { attendance: -1 },
      {},
      'Attendance must be a whole number between 0 and 200.',
    ],
    [
      'unknown vehicle label',
      { vehicle: 'Bus' },
      {},
      'Vehicle must be Urvan, Sprinter, or Car.',
    ],
  ])(
    'SM5: SYN-277 refusal (%s) is coded BAD_USER_INPUT',
    async (_label, argOverrides, checkOverrides, message) => {
      mockSession.run.mockResolvedValueOnce(checkResult(checkOverrides))

      const error = await arrivalsMutation
        .ConfirmVehicleByAdmin(
          null as never,
          { ...confirmArgs, ...argOverrides } as typeof confirmArgs,
          counterContext()
        )
        .catch((err: unknown) => err)

      expect(error).toMatchObject({
        message,
        extensions: { code: 'BAD_USER_INPUT', severity: 'USER_ERROR' },
      })
      // A refusal writes nothing: only the read-only window check may run.
      expect(mockSession.run.mock.calls.length).toBeLessThanOrEqual(1)
    }
  )
})

// ===========================================================================
// EDGE 1.a — submitted edge: RecordVehicleFromBacenta
// leaderBacenta only.
// ===========================================================================
describe('SM5 — submitted: RecordVehicleFromBacenta (leaderBacenta)', () => {
  const submitArgs = {
    bacentaId: 'bacenta_1',
    bussingRecordId: 'br_1',
    leaderDeclaration: 20,
    vehicle: 'Sprinter',
    picture: 'https://img.jpg',
  }

  it('SM5: isAuth is called with [leaderBacenta]', async () => {
    mockSession.run
      // checkArrivalTimes
      .mockResolvedValueOnce(
        makeMockQueryResult({
          stream: { properties: { arrivalEndTime: FUTURE_ARRIVAL_END_TIME } },
          bacenta: {
            properties: {
              recipientCode: null,
              momoNumber: '0240000000',
              mobileNetwork: 'MTN',
              outbound: false,
            },
          },
        })
      )
      // recordVehicleFromBacenta
      .mockResolvedValueOnce(
        makeMockQueryResult({
          vehicleRecord: {
            properties: {
              id: 'vr_new',
              leaderDeclaration: 20,
              vehicle: 'Sprinter',
              picture: 'https://img.jpg',
              outbound: false,
            },
          },
          stream_name: 'Stream A',
          week: 1,
        })
      )

    await arrivalsMutation.RecordVehicleFromBacenta(
      null as never,
      submitArgs,
      context
    )

    expect(isAuth).toHaveBeenCalledWith(['leaderBacenta'], context.jwt?.roles)
  })

  it('SM5: RecordVehicleFromBacenta always CREATEs a scoped VehicleRecord — no global MERGE that can re-link pictures (ADR-005, SYN-117)', () => {
    expect(recordVehicleFromBacenta).toMatch(
      /CREATE \(vehicleRecord:VehicleRecord \{/
    )
    expect(recordVehicleFromBacenta).toMatch(
      /CREATE \(bussingRecord\)-\[:INCLUDES_RECORD\]->\(vehicleRecord\)/
    )
    expect(recordVehicleFromBacenta).not.toMatch(
      /MERGE \(bussingRecord\)-\[:INCLUDES_RECORD\]->\(vehicleRecord:VehicleRecord/
    )
    expect(recordVehicleFromBacenta).toMatch(/id: apoc\.create\.uuid\(\)/)
  })

  // SYN-275 — these refusals are shown to the leader on purpose. They must
  // reach Apollo as BAD_USER_INPUT so error-reference.ts logs them at WARN,
  // not as INTERNAL_SERVER_ERROR tickets (SYN-253).
  const PAST_ARRIVAL_END_TIME = '2024-01-07T00:00:00.000Z'
  const seedArrivalWindow = (arrivalEndTime: string) =>
    mockSession.run.mockResolvedValueOnce(
      makeMockQueryResult({
        stream: { properties: { arrivalEndTime } },
        bacenta: { properties: { momoNumber: '0240000000', outbound: false } },
      })
    )

  it('SM5: SYN-275 past the arrival window is refused BAD_USER_INPUT and no VehicleRecord is written', async () => {
    seedArrivalWindow(PAST_ARRIVAL_END_TIME)
    // Run the real throwToSentry so the catch-block rewrap is covered too:
    // it must keep the code, or Apollo falls back to INTERNAL_SERVER_ERROR.
    ;(throwToSentry as jest.Mock).mockImplementationOnce(
      jest.requireActual('../utils/utils').throwToSentry
    )

    const error = await arrivalsMutation
      .RecordVehicleFromBacenta(null as never, submitArgs, context)
      .catch((err: unknown) => err)

    expect(error).toMatchObject({
      message:
        'RecordVehicleFromBacenta failed: It is past the time to fill your forms. Thank you!',
      extensions: { code: 'BAD_USER_INPUT', severity: 'USER_ERROR' },
    })
    expect(mockSession.run).toHaveBeenCalledTimes(1) // checkArrivalTimes only
    expect(mockSession.close).toHaveBeenCalled()
  })

  it.each([
    ['no picture', { picture: '  ' }, 'A vehicle picture is required.'],
    [
      'unknown vehicle',
      { vehicle: 'Bus' },
      'Vehicle must be Urvan, Sprinter, or Car.',
    ],
    [
      'declaration out of range',
      { leaderDeclaration: 0 },
      'Leader declaration must be a whole number between 1 and 200.',
    ],
  ])(
    'SM5: SYN-275 refusal (%s) is coded BAD_USER_INPUT before any query runs',
    async (_label, override, message) => {
      const error = await arrivalsMutation
        .RecordVehicleFromBacenta(
          null as never,
          { ...submitArgs, ...override },
          context
        )
        .catch((err: unknown) => err)

      expect(error).toMatchObject({
        message,
        extensions: { code: 'BAD_USER_INPUT', severity: 'USER_ERROR' },
      })
      expect(mockSession.run).not.toHaveBeenCalled()
    }
  )
})

// ===========================================================================
// EDGE 2 — counted → approved/declined: SetVehicleSupport
// permitArrivalsHelpers('Stream') = [arrivalsCounterStream, arrivalsPayerCouncil]
// ===========================================================================
describe('SM5 — counted → approved: SetVehicleSupport (arrivalsHelpers)', () => {
  const setSupportArgs = { vehicleRecordId: 'vr_1' }

  const payerContext = (): Context =>
    ({
      ...context,
      jwt: { ...mockJwt, roles: ['arrivalsPayerCouncil'] },
    } as unknown as Context)

  it('SM5: isAuth is called with permitArrivalsHelpers(Stream) === [arrivalsCounterStream, arrivalsPayerCouncil]', async () => {
    mockSession.run.mockResolvedValueOnce(
      makeMockQueryResult({
        vehicleRecordId: 'vr_1',
        attendance: 50,
        vehicle: 'Sprinter',
        vehicleCost: 100,
        outbound: false,
        arrivalTime: '2024-01-07T08:00:00Z',
        leaderPhoneNumber: '0240000000',
        leaderFirstName: 'Kofi',
        bacentaSprinterTopUp: 30,
        bacentaUrvanTopUp: 50,
        dateLabels: [],
      })
    )
    // setVehicleTopUp (inside Promise.all with SMS)
    mockSession.run.mockResolvedValueOnce(
      makeMockQueryResult({
        record: { properties: { id: 'vr_1', vehicleTopUp: 30 } },
      })
    )

    await arrivalsMutation.SetVehicleSupport(
      null as never,
      setSupportArgs,
      payerContext()
    )

    expect(isAuth).toHaveBeenCalledWith(
      permitArrivalsHelpers('Stream'),
      payerContext().jwt.roles
    )
    expect(isAuth).toHaveBeenCalledWith(
      ['arrivalsCounterStream', 'arrivalsPayerCouncil'],
      payerContext().jwt.roles
    )
  })

  // -------------------------------------------------------------------------
  // Payment math — pinned scenarios for SetVehicleSupport.calculateVehicleTopUp
  // -------------------------------------------------------------------------
  describe('SM5 — payment math: calculateVehicleTopUp', () => {
    type ScenarioResp = {
      attendance: number
      vehicle: 'Sprinter' | 'Urvan' | 'Car'
      outbound: boolean
      bacentaSprinterTopUp: number
      bacentaUrvanTopUp: number
      arrivalTime: string
      leaderPhoneNumber: string
      leaderFirstName: string
      dateLabels: string[]
    }

    const baseResp: ScenarioResp = {
      attendance: 50,
      vehicle: 'Sprinter',
      outbound: false,
      bacentaSprinterTopUp: 30,
      bacentaUrvanTopUp: 50,
      arrivalTime: '2024-01-07T08:00:00Z',
      leaderPhoneNumber: '0240000000',
      leaderFirstName: 'Kofi',
      dateLabels: [],
    }

    const mockGetVehicleRecord = (resp: Partial<ScenarioResp>) => {
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({ ...baseResp, ...resp })
      )
    }

    it('SM5: Sprinter, sprinterTopUp 30, inbound only → topUp = 30 (bacenta sprinter rate, single direction)', async () => {
      mockGetVehicleRecord({})
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 30 } },
        })
      )

      await arrivalsMutation.SetVehicleSupport(null as never, setSupportArgs, context)

      const setCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === setVehicleTopUp
      )
      expect(setCall).toBeDefined()
      expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 30 })
    })

    it('SM5: Sprinter, sprinterTopUp 30, outbound true → topUp = 60 (rate × 2 for in-and-out)', async () => {
      mockGetVehicleRecord({ outbound: true })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 60 } },
        })
      )

      await arrivalsMutation.SetVehicleSupport(null as never, setSupportArgs, context)

      const setCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === setVehicleTopUp
      )
      expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 60 })
    })

    it('SM5: Urvan, urvanTopUp 50, inbound only → topUp = 50', async () => {
      mockGetVehicleRecord({ vehicle: 'Urvan' })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 50 } },
        })
      )

      await arrivalsMutation.SetVehicleSupport(null as never, setSupportArgs, context)

      const setCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === setVehicleTopUp
      )
      expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 50 })
    })

    it('SM5: top-up is the configured rate — there is no vehicleCost clamp (SYN-165 WS3)', async () => {
      // `vehicleCost` was removed from the bussing flow; the configured rate is
      // the source of truth, so a low cost can no longer clamp the top-up down.
      mockGetVehicleRecord({ bacentaSprinterTopUp: 30 })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 30 } },
        })
      )

      await arrivalsMutation.SetVehicleSupport(null as never, setSupportArgs, context)

      const setCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === setVehicleTopUp
      )
      expect(setCall?.[1]).toMatchObject({ vehicleTopUp: 30 })
    })

    it('SM5: Sprinter, sprinterTopUp = 0 → topUp = 0; routed to noVehicleTopUp branch (not setVehicleTopUp)', async () => {
      mockGetVehicleRecord({ bacentaSprinterTopUp: 0 })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 0 } },
        })
      )

      const result = await arrivalsMutation.SetVehicleSupport(
        null as never,
        setSupportArgs,
        context
      )

      // vehicleTopUp == 0 routes through noVehicleTopUp path (no SMS top-up promised)
      const noTopUpCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === noVehicleTopUp
      )
      expect(noTopUpCall).toBeDefined()
      expect(result).toMatchObject({ id: 'vr_1', vehicleTopUp: 0 })
    })

    it('SM5: Car vehicle → topUp = 0 always; routed to noVehicleTopUp', async () => {
      mockGetVehicleRecord({
        vehicle: 'Car',
        attendance: 5,
      })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 0, vehicle: 'Car' } },
        })
      )

      await arrivalsMutation.SetVehicleSupport(null as never, setSupportArgs, context)

      const noTopUpCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === noVehicleTopUp
      )
      expect(noTopUpCall).toBeDefined()
    })

    it('SM5: attendance < 8 on a non-Car vehicle → topUp = 0 via noVehicleTopUp (no throw)', async () => {
      // Previously this threw; decoupling the approval from counting means a
      // sub-8 record just writes 0 (idempotent) so re-running can never wedge.
      mockGetVehicleRecord({ attendance: 5 })
      mockSession.run.mockResolvedValueOnce(
        makeMockQueryResult({
          record: { properties: { id: 'vr_1', vehicleTopUp: 0 } },
        })
      )

      const result = await arrivalsMutation.SetVehicleSupport(
        null as never,
        setSupportArgs,
        context
      )

      const noTopUpCall = mockSession.run.mock.calls.find(
        ([cypher]) => cypher === noVehicleTopUp
      )
      expect(noTopUpCall).toBeDefined()
      expect(result).toMatchObject({ id: 'vr_1', vehicleTopUp: 0 })
    })
  })

  // TODO(refactor): The SYN-70 outline asks tests to cover "foreign-currency
  // overrides honored". The VehicleRecord flow has NO foreign-currency support
  // in the resolver, the cypher, or the response shape — all math is GHS
  // (multiplied by 100 to kobo/pesewas at the Paystack call site). Foreign
  // currency is a ServiceRecord concept (kb/05-data-entities.md), not a
  // VehicleRecord one. Pinned here so anyone re-reading SYN-70 sees the
  // requirement does not match the current data model.
  it.todo(
    'SM5 TODO: VehicleRecord has no foreign-currency override surface — SYN-70 outline does not match the model'
  )
})

// ===========================================================================
// EDGE 3 — approved → paid: SendVehicleSupport (Paystack)
// ===========================================================================
describe('SM5 — approved → paid: SendVehicleSupport (Paystack)', () => {
  const sendArgs = {
    vehicleRecordId: 'vr_1',
    momoName: 'Kofi M',
    momoNumber: '0240000000',
    vehicleTopUp: 30,
    outbound: false,
  }

  const payerContext = (): Context =>
    ({
      ...context,
      jwt: { ...mockJwt, roles: ['arrivalsPayerCouncil'] },
    } as unknown as Context)

  it('SM5: isAuth is called with permitArrivalsPayer() — payer only (counters cannot trigger payouts)', async () => {
    // Configure axios for the transfer call only (no recipientCode path).
    mockSession.executeRead.mockResolvedValueOnce(
      makeMockQueryResult({
        record: {
          properties: {
            id: 'vr_1',
            transactionStatus: null,
            arrivalTime: '2024-01-07T08:00:00Z',
            attendance: 50,
            vehicleTopUp: 30,
            momoNumber: '0240000000',
            momoName: 'Kofi M',
            mobileNetwork: 'mtn',
            recipientCode: 'RCP_existing',
          },
        },
        stream: { properties: { bankAccount: 'fle_account' } },
        bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
        isToday: true,
        leader: {
          properties: {
            id: 'm_1',
            firstName: 'Kofi',
            lastName: 'Mensah',
            email: 'k@example.com',
          },
        },
      })
    )
    ;(axios as unknown as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          reference: 'ref_123',
          transfer_code: 'TRF_x',
          status: 'success',
        },
      },
    })
    mockSession.executeWrite.mockResolvedValueOnce({ records: [] })

    await arrivalsMutation.SendVehicleSupport(
      null as never,
      sendArgs,
      payerContext()
    )

    expect(isAuth).toHaveBeenCalledWith(
      permitArrivalsPayer(),
      payerContext().jwt.roles
    )
  })

  it('SM5: paid edge calls Paystack /transfer with amount = vehicleTopUp * 100 (pesewas) and currency GHS', async () => {
    mockSession.executeRead.mockResolvedValueOnce(
      makeMockQueryResult({
        record: {
          properties: {
            id: 'vr_1',
            transactionStatus: null,
            arrivalTime: '2024-01-07T08:00:00Z',
            attendance: 50,
            vehicleTopUp: 30,
            momoNumber: '0240000000',
            momoName: 'Kofi M',
            mobileNetwork: 'mtn',
            recipientCode: 'RCP_existing',
          },
        },
        stream: { properties: { bankAccount: 'fle_account' } },
        bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
        isToday: true,
        leader: {
          properties: {
            id: 'm_1',
            firstName: 'Kofi',
            lastName: 'Mensah',
            email: 'k@example.com',
          },
        },
      })
    )
    ;(axios as unknown as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          reference: 'ref_123',
          transfer_code: 'TRF_x',
          status: 'success',
        },
      },
    })
    mockSession.executeWrite.mockResolvedValueOnce({ records: [] })

    await arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)

    const transferCall = (axios as unknown as jest.Mock).mock.calls.find(
      ([cfg]) => cfg?.url === '/transfer'
    )
    expect(transferCall).toBeDefined()
    expect(transferCall?.[0]).toMatchObject({
      method: 'post',
      url: '/transfer',
      data: {
        source: 'balance',
        // 30 GHS × 100 pesewas-per-GHS = 3000
        amount: 3000,
        currency: 'GHS',
        recipient: 'RCP_existing',
      },
    })
  })

  it('SM5: paid edge writes setVehicleRecordTransactionSuccessful with the Paystack reference', async () => {
    mockSession.executeRead.mockResolvedValueOnce(
      makeMockQueryResult({
        record: {
          properties: {
            id: 'vr_1',
            transactionStatus: null,
            arrivalTime: '2024-01-07T08:00:00Z',
            attendance: 50,
            vehicleTopUp: 30,
            momoNumber: '0240000000',
            momoName: 'Kofi M',
            mobileNetwork: 'mtn',
            recipientCode: 'RCP_existing',
          },
        },
        stream: { properties: { bankAccount: 'fle_account' } },
        bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
        isToday: true,
        leader: {
          properties: {
            id: 'm_1',
            firstName: 'Kofi',
            lastName: 'Mensah',
            email: 'k@example.com',
          },
        },
      })
    )
    ;(axios as unknown as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          reference: 'ref_abc',
          transfer_code: 'TRF_zzz',
          status: 'success',
        },
      },
    })
    mockSession.executeWrite.mockResolvedValueOnce({ records: [] })

    await arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)

    // The transaction-successful write happens via executeWrite, with the
    // setVehicleRecordTransactionSuccessful cypher constant.
    expect(mockSession.executeWrite).toHaveBeenCalledTimes(1)
    const writeArg = mockSession.executeWrite.mock.calls[0][0]
    // executeWrite receives a callback (tx) => tx.run(cypher, params).
    // We invoke it with a fake tx to capture the cypher/params actually sent.
    const fakeTx = { run: jest.fn().mockResolvedValue({ records: [] }) }
    await writeArg(fakeTx)
    expect(fakeTx.run).toHaveBeenCalledWith(
      setVehicleRecordTransactionSuccessful,
      expect.objectContaining({
        transactionReference: 'ref_abc',
        transferCode: 'TRF_zzz',
        responseStatus: 'success',
      })
    )
  })

  describe('SM5 — paid-edge idempotency (ADR-005)', () => {
    it('SM5: re-paying a VehicleRecord with transactionStatus === "success" rejects — Paystack and executeWrite never called (ADR-005)', async () => {
      mockSession.executeRead.mockResolvedValueOnce(
        makeMockQueryResult({
          record: {
            properties: {
              id: 'vr_already_paid',
              transactionStatus: 'success',
              arrivalTime: '2024-01-07T08:00:00Z',
              attendance: 50,
              vehicleTopUp: 30,
            },
          },
          stream: { properties: { bankAccount: 'fle_account' } },
          bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
          isToday: true,
          leader: {
            properties: {
              id: 'm_1',
              firstName: 'Kofi',
              lastName: 'Mensah',
              email: 'k@example.com',
            },
          },
        })
      )

      await expect(
        arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)
      ).rejects.toThrow()

      expect(axios as unknown as jest.Mock).not.toHaveBeenCalled()
      expect(mockSession.executeWrite).not.toHaveBeenCalled()
    })

    it('SM5: unconfirmed VehicleRecord (no arrivalTime) is not eligible — Paystack and executeWrite never fire', async () => {
      mockSession.executeRead.mockResolvedValueOnce(
        makeMockQueryResult({
          record: {
            properties: {
              id: 'vr_uncounted',
              transactionStatus: null,
              arrivalTime: null,
              attendance: 0,
              vehicleTopUp: 0,
            },
          },
          stream: { properties: { bankAccount: 'fle_account' } },
          bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
          isToday: true,
          leader: {
            properties: {
              id: 'm_1',
              firstName: 'Kofi',
              lastName: 'Mensah',
              email: 'k@example.com',
            },
          },
        })
      )

      await expect(
        arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)
      ).rejects.toThrow()

      expect(axios as unknown as jest.Mock).not.toHaveBeenCalled()
      expect(mockSession.executeWrite).not.toHaveBeenCalled()
    })

    it('SM5: attendance < 8 → not eligible; Paystack and executeWrite never called', async () => {
      mockSession.executeRead.mockResolvedValueOnce(
        makeMockQueryResult({
          record: {
            properties: {
              id: 'vr_small',
              transactionStatus: null,
              arrivalTime: '2024-01-07T08:00:00Z',
              attendance: 5,
              vehicleTopUp: 30,
            },
          },
          stream: { properties: { bankAccount: 'fle_account' } },
          bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
          isToday: true,
          leader: {
            properties: {
              id: 'm_1',
              firstName: 'Kofi',
              lastName: 'Mensah',
              email: 'k@example.com',
            },
          },
        })
      )

      await expect(
        arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)
      ).rejects.toThrow()

      expect(axios as unknown as jest.Mock).not.toHaveBeenCalled()
      expect(mockSession.executeWrite).not.toHaveBeenCalled()
    })

    it('SM5: re-paying surfaces the correct error message — "Money has already been sent to this bacenta" (SYN-118)', async () => {
      mockSession.executeRead.mockResolvedValueOnce(
        makeMockQueryResult({
          record: {
            properties: {
              id: 'vr_already_paid',
              transactionStatus: 'success',
              arrivalTime: '2024-01-07T08:00:00Z',
              attendance: 50,
              vehicleTopUp: 30,
            },
          },
          stream: { properties: { bankAccount: 'fle_account' } },
          bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
          isToday: true,
          leader: {
            properties: {
              id: 'm_1',
              firstName: 'Kofi',
              lastName: 'Mensah',
              email: 'k@example.com',
            },
          },
        })
      )

      await expect(
        arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)
      ).rejects.toThrow('Money has already been sent to this bacenta')
    })

    it('SM5: SYN-285 paying for a bussing record from another day is refused as BAD_USER_INPUT — Paystack and executeWrite never fire', async () => {
      mockSession.executeRead.mockResolvedValueOnce(
        makeMockQueryResult({
          record: {
            properties: {
              id: 'vr_past',
              transactionStatus: null,
              arrivalTime: '2024-01-07T08:00:00Z',
              attendance: 50,
              vehicleTopUp: 30,
            },
          },
          stream: { properties: { bankAccount: 'fle_account' } },
          bacenta: { properties: { id: 'b_1', name: 'Bacenta 1' } },
          isToday: false,
        })
      )

      await expect(
        arrivalsMutation.SendVehicleSupport(null as never, sendArgs, context)
      ).rejects.toMatchObject({
        message:
          'This bussing record is not for today. You can only pay for vehicles bussed today.',
        extensions: { code: 'BAD_USER_INPUT' },
      })
      expect(axios as unknown as jest.Mock).not.toHaveBeenCalled()
      expect(mockSession.executeWrite).not.toHaveBeenCalled()
    })
  })

  it('SM5: setVehicleRecordTransactionSuccessful Cypher writes transactionStatus + transactionReference + paystackTransferCode in one SET', () => {
    expect(setVehicleRecordTransactionSuccessful).toMatch(
      /SET record\.transactionStatus = \$responseStatus,\s*record\.transactionReference = \$transactionReference,\s*record\.paystackTransferCode = \$transferCode/
    )
  })
})

// ===========================================================================
// NEGATIVE AUTH — roles outside the matrix
// ===========================================================================
describe('SM5 — negative auth: roles outside the SM5 matrix cannot transition', () => {
  it('SM5: ConfirmVehicleByAdmin — isAuth throws FORBIDDEN for a non-counter role (leaderBacenta)', async () => {
    ;(isAuth as jest.Mock).mockImplementationOnce(() => {
      throw new Error('You are not permitted to run this mutation')
    })

    await expect(
      arrivalsMutation.ConfirmVehicleByAdmin(
        null as never,
        {
          bacentaId: 'b_1',
          bussingRecordId: 'br_1',
          vehicleRecordId: 'vr_1',
          leaderDeclaration: 20,
          attendance: 25,
          vehicle: 'Sprinter',
          picture: 'p',
        } as never,
        context
      )
    ).rejects.toThrow('not permitted')
  })

  it('SM5: SetVehicleSupport — isAuth throws FORBIDDEN for tellerStream (not in the helpers list)', async () => {
    ;(isAuth as jest.Mock).mockImplementationOnce(() => {
      throw new Error('You are not permitted to run this mutation')
    })

    const tellerContext = {
      ...context,
      jwt: { ...mockJwt, roles: ['tellerStream'] },
    } as unknown as Context

    await expect(
      arrivalsMutation.SetVehicleSupport(
        null as never,
        { vehicleRecordId: 'vr_1' },
        tellerContext
      )
    ).rejects.toThrow('not permitted')
  })

  it('SM5: SendVehicleSupport — isAuth throws FORBIDDEN for a plain leaderBacenta', async () => {
    ;(isAuth as jest.Mock).mockImplementationOnce(() => {
      throw new Error('You are not permitted to run this mutation')
    })

    await expect(
      arrivalsMutation.SendVehicleSupport(
        null as never,
        {
          vehicleRecordId: 'vr_1',
          momoName: 'x',
          momoNumber: '0240000000',
          vehicleTopUp: 30,
          outbound: false,
        },
        context
      )
    ).rejects.toThrow('not permitted')
  })

  it('SM5: RecordVehicleFromBacenta — isAuth throws FORBIDDEN for arrivalsCounterStream (counters cannot submit)', async () => {
    ;(isAuth as jest.Mock).mockImplementationOnce(() => {
      throw new Error('You are not permitted to run this mutation')
    })

    const counterContext = {
      ...context,
      jwt: { ...mockJwt, roles: ['arrivalsCounterStream'] },
    } as unknown as Context

    await expect(
      arrivalsMutation.RecordVehicleFromBacenta(
        null as never,
        {
          bacentaId: 'b_1',
          bussingRecordId: 'br_1',
          leaderDeclaration: 20,
          vehicle: 'Sprinter',
          picture: 'p',
        },
        counterContext
      )
    ).rejects.toThrow('not permitted')
  })

  // NOTE: tellerStream has no edge in SM5 at all. The ticket asks "Approved
  // → Paid only via tellerStream" — characterised here as NOT the case: the
  // paid edge runs under permitArrivalsHelpers('Stream') = arrivalsCounterStream
  // + arrivalsPayerCouncil. tellerStream is the SM2 (banking) confirmer, not
  // an SM5 actor.
})
