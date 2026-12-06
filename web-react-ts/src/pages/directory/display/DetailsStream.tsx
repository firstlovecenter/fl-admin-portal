import { useQuery } from '@apollo/client'
import ApolloWrapper from 'components/base-component/ApolloWrapper'
import DisplayChurchDetails from 'components/DisplayChurchDetails/DisplayChurchDetails'
import { ChurchContext } from 'contexts/ChurchContext'
import React, { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { DISPLAY_STREAM } from './ReadQueries'
import { permitAdmin } from 'permission-utils'
import { DetailsArray } from './DetailsBacenta'

const DetailsStream = () => {
  const { t } = useTranslation()
  const { streamId, setFilters } = useContext(ChurchContext)
  const navigate = useNavigate()

  const { data, loading, error } = useQuery(DISPLAY_STREAM, {
    variables: { id: streamId },
  })

  const stream = data?.streams[0]
  let breadcrumb = [stream?.campus, stream]
  const details: DetailsArray = [
    {
      title: t('directory.detailsStats.members'),
      number: stream?.memberCount || 0,
      link: `/${stream?.__typename?.toLowerCase()}/members`,
      width: 12,
    },
    {
      title: t('directory.detailsStats.meetingDay'),
      number: stream?.meetingDay.day,
      link: '#',
    },
    {
      title: t('directory.detailsStats.vacationStatus'),
      number: stream?.vacationStatus,
      link: '#',
    },
    {
      title: t('directory.detailsStats.bankAccount'),
      number: stream?.bankAccount,
      link: '#',
    },
    {
      title: t('shared.churchLevelPlural.Council'),
      number: stream?.councilCount || 0,
      link: `/${`Council`.toLowerCase()}/displayall`,
    },
    {
      title: t('directory.detailsStats.pastors'),
      number: stream?.pastorCount || '0',
      link: '/stream/members',
      onClick: () => {
        setFilters({
          gender: [],
          maritalStatus: [],
          occupation: '',
          leaderTitle: ['Pastor'],
          leaderRank: [],
          basonta: [],
        })
        navigate('/stream/members')
      },
    },
    {
      title: t('shared.churchLevelPlural.Governorship'),
      number: stream?.governorshipCount,
      link: `/stream/governorships`,
    },
    {
      title: t('shared.churchLevelPlural.Bacenta'),
      number: stream?.bacentaCount || 0,
      vacationCount: stream?.vacationBacentaCount,
      link: '/stream/bacentas',
    },
  ]

  return (
    <ApolloWrapper loading={loading} error={error} data={data} placeholder>
      <DisplayChurchDetails
        name={stream?.name}
        church={stream}
        subChurch="Council"
        leaderTitle={t('directory.leaderTitle.streamLeader')}
        leader={stream?.leader}
        admin={stream?.admin}
        assistantAdmins={stream?.assistantAdmins}
        churchId={streamId}
        churchType={stream?.__typename}
        details={details}
        editlink="/stream/editstream"
        editPermitted={permitAdmin('Campus')}
        parentChurchId={stream?.campus?.id}
        history={stream?.history.length !== 0 && stream?.history}
        buttons={stream?.councils ?? []}
        breadcrumb={breadcrumb && breadcrumb}
        loading={loading}
      />
    </ApolloWrapper>
  )
}

export default DetailsStream
