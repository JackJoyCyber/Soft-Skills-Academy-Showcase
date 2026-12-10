// The learner pages (Academy Stage 4), at #/learn: a seat signs in with its code and studies on its own
// device, at its own pace. Nothing here is the facilitator's stage: it is an ordinary scrolling page that
// fits a phone. A seat sees only itself; every request goes to /api/me…, which takes the seat from the
// sign-in. The self-paced module carries written text in place of the spoken script, and each answer's
// explanation arrives only once the answer has been given.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, isNetworkError } from '../api/client';
import { Button } from '../components/Dialog';
import { CharacterArt } from '../components/CharacterArt';
import { SignatureBadge } from '../components/SignatureBadge';
import { paletteHex } from '../lib/content';
import { learnerSteps, type LearnerModule, type LearnerQuestion, type SeatCourseProgress, type SeatHome, type SeatProgress, type SeatRunInfo } from '../../shared/seats';
import type { AuthStatus, HandoffRole } from '../../shared/types';

export const LEARN_HASH = '#/learn';
const RUN_KEY = 'ssa-learn-run';

type View = { kind: 'home' } | { kind: 'module'; courseId: string; module: number; runId: string } | { kind: 'library'; courseId: string };

const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : isNetworkError(e) ? 'The server could not be reached. Check the connection and try again.' : fallback);

export function LearnApp() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [home, setHome] = useState<SeatHome | null>(null);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const status = await api<AuthStatus>('GET', '/api/auth/status');
      setAuth(status);
      if (status.role !== 'learner') return setHome(null);
      const h = await api<SeatHome>('GET', '/api/me');
      setHome(h);
      // A refresh in the middle of a module opens it again where it was saved.
      const saved = sessionStorage.getItem(RUN_KEY);
      if (h.progress.running && saved === h.progress.running.id) {
        setView({ kind: 'module', courseId: h.progress.running.courseId, module: h.progress.running.module, runId: saved });
      }
    } catch (e) {
      setError(message(e, 'Something went wrong. Try again.'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** A sign-in that has ended (a new code was issued, the seat was closed) goes back to the code page. */
  const onProblem = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && (e.status === 401 || e.code === 'learner_only')) {
        sessionStorage.removeItem(RUN_KEY);
        setView({ kind: 'home' });
        void load();
        return true;
      }
      return false;
    },
    [load],
  );

  const signOut = async () => {
    await api('POST', '/api/auth/logout', {}).catch(() => undefined);
    sessionStorage.removeItem(RUN_KEY);
    setHome(null);
    setView({ kind: 'home' });
    await load();
  };

  let body: ReactNode;
  if (!auth) {
    body = error ? <Notice title="Can't reach the server" text={error} action={<Button variant="primary" onClick={() => void load()}>Try again</Button>} /> : <p className="p-8 text-center text-ink-soft" role="status">Loading…</p>;
  } else if (auth.signedIn && auth.role !== 'learner') {
    body = (
      <Notice
        title="This browser is signed in as the facilitator"
        text="Learner seats sign in on their own device. To try a seat here, sign out of the facilitator view first, or open this page in a private window."
        action={
          <a className="focus-ring rounded-xl bg-white/10 px-4 py-2.5 font-semibold text-ink hover:bg-white/15" href="#/" data-testid="learn-to-facilitator">
            Back to the facilitator view
          </a>
        }
      />
    );
  } else if (!auth.signedIn || !home) {
    body = error && auth.signedIn ? <Notice title="Something went wrong" text={error} action={<Button variant="primary" onClick={() => void load()}>Try again</Button>} /> : <CodeForm onSignedIn={load} />;
  } else if (view.kind === 'module') {
    body = (
      <ModulePlayer
        key={view.runId}
        view={view}
        before={home.progress}
        onHome={(h) => {
          if (h) setHome(h);
          sessionStorage.removeItem(RUN_KEY);
          setView({ kind: 'home' });
        }}
        onProgress={setHome}
        onProblem={onProblem}
      />
    );
  } else if (view.kind === 'library') {
    body = <Library courseId={view.courseId} title={home.progress.courses.find((c) => c.id === view.courseId)?.title ?? ''} onBack={() => setView({ kind: 'home' })} onProblem={onProblem} />;
  } else {
    body = (
      <Home
        home={home}
        onOpen={(courseId, module, runId) => {
          sessionStorage.setItem(RUN_KEY, runId);
          setView({ kind: 'module', courseId, module, runId });
        }}
        onLibrary={(courseId) => setView({ kind: 'library', courseId })}
        onHome={setHome}
        onProblem={onProblem}
      />
    );
  }

  return (
    <div className="stage-bg min-h-full" data-testid="learn-app">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pt-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-amber">Learner seat</div>
          <div className="text-lg font-extrabold text-ink">{home?.organization || 'Academy'}</div>
        </div>
        {home && (
          <div className="flex items-center gap-3 text-sm text-ink-soft">
            <span data-testid="learn-handle">{home.seat.handle}</span>
            <button type="button" className="focus-ring rounded-lg border border-white/15 px-3 py-1.5 font-semibold text-ink hover:bg-white/10" onClick={() => void signOut()} data-testid="learn-sign-out">
              Sign out
            </button>
          </div>
        )}
      </header>
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-4">{body}</div>
    </div>
  );
}

