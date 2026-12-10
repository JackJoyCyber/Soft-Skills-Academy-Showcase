// Turns the final results of a group of teams (GET /api/results) into the two files the facilitator
// downloads: a printable report (one HTML file that opens in any browser and prints or saves as PDF)
// and a spreadsheet table (CSV, one row per team). Pure functions, no zod: the browser imports this.
import { TRAITS } from './constants';
import type { CohortResults, ResultsLesson, ResultsTeam } from './types';

export const RATING_LABEL: Record<string, string> = { strongest: 'Strongest', almost: 'Almost there', partly: 'Partly effective', backfires: 'Backfires' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const traitText = (t: Partial<Record<string, number>>) => Object.entries(t).filter(([, v]) => v).map(([k, v]) => `, ${signed(v as number)} ${cap(k)}`).join('');

/** The lesson that counts for a week: the completed original if there is one. */
function originals(t: ResultsTeam): ResultsLesson[] {
  return t.lessons.filter((l) => l.kind === 'original').sort((a, b) => a.week - b.week);
}

export function strongestShare(t: ResultsTeam) {
  const live = originals(t)
    .filter((l) => l.status === 'completed')
    .flatMap((l) => l.decisions.filter((d) => !d.voidReason));
  const best = live.filter((d) => d.rating === 'strongest').length;
  return { best, total: live.length };
}

/** One team's results, for its own report and table (Admin → Data → Results by team). */
export function teamOnly(r: CohortResults, teamId: number): CohortResults {
  const t = r.teams.find((x) => x.id === teamId);
  if (!t) throw new Error(`No results for team ${teamId}`);
  return { ...r, team: t.teamName, sessions: t.sessions, teams: [t] };
}

export function resultsFileName(r: CohortResults, ext: 'html' | 'csv'): string {
  const slug = r.team ? `${r.team.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'team'}-` : '';
  return `ssa-results-${slug}${r.generatedAt.slice(0, 10)}.${ext}`;
}

// ---------------------------------------------------------------------------
// CSV: one row per team
// ---------------------------------------------------------------------------
export const csvCell = (v: string | number) => {
  let s = String(v);
  // A team name starting with = + - @ (or a tab / return) would run as a formula in a spreadsheet.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A team's module course results: modules completed, and right answers of all (first completed runs). */
export function moduleTotals(t: ResultsTeam, courseId: string): { done: number; right: number; total: number } {
  const p = t.progress.modules?.[courseId];
  const scores = Object.values(p?.scores ?? {});
  return { done: p?.done.length ?? 0, right: scores.reduce((n, x) => n + x.right, 0), total: scores.reduce((n, x) => n + x.total, 0) };
}

/** Per school (Academy Stage 3): XP earned there, courses completed and the signature item. */
export function schoolRows(t: ResultsTeam, schools: NonNullable<CohortResults['schools']>) {
  const earned = new Set((t.progress.signatures ?? []).map((s) => s.schoolId));
  return schools.map((s) => {
    const r = t.progress.schools?.[s.id];
    return { ...s, xp: r?.xp ?? 0, done: r?.done ?? 0, total: r?.total ?? 0, signature: earned.has(s.id) };
  });
}

function schoolSection(t: ResultsTeam, schools: NonNullable<CohortResults['schools']>): string {
  if (!schools.length) return '';
  const rows = schoolRows(t, schools)
    .map((s) => `<tr><td>${esc(s.title)}</td><td class="n">${s.xp}</td><td class="n">${s.done} of ${s.total}</td><td>${s.signature ? `${esc(s.signatureName)}: earned` : '<span class="muted">Not yet</span>'}</td></tr>`)
    .join('');
  const o = t.progress.overall;
  return `<h3>Schools</h3>
<table class="small"><thead><tr><th>School</th><th class="n">XP</th><th class="n">Completed</th><th>Signature item</th></tr></thead><tbody>${rows}</tbody></table>
${o ? `<p class="small muted">The team's courses: ${o.done} of ${o.total} lessons and modules completed (its stage follows these).</p>` : ''}`;
}

function moduleSection(t: ResultsTeam, courses: NonNullable<CohortResults['moduleCourses']>): string {
  return courses
    .map((c) => {
      const p = t.progress.modules?.[c.id];
      const m = moduleTotals(t, c.id);
      const rows = c.modules
        .map((x) => {
          const sc = p?.scores[x.position];
          return `<tr><td>${x.position}</td><td>${esc(x.title)}</td><td>${sc ? 'Completed' : '<span class="muted">Not yet</span>'}</td><td class="n">${sc ? `${sc.right} of ${sc.total}` : ''}</td></tr>`;
        })
        .join('');
      return `<h3>${esc(c.title)}</h3>
<p class="small">${m.done} of ${c.modules.length} modules completed${m.total ? ` · ${m.right} of ${m.total} answers right` : ''} · ${p?.xp ?? 0} XP</p>
<table class="small"><thead><tr><th>Module</th><th></th><th>Status</th><th class="n">Right</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join('');
}

function seatSection(t: ResultsTeam): string {
  if (!t.seats?.length) return '';
  const rows = t.seats
    .map(
      (s) =>
        `<tr><td>${esc(s.handle)}${s.removedAt ? ` <span class="muted">(removed ${day(s.removedAt)})</span>` : ''}</td><td class="n">${s.done} of ${s.total}</td><td class="n">${s.answered ? `${s.right} of ${s.answered}` : ''}</td><td class="n">${s.xp}</td><td class="n">${s.level}</td><td>${esc(s.stageName)}${s.signatures.length ? ` · ${esc(s.signatures.join(', '))}` : ''}</td></tr>`,
    )
    .join('');
  return `<h3>Learner seats (self-paced)</h3>
<table class="small"><thead><tr><th>Seat</th><th class="n">Modules</th><th class="n">Right</th><th class="n">XP</th><th class="n">Level</th><th>Stage</th></tr></thead><tbody>${rows}</tbody></table>
<p class="small muted">Each seat's points are its own: they are never added to the team's. Seats are anonymous; no names are kept.</p>`;
}

export function resultsToCsv(r: CohortResults): string {
  const withSeats = r.teams.some((t) => t.seats?.length);
  const head = [
    'Team',
    'Character',
    'Status',
    'Level',
    'XP',
    'Stage',
    'Lessons completed',
    'Lessons counted',
    'Weeks completed',
    'Abilities',
    'Strongest moves',
    'Decisions',
    ...TRAITS.map(cap),
    'Sessions',
    'Corrections (XP)',
    // Module courses (Academy Stage 2): modules completed, and right answers of all in them.
    ...(r.moduleCourses ?? []).flatMap((c) => [`${c.title}: modules completed`, `${c.title}: right answers`]),
    // Schools (Academy Stage 3): XP earned there; then the signature items earned.
    ...(r.schools ?? []).map((s) => `${s.title}: XP`),
    ...(r.schools ? ['Signature items'] : []),
    // Learner seats (Academy Stage 4): how many, and the modules they completed on their own (never team points).
    ...(withSeats ? ['Learner seats', 'Self-paced modules completed'] : []),
  ];
  const rows = r.teams.map((t) => {
    const s = strongestShare(t);
    return [
      t.teamName,
      t.characterName,
      t.removedAt ? `Removed ${day(t.removedAt)}` : 'Active',
      t.progress.level,
      t.progress.xp,
      t.progress.stageName,
      t.progress.lessonsCompleted,
      t.progress.lessonsApproved,
      t.progress.completedWeeks.join(' '),
      t.progress.abilities.join('; '),
      s.best,
      s.total,
      ...TRAITS.map((k) => t.progress.traits[k]),
      t.sessions,
      t.corrections.reduce((n, c) => n + c.xp, 0),
      ...(r.moduleCourses ?? []).flatMap((c) => {
        const m = moduleTotals(t, c.id);
        return [m.done, m.total ? `${m.right} of ${m.total}` : ''];
      }),
      ...schoolRows(t, r.schools ?? []).map((s) => s.xp),
      ...(r.schools ? [schoolRows(t, r.schools).filter((s) => s.signature).map((s) => s.signatureName).join('; ')] : []),
      ...(withSeats ? [t.seats?.length ?? 0, (t.seats ?? []).reduce((n, x) => n + x.done, 0)] : []),
    ];
  });
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// HTML report
// ---------------------------------------------------------------------------
const CSS = `
body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2333;margin:0;background:#f4f6fb}
main{max-width:980px;margin:0 auto;padding:32px 28px 60px;background:#fff}
h1{font-size:28px;margin:0 0 4px}h2{font-size:21px;margin:36px 0 8px;padding-top:16px;border-top:2px solid #e3e7f0}
h3{font-size:16px;margin:20px 0 6px}.muted{color:#5d6680}.small{font-size:13px}
table{border-collapse:collapse;width:100%;margin:8px 0 4px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e3e7f0;vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5d6680}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.chips span{display:inline-block;margin:2px 6px 2px 0;padding:2px 10px;border-radius:999px;background:#e8f5f1;color:#145c4a;font-size:13px}
.bar{display:inline-block;height:9px;border-radius:5px;background:#2e8b7a;vertical-align:middle;margin-right:8px}
.r-strongest{color:#13704f;font-weight:600}.r-almost{color:#2c5a8f}.r-partly{color:#8a6a2c}.r-backfires{color:#a03a2a}
.void{text-decoration:line-through;color:#5b6275}.team{break-inside:avoid-page}
.note{background:#fff8e6;border:1px solid #f0d58c;border-radius:8px;padding:8px 12px;font-size:13px}
@media print{body{background:#fff}main{padding:0}h2{break-before:page;border-top:0}h2.first{break-before:auto}}
`;

function lessonRows(t: ResultsTeam): string {
  const rows = t.lessons
    .slice()
    .sort((a, b) => a.week - b.week || a.startedAt.localeCompare(b.startedAt))
    .map((l) => {
      const status =
        l.status === 'abandoned'
          ? `Abandoned${l.abandonReason ? `: ${esc(l.abandonReason)}` : ''}`
          : l.status === 'retaken'
            ? `Retaken (first run, no longer counted)${l.retakeReason ? `: ${esc(l.retakeReason)}` : ''}`
          : l.status === 'active'
            ? 'Not finished'
            : l.approvedAt
              ? `Completed ${day(l.completedAt ?? l.approvedAt)}`
              : `Completed ${day(l.completedAt)}, growth added at the team's next session`;
      const older = l.decisionCount !== undefined && l.decisionCount < 4 ? ` · ${l.decisionCount} decisions (played before lessons had four)` : '';
      const choices = l.decisions
        .map((d) => {
          const label = `${esc(d.title)}: <b>${esc(d.choice)}</b> <span class="r-${esc(d.rating)}">${RATING_LABEL[d.rating] ?? esc(d.rating)}</span>${
            d.rating !== 'strongest' && d.strongest ? ` <span class="muted">(strongest: ${esc(d.strongest)})</span>` : ''
          }`;
          return d.voidReason ? `<div class="void" title="${esc(d.voidReason)}">${label}</div><div class="small muted">Voided: ${esc(d.voidReason)}</div>` : `<div>${label}</div>`;
        })
        .join('');
      const awards = l.awards.map((a) => `<div class="small">${a.kind === 'bonus' ? 'Bonus' : 'Adjustment'} ${signed(a.xp)} XP: ${esc(a.reason)}</div>`).join('');
      return `<tr><td class="n">${l.week}</td><td><b>${esc(l.title)}</b>${l.kind === 'replay' ? ' <span class="muted">(practice replay)</span>' : ''}<div class="small muted">${status}${older}</div></td><td>${choices || '<span class="muted">No decisions</span>'}${awards}</td><td class="n">${l.status === 'abandoned' || l.status === 'retaken' ? '—' : l.status === 'completed' && !l.approvedAt ? '<span class="muted">pending</span>' : l.status === 'active' ? '—' : l.xp}</td></tr>`;
    })
    .join('');
  return rows
    ? `<table><thead><tr><th class="n">Week</th><th>Lesson</th><th>Decisions</th><th class="n">XP</th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="muted">No lessons played.</p>';
}

function teamSection(t: ResultsTeam, max: number, first: boolean, courses: NonNullable<CohortResults['moduleCourses']> = [], schools: NonNullable<CohortResults['schools']> = []): string {
  const p = t.progress;
  const s = strongestShare(t);
  const traits = TRAITS.map((k) => {
    const v = p.traits[k];
    return `<tr><td>${cap(k)}</td><td><span class="bar" style="width:${Math.round((v / max) * 220)}px"></span>${v}</td></tr>`;
  }).join('');
  return `<section class="team">
<h2${first ? ' class="first"' : ''}>${esc(t.teamName)} <span class="muted">· ${esc(t.characterName)}</span></h2>
${t.removedAt ? `<p class="note">Removed from the ring on ${day(t.removedAt)}; its history is included here.</p>` : ''}
<p><b>Level ${p.level}</b> · ${p.xp} XP · stage <b>${esc(p.stageName)}</b> · ${p.lessonsApproved} of 8 lessons counted${
    p.awaitingApproval.length ? ` · added at the next session: week ${p.awaitingApproval.join(', ')}` : ''
  } · ${t.sessions} session${t.sessions === 1 ? '' : 's'}</p>
<p>Strongest moves: <b>${s.best} of ${s.total}</b> decisions${s.total ? ` (${Math.round((s.best / s.total) * 100)}%)` : ''}</p>
<h3>Abilities earned</h3>
<div class="chips">${p.abilities.length ? p.abilities.map((a) => `<span>${esc(a)}</span>`).join('') : '<span class="muted">None yet</span>'}</div>
<h3>Traits</h3>
<table class="small" style="max-width:420px"><tbody>${traits}</tbody></table>
<p class="small muted">Every trait starts at 10.</p>
<h3>Lessons</h3>
${lessonRows(t)}
${t.corrections.length ? `<h3>Corrections</h3>${t.corrections.map((c) => `<div class="small">${day(c.at)}${c.week ? ` · Week ${c.week}` : ''}: ${signed(c.xp)} XP${traitText(c.traits)}: ${esc(c.reason)}</div>`).join('')}` : ''}
${t.openedEarly.length ? `<p class="small muted">Opened early: ${t.openedEarly.map((u) => `week ${u.week}${u.reason ? ` (${esc(u.reason)})` : ''}`).join('; ')}</p>` : ''}
${schoolSection(t, schools)}
${moduleSection(t, courses)}
${seatSection(t)}
</section>`;
}

function byLesson(r: CohortResults): string {
  const played = r.weeks.filter((w) => r.teams.some((t) => originals(t).some((l) => l.week === w.week && l.status === 'completed')));
  if (!played.length) return '';
  const blocks = played
    .map((w) => {
      const done = r.teams.flatMap((t) => originals(t).filter((l) => l.week === w.week && l.status === 'completed'));
      const keys = [...new Set(done.flatMap((l) => l.decisions.map((d) => d.key)))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
      const rows = keys
        .map((k) => {
          const ds = done.map((l) => l.decisions.find((d) => d.key === k && !d.voidReason)).filter((d): d is NonNullable<typeof d> => !!d);
          const title = ds[0]?.title ?? k;
          const best = ds.filter((d) => d.rating === 'strongest').length;
          return `<tr><td>${esc(title)}</td><td class="n">${best} of ${ds.length}</td><td class="small">${ds.map((d) => esc(d.choice)).join(', ')}</td></tr>`;
        })
        .join('');
      return `<h3>Week ${w.week}: ${esc(w.title ?? w.skill)} <span class="muted small">(${esc(w.skill)})</span></h3>
<table class="small"><thead><tr><th>Decision</th><th class="n">Chose the strongest move</th><th>Choices made</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join('');
  return `<h2>By lesson</h2><p class="muted small">How the teams did on each decision. Useful for spotting which moments to revisit.</p>${blocks}`;
}

export function resultsToHtml(r: CohortResults): string {
  const active = r.teams.filter((t) => !t.removedAt);
  const removed = r.teams.filter((t) => t.removedAt);
  const max = Math.max(50, ...r.teams.flatMap((t) => TRAITS.map((k) => t.progress.traits[k])));
  const summary = r.teams
    .map((t) => {
      const s = strongestShare(t);
      return `<tr><td><b>${esc(t.teamName)}</b>${t.removedAt ? ' <span class="muted small">(removed)</span>' : ''}</td><td>${esc(t.characterName)}</td><td class="n">${t.progress.level}</td><td class="n">${t.progress.xp}</td><td>${esc(
        t.progress.stageName,
      )}</td><td class="n">${t.progress.lessonsApproved}/8</td><td class="n">${s.total ? `${s.best}/${s.total}` : '—'}</td><td class="small">${esc(t.progress.abilities.join(', ')) || '—'}</td></tr>`;
    })
    .join('');
  const period = r.firstSessionAt ? `${day(r.firstSessionAt)} to ${day(r.lastSessionAt)}` : 'no sessions yet';
  const heading = r.team ? `results for ${esc(r.team)}` : 'final results';
  const scope = r.team
    ? `${r.sessions} training session${r.sessions === 1 ? '' : 's'}${removed.length ? ' · removed from the ring' : ''}`
    : `${esc(period)} · ${r.sessions} training session${r.sessions === 1 ? '' : 's'} · ${active.length} team${active.length === 1 ? '' : 's'}${removed.length ? ` and ${removed.length} removed` : ''}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Soft Skills Academy: ${heading} (${esc(day(r.generatedAt))})</title><style>${CSS}</style></head>
<body><main>
<h1>Soft Skills Academy: ${heading}</h1>
<p class="muted">${scope} · generated ${esc(new Date(r.generatedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))}</p>
<p class="note">Facilitator copy. Teams are identified only by team name and fictional character. Bonus, adjustment, void, abandon and retake reasons are included because they explain the numbers.</p>
<h2 class="first">Summary</h2>
<table><thead><tr><th>Team</th><th>Character</th><th class="n">Level</th><th class="n">XP</th><th>Stage</th><th class="n">Lessons</th><th class="n">Strongest</th><th>Abilities</th></tr></thead><tbody>${summary}</tbody></table>
<p class="small muted">Lessons: completed out of 8. Strongest: decisions where the team chose the strongest move.</p>
${r.team ? '' : byLesson(r)}
${r.teams.map((t) => teamSection(t, max, false, r.moduleCourses ?? [], r.schools ?? [])).join('\n')}
<p class="small muted" style="margin-top:40px">Content version ${esc(r.contentVersion)}. The full data export (JSON) downloaded alongside this report can restore everything into the app.</p>
</main></body></html>
`;
}
