import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { isCrew, isEmailVerified, isLoggedIn, isSuperAdmin } from '../context/AuthContext';

export default function ProtectedRoute() {
  const location = useLocation();
  if (!isLoggedIn()) return <Navigate to="/login" replace />;
  // A crew account only ever gets /crew - every other API route 403s for
  // it (CrewGuard), so sending it anywhere else in the app would just be a
  // page full of failed requests.
  if (isCrew() && location.pathname !== '/crew') return <Navigate to="/crew" replace />;
  // Hard-blocked until the sign-up email is verified - mirrors
  // EmailVerifiedGuard on the backend (same SUPERADMIN exemption; crew is
  // never affected since it's always already-verified, see isEmailVerified).
  if (!isSuperAdmin() && !isEmailVerified() && location.pathname !== '/verify-email-required') {
    return <Navigate to="/verify-email-required" replace />;
  }
  return <Outlet />;
}
