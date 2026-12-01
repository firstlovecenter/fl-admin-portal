import useCan from 'hooks/useCan'
import { permitArrivalsExport } from 'permission-utils'

import { ArrivalsDownloadLevel } from './buildArrivalsWorkbook'

// SYN-294 — mirrors the API gate on the arrivals export: a
// `permitArrivalsExport` role (leaders, admins, arrivals admins and, at
// Council, the Arrivals Payer) held AT this church, as
// `assertArrivalsExportScope` checks there. Per church, not on the coarse
// roles: the Stream dashboard admits counters and payers, the report scope
// picker offers counter and teller scopes, and a payer for one Council must
// not be offered another Council's export the API refuses.
const useCanExportArrivals = (
  level: ArrivalsDownloadLevel | null,
  churchId: string | undefined | null
): boolean => useCan(level ? permitArrivalsExport(level) : [], churchId)

export default useCanExportArrivals
