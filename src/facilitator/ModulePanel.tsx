// The facilitator's side of a module (Academy Stage 2): where the run is, the private script for the step on
// stage (say, a question to the room, what to listen for), the steps, and closing a run unfinished. The
// reference library's search is typed here, so nothing is typed on the shared stage. Never on stage.
import { HoldButton } from '../components/HoldButton';
import { moduleScore, moduleSteps, type ModuleStep } from '../../shared/modules';
import { answerOf, questionOf, useModule } from '../modules/store';
import { filterLibrary } from '../modules/store';
import { useStore } from '../store';

function stepLabel(step: ModuleStep, termName: (id: string) => string): string {
  if (step === 'intro') return 'Intro';
  if (step === 'wrap') return 'Wrap';
  if (step === 'summary') return 'Summary';
  const [kind, id] = step.split(':');
  if (kind === 'term') return termName(id);
  if (kind === 'caller') return `Caller ${id.slice(1)}`;
  return `Recall ${id.slice(1)}`;
}

export function ModulePanel() {
  const content = useModule((s) => s.content);
  const run = useModule((s) => s.run);
  const step = useModule((s) => s.step);
  const error = useModule((s) => s.error);
  const roles = useModule((s) => s.roles);
  const { go, close } = useModule.getState();
  if (!content || !run) return null;
  const steps = moduleSteps(content);
  const term = step.startsWith('term:') ? content.terms.find((t) => `term:${t.id}` === step) : undefined;
  const q = questionOf(content, step);
  const caller = q && 'caller' in q ? q : null;
  const score = moduleScore(content, run.answers);
  const script = step === 'intro' ? content.intro.say : term ? term.ask : caller ? caller.listenFor : step === 'wrap' || step === 'summary' ? content.wrap.say : '';
  const termName = (id: string) => content.terms.find((t) => t.id === id)?.term ?? id;

  return (
    <section className="rounded-2xl border border-[#ffd27a]/30 bg-night-2 p-5 text-sm" data-testid="module-panel">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">
          Module {content.position}: {content.title}
        </h2>
        <span className="text-xs text-ink-faint" data-testid="module-panel-status">
          {run.kind === 'practice' ? 'Practice · ' : ''}
          {run.status === 'in_progress' ? 'In progress' : run.status === 'completed' ? 'Complete' : 'Closed'}
        </span>
      </div>
      <p className="mt-1 text-ink-soft">
        About {content.minutes.live} minutes live · answered {run.answers.length} of {score.total} · right {score.right}
      </p>
      {error && <p className="mt-2 text-[#ff9b8a]">{error}</p>}

      {script && (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-ink" data-testid="module-script">
          <div className="text-xs font-semibold uppercase tracking-wider text-ink-faint">{term ? 'Ask the room' : caller ? 'Listen for' : 'Say'}</div>
          <p className="mt-1">{script}</p>
        </div>
      )}
      {q && (
        <p className="mt-2 text-ink-soft" data-testid="module-answer-key">
          Answer: <b className="text-ink">{q.answer}</b>
          {caller && <> · handled by {roles.find((r) => r.id === caller.handledBy)?.name ?? caller.handledBy}</>}
          {answerOf(run, q.id) && <> · locked in {answerOf(run, q.id)!.choice}</>}
        </p>
      )}

      <ol className="mt-3 flex flex-wrap gap-1" data-testid="module-steps">
        {steps.map((s) => {
          const qq = questionOf(content, s);
          const a = qq ? answerOf(run, qq.id) : null;
          return (
            <li key={s}>
              <button
                type="button"
                onClick={() => go(s)}
                disabled={s === 'summary' && run.status !== 'completed'}
                className={`focus-ring rounded-md px-2 py-1 text-xs disabled:opacity-40 ${s === step ? 'bg-white text-[#10141f]' : a ? (a.correct ? 'bg-[#2BB3A8]/25 text-ink' : 'bg-[#ff7864]/20 text-ink') : 'bg-white/8 text-ink-soft hover:bg-white/15'}`}
                data-testid={`module-step-${s}`}
              >
                {stepLabel(s, termName)}
              </button>
            </li>
          );
        })}
      </ol>

      <p className="mt-3 text-xs text-ink-faint">
        <b>1</b>–<b>4</b> choose · hold <b>Enter</b> lock in (on the Wrap: complete) · <b>→</b>/<b>N</b> next · <b>←</b>/<b>B</b> back · <b>Esc</b> course page (the run waits)
      </p>
      {run.status === 'in_progress' && (
        <div className="mt-3 border-t border-white/10 pt-3">
          <HoldButton label="Hold to close this run unfinished" onConfirm={() => void close()} testId="module-close" className="focus-ring rounded-lg bg-white/8 px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-white/15">
            Hold to close this run unfinished
          </HoldButton>
          <p className="mt-1 text-xs text-ink-faint">Its answers stay in the history; the module can start again.</p>
        </div>
      )}
    </section>
  );
}

export function LibraryPanel() {
  const library = useModule((s) => s.library);
  const query = useModule((s) => s.libraryQuery);
  const setQuery = useModule((s) => s.setLibraryQuery);
  const screen = useStore((s) => s.screen);
  if (screen !== 'library') return null;
  const shown = library ? filterLibrary(library.terms, query).length : 0;
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm" data-testid="library-panel">
      <h2 className="text-lg font-bold text-ink">Reference library</h2>
      <label className="mt-2 block text-ink-soft">
        Search the terms (shown on stage)
        <input
          className="focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-3 py-2 text-ink"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="DNS, renewal, bounce…"
          data-testid="library-search"
        />
      </label>
      <p className="mt-1 text-xs text-ink-faint">
        {shown} {shown === 1 ? 'term' : 'terms'} · <b>←</b>/<b>→</b> step through · <b>Esc</b> back
      </p>
      {library && (
        <details className="mt-3" data-testid="handoff-rules">
          <summary className="cursor-pointer font-semibold text-ink">Who handles what{library.handoff.draft ? ' (draft)' : ''}</summary>
          {library.handoff.draft && <p className="mt-1 text-xs text-[#ffd27a]">{library.handoff.note}</p>}
          <ul className="mt-2 space-y-1 text-ink-soft">
            {library.handoff.roles.map((r) => (
              <li key={r.id}>
                <b className="text-ink">{r.name}:</b> {r.handles}
              </li>
            ))}
          </ul>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-ink-soft">
            {library.handoff.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
