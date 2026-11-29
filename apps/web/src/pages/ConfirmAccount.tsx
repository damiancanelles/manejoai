import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { isLoggedIn, useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import LogoMark from '../components/LogoMark';
import LangToggle from '../components/LangToggle';

type ConfirmType = 'EMAIL_VERIFY' | 'EMAIL_CHANGE' | 'PHONE_CHANGE' | 'PASSWORD_CHANGE';

// Landing page for every AccountToken link: /confirm-account?token=... -
// the sign-up verification email, and the three "confirm this change"
// emails Settings sends (see UsersService.requestAccountChange on the
// backend). One shared page since it's the same shape every time: call the
// API with the token, then show a message that depends on the `type` it
// hands back.
export default function ConfirmAccount() {
  const t = useT();
  const { refreshUser } = useAuth();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading');
  const [type, setType] = useState<ConfirmType | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The token is single-use, so this effect must only ever POST it once -
  // without this guard, React StrictMode's dev-mode double-invoke would
  // fire it twice, and the second (correctly-rejected, already-used) reply
  // could overwrite the real success state.
  const requested = useRef(false);

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setError(t('confirmAccount.missingToken'));
      return;
    }
    if (requested.current) return;
    requested.current = true;
    api
      .post<{ ok: true; type: ConfirmType }>('/auth/confirm-account', { token })
      .then(async (res) => {
        setType(res.type);
        setStatus('done');
        // Verifying an email can unblock the CURRENT session immediately
        // (no credential changed) - an email/phone/password change is
        // safer to just re-login for, so that's not attempted here.
        if (res.type === 'EMAIL_VERIFY' && isLoggedIn()) {
          await refreshUser().catch(() => {});
        }
      })
      .catch((err: any) => {
        setStatus('error');
        setError(err.message || t('confirmAccount.error'));
      });
    // Only ever run once per link - the token identifies a single-use action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const doneMessage =
    type === 'EMAIL_VERIFY'
      ? t('confirmAccount.doneVerify')
      : type === 'EMAIL_CHANGE'
        ? t('confirmAccount.doneEmail')
        : type === 'PHONE_CHANGE'
          ? t('confirmAccount.donePhone')
          : t('confirmAccount.donePassword');

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-slate-50 to-amber-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        <Link to="/" className="mb-6 flex flex-col items-center">
          <LogoMark size={48} />
        </Link>

        {status === 'loading' && <p className="text-sm text-slate-500">{t('common.loading')}</p>}

        {status === 'done' && (
          <>
            <p className="rounded bg-green-50 p-3 text-sm text-green-800">{doneMessage}</p>
            <Link
              to={type === 'EMAIL_VERIFY' ? '/dashboard' : '/login'}
              className="mt-4 inline-block w-full rounded bg-indigo-600 py-2 text-sm text-white shadow-sm transition-colors hover:bg-indigo-700"
            >
              {type === 'EMAIL_VERIFY' ? t('confirmAccount.continue') : t('confirmAccount.goToLogin')}
            </Link>
          </>
        )}

        {status === 'error' && (
          <>
            <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>
            <Link to="/login" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">
              {t('confirmAccount.goToLogin')}
            </Link>
          </>
        )}

        <div className="mt-4 flex justify-center">
          <LangToggle />
        </div>
      </div>
    </div>
  );
}
