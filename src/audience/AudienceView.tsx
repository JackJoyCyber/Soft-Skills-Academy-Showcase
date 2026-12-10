// The audience window: the stage only, drawn from what the facilitator window sends (see link.ts).
// Share this window in Jitsi or drag it onto the room display; the facilitator window stays private.
import { useEffect, useState } from 'react';
import { Stage } from '../components/Stage';
import { useIdle } from '../lib/useIdle';
import { useLesson } from '../lesson/store';
import { useModule } from '../modules/store';
import { StageContent } from '../Shell';
import { useStore } from '../store';
import { CHANNEL, PRESENCE_MS, type LinkMessage } from './link';

/** The audience window only displays: every action in its stores does nothing. */
function makeInert() {
  for (const store of [useStore, useLesson, useModule] as const) {
    const s = store.getState() as unknown as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s)) if (typeof v === 'function') patch[k] = async () => undefined;
    (store.setState as (p: Record<string, unknown>) => void)(patch);
  }
  // Presentation Mode look: no facilitator-only buttons on the stage.
  useStore.setState({ mode: 'presentation', auth: { setupRequired: false, signedIn: true, role: 'presenter', lockedUntil: null } });
}

const FORWARDED = /^(Arrow(Left|Right|Up|Down)|Enter|Escape|[1-9]|[nbuertlNBUERTL])$/;

export function AudienceView() {
  const [linked, setLinked] = useState(false);
  const [lastSeen, setLastSeen] = useState(0);
  const [hint, setHint] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const idle = useIdle(3000);

  useEffect(() => {
    makeInert();
    document.title = 'Soft Skills Academy · Audience';
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e: MessageEvent<LinkMessage>) => {
      const m = e.data;
      if (m.type === 'snapshot') {
        useStore.setState(m.patch.store as never);
        useLesson.setState(m.patch.lesson as never);
        if (m.patch.module) useModule.setState(m.patch.module as never);
        setLinked(true);
        setLastSeen(Date.now());
      } else if (m.type === 'ping') {
        setLastSeen(Date.now());
        ch.postMessage({ type: 'pong' } satisfies LinkMessage);
      } else if (m.type === 'bye') {
        setLastSeen(0);
        if (m.close) window.close();
      }
    };
    ch.postMessage({ type: 'hello' } satisfies LinkMessage);

    const forward = (phase: 'down' | 'up') => (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      setHint(false);
      if (phase === 'down' && e.key.toLowerCase() === 'f') {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void document.documentElement.requestFullscreen().catch(() => undefined);
        return;
      }
      if (!FORWARDED.test(e.key)) return;
      e.preventDefault();
      ch.postMessage({ type: 'key', phase, key: e.key, code: e.code, shiftKey: e.shiftKey, repeat: e.repeat } satisfies LinkMessage);
    };
    const down = forward('down');
    const up = forward('up');
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const hideHint = setTimeout(() => setHint(false), 8000);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      clearInterval(tick);
      clearTimeout(hideHint);
      ch.close();
    };
  }, []);

  const connected = linked && now - lastSeen < PRESENCE_MS;
  const hasState = useStore((s) => !!s.state);

  return (
    <div className={`h-full ${idle ? 'cursor-idle' : ''}`} data-testid="audience-view" data-connected={connected}>
      {hasState ? (
        <div className="pointer-events-none h-full" aria-hidden={!connected}>
          <Stage>
            <StageContent />
          </Stage>
        </div>
      ) : (
        <div className="stage-bg h-full" />
      )}
      {!connected && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0b1120]/85 p-6" role="status" data-testid="audience-waiting">
          <div className="glass max-w-lg rounded-3xl p-8 text-center">
            <div className="text-sm font-semibold uppercase tracking-[0.16em] text-amber">Audience window</div>
            <h1 className="mt-1 text-2xl font-bold text-ink">{linked ? 'The facilitator window was closed' : 'Waiting for the facilitator window'}</h1>
            <p className="mt-2 text-ink-soft">
              {linked ? 'Reopen Soft Skills Academy in this browser; the stage comes back here on its own.' : 'Open this from the facilitator window (Open audience window) in the same browser.'}
            </p>
          </div>
        </div>
      )}
      {connected && hint && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-5 py-2 text-sm text-white" data-testid="audience-hint">
          Press F for full screen · share this window in Jitsi · the arrow keys work here too
        </div>
      )}
    </div>
  );
}
