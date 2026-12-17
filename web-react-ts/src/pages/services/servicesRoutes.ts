import {
  permitAdmin,
  permitLeaderAdmin,
  permitLeaderAdminArrivals,
  permitMe,
  permitTellerStream,
} from 'permission-utils'
import { banking } from './banking/self-banking/selfBankingRoutes'
import { manualBankingRoutes } from './banking/manual-banking/manualBankingRoutes'
import { LazyRouteTypes } from 'global-types'
import { lazy } from 'react'
import { downloadReports } from './download-reports/downloadReportsRoutes'
import { streamServicesRoutes } from './defaulters/stream-services/streamDefaultersRoutes'

const BacentaService = lazy(
  () => import('pages/services/record-service/BacentaService')
)
const BacentaServiceDetails = lazy(
  () => import('pages/services/record-service/BacentaServiceDetails')
)
const GovernorshipService = lazy(
  () => import('pages/services/record-service/GovernorshipService')
)
const GovernorshipServiceDetails = lazy(
  () => import('pages/services/record-service/GovernorshipServiceDetails')
)

const BacentaServiceCancelled = lazy(
  () => import('pages/services/record-service/BacentaServiceCancelled')
)
const StreamServiceCancelled = lazy(
  () => import('pages/services/record-service/StreamServiceCancelled')
)
const BacentaReport = lazy(() => import('pages/services/graphs/BacentaGraphs'))
const GovernorshipReport = lazy(
  () => import('pages/services/graphs/GovernorshipGraphs')
)
const CouncilReport = lazy(() => import('pages/services/graphs/CouncilGraphs'))
const Banked = lazy(() => import('pages/services/defaulters/Banked'))
const BankingDefaulters = lazy(
  () => import('pages/services/defaulters/BankingDefaulters')
)
const CancelledServicesThisWeek = lazy(
  () => import('pages/services/defaulters/CancelledServiceThisWeek')
)
const CouncilByGovernorship = lazy(
  () =>
    import(
      'pages/services/defaulters/church-by-subchurch/CouncilByGovernorship'
    )
)
const FormDefaulters = lazy(
  () => import('pages/services/defaulters/FormDefaulters')
)
const ServicesThisWeek = lazy(
  () => import('pages/services/defaulters/ServicesThisWeek')
)
const GovernorshipJointNotBanked = lazy(
  () => import('pages/services/defaulters/GovernorshipNotBankedThisWeek')
)
const CouncilJointNotBanked = lazy(
  () => import('pages/services/defaulters/CouncilNotBankedThisWeek')
)
const GovernorshipJointBanked = lazy(
  () => import('pages/services/defaulters/GovernorshipBankedThisWeek')
)
const CouncilJointBanked = lazy(
  () => import('pages/services/defaulters/CouncilBankedThisWeek')
)
const ServicesMenu = lazy(() => import('pages/services/menus/ServicesMenu'))
const StreamReport = lazy(() => import('pages/services/graphs/StreamGraphs'))
const CampusReport = lazy(() => import('pages/services/graphs/CampusGraphs'))
const OversightReport = lazy(
  () => import('pages/services/graphs/OversightGraphs')
)
const DenominationReport = lazy(
  () => import('pages/services/graphs/DenominationGraphs')
)
const LeaderTrendsHub = lazy(
  () => import('pages/services/graphs/leader-trends/LeaderTrendsHub')
)
const LeaderTrendsPage = lazy(
  () => import('pages/services/graphs/leader-trends/LeaderTrendsPage')
)
const LeaderTrendsPrint = lazy(
  () => import('pages/services/graphs/leader-trends/LeaderTrendsPrint')
)

