import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { MemberContext } from 'contexts/MemberContext'
import type { ServantTree } from 'global-types'

import type { ArrivalsDownloadLevel } from './buildArrivalsWorkbook'
import useCanExportArrivals from './useCanExportArrivals'

// Church spine used below: Stream S holds Councils A and B; Council A holds
// Governorship G. A tree's `reach` is its church plus every church below it.
const tree = (
  type: ServantTree['type'],
  level: ServantTree['level'],
  churchId: string,
  reach: string[]
): ServantTree => ({ type, level, churchId, churchName: churchId, reach })

const PAYER_A = tree('IS_ARRIVALS_PAYER_FOR', 'Council', 'council-a', [
  'council-a',
  'gov-g',
])
const COUNTER_S = tree('COUNTS_ARRIVALS_FOR', 'Stream', 'stream-s', [
  'stream-s',
  'council-a',
  'council-b',
  'gov-g',
])

// SYN-294 — runs the real useCan + canDoAt + permitArrivalsExport, so the FE
// gate is the per-church check the API's arrivals export makes.
const canExport = (
  servantTrees: ServantTree[] | undefined,
  level: ArrivalsDownloadLevel | null,
  churchId: string | undefined
) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemberContext.Provider
      value={{
        currentUser: {
          roles: [],
          authority: servantTrees ? { servantTrees } : undefined,
        },
      }}
    >
      {children}
    </MemberContext.Provider>
  )
  return renderHook(() => useCanExportArrivals(level, churchId), { wrapper })
    .result.current
}

describe('useCanExportArrivals (SYN-294)', () => {
  it('admits the Council arrivals payer on the Council they pay for', () => {
    expect(canExport([PAYER_A], 'Council', 'council-a')).toBe(true)
  })

  it("refuses the payer on another Council, and above or below Council", () => {
    expect(canExport([PAYER_A], 'Council', 'council-b')).toBe(false)
    expect(canExport([PAYER_A], 'Stream', 'stream-s')).toBe(false)
    expect(canExport([PAYER_A], 'Governorship', 'gov-g')).toBe(false)
  })

  it('refuses the Stream arrivals counter at every download level', () => {
    expect(canExport([COUNTER_S], 'Stream', 'stream-s')).toBe(false)
    expect(canExport([COUNTER_S], 'Council', 'council-a')).toBe(false)
    expect(canExport([COUNTER_S], 'Governorship', 'gov-g')).toBe(false)
    expect(canExport([COUNTER_S], 'Campus', 'campus-c')).toBe(false)
  })

  // The security-review case: the payer role must not combine with the
  // counter's Stream edge to unlock a Council the member does not pay for.
  it('keeps a payer who also counts for the Stream to their own Council', () => {
    expect(canExport([PAYER_A, COUNTER_S], 'Council', 'council-a')).toBe(true)
    expect(canExport([PAYER_A, COUNTER_S], 'Council', 'council-b')).toBe(
      false
    )
  })

  it('refuses a Stream teller', () => {
    const teller = tree('IS_TELLER_FOR', 'Stream', 'stream-s', ['stream-s'])
    expect(canExport([teller], 'Stream', 'stream-s')).toBe(false)
  })

  it('admits leaders, admins and arrivals admins inside their church', () => {
    const streamArrivalsAdmin = tree('DOES_ARRIVALS_FOR', 'Stream', 'stream-s', [
      'stream-s',
      'council-a',
      'council-b',
    ])
    const councilAdmin = tree('IS_ADMIN_FOR', 'Council', 'council-b', [
      'council-b',
    ])
    const councilLeader = tree('LEADS', 'Council', 'council-a', [
      'council-a',
      'gov-g',
    ])

    expect(canExport([streamArrivalsAdmin], 'Stream', 'stream-s')).toBe(true)
    expect(canExport([streamArrivalsAdmin], 'Council', 'council-a')).toBe(true)
    expect(canExport([councilAdmin], 'Council', 'council-b')).toBe(true)
    expect(canExport([councilLeader], 'Governorship', 'gov-g')).toBe(true)
  })

  it('refuses a leader outside their church or asking a higher level', () => {
    const governor = tree('LEADS', 'Governorship', 'gov-g', ['gov-g'])
    expect(canExport([governor], 'Council', 'council-a')).toBe(false)
    const councilLeader = tree('LEADS', 'Council', 'council-a', ['council-a'])
    expect(canExport([councilLeader], 'Council', 'council-b')).toBe(false)
  })

  it('is false with no download level, no church or no authority yet', () => {
    expect(canExport([PAYER_A], null, 'council-a')).toBe(false)
    expect(canExport([PAYER_A], 'Council', undefined)).toBe(false)
    expect(canExport(undefined, 'Council', 'council-a')).toBe(false)
  })
})