function Notice({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="glass mx-auto mt-10 max-w-md rounded-3xl p-7 text-center" role="alert" data-testid="learn-notice">
      <h1 className="text-xl font-bold text-ink">{title}</h1>
      <p className="mt-2 text-ink-soft">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="mt-4 rounded-xl border border-[#e86a5c]/40 bg-[#e86a5c]/10 px-4 py-3 text-sm text-[#ffb4aa]" role="alert" data-testid="learn-error">
      {text}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sign-in with the seat's code
// ---------------------------------------------------------------------------
function CodeForm({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/api/auth/seat', { code });
      setCode('');
      await onSignedIn();
    } catch (err) {
      setError(message(err, 'Could not sign in. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="glass mx-auto mt-8 max-w-md rounded-3xl p-7" data-testid="learn-code-form">
      <h1 className="text-2xl font-extrabold text-ink">Sign in to your seat</h1>
      <p className="mt-2 text-ink-soft">Enter the sign-in code your facilitator gave you. Your seat has no name attached: only you and your facilitator know which one is yours.</p>
      <label className="mt-5 block text-sm font-semibold text-ink-soft">
        Sign-in code
        <input
          className="focus-ring mt-1.5 w-full rounded-xl border border-white/15 bg-night px-4 py-3 font-mono text-lg uppercase tracking-widest text-ink placeholder:text-ink-faint"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="XXXX-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          autoFocus
          data-testid="learn-code"
        />
      </label>
      <ErrorLine text={error} />
      <div className="mt-6 flex items-center justify-between gap-3">
        <a className="focus-ring rounded-lg px-2 py-1 text-sm text-ink-soft hover:text-ink" href="#/" data-testid="learn-staff-link">
          Facilitator sign-in
        </a>
        <Button type="submit" variant="primary" disabled={busy} data-testid="learn-code-submit">
          {busy ? 'Please wait…' : 'Sign in'}
        </Button>
      </div>
      <p className="mt-5 text-xs text-ink-faint">Lost your code? Ask your facilitator for a new one. Your progress stays on your seat.</p>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Home: the seat's character, points and courses
// ---------------------------------------------------------------------------
function Meter({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
      <div className="h-full rounded-full bg-[#ffd27a]" style={{ width: `${pct}%` }} />
    </div>
  );
}

function SeatCard({ home }: { home: SeatHome }) {
  const p = home.progress;
  const span = (p.nextLevelAt ?? p.xp) - p.levelFloor;
  return (
    <section className="glass flex items-center gap-4 rounded-3xl p-5" data-testid="learn-seat" data-stage={p.stage} data-level={p.level}>
      <CharacterArt
        characterId={home.seat.characterId}
        accent={paletteHex(home.seat.paletteKey)}
        stage={p.stage}
        level={p.level}
        signatures={p.signatures.map((s) => s.icon)}
        className="h-44 w-24 shrink-0 sm:h-56 sm:w-32"
        title={`${home.seat.handle}'s character`}
      />
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-extrabold text-ink">{home.seat.handle}</h1>
        <p className="text-sm text-ink-soft">
          {home.seat.teamName} · {p.stageName}
        </p>
        <p className="mt-3 text-sm font-semibold text-ink" data-testid="learn-xp">
          Level {p.level} · {p.xp} XP
        </p>
        <div className="mt-1.5">
          <Meter done={p.xp - p.levelFloor} total={Math.max(1, span)} label="Progress to the next level" />
        </div>
        <p className="mt-1 text-xs text-ink-faint">{p.nextLevelAt === null ? 'Top level reached.' : `${p.nextLevelAt - p.xp} XP to level ${p.level + 1}`} · These are your own points; they are never added to your team's.</p>
        {p.signatures.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="learn-signatures">
            {p.signatures.map((s) => (
              <span key={s.schoolId} className="flex items-center gap-1.5 rounded-full border border-white/15 px-2.5 py-1 text-xs text-ink">
                <SignatureBadge icon={s.icon} size={18} /> {s.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Home({ home, onOpen, onLibrary, onHome, onProblem }: { home: SeatHome; onOpen: (courseId: string, module: number, runId: string) => void; onLibrary: (courseId: string) => void; onHome: (h: SeatHome) => void; onProblem: (e: unknown) => boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = home.progress.running;

  const start = async (course: SeatCourseProgress, module: number, practice: boolean) => {
    if (running && running.courseId === course.id && running.module === module && (running.kind === 'practice') === practice) return onOpen(course.id, module, running.id);
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ run: SeatRunInfo; home: SeatHome }>('POST', '/api/me/runs', { id: crypto.randomUUID(), course: course.id, module, practice });
      onHome(r.home);
      onOpen(course.id, module, r.run.id);
    } catch (e) {
      if (!onProblem(e)) setError(message(e, 'Could not open the module.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="learn-home">
      <SeatCard home={home} />
      <ErrorLine text={error} />
      {!home.progress.courses.length && (
        <p className="glass rounded-3xl p-6 text-ink-soft" data-testid="learn-no-courses">
          No course has been assigned to this seat yet. Your facilitator can add one.
        </p>
      )}
      {home.progress.courses.map((c) => (
        <section key={c.id} className="glass rounded-3xl p-5" data-testid="learn-course" data-course={c.id}>
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{c.schoolTitle}</div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold text-ink">{c.title}</h2>
            <button type="button" className="focus-ring rounded-lg border border-white/15 px-3 py-1.5 text-sm font-semibold text-ink hover:bg-white/10" onClick={() => onLibrary(c.id)} data-testid="learn-library">
              Reference library
            </button>
          </div>
          <p className="mt-1 text-sm text-ink-soft" data-testid="learn-course-meter">
            {c.done} of {c.total} modules completed · {c.xp} XP{c.minutesLeft > 0 ? ` · about ${c.minutesLeft} minutes left, at your own pace` : ''}
          </p>
          <div className="mt-2">
            <Meter done={c.done} total={c.total} label={`${c.title}: modules completed`} />
          </div>
          <ol className="mt-4 space-y-2">
            {c.modules.map((m) => {
              const isRunning = running?.courseId === c.id && running.module === m.position;
              const practising = isRunning && running?.kind === 'practice';
              return (
                <li key={m.position} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3" data-testid={`learn-module-${m.position}`} data-state={m.state}>
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${m.state === 'done' ? 'bg-[#2bb3a8] text-[#04211e]' : 'bg-white/10 text-ink'}`} aria-hidden>
                    {m.state === 'done' ? '✓' : m.position}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-ink">
                      <span className="sr-only">Module {m.position}: </span>
                      {m.title}
                    </div>
                    <div className="text-xs text-ink-soft">
                      {m.state === 'done' && m.score ? `Completed · ${m.score.right} of ${m.score.total} right` : m.state === 'locked' ? `Module ${m.blockedBy} comes first` : `About ${m.minutes} minutes`}
                    </div>
                  </div>
                  {m.state === 'done' ? (
                    <Button onClick={() => void start(c, m.position, true)} disabled={busy} data-testid={`learn-practice-${m.position}`}>
                      {practising ? 'Resume practice' : 'Practise'}
                    </Button>
                  ) : m.state === 'locked' ? (
                    <span className="text-sm text-ink-faint">Locked</span>
                  ) : (
                    <Button variant="primary" onClick={() => void start(c, m.position, false)} disabled={busy || (!!running && !isRunning && running.kind === 'original')} data-testid={`learn-start-${m.position}`}>
                      {m.state === 'running' ? 'Resume' : 'Start'}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
          {running && running.kind === 'original' && running.courseId === c.id && (
            <p className="mt-3 text-xs text-ink-faint" data-testid="learn-running-note">
              Module {running.module} is in progress: finish it before starting another.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The self-paced module
// ---------------------------------------------------------------------------
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}

export function TermCard({ term, roles, names }: { term: LearnerModule['terms'][number]; roles: HandoffRole[]; names: Record<string, string> }) {
  const role = roles.find((r) => r.id === term.handledBy);
  return (
    <article className="glass rounded-3xl p-5" data-testid="learn-term" data-term={term.id}>
      <h2 className="text-2xl font-extrabold text-ink">{term.term}</h2>
      <p className="mt-2 text-lg text-ink">{term.definition}</p>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Think of it like">{term.analogy}</Field>
        <Field label="What callers say">
          <ul className="space-y-0.5">
            {term.callersSay.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </Field>
        <Field label="The common mix-up">{term.mixUp}</Field>
        <Field label="Example">{term.example}</Field>
        <Field label={`Who handles it${role ? `: ${role.name}` : ''}`}>{term.handoff}</Field>
        {term.related.length > 0 && <Field label="Related terms">{term.related.map((r) => names[r] ?? r).join(' · ')}</Field>}
      </dl>
    </article>
  );
}

function ModulePlayer({
  view,
  before,
  onHome,
  onProgress,
  onProblem,
}: {
  view: Extract<View, { kind: 'module' }>;
  /** The seat's progress when the module was opened: the summary shows what completing it added. */
  before: SeatProgress;
  onHome: (h?: SeatHome) => void;
  onProgress: (h: SeatHome) => void;
  onProblem: (e: unknown) => boolean;
}) {
  const [content, setContent] = useState<{ module: LearnerModule; roles: HandoffRole[]; termNames: Record<string, string> } | null>(null);
  const [run, setRun] = useState<SeatRunInfo | null>(null);
  const [after, setAfter] = useState<SeatProgress | null>(null);
  const [step, setStep] = useState<string>('intro');
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [start] = useState(before);
  // Each new page takes the focus (a screen reader reads it from the top, and the keys work right away:
  // the Next button just pressed would otherwise keep it).
  const pageRef = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [c, r] = await Promise.all([
          api<{ module: LearnerModule; roles: HandoffRole[]; termNames: Record<string, string> }>('GET', `/api/me/courses/${view.courseId}/modules/${view.module}`),
          api<{ run: SeatRunInfo; home: SeatHome }>('GET', `/api/me/runs/${view.runId}`),
        ]);
        if (!live) return;
        setContent(c);
        setRun(r.run);
        setStep(r.run.status === 'completed' ? 'summary' : r.run.step);
        if (r.run.status === 'completed') setAfter(r.home.progress);
      } catch (e) {
        if (live && !onProblem(e)) setError(message(e, 'Could not open the module.'));
      }
    })();
    return () => {
      live = false;
    };
  }, [view.courseId, view.module, view.runId, onProblem]);

  const steps = useMemo(() => (content ? learnerSteps(content.module) : []), [content]);
  const index = Math.max(0, steps.indexOf(step as never));
  const current = steps[index] ?? 'intro';
  const question: LearnerQuestion | null = current.startsWith('q:') ? (content?.module.questions.find((q) => `q:${q.id}` === current) ?? null) : null;
  const given = question ? (run?.answers.find((a) => a.item === question.id) ?? null) : null;
  const practice = run?.kind === 'practice';

  const go = useCallback(
    (to: number) => {
      const next = steps[to];
      if (!next || next === 'summary') return;
      setStep(next);
      setPicked(null);
      setError(null);
      moved.current = true;
      window.scrollTo({ top: 0 });
      // Where a refresh (or another day) resumes. Losing one of these saves is harmless.
      void api('PUT', `/api/me/runs/${view.runId}/step`, { step: next }).catch(() => undefined);
    },
    [steps, view.runId],
  );

  const check = useCallback(async () => {
    if (!question || !picked || given || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ run: SeatRunInfo; home: SeatHome }>('POST', `/api/me/runs/${view.runId}/answers`, { id: crypto.randomUUID(), item: question.id, choice: picked });
      setRun(r.run);
    } catch (e) {
      if (!onProblem(e)) setError(message(e, 'Your answer was not saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }, [question, picked, given, busy, view.runId, onProblem]);

  const complete = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ run: SeatRunInfo; home: SeatHome }>('POST', `/api/me/runs/${view.runId}/complete`, {});
      setRun(r.run);
      setAfter(r.home.progress);
      onProgress(r.home);
      setStep('summary');
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (!onProblem(e)) setError(message(e, 'The module was not completed. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    pageRef.current?.focus({ preventScroll: true });
  }, [step]);

  // Keys: 1–4 choose, Enter checks the answer or goes on.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'BUTTON', 'A'].includes(e.target.tagName) && !(e.target as HTMLButtonElement).disabled && e.target.getAttribute('role') !== 'radio' && e.key === 'Enter') return;
      if (question && !given && ['1', '2', '3', '4'].includes(e.key)) setPicked(question.choices[Number(e.key) - 1]?.key ?? null);
      else if (e.key === 'Enter' && question && !given && picked) void check();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [question, given, picked, check]);

  if (!content || !run) return error ? <Notice title="Could not open the module" text={error} action={<Button onClick={() => onHome()}>Back to my courses</Button>} /> : <p className="p-8 text-center text-ink-soft" role="status">Loading…</p>;
  const m = content.module;
  const right = run.answers.filter((a) => a.correct).length;
  const canNext = current !== 'wrap' && current !== 'summary' && (!question || !!given);
  const term = current.startsWith('term:') ? m.terms.find((t) => `term:${t.id}` === current) : null;
  const part = current === 'intro' ? 'Introduction' : term ? `Term ${m.terms.indexOf(term) + 1} of ${m.terms.length}` : question ? (question.part === 'caller' ? 'What is the caller asking?' : 'Recall check') : current === 'wrap' ? 'Wrap-up' : 'Summary';

  return (
    <div data-testid="learn-module" data-step={current} data-kind={run.kind}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="focus-ring rounded-lg px-2 py-1 text-sm text-ink-soft hover:text-ink" onClick={() => onHome()} data-testid="learn-leave">
          ← {run.status === 'completed' ? 'My courses' : 'Save and leave'}
        </button>
        <span className="text-xs text-ink-faint">
          Module {m.position} · about {m.minutes} minutes{practice ? ' · practice: nothing is scored' : ''}
        </span>
      </div>
      <h1 className="mt-2 text-xl font-bold text-ink">{m.title}</h1>
      <div className="mt-2 flex items-center gap-3">
        <div className="flex-1">
          <Meter done={index} total={steps.length - 1} label="Progress through this module" />
        </div>
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft" data-testid="learn-part">
          {part}
        </span>
      </div>

      <div className="mt-5 outline-none" ref={pageRef} tabIndex={-1}>
        {current === 'intro' && (
          <article className="glass rounded-3xl p-5" data-testid="learn-intro">
            <h2 className="text-2xl font-extrabold text-ink">{m.intro.headline}</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-lg text-ink">
              {m.intro.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="mt-4 text-ink-soft" data-testid="learn-read">
              {m.intro.read}
            </p>
          </article>
        )}
        {term && <TermCard term={term} roles={content.roles} names={content.termNames} />}
        {question && (
          <article className="glass rounded-3xl p-5" data-testid="learn-question" data-item={question.id} data-answered={!!given}>
            {question.caller && <blockquote className="rounded-2xl border-l-4 border-[#ffd27a] bg-white/5 px-4 py-3 text-lg text-ink">{question.caller}</blockquote>}
            <h2 className={`${question.caller ? 'mt-4' : ''} text-xl font-bold text-ink`}>{question.question}</h2>
            <div className="mt-3 grid gap-2" role="radiogroup" aria-label="Choices">
              {question.choices.map((c, i) => {
                const chosen = (given?.choice ?? picked) === c.key;
                const isAnswer = given?.answer === c.key;
                const tone = given ? (isAnswer ? 'border-[#2bb3a8] bg-[#2bb3a8]/15' : chosen ? 'border-[#e86a5c] bg-[#e86a5c]/10' : 'border-white/10 opacity-70') : chosen ? 'border-[#ffd27a] bg-white/10' : 'border-white/10 hover:bg-white/5';
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    disabled={!!given}
                    onClick={() => setPicked(c.key)}
                    className={`focus-ring flex items-start gap-3 rounded-2xl border px-4 py-3 text-left text-ink ${tone}`}
                    data-testid={`learn-choice-${c.key}`}
                    data-choice-index={i + 1}
                  >
                    <span className="font-bold">{c.key}</span>
                    <span className="flex-1">{c.text}</span>
                    {given && isAnswer && <span className="text-sm font-semibold text-[#7fe0d6]">Right answer</span>}
                    {given && chosen && !isAnswer && <span className="text-sm font-semibold text-[#ffb4aa]">Your answer</span>}
                  </button>
                );
              })}
            </div>
            {!given && (
              <div className="mt-4">
                <Button variant="primary" onClick={() => void check()} disabled={!picked || busy} data-testid="learn-check">
                  {busy ? 'Saving…' : 'Check my answer'}
                </Button>
              </div>
            )}
            {given && (
              <div className="mt-4 rounded-2xl bg-white/5 p-4" role="status" data-testid="learn-reveal" data-correct={given.correct}>
                <p className={`font-bold ${given.correct ? 'text-[#7fe0d6]' : 'text-[#ffd27a]'}`}>{given.correct ? 'That’s right.' : `Not quite: the answer is ${given.answer}.`}</p>
                <p className="mt-1 text-ink">{given.explain}</p>
                {given.handledBy && <p className="mt-2 text-sm text-ink-soft">Who handles it: {content.roles.find((r) => r.id === given.handledBy)?.name ?? given.handledBy}</p>}
              </div>
            )}
          </article>
        )}
        {current === 'wrap' && (
          <article className="glass rounded-3xl p-5" data-testid="learn-wrap">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Takeaway</div>
            <p className="mt-1 text-xl font-bold text-ink">{m.wrap.takeaway}</p>
            <p className="mt-3 text-ink-soft">{m.wrap.read}</p>
            <div className="mt-5">
              <Button variant="primary" onClick={() => void complete()} disabled={busy} data-testid="learn-complete">
                {busy ? 'Saving…' : practice ? 'Finish practice' : 'Complete the module'}
              </Button>
            </div>
          </article>
        )}
        {current === 'summary' && <Summary run={run} right={right} total={m.questions.length} start={start} after={after ?? start} onHome={() => onHome()} />}
      </div>
      <ErrorLine text={error} />

      {current !== 'summary' && (
        <nav className="mt-5 flex items-center justify-between" aria-label="Module pages">
          <Button onClick={() => go(index - 1)} disabled={index === 0} data-testid="learn-back">
            ← Back
          </Button>
          {current !== 'wrap' && (
            <Button variant="primary" onClick={() => go(index + 1)} disabled={!canNext} data-testid="learn-next">
              Next →
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}

function Summary({ run, right, total, start, after, onHome }: { run: SeatRunInfo; right: number; total: number; start: SeatProgress; after: SeatProgress; onHome: () => void }) {
  const practice = run.kind === 'practice';
  const earned = after.xp - start.xp;
  const newItems = after.signatures.filter((s) => !start.signatures.some((x) => x.schoolId === s.schoolId));
  return (
    <article className="glass rounded-3xl p-6 text-center" data-testid="learn-summary">
      <h2 className="text-2xl font-extrabold text-ink">{practice ? 'Practice finished' : 'Module complete'}</h2>
      <p className="mt-2 text-lg text-ink" data-testid="learn-score">
        {right} of {total} right
      </p>
      {practice ? (
        <p className="mt-1 text-ink-soft">Practice earns no points and changes nothing.</p>
      ) : (
        <>
          {earned > 0 && (
            <p className="mt-1 font-semibold text-[#ffd27a]" data-testid="learn-earned">
              +{earned} XP
            </p>
          )}
          {after.level > start.level && (
            <p className="mt-2 text-ink" data-testid="learn-level-up">
              Level {after.level} reached.
            </p>
          )}
          {after.stage > start.stage && (
            <p className="mt-2 text-ink" data-testid="learn-stage-up">
              Your character is now a {after.stageName}.
            </p>
          )}
          {newItems.map((s) => (
            <p key={s.schoolId} className="mt-3 flex items-center justify-center gap-2 text-ink" data-testid="learn-new-item">
              <SignatureBadge icon={s.icon} size={28} /> You earned the {s.name}.
            </p>
          ))}
        </>
      )}
      <div className="mt-6">
        <Button variant="primary" onClick={onHome} data-testid="learn-summary-home">
          Back to my courses
        </Button>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// The reference library: always open, earns nothing
// ---------------------------------------------------------------------------
function Library({ courseId, title, onBack, onProblem }: { courseId: string; title: string; onBack: () => void; onProblem: (e: unknown) => boolean }) {
  const [lib, setLib] = useState<{ terms: { module: number; moduleTitle: string; term: LearnerModule['terms'][number] }[]; roles: HandoffRole[] } | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<NonNullable<typeof lib>>('GET', `/api/me/courses/${courseId}/library`)
      .then((l) => live && setLib(l))
      .catch((e) => live && !onProblem(e) && setError(message(e, 'Could not open the library.')));
    return () => {
      live = false;
    };
  }, [courseId, onProblem]);
  const q = query.trim().toLowerCase();
  const shown = (lib?.terms ?? []).filter((e) => !q || [e.term.term, e.term.definition, ...e.term.callersSay].some((s) => s.toLowerCase().includes(q)));
  const names = Object.fromEntries((lib?.terms ?? []).map((e) => [e.term.id, e.term.term]));
  return (
    <div data-testid="learn-library-page">
      <button type="button" className="focus-ring rounded-lg px-2 py-1 text-sm text-ink-soft hover:text-ink" onClick={onBack} data-testid="learn-library-back">
        ← My courses
      </button>
      <h1 className="mt-2 text-2xl font-extrabold text-ink">Reference library</h1>
      <p className="text-ink-soft">{title}: every term, always open. Nothing here is scored.</p>
      <label className="mt-4 block text-sm font-semibold text-ink-soft">
        Search the terms
        <input className="focus-ring mt-1.5 w-full rounded-xl border border-white/15 bg-night px-4 py-3 text-ink placeholder:text-ink-faint" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="DNS, renewal, bounce…" data-testid="learn-library-search" />
      </label>
      <ErrorLine text={error} />
      <p className="mt-3 text-sm text-ink-faint" data-testid="learn-library-count">
        {lib ? `${shown.length} ${shown.length === 1 ? 'term' : 'terms'}` : 'Loading…'}
      </p>
      <div className="mt-3 space-y-4">
        {shown.map((e) => (
          <div key={e.term.id}>
            <div className="mb-1 text-xs text-ink-faint">
              Module {e.module}: {e.moduleTitle}
            </div>
            <TermCard term={e.term} roles={lib?.roles ?? []} names={names} />
          </div>
        ))}
      </div>
    </div>
  );
}