export const leaderTrendsPrintRoutes: LazyRouteTypes[] = [
  {
    path: '/member/trends/print',
    element: LeaderTrendsPrint,
    roles: permitAdmin('Oversight'),
    placeholder: false,
  },
]
const StreamByCouncil = lazy(
  () => import('pages/services/defaulters/church-by-subchurch/StreamByCouncil')
)
const StreamByGovernorship = lazy(
  () =>
    import(
      'pages/services/defaulters/church-by-subchurch/StreamByGovernorship'
    )
)
const CampusByStream = lazy(
  () => import('pages/services/defaulters/church-by-subchurch/CampusByStream')
)
const OversightByCampus = lazy(
  () =>
    import('pages/services/defaulters/church-by-subchurch/OversightByCampus')
)
const GovernorshipBankingSlipView = lazy(
  () => import('pages/services/banking/banking-slip/GovernorshipView')
)
const GovernorshipBankingSlipSubmission = lazy(
  () => import('pages/services/banking/banking-slip/GovernorshipSubmission')
)
const CouncilService = lazy(
  () => import('pages/services/record-service/CouncilService')
)
const CouncilServiceDetails = lazy(
  () => import('pages/services/record-service/CouncilServiceDetails')
)
const CouncilBankingSlipView = lazy(
  () => import('pages/services/banking/banking-slip/CouncilView')
)
const StreamBankingSlipView = lazy(
  () => import('pages/services/banking/banking-slip/StreamView')
)
const CouncilBankingSlipSubmission = lazy(
  () => import('pages/services/banking/banking-slip/CouncilSubmission')
)
const StreamBankingSlipSubmission = lazy(
  () => import('pages/services/banking/banking-slip/StreamSubmission')
)
const StreamService = lazy(
  () => import('pages/services/record-service/StreamService')
)
const StreamRecordSpecialService = lazy(
  () => import('pages/services/special-service/StreamRecordSpecialService')
)
const StreamServiceDetails = lazy(
  () => import('pages/services/record-service/StreamServiceDetails')
)
const CampusService = lazy(
  () => import('pages/services/record-service/CampusService')
)
const CampusServiceDetails = lazy(
  () => import('pages/services/record-service/CampusServiceDetails')
)
const DefaultersDashboard = lazy(
  () => import('./defaulters/DefaultersDashboard')
)
const TrendsMenu = lazy(() => import('./graphs/TrendsMenu'))

const BacentaBankingSlipSubmission = lazy(
  () => import('pages/services/banking/banking-slip/BacentaSubmission')
)
const BacentaBankingSlipView = lazy(
  () => import('pages/services/banking/banking-slip/BacentaView')
)

export const services: LazyRouteTypes[] = [
  ...downloadReports,
  ...streamServicesRoutes,
  ...manualBankingRoutes,
  ...banking,
  {
    path: '/services',
    element: ServicesMenu,
    roles: [
      ...permitLeaderAdmin('Bacenta'),
      ...permitTellerStream(),
    ],
    placeholder: true,
  },
  {
    path: '/services/bacenta/banking-slips',
    element: BacentaBankingSlipView,
    roles: permitLeaderAdmin('Bacenta'),
    placeholder: true,
  },
  {
    path: '/bacenta/banking-slip/submission',
    element: BacentaBankingSlipSubmission,
    roles: permitAdmin('Campus'),
    placeholder: true,
  },
  {
    path: '/services/governorship/banking-slips',
    element: GovernorshipBankingSlipView,
    roles: permitLeaderAdmin('Campus'),
    placeholder: true,
  },
  {
    path: '/services/council/banking-slips',
    element: CouncilBankingSlipView,
    roles: permitLeaderAdmin('Council'),
    placeholder: true,
  },
  {
    path: '/services/stream/banking-slips',
    element: StreamBankingSlipView,
    roles: permitLeaderAdmin('Stream'),
    placeholder: true,
  },
  {
    path: '/governorship/banking-slip/submission',
    element: GovernorshipBankingSlipSubmission,
    roles: permitAdmin('Campus'),
    placeholder: true,
  },
  {
    path: '/council/banking-slip/submission',
    element: CouncilBankingSlipSubmission,
    roles: permitAdmin('Campus'),
    placeholder: true,
  },
  {
    path: '/stream/banking-slip/submission',
    element: StreamBankingSlipSubmission,
    roles: permitAdmin('Campus'),
  },

]

