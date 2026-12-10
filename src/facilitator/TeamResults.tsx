// Admin → Data → Results by team: pick any team (on the ring or removed) and read its results on
// screen, read-only: level, XP, stage, abilities, traits, each lesson's decisions against the strongest
// move, bonuses, corrections and weeks opened early. Its own report (HTML) and table (CSV) download
// from here; the whole group's stay under Finish this group. Results include every team, so like the
// export they open between sessions only (the server refuses GET /api/results during a session).
// Nothing here reaches the stage or an audience window: it lives only in this component's state.
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { Button } from '../components/Dialog';
import { paletteHex } from '../lib/content';
import { useStore } from '../store';
import { moduleTotals, RATING_LABEL, schoolRows, resultsFileName, resultsToCsv, resultsToHtml, strongestShare, teamOnly } from '../../shared/results';
import { TRAITS } from '../../shared/constants';
import type { CohortResults, ResultsLesson, ResultsTeam } from '../../shared/types';
import { saveFile } from './DataPanel';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const RATING_COLOR: Record<string, string> = { strongest: '#7fe0b6', almost: '#9cc4ff', partly: '#ffd27a', backfires: '#ffb4aa' };

function lessonStatus(l: ResultsLesson): string {
  if (l.status === 'abandoned') return `Abandoned${l.abandonReason ? `: ${l.abandonReason}` : ''}`;
  if (l.status === 'retaken') return `Retaken (first run, no longer counted)${l.retakeReason ? `: ${l.retakeReason}` : ''}`;
  if (l.status === 'active') return 'Not finished';
  return l.approvedAt ? `Completed ${day(l.completedAt ?? l.approvedAt)}` : `Completed ${day(l.completedAt)}, growth added at the team's next session`;
}

export function TeamResults() {
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const session = state.session;
  const [results, setResults] = useState<CohortResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<number>(selectedTeamId);

  useEffect(() => {
    if (session) {
      setResults(null);
      return;
    }
    let live = true;
    setError(null);
    api<CohortResults>('GET', '/api/results')
      .then((r) => live && setResults(r))
      .catch((e) => live && setError(e instanceof ApiError ? e.message : 'The results could not be loaded. Check the connection.'));
    return () => {
      live = false;
    };
  }, [session, state.teams.length, state.archivedTeams.length]);

  const palette = (id: number) => paletteHex([...state.teams, ...state.archivedTeams].find((t) => t.id === id)?.paletteKey ?? 'teal');
  const team: ResultsTeam | undefined = results?.teams.find((t) => t.id === teamId) ?? results?.teams[0];

  const download = (ext: 'html' | 'csv') => {
    if (!results || !team) return;
    const one = teamOnly(results, team.id);
    if (ext === 'html') saveFile(resultsFileName(one, ext), resultsToHtml(one), 'text/html');
    else saveFile(resultsFileName(one, ext), resultsToCsv(one), 'text/csv');
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm" data-testid="team-results">
      <h2 className="text-lg font-bold text-ink">Results by team</h2>
      {session ? (
        <p className="mt-2 text-ink-soft" data-testid="team-results-locked">
          Results include every team, so they open when the session ends.
        </p>
      ) : error ? (
        <p className="mt-2 text-[#ffb4aa]" role="alert">
          {error}
        </p>
      ) : !results || !team ? (
        <p className="mt-2 text-ink-faint">Loading…</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Team" data-testid="results-team-picker">
            {results.teams.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={t.id === team.id}
                className={`focus-ring flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                  t.id === team.id ? 'border-white/40 bg-white/10 text-ink' : 'border-white/10 text-ink-soft hover:bg-white/5'
                }`}
                onClick={() => setTeamId(t.id)}
                data-testid="results-team"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: palette(t.id) }} />
                {t.teamName}
                {t.removedAt && <span className="text-xs text-ink-faint">(removed)</span>}
              </button>
            ))}
          </div>
          <TeamDetail team={team} accent={palette(team.id)} courses={results.moduleCourses ?? []} schools={results.schools ?? []} />
          <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <Button onClick={() => download('html')} data-testid="team-results-html">
              {team.teamName} report
            </Button>
            <Button onClick={() => download('csv')} data-testid="team-results-csv">
              {team.teamName} table (CSV)
            </Button>
          </div>
          <p className="mt-2 text-xs text-ink-faint">Read-only. To change a team's record: the History &amp; corrections tab. The whole group's report and table are under Finish this group.</p>
        </>
      )}
    </section>
  );
}

