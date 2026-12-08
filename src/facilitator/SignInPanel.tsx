// Facilitator only: change the facilitator passphrase, and set, change or turn off the presenter
// passphrase (a run-only sign-in for a co-facilitator: sessions and lessons, no teams, data,
// corrections or settings; the server checks every request).
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { Button } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { useStore } from '../store';

const input = 'focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-3 py-2 text-ink';

export function SignInPanel() {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="signin-panel">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="signin-toggle">
        <h2 className="text-lg font-bold text-ink">Sign-in</h2>
        <span className="text-sm text-ink-soft">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-6">
          <ChangePassphrase />
          <PresenterPassphrase />
        </div>
      )}
    </section>
  );
}

function Message({ text, ok }: { text: string | null; ok: boolean }) {
  if (!text) return null;
  return (
    <p className={`text-sm ${ok ? 'text-[#3fd39a]' : 'text-[#ffb4aa]'}`} role={ok ? 'status' : 'alert'}>
      {text}
    </p>
  );
}

function ChangePassphrase() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (next.length < 12) return setMsg({ text: 'Use at least 12 characters. A short sentence works well.', ok: false });
    if (next !== confirm) return setMsg({ text: 'The two new passphrases do not match.', ok: false });
    setBusy(true);
    try {
      await api('POST', '/api/auth/passphrase', { current, passphrase: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      setMsg({ text: 'Passphrase changed. Every other browser is signed out; this one stays signed in.', ok: true });
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Not changed. Check the connection.', ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2" data-testid="change-passphrase">
      <h3 className="font-semibold text-ink">Facilitator passphrase</h3>
      <label className="block text-sm text-ink-soft">
        Current passphrase
        <input className={input} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required data-testid="current-passphrase" />
      </label>
      <label className="block text-sm text-ink-soft">
        New passphrase
        <input className={input} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required data-testid="new-passphrase" />
      </label>
      <label className="block text-sm text-ink-soft">
        Confirm new passphrase
        <input className={input} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required data-testid="confirm-passphrase" />
      </label>
      <Message text={msg?.text ?? null} ok={!!msg?.ok} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={busy} data-testid="save-passphrase">
          Change passphrase
        </Button>
      </div>
    </form>
  );
}

function PresenterPassphrase() {
  const enabled = useStore((s) => !!s.auth?.presenterEnabled);
  const refreshAuth = useStore((s) => s.refreshAuth);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (passphrase: string | null) => {
    setMsg(null);
    setBusy(true);
    try {
      await api('PUT', '/api/auth/presenter', { passphrase });
      setNext('');
      setConfirm('');
      await refreshAuth();
      setMsg({ text: passphrase ? 'Presenter passphrase saved. Anyone signed in with the old one is signed out.' : 'Presenter sign-in turned off. Presenters are signed out.', ok: true });
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Not saved. Check the connection.', ok: false });
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 12) return setMsg({ text: 'Use at least 12 characters.', ok: false });
    if (next !== confirm) return setMsg({ text: 'The two passphrases do not match.', ok: false });
    void save(next);
  };

  return (
    <form onSubmit={submit} className="space-y-2" data-testid="presenter-passphrase">
      <h3 className="font-semibold text-ink">
        Presenter passphrase <span className="text-sm font-normal text-ink-faint" data-testid="presenter-state">{enabled ? '· on' : '· off'}</span>
      </h3>
      <p className="text-sm text-ink-soft">
        For a co-facilitator: signs in on the same page and runs sessions and lessons (completing one adds its growth). No team changes, data, bonuses, voids, corrections or
        sign-in settings.
      </p>
      <label className="block text-sm text-ink-soft">
        {enabled ? 'New presenter passphrase' : 'Presenter passphrase'}
        <input className={input} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required data-testid="presenter-new" />
      </label>
      <label className="block text-sm text-ink-soft">
        Confirm
        <input className={input} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required data-testid="presenter-confirm" />
      </label>
      <Message text={msg?.text ?? null} ok={!!msg?.ok} />
      <div className="flex items-center justify-between gap-2">
        {enabled ? (
          <HoldButton
            label="Turn off presenter sign-in"
            onConfirm={() => void save(null)}
            disabled={busy}
            testId="presenter-off"
            className="rounded-lg border border-white/15 px-3 py-2 text-sm text-ink-soft hover:bg-white/10"
          >
            Hold to turn off
          </HoldButton>
        ) : (
          <span />
        )}
        <Button type="submit" variant="primary" disabled={busy} data-testid="presenter-save">
          {enabled ? 'Change' : 'Turn on'}
        </Button>
      </div>
    </form>
  );
}