export const graphs: LazyRouteTypes[] = [
  {
    path: '/trends',
    element: TrendsMenu,
    // Trends is meaningless for single-purpose roles (e.g. Stream Arrivals
    // Counter) — gate URL access to the same operational set as the rest
    // of the dashboard chrome.
    roles: permitMe('Bacenta'),
    placeholder: true,
  },
  {
    path: '/bacenta/graphs',
    element: BacentaReport,
    roles: [...permitLeaderAdminArrivals('Bacenta'), ...permitTellerStream()],
    placeholder: true,
  },

  {
    path: '/governorship/graphs',
    element: GovernorshipReport,
    roles: [
      ...permitLeaderAdminArrivals('Governorship'),
      ...permitTellerStream(),
    ],
    placeholder: true,
  },

  {
    path: '/council/graphs',
    element: CouncilReport,
    roles: [...permitLeaderAdminArrivals('Council'), ...permitTellerStream()],
    placeholder: true,
  },
  {
    path: '/stream/graphs',
    element: StreamReport,
    roles: permitLeaderAdminArrivals('Stream'),
    placeholder: true,
  },
  {
    path: '/campus/graphs',
    element: CampusReport,
    roles: permitLeaderAdminArrivals('Campus'),
    placeholder: true,
  },
  {
    path: '/oversight/graphs',
    element: OversightReport,
    roles: permitLeaderAdminArrivals('Oversight'),
    placeholder: true,
  },
  {
    path: '/denomination/graphs',
    element: DenominationReport,
    roles: permitLeaderAdminArrivals('Denomination'),
    placeholder: true,
  },
  {
    path: '/trends/leaders',
    element: LeaderTrendsHub,
    roles: permitAdmin('Oversight'),
    placeholder: true,
  },
  {
    path: '/member/trends',
    element: LeaderTrendsPage,
    roles: permitAdmin('Oversight'),
    placeholder: true,
  },
  {
    path: '/services/bacenta/no-service',
    element: BacentaServiceCancelled,
    roles: permitLeaderAdmin('Bacenta'),
    placeholder: true,
  },

  //Bacenta Service Things
  {
    path: '/bacenta/record-service',
    element: BacentaService,
    roles: permitLeaderAdmin('Bacenta'),
    placeholder: false,
  },
  {
    path: '/bacenta/service-details',
    element: BacentaServiceDetails,
    roles: [...permitLeaderAdmin('Bacenta'), ...permitTellerStream()],
    placeholder: false,
  },

  //Governorship Services
  {
    path: '/governorship/record-service',
    element: GovernorshipService,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: false,
  },
  {
    path: '/governorship/service-details',
    element: GovernorshipServiceDetails,
    roles: [...permitLeaderAdmin('Governorship'), ...permitTellerStream()],
    placeholder: false,
  },

  //Council Services
  {
    path: '/council/record-service',
    element: CouncilService,
    roles: permitLeaderAdmin('Council'),
    placeholder: false,
  },
  {
    path: '/council/service-details',
    element: CouncilServiceDetails,
    roles: [...permitLeaderAdmin('Council'), ...permitTellerStream()],
    placeholder: false,
  },

  //Stream Services
  {
    path: '/stream/record-service',
    element: StreamService,
    roles: permitLeaderAdmin('Stream'),
    placeholder: false,
  },
  {
    path: '/stream/record-special-service',
    element: StreamRecordSpecialService,
    roles: permitLeaderAdmin('Stream'),
    placeholder: false,
  },
  {
    path: '/stream/service-details',
    element: StreamServiceDetails,
    roles: permitLeaderAdmin('Stream'),
    placeholder: false,
  },
  {
    path: '/services/stream/no-service',
    element: StreamServiceCancelled,
    roles: permitLeaderAdmin('Stream'),
    placeholder: false,
  },

  //Campus Services
  {
    path: '/campus/record-service',
    element: CampusService,
    roles: permitLeaderAdmin('Campus'),
    placeholder: false,
  },
  {
    path: '/campus/service-details',
    element: CampusServiceDetails,
    roles: permitLeaderAdmin('Campus'),
    placeholder: false,
  },

  //Defaulters Flow
  {
    path: '/services/defaulters/dashboard',
    element: DefaultersDashboard,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/form-defaulters',
    element: FormDefaulters,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/banking-defaulters',
    element: BankingDefaulters,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/governorship-banking-defaulters',
    element: GovernorshipJointNotBanked,
    roles: permitLeaderAdmin('Council'),
    placeholder: true,
  },
  {
    path: '/services/council-banking-defaulters',
    element: CouncilJointNotBanked,
    roles: permitLeaderAdmin('Stream'),
    placeholder: true,
  },
  {
    path: '/services/governorship-banked',
    element: GovernorshipJointBanked,
    roles: permitLeaderAdmin('Council'),
    placeholder: true,
  },
  {
    path: '/services/council-banked',
    element: CouncilJointBanked,
    roles: permitLeaderAdmin('Stream'),
    placeholder: true,
  },
  {
    path: '/services/banked',
    element: Banked,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/filled-services',
    element: ServicesThisWeek,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/cancelled-services',
    element: CancelledServicesThisWeek,
    roles: permitLeaderAdmin('Governorship'),
    placeholder: true,
  },
  {
    path: '/services/council-by-governorship',
    element: CouncilByGovernorship,
    roles: permitLeaderAdmin('Council'),
    placeholder: true,
  },
  {
    path: '/services/stream-by-council',
    element: StreamByCouncil,
    roles: permitLeaderAdmin('Stream'),
    placeholder: true,
  },
  {
    path: '/services/stream-by-governorship',
    element: StreamByGovernorship,
    roles: permitLeaderAdmin('Stream'),
    placeholder: true,
  },
  {
    path: '/services/campus-by-stream',
    element: CampusByStream,
    roles: permitLeaderAdmin('Campus'),
    placeholder: true,
  },

  {
    path: '/services/oversight-by-campus',
    element: OversightByCampus,
    roles: permitLeaderAdmin('Oversight'),
    placeholder: true,
  },
]
