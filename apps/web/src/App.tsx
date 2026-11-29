import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import ConfirmAccount from './pages/ConfirmAccount';
import VerifyEmailRequired from './pages/VerifyEmailRequired';
import NotFound from './pages/NotFound';
import Dashboard from './pages/Dashboard';
import Accounts from './pages/Accounts';
import AccountDetail from './pages/AccountDetail';
import Jobs from './pages/Jobs';
import JobNew from './pages/JobNew';
import JobDetail from './pages/JobDetail';
import Quotes from './pages/Quotes';
import QuoteNew from './pages/QuoteNew';
import QuoteDetail from './pages/QuoteDetail';
import Invoices from './pages/Invoices';
import InvoiceDetail from './pages/InvoiceDetail';
import InvoiceNew from './pages/InvoiceNew';
import Reports from './pages/Reports';
import IncomingReports from './pages/IncomingReports';
import Team from './pages/Team';
import TeamMemberDetail from './pages/TeamMemberDetail';
import Settings from './pages/Settings';
import Assistant from './pages/Assistant';
import Billing from './pages/Billing';
import PlatformDashboard from './pages/PlatformDashboard';
import Crew from './pages/Crew';
import { isCrew, isLoggedIn, isSuperAdmin } from './context/AuthContext';

// "/" is the public marketing page for a signed-out visitor - a logged-in
// user lands on the real app instead: a super-admin at the platform-wide
// dashboard, a crew account at its own restricted page, everyone else at
// their own business's Dashboard.
function Home() {
  if (!isLoggedIn()) return <Landing />;
  return <Navigate to={isSuperAdmin() ? '/platform' : isCrew() ? '/crew' : '/dashboard'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* Public - the link in the verification/change-confirmation emails
          may be opened signed-out or in a different browser entirely. */}
      <Route path="/confirm-account" element={<ConfirmAccount />} />
      <Route element={<ProtectedRoute />}>
        {/* No sidebar/Layout here - a super-admin has no business of their
            own to navigate (Jobs/Invoices/etc are meaningless for them),
            just this one page. */}
        <Route path="/platform" element={<PlatformDashboard />} />
        {/* Same reason as /platform - no sidebar, since a lapsed business
            can't use anything the sidebar would link to anyway. */}
        <Route path="/billing" element={<Billing />} />
        {/* No sidebar - a crew account's whole app is this one page (see
            ProtectedRoute, which redirects crew here from anywhere else). */}
        <Route path="/crew" element={<Crew />} />
        {/* No sidebar - where ProtectedRoute sends an unverified account;
            nothing else in the sidebar would work for them yet anyway. */}
        <Route path="/verify-email-required" element={<VerifyEmailRequired />} />
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/accounts/:id" element={<AccountDetail />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/new" element={<JobNew />} />
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="/quotes" element={<Quotes />} />
          <Route path="/quotes/new" element={<QuoteNew />} />
          <Route path="/quotes/:id" element={<QuoteDetail />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/invoices/new" element={<InvoiceNew />} />
          <Route path="/invoices/:id" element={<InvoiceDetail />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/job-reports" element={<IncomingReports />} />
          <Route path="/team" element={<Team />} />
          <Route path="/team/:id" element={<TeamMemberDetail />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Route>
      {/* Anything unmatched - used to render a blank page. */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
