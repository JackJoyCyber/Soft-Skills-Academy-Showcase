// Eight-week simulation: every lesson played on the strongest path, with and without a 15 XP discussion
// bonus, and a path with misses won back by streaks. Prints, per week, total XP, level and stage under the
// current rules; `--compare` also prints the three-decision rules from before 2026-12-09 next to them.
// Run: npx tsx scripts/simulate.ts [--compare]
import { readFileSync } from 'node:fs';
import { developmentFrom, levelForXp, lookFor, type Outcome } from '../shared/progression.js';
import type { Progression } from '../shared/schema.js';

interface Rules { label: string; p: Progression; decisions: number }
const progression = JSON.parse(readFileSync(new URL('../content/progression.json', import.meta.url), 'utf8')) as Progression;
const now: Rules = { label: 'Four decisions (now)', p: progression, decisions: 4 };
const before: Rules = { label: 'Three decisions (before)', p: { ...progression, levels: [0, 100, 220, 360, 520, 700, 900] }, decisions: 3 };

/** One run through eight weeks; `pattern` gives each decision's outcome in order (o = strongest, x = miss). */
function run(r: Rules, pattern: (week: number, i: number, n: number) => Outcome, bonus: number) {
  const { p } = r;
  const out: { week: number; xp: number; level: number; stage: string }[] = [];
  const outcomes: Outcome[] = [];
  let xp = 0;
  let recoveredPaid = 0;
  for (let week = 1; week <= 8; week++) {
    for (let i = 0; i < r.decisions; i++) {
      const o = pattern(week, i, outcomes.length);
      outcomes.push(o);
      if (o === 'hit') xp += p.ratings.strongest.xp;
    }
    xp += p.completionXp + bonus;
    const recovered = developmentFrom(p, outcomes).recovered;
    xp += (recovered - recoveredPaid) * p.recovery.xpPerStep;
    recoveredPaid = recovered;
    out.push({ week, xp, level: levelForXp(p, xp).level, stage: lookFor(p, outcomes, week).stageName });
  }
  return out;
}

const paths: [string, (w: number, i: number, n: number) => Outcome, number][] = [
  ['All strongest, no bonus', () => 'hit', 0],
  ['All strongest + 15 XP bonus each lesson', () => 'hit', 15],
  ['One miss in each lesson, won back by the streak after it, no bonus', (_w, i) => (i === 0 ? 'miss' : 'hit'), 0],
  ['Every other decision missed (no streak ever wins a step back), no bonus', (_w, _i, n) => (n % 2 ? 'miss' : 'hit'), 0],
];
const sets = process.argv.includes('--compare') ? [before, now] : [now];
for (const r of sets) console.log(`${r.label}: levels at ${r.p.levels.join(', ')} XP; a perfect lesson earns ${r.decisions * r.p.ratings.strongest.xp + r.p.completionXp} XP`);
for (const [name, pattern, bonus] of paths) {
  console.log(`\n${name}`);
  console.log(['Week', ...sets.flatMap((r) => [`${r.decisions}d XP`, 'Level', 'Stage'])].map((h) => h.padEnd(12)).join(''));
  const runs = sets.map((r) => run(r, pattern, bonus));
  for (let w = 0; w < 8; w++) console.log([String(w + 1), ...runs.flatMap((x) => [String(x[w].xp), String(x[w].level), x[w].stage])].map((h) => h.padEnd(12)).join(''));
}
