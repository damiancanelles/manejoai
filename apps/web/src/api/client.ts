const TOKEN_KEY = 'manejoai_token';

// Empty by default - the frontend calls relative "/api/..." paths, which
// Vite's dev proxy (local) or netlify.toml's redirect (production) forwards
// to the real API, same origin as far as the browser's concerned. Setting
// this at build time (e.g. VITE_API_BASE_URL=https://api.manejoai.cloud -
// bare host, no trailing /api) makes the frontend call a different API
// directly instead - used for the production build.
export const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { ...(options.headers as any) };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/api${path}`, { ...options, headers });

  // /auth/login and /auth/register return their own 401 for plain bad
  // credentials (see auth.service.ts) - that's not an expired session (there
  // was never one), so it should surface as-is below, not get rewritten and
  // trigger a pointless redirect back to the page the user is already on.
  if (res.status === 401 && !path.startsWith('/auth/')) {
    setToken(null);
    window.location.href = '/login';
    throw new Error('Session expired');
  }

  // Subscription lapsed (trial ended unpaid, or a renewal failed) - still
  // logged in, just not allowed to use paid features, so redirect instead
  // of clearing the session. /billing itself never returns this (see
  // SubscriptionGuard - it's never applied to the checkout/portal/business
  // routes that page calls), so this can't loop.
  if (res.status === 402 && window.location.pathname !== '/billing') {
    window.location.href = '/billing';
    throw new Error('Subscription required');
  }

  // Email not verified yet (see EmailVerifiedGuard) - a 403 carries this
  // specific `code` rather than just a message, since 403 is also used for
  // other, non-redirecting cases (CrewGuard, ProTierGuard). Still logged in,
  // so redirect to the verify screen instead of clearing the session.
  if (res.status === 403 && window.location.pathname !== '/verify-email-required') {
    const body = await res.json().catch(() => ({}));
    if (body.code === 'EMAIL_NOT_VERIFIED') {
      window.location.href = '/verify-email-required';
      throw new Error('Email verification required');
    }
    throw new Error(body.message || 'Request failed (403)');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || `Request failed (${res.status})`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T,>(path: string) => request<T>(path),
  post: <T,>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  patch: <T,>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: <T,>(path: string) => request<T>(path, { method: 'DELETE' }),
};
