import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import LogoMark from '../components/LogoMark';
import LangToggle from '../components/LangToggle';

// Shown by ProtectedRoute instead of the app whenever the logged-in
// account's email isn't verified yet (see isEmailVerified/EmailVerifiedGuard).
// The user already has a session (they signed up or logged in fine) - they
// just can't do anything until they click the link sent to their inbox.
export default function VerifyEmailRequired() {
  const { t, lang } = useI18n();
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [resent, setResent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function onResend() {
    setError(null);
    setResent(false);
    setSending(true);
    try {
      await api.post('/auth/resend-verification', { lang });
      setResent(true);
    } catch (err: any) {
      setError(err.message || t('verifyRequired.error'));
    } finally {
      setSending(false);
    }
  }

  async function onCheckAgain() {
    setError(null);
    setChecking(true);
    try {
      await refreshUser();
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      setError(err.message || t('verifyRequired.error'));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-slate-50 to-amber-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        <div className="mb-6 flex flex-col items-center">
          <LogoMark size={48} />
          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">{t('verifyRequired.title')}</h1>
        </div>

        <p className="mb-4 text-sm text-slate-600">{t('verifyRequired.body', { email: user?.email ?? '' })}</p>

        {error && <div className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">{error}</div>}
        {resent && <div className="mb-3 rounded bg-green-50 p-2 text-sm text-green-800">{t('verifyRequired.resent')}</div>}

        <div className="space-y-2">
          <button
            onClick={onCheckAgain}
            disabled={checking}
            className="w-full rounded bg-indigo-600 py-2 text-sm text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-50"
          >
            {checking ? t('common.working') : t('verifyRequired.checkAgain')}
          </button>
          <button
            onClick={onResend}
            disabled={sending}
            className="w-full rounded border border-slate-300 py-2 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            {sending ? t('common.sending') : t('verifyRequired.resend')}
          </button>
          <button onClick={logout} className="w-full py-2 text-sm text-slate-400 hover:text-slate-600">
            {t('common.logOut')}
          </button>
        </div>

        <div className="mt-4 flex justify-center">
          <LangToggle />
        </div>
      </div>
    </div>
  );
}
