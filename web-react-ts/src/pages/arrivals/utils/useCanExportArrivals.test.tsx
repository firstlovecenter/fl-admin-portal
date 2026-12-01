import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { MemberContext } from 'contexts/MemberContext'
import type { Role } from 'global-types'

import type { ArrivalsDownloadLevel } from './buildArrivalsWorkbook'
import useCanExportArrivals from './useCanExportArrivals'

vi.mock('contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}))

// SYN-294 — runs the real useAuth + permitLeaderAdminArrivals so the FE gate
// is checked against the same role table the API's arrivals export uses.
const canExport = (roles: Role[], level: ArrivalsDownloadLevel | null) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemberContext.Provider value={{ currentUser: { roles } }}>
      {children}
    </MemberContext.Provider>
  )
  return renderHook(() => useCanExportArrivals(level), { wrapper }).result
    .current
}

describe('useCanExportArrivals (SYN-294)', () => {
  it('refuses the Stream arrivals counter the API refuses', () => {
    expect(canExport(['arrivalsCounterStream'], 'Stream')).toBe(false)
  })

  it('refuses the Council arrivals payer at Stream and Council', () => {
    expect(canExport(['arrivalsPayerCouncil'], 'Stream')).toBe(false)
    expect(canExport(['arrivalsPayerCouncil'], 'Council')).toBe(false)
  })

  it('refuses a Stream teller', () => {
    expect(canExport(['tellerStream'], 'Stream')).toBe(false)
  })

  it('refuses a lower-level leader asking for a higher level', () => {
    expect(canExport(['leaderGovernorship'], 'Stream')).toBe(false)
  })

  it('admits leaders, admins and arrivals admins at their level', () => {
    expect(canExport(['leaderStream'], 'Stream')).toBe(true)
    expect(canExport(['adminCouncil'], 'Council')).toBe(true)
    expect(canExport(['arrivalsAdminStream'], 'Stream')).toBe(true)
    expect(canExport(['leaderCampus'], 'Governorship')).toBe(true)
  })

  it('admits a helper who also holds a qualifying role', () => {
    expect(canExport(['arrivalsCounterStream', 'leaderStream'], 'Stream')).toBe(
      true
    )
  })

  it('is false with no download level', () => {
    expect(canExport(['leaderStream'], null)).toBe(false)
  })
})
