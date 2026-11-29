import { createContext, useContext, useState, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api/client';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'STAFF' | 'SUPERADMIN' | 'CREW';
  // Null until the sign-up verification link is clicked - see
  // EmailVerifiedGuard on the backend and ProtectedRoute here, which
  // redirects to /verify-email-required until this is set.
  emailVerifiedAt: string | null;
}

export interface Business {
  id: string;
  name: string;
  addressLine1: string;
  addressLine2: string | null;
  phone: string | null;
  // The local part of this business's sending address, <emailSlug>@manejoai.cloud
  // - not editable (see Settings), shown there for reference.
  emailSlug: string;
  replyToEmail: string | null;
  // Mirrors Stripe's own status strings (trialing/active/past_due/canceled/...)
  // - see the Billing page and SubscriptionGuard on the backend.
  subscriptionStatus: string;
  // "basic" ($5) or "pro" ($25, adds the AI assistant). See the Billing
  // page and ProTierGuard on the backend.
  subscriptionTier: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

interface RegisterInput {
  businessName: string;
  addressLine1: string;
  addressLine2?: string;
  phone?: string;
  name: string;
  email: string;
  password: string;
  // Must be true - the server rejects sign-up without it.
  acceptTerms: boolean;
  // Language for the verification email - whatever the app is showing.
  lang?: 'en' | 'es';
}

interface AuthContextValue {
  user: AuthUser | null;
  business: Business | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (input: RegisterInput) => Promise<AuthUser>;
  logout: () => void;
  // Syncs a freshly-saved Business (e.g. from the Settings page's own PATCH
  // call) into context + localStorage, so invoice PDFs/emails pick up the
  // new name/address immediately without needing a re-login.
  setBusiness: (business: Business) => void;
  // Re-fetches GET /users/me and syncs it into context + localStorage -
  // used right after confirming an email verification or an email/phone
  // change, so the app reflects it immediately without a fresh login.
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStored<T>(key: string): T | null {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => readStored('manejoai_user'));
  const [business, setBusinessState] = useState<Business | null>(() => readStored('manejoai_business'));
  const [loading] = useState(false);
  const navigate = useNavigate();

  function setBusiness(next: Business) {
    localStorage.setItem('manejoai_business', JSON.stringify(next));
    setBusinessState(next);
  }

  async function refreshUser() {
    const me = await api.get<{ id: string; email: string; name: string; phone: string | null; role: AuthUser['role']; emailVerifiedAt: string | null }>(
      '/users/me',
    );
    const next: AuthUser = { id: me.id, email: me.email, name: me.name, role: me.role, emailVerifiedAt: me.emailVerifiedAt };
    localStorage.setItem('manejoai_user', JSON.stringify(next));
    setUser(next);
  }

  function storeSession(res: { accessToken: string; user: AuthUser; business: Business }) {
    setToken(res.accessToken);
    localStorage.setItem('manejoai_user', JSON.stringify(res.user));
    setUser(res.user);
    setBusiness(res.business);
    return res.user;
  }

  async function login(email: string, password: string) {
    const res = await api.post<{ accessToken: string; user: AuthUser; business: Business }>('/auth/login', {
      email,
      password,
    });
    return storeSession(res);
  }

  // Auto-logs in on success, same as login() - no separate sign-in step
  // after registering.
  async function register(input: RegisterInput) {
    const res = await api.post<{ accessToken: string; user: AuthUser; business: Business }>(
      '/auth/register',
      input,
    );
    return storeSession(res);
  }

  // Clears the session and sends the browser to /login - just clearing the
  // token left whoever clicked "Log out" sitting on the same protected page
  // (ProtectedRoute only re-checks on navigation, not on this state change).
  function logout() {
    setToken(null);
    localStorage.removeItem('manejoai_user');
    localStorage.removeItem('manejoai_business');
    setUser(null);
    setBusinessState(null);
    navigate('/login', { replace: true });
  }

  return (
    <AuthContext.Provider value={{ user, business, loading, login, register, logout, setBusiness, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function isLoggedIn() {
  return !!getToken();
}

// Read directly from storage (not the React context) so route-level checks
// in App.tsx can use it outside a component, same as isLoggedIn().
export function isSuperAdmin() {
  return readStored<AuthUser>('manejoai_user')?.role === 'SUPERADMIN';
}

// A crew account - restricted to job reports + clock in/out, same as the
// mobile app's CrewTabs. Every other backend route 403s for this role
// (CrewGuard), so the full sidebar app is never shown to them - see
// ProtectedRoute and Home() in App.tsx.
export function isCrew() {
  return readStored<AuthUser>('manejoai_user')?.role === 'CREW';
}

// True once the sign-up verification link has been clicked. Every account
// created before this feature existed (and every crew account, created by
// an admin rather than self-signed-up) is backfilled/created already
// verified - see the email_verification_and_account_changes migration and
// UsersService.createCrewUser. Checked by ProtectedRoute, same pattern as
// isCrew()/isSuperAdmin().
export function isEmailVerified() {
  return !!readStored<AuthUser>('manejoai_user')?.emailVerifiedAt;
}