function TeamDetail({ team: t, accent, courses = [], schools = [] }: { team: ResultsTeam; accent: string; courses?: NonNullable<CohortResults['moduleCourses']>; schools?: NonNullable<CohortResults['schools']> }) {
  const p = t.progress;
  const s = strongestShare(t);
  const lessons = t.lessons.slice().sort((a, b) => a.week - b.week || a.startedAt.localeCompare(b.startedAt));
  return (
    <div className="mt-4 space-y-4" data-testid="team-results-detail" data-team={t.id}>
      <div>
        <div className="text-base font-bold text-ink" data-testid="team-results-name">
          {t.teamName} <span className="font-normal text-ink-faint">· {t.characterName}</span>
        </div>
        {t.removedAt && <p className="text-xs text-ink-faint">Removed from the ring on {day(t.removedAt)}; its history is kept.</p>}
        <p className="mt-1 text-ink-soft" data-testid="team-results-summary">
          <b className="text-ink">Level {p.level}</b> · {p.xp} XP · stage <b className="text-ink">{p.stageName}</b> · {p.lessonsApproved} of 8 lessons
          {p.awaitingApproval.length ? ` · added at the next session: week ${p.awaitingApproval.join(', ')}` : ''} · {t.sessions} session
          {t.sessions === 1 ? '' : 's'} · strongest moves {s.best} of {s.total}
          {s.total ? ` (${Math.round((s.best / s.total) * 100)}%)` : ''}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Abilities</div>
          <div className="mt-1 flex flex-wrap gap-1.5" data-testid="team-results-abilities">
            {p.abilities.length ? (
              p.abilities.map((a) => (
                <span key={a} className="rounded-full bg-[#3fd39a]/15 px-2.5 py-0.5 text-xs text-[#7fe0b6]">
                  {a}
                </span>
              ))
            ) : (
              <span className="text-ink-faint">None yet</span>
            )}
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Traits (start at 10)</div>
          <dl className="mt-1 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
            {TRAITS.map((k) => (
              <div key={k} className="contents">
                <dt className="text-ink-soft">{cap(k)}</dt>
                <dd className="h-2 rounded-full bg-white/10">
                  <div className="h-2 rounded-full" style={{ width: `${Math.min(100, (p.traits[k] / 50) * 100)}%`, background: accent }} />
                </dd>
                <dd className="text-right tabular-nums text-ink">{p.traits[k]}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Lessons</div>
        {lessons.length ? (
          <table className="mt-1 w-full text-left text-xs" data-testid="team-results-lessons">
            <thead className="text-ink-faint">
              <tr>
                <th className="py-1 pr-2 font-semibold">Week</th>
                <th className="py-1 pr-2 font-semibold">Lesson</th>
                <th className="py-1 pr-2 font-semibold">Decisions</th>
                <th className="py-1 text-right font-semibold">XP</th>
              </tr>
            </thead>
            <tbody>
              {lessons.map((l, i) => (
                <tr key={`${l.week}-${i}`} className="border-t border-white/10 align-top" data-testid="team-results-lesson">
                  <td className="py-1.5 pr-2 tabular-nums text-ink">{l.week}</td>
                  <td className="py-1.5 pr-2">
                    <div className="font-semibold text-ink">
                      {l.title}
                      {l.kind === 'replay' && <span className="font-normal text-ink-faint"> (practice replay)</span>}
                    </div>
                    <div className="text-ink-faint">{lessonStatus(l)}</div>
                  </td>
                  <td className="py-1.5 pr-2 text-ink-soft">
                    {l.decisions.length ? (
                      l.decisions.map((d) =>
                        d.voidReason ? (
                          <div key={d.key + d.choice + d.voidReason} data-testid="team-results-voided">
                            <span className="text-ink-faint line-through">
                              {d.title}: {d.choice} {RATING_LABEL[d.rating] ?? d.rating}
                            </span>
                            <span className="text-ink-faint"> · voided: {d.voidReason}</span>
                          </div>
                        ) : (
                          <div key={d.key + d.choice}>
                            {d.title}: <b className="text-ink">{d.choice}</b> <span style={{ color: RATING_COLOR[d.rating] }}>{RATING_LABEL[d.rating] ?? d.rating}</span>
                            {d.rating !== 'strongest' && d.strongest ? <span className="text-ink-faint"> (strongest: {d.strongest})</span> : null}
                          </div>
                        ),
                      )
                    ) : (
                      <span className="text-ink-faint">No decisions</span>
                    )}
                    {l.awards.map((a, j) => (
                      <div key={j} className="text-[#ffd27a]">
                        {a.kind === 'bonus' ? 'Bonus' : 'Adjustment'} {signed(a.xp)} XP: {a.reason}
                      </div>
                    ))}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-ink">
                    {l.status === 'completed' && l.approvedAt ? l.xp : l.status === 'completed' ? <span className="text-ink-faint">pending</span> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-1 text-ink-faint">No lessons played yet.</p>
        )}
      </div>
      {t.corrections.length > 0 && (
        <div data-testid="team-results-corrections">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Corrections</div>
          {t.corrections.map((c) => (
            <div key={c.id} className="text-xs text-ink-soft">
              {day(c.at)}
              {c.week ? ` · Week ${c.week}` : ''}: {signed(c.xp)} XP
              {Object.entries(c.traits)
                .filter(([, v]) => v)
                .map(([k, v]) => `, ${signed(v as number)} ${cap(k)}`)
                .join('')}
              : {c.reason}
            </div>
          ))}
        </div>
      )}
      {schools.length > 0 && (
        <div data-testid="team-results-schools">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Schools</div>
          <ul className="mt-1 space-y-0.5">
            {schoolRows(t, schools).map((s) => (
              <li key={s.id} className="text-ink-soft" data-testid="team-results-school" data-school={s.id}>
                <b className="text-ink">{s.title}</b>: {s.xp} XP · {s.done} of {s.total} completed · {s.signature ? `${s.signatureName} earned` : `${s.signatureName} not yet`}
              </li>
            ))}
          </ul>
          {t.progress.overall && (
            <p className="mt-1 text-xs text-ink-faint">
              Its courses: {t.progress.overall.done} of {t.progress.overall.total} lessons and modules completed (the stage follows these).
            </p>
          )}
        </div>
      )}
      {courses.map((c) => {
        const m = moduleTotals(t, c.id);
        const scores = t.progress.modules?.[c.id]?.scores ?? {};
        return (
          <div key={c.id} data-testid="team-results-modules" data-course={c.id}>
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{c.title}</div>
            <p className="mt-1 text-ink-soft" data-testid="team-results-modules-summary">
              {m.done} of {c.modules.length} modules completed{m.total ? ` · ${m.right} of ${m.total} answers right` : ''} · {t.progress.modules?.[c.id]?.xp ?? 0} XP
            </p>
            {m.done > 0 && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {c.modules
                  .filter((x) => scores[x.position])
                  .map((x) => (
                    <span key={x.position} className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-ink-soft" data-testid="team-results-module">
                      {x.position}. {x.title}: {scores[x.position].right} of {scores[x.position].total}
                    </span>
                  ))}
              </div>
            )}
          </div>
        );
      })}
      {!!t.seats?.length && (
        <div data-testid="team-results-seats">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Learner seats (self-paced, their own points)</div>
          <ul className="mt-1 space-y-0.5 text-ink-soft">
            {t.seats.map((s) => (
              <li key={s.handle} data-testid="team-results-seat">
                <b className="text-ink">{s.handle}</b>
                {s.removedAt ? ' (removed)' : ''}: {s.done} of {s.total} modules{s.answered ? ` · ${s.right} of ${s.answered} answers right` : ''} · {s.xp} XP · level {s.level}
                {s.signatures.length ? ` · ${s.signatures.join(', ')}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {t.openedEarly.length > 0 && (
        <p className="text-xs text-ink-faint">Opened early: {t.openedEarly.map((u) => `week ${u.week}${u.reason ? ` (${u.reason})` : ''}`).join('; ')}</p>
      )}
    </div>
  );
}
