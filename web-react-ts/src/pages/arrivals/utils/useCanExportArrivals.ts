import useAuth from 'auth/useAuth'
import { permitLeaderAdminArrivals } from 'permission-utils'

import { ArrivalsDownloadLevel } from './buildArrivalsWorkbook'

// SYN-294 — mirrors the API gate on the arrivals export
// (`permitLeaderAdminArrivals` in downloads/arrivals-handler.ts). The Stream and
// Council dashboards and the report scopes also admit arrivals helpers, who were
// offered an export the API always refuses. Same helper both sides (ADR-001).
const useCanExportArrivals = (
  level: ArrivalsDownloadLevel | null
): boolean => {
  const { isAuthorised } = useAuth()
  return level !== null && !!isAuthorised(permitLeaderAdminArrivals(level))
}

export default useCanExportArrivals
