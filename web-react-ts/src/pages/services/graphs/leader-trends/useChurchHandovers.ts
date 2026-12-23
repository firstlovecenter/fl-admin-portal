import { useQuery } from '@apollo/client'
import useAuth from 'auth/useAuth'
import { permitAdmin } from 'permission-utils'
import {
  CHURCH_LEADERSHIP_HANDOVERS,
  LeadershipHandover,
} from './LeaderTrendsQueries'

export const useChurchHandovers = (churchId?: string | null) => {
  const { isAuthorised } = useAuth()
  const canViewLeaderTrends = isAuthorised(permitAdmin('Oversight'))

  const { data } = useQuery<{
    churchLeadershipHandovers?: LeadershipHandover[]
  }>(CHURCH_LEADERSHIP_HANDOVERS, {
    variables: { churchId },
    skip: !canViewLeaderTrends || !churchId,
  })

  return {
    canViewLeaderTrends,
    handovers: canViewLeaderTrends ? data?.churchLeadershipHandovers ?? [] : [],
  }
}
