import { useEffect, useState } from 'react';
import { GuidePage } from './guide/GuidePage';
import { Button } from './components/Dialog';
import { AuthScreen } from './screens/AuthScreen';
import { Shell } from './Shell';
import { AudienceView } from './audience/AudienceView';
import { AUDIENCE_HASH } from './audience/link';
import { useStore } from './store';

export function App() {
  // The audience window draws the stage from the facilitator window; it never calls the server.
  if (window.location.hash === AUDIENCE_HASH) return <AudienceView />;
  return <FacilitatorApp />;
}

function FacilitatorApp() {
  const auth = useStore((s) => s.auth);
  const state = useStore((s) => s.state);
  const loadError = useStore((s) => s.loadError);
  const refreshAuth = useStore((s) => s.refreshAuth);
  const refreshState = useStore((s) => s.refreshState);
  const guideWeek = useGuideRoute();

  useEffect(() => {
    void (async () => {
      await refreshAuth();
      if (useStore.getState().auth?.signedIn) await refreshState();
    })();
  }, [refreshAuth, refreshState]);

  if (!auth) {
    return loadError ? <Problem message={loadError} onRetry={() => void refreshAuth()} /> : <Loading />;
  }
  if (!auth.signedIn) return <AuthScreen />;
  if (guideWeek) {
    return (
      <div className="guide-root">
        <GuidePage week={guideWeek.week} cardOnly={guideWeek.card} />
      </div>
    );
  }
  if (!state) {
    return loadError ? <Problem message={loadError} onRetry={() => void refreshState()} /> : <Loading />;
  }
  return <Shell />;
}

/** #/guide/N opens the Facilitator Guide for week N in its own tab; #/guide/N/card only its practice card. */
function useGuideRoute(): { week: number; card: boolean } | null {
  const read = () => {
    const m = /^#\/guide\/([1-8])(\/card)?$/.exec(window.location.hash);
    return m ? { week: Number(m[1]), card: !!m[2] } : null;
  };
  const [week, setWeek] = useState(read);
  useEffect(() => {
    const on = () => setWeek(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return week;
}

function Loading() {
  return (
    <div className="stage-bg flex h-full items-center justify-center text-ink-soft" role="status">
      Loading Soft Skills Academy…
    </div>
  );
}

function Problem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="stage-bg flex h-full items-center justify-center p-6">
      <div className="glass max-w-md rounded-3xl p-8 text-center" role="alert">
        <h1 className="text-2xl font-bold text-ink">Can't reach the server</h1>
        <p className="mt-2 text-ink-soft">Nothing has been lost. Check the connection, then try again.</p>
        <p className="mt-2 text-xs text-ink-faint">{message}</p>
        <div className="mt-6">
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
