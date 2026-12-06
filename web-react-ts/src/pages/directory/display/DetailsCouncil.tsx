import { useQuery } from '@apollo/client'
import ApolloWrapper from 'components/base-component/ApolloWrapper'
import DisplayChurchDetails from 'components/DisplayChurchDetails/DisplayChurchDetails'
import { ChurchContext } from 'contexts/ChurchContext'
import { permitAdmin } from 'permission-utils'
import React, { useContext, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { DISPLAY_COUNCIL } from './ReadQueries'
import useClickCard from 'hooks/useClickCard'
import { DetailsArray } from './DetailsBacenta'

const DetailsCouncil = () => {
  const { t } = useTranslation()
  const { councilId, setFilters } = useContext(ChurchContext)
  const { setChurch } = useClickCard()
  const navigate = useNavigate()
  const { data, loading, error } = useQuery(DISPLAY_COUNCIL, {
    variables: { id: councilId },
  })

  const council = data?.councils[0]
  let breadcrumb = [council?.stream, council]
  useEffect(() => {
    setChurch({ church: council?.stream_name, subChurch: 'bacenta' })
  }, [council?.stream_name, setChurch])

  const details: DetailsArray = [
    {
      title: t('directory.detailsStats.members'),
      number: council?.memberCount || 0,
      link: `/${council?.__typename?.toLowerCase()}/members`,
      width: 12,
    },
    {
      title: t('shared.churchLevelPlural.Governorship'),
      number: council?.governorshipCount || 0,
      link: `/${`Governorship`.toLowerCase()}/displayall`,
    },
    {
      title: t('shared.churchLevelPlural.Bacenta'),
      number: council?.bacentaCount || 0,
      vacationCount: council?.vacationBacentaCount,
      link: '/council/bacentas',
    },
    {
      title: t('directory.detailsStats.pastors'),
      number: council?.pastorCount ?? 0,
      link: '/council/members',
      onClick: () => {
        setFilters({
          gender: [],
          maritalStatus: [],
          occupation: '',
          leaderTitle: ['Pastor'],
          leaderRank: [],
          basonta: [],
        })
        navigate('/council/members')
      },
    },
  ]

  return (
    <ApolloWrapper loading={loading} error={error} data={data} placeholder>
      <DisplayChurchDetails
        loading={loading}
        name={council?.name}
        leaderTitle={t('directory.leaderTitle.councilLeader')}
        churchId={councilId}
        leader={council?.leader}
        admin={council?.admin}
        assistantAdmins={council?.assistantAdmins}
        churchType={council?.__typename}
        subChurch="Governorship"
        details={details}
        editlink="/council/editcouncil"
        editPermitted={permitAdmin('Stream')}
        parentChurchId={council?.stream?.id}
        history={council?.history.length !== 0 && council?.history}
        buttons={council ? council.governorships : []}
        breadcrumb={breadcrumb && breadcrumb}
      />
    </ApolloWrapper>
  )
}

export default DetailsCouncil
