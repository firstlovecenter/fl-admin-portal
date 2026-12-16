import { useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { TrendingUp } from 'lucide-react'
import RoleView from 'auth/RoleView'
import { ChurchContext } from 'contexts/ChurchContext'
import { permitAdmin } from 'permission-utils'
import { Button } from 'components/ui/button'

type LeaderTrendsShortcutProps = {
  leader?: {
    id?: string | null
    firstName?: string | null
    lastName?: string | null
    fullName?: string | null
  } | null
}

const LeaderTrendsShortcut = ({ leader }: LeaderTrendsShortcutProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { clickCard } = useContext(ChurchContext)

  if (!leader?.id) return null

  return (
    <RoleView roles={permitAdmin('Oversight')}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-[44px] shrink-0 gap-1.5"
        onClick={() => {
          clickCard({ id: leader.id, __typename: 'Member' })
          navigate(`/member/trends?memberId=${encodeURIComponent(leader.id!)}`)
        }}
      >
        <TrendingUp className="h-4 w-4 text-churches" aria-hidden="true" />
        <span>{t('services.graphs.viewLeaderTrends')}</span>
      </Button>
    </RoleView>
  )
}

export default LeaderTrendsShortcut
