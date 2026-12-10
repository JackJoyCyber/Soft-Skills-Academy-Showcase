// First-time setup and a forgotten passphrase (both need the server's setup code), and sign-in with
// the facilitator or the presenter passphrase.
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { Button } from '../components/Dialog';
import { useStore } from '../store';

export function AuthScreen() {
  const auth = useStore((s) => s.auth)!;
  const refreshAuth = useStore((s) => s.refreshAuth);
  const refreshState = useStore((s) => s.refreshState);
  const [forgot, setForgot] = useState(false);
  const setup = auth.setupRequired || forgot;
  const [setupCode, setSetupCode] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setup) {
      if (passphrase.length < 12) return setError('Use at least 12 characters. A short sentence works well.');
      if (passphrase !== confirm) return setError('The two passphrases do not match.');
    }
    setBusy(true);
    try {
      if (forgot) await api('POST', '/api/auth/reset', { setupCode, passphrase });
      else if (setup) await api('POST', '/api/auth/setup', { setupCode, passphrase });
      else await api('POST', '/api/auth/login', { passphrase });
      setPassphrase('');
      setConfirm('');
      await refreshAuth();
      await refreshState();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The server could not be reached. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'focus-ring mt-1.5 w-full rounded-xl border border-white/15 bg-night px-4 py-3 text-ink placeholder:text-ink-faint';

  return (
    <div className="stage-bg flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="glass w-full max-w-md rounded-3xl p-8" data-testid="auth-form">
        <div className="text-sm font-semibold uppercase tracking-[0.16em] text-amber">{forgot ? 'Forgotten passphrase' : 'Facilitator'}</div>
        <h1 className="mt-1 text-3xl font-extrabold text-ink">Soft Skills Academy</h1>
        <p className="mt-2 text-ink-soft">
          {forgot
            ? 'Enter the setup code (Vercel → this project → Settings → Environment Variables), then choose a new facilitator passphrase. Every browser is signed out; learning data is untouched.'
            : setup
              ? 'First-time setup. Enter the setup code configured on the server, then choose the facilitator passphrase.'
              : 'Sign in with the facilitator passphrase, or the presenter passphrase if you were given one.'}
        </p>

        {setup && (
          <label className="mt-6 block text-sm font-semibold text-ink-soft">
            Setup code
            <input className={input} type="password" autoComplete="off" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} required data-testid="setup-code" />
          </label>
        )}
        <label className="mt-5 block text-sm font-semibold text-ink-soft">
          {setup ? 'New passphrase' : 'Passphrase'}
          <input
            className={input}
            type="password"
            autoComplete={setup ? 'new-password' : 'current-password'}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            required
            autoFocus={!setup}
            data-testid="passphrase"
          />
        </label>
        {setup && (
          <label className="mt-5 block text-sm font-semibold text-ink-soft">
            Confirm passphrase
            <input className={input} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required data-testid="passphrase-confirm" />
          </label>
        )}

        {error && (
          <div className="mt-5 rounded-xl border border-[#e86a5c]/40 bg-[#e86a5c]/10 px-4 py-3 text-sm text-[#ffb4aa]" role="alert">
            {error}
          </div>
        )}
        {auth.lockedUntil && !error && (
          <div className="mt-5 rounded-xl bg-white/5 px-4 py-3 text-sm text-ink-soft" role="status">
            Sign-in is paused after several wrong attempts. Try again after {new Date(auth.lockedUntil).toLocaleTimeString()}.
          </div>
        )}

        <div className={`mt-7 flex items-center ${auth.setupRequired ? 'justify-end' : 'justify-between'}`}>
          {!auth.setupRequired && (
            <button
              type="button"
              className="focus-ring rounded-lg px-2 py-1 text-sm text-ink-soft hover:text-ink"
              onClick={() => {
                setForgot(!forgot);
                setError(null);
                setPassphrase('');
                setConfirm('');
              }}
              data-testid="forgot-toggle"
            >
              {forgot ? '← Back to sign in' : 'Forgot the passphrase?'}
            </button>
          )}
          <Button type="submit" variant="primary" disabled={busy} data-testid="auth-submit">
            {busy ? 'Please wait…' : forgot ? 'Reset and sign in' : setup ? 'Save passphrase and sign in' : 'Sign in'}
          </Button>
        </div>
        {!setup && (
          <p className="mt-6 border-t border-white/10 pt-4 text-sm text-ink-soft">
            Have a learner sign-in code?{' '}
            <a className="focus-ring rounded font-semibold text-ink underline" href="#/learn" data-testid="learner-link">
              Sign in to your seat
            </a>
          </p>
        )}
      </form>
    </div>
  );
}
