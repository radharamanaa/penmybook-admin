import { Navigate } from 'react-router-dom'
import Operations from './screens/Operations.jsx'
import ConfigSection from './screens/ConfigSection.jsx'
import Pricing from './screens/Pricing.jsx'
import Users from './screens/Users.jsx'
import Signups from './screens/Signups.jsx'
import Waitlist from './screens/Waitlist.jsx'
import Analytics from './screens/Analytics.jsx'
import Feedback from './screens/Feedback.jsx'
import PenchatFeedback from './screens/PenchatFeedback.jsx'
import PenchatUnmetRequests from './screens/PenchatUnmetRequests.jsx'
import Spend from './screens/Spend.jsx'
import AdminAccounts from './screens/AdminAccounts.jsx'
import Audit from './screens/Audit.jsx'
import SystemView from './screens/SystemView.jsx'
import TrustedSites from './screens/TrustedSites.jsx'
import RefundRequests from './screens/RefundRequests.jsx'
import MoneyAlerts from './screens/MoneyAlerts.jsx'

const REFUND_QUEUE_ENABLED = import.meta.env.VITE_ENABLE_REFUND_QUEUE === 'true'

/** The page the admin portal opens on (owner, 16 Dec 2026: Signups first). */
export const ADMIN_LANDING_PATH = '/signups'

export const adminScreenRoutes = [
  { path: '/', element: <Navigate to={ADMIN_LANDING_PATH} replace /> },
  { path: '/operations', element: <Operations /> },
  { path: '/config/:section', element: <ConfigSection /> },
  { path: '/pricing', element: <Pricing /> },
  { path: '/trusted-sites', element: <TrustedSites /> },
  { path: '/signups', element: <Signups /> },
  { path: '/users', element: <Users /> },
  { path: '/waitlist', element: <Waitlist /> },
  { path: '/analytics', element: <Analytics /> },
  { path: '/feedback', element: <Feedback /> },
  { path: '/penchat-feedback', element: <PenchatFeedback /> },
  { path: '/penchat-unmet-requests', element: <PenchatUnmetRequests /> },
  { path: '/spend', element: <Spend /> },
  ...(REFUND_QUEUE_ENABLED
    ? [{ path: '/refund-requests', element: <RefundRequests /> }]
    : []),
  { path: '/money-alerts', element: <MoneyAlerts /> },
  { path: '/accounts', element: <AdminAccounts /> },
  { path: '/audit', element: <Audit /> },
  { path: '/system', element: <SystemView /> },
]
