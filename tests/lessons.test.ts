import { describe, expect, it } from 'vitest';
import { CONTENT } from '../shared/generated/content.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { MAX_CHOICE_SPREAD, STAGE_LIMITS, checkLesson, fillTokens, lessonSteps, normalizeStep, paceOf, pathSteps, redoNext, planCore, planTotal, proposeLesson, remainingOptional, scenarioText, stepSegment, strongestChoice, timingNotes, timingPlan } from '../shared/lessons.js';
import type { Lesson } from '../shared/schema.js';

const week1 = LESSONS.find((l) => l.week === 1)!;
const clone = (): Lesson => JSON.parse(JSON.stringify(week1));
const team = { teamName: 'Team Harbor', characterName: 'Avery', pronouns: { subject: 'she', object: 'her', possessive: 'her' } };

describe('Week 2 content', () => {
  const week2 = LESSONS.find((l) => l.week === 2)!;

  it('is published and passes the lesson check with no warnings', () => {
    expect(week2).toMatchObject({ status: 'published', title: 'The Rainy Saturday', ability: 'Connector', focusTraits: ['empathy', 'communication', 'composure'] });
    expect(checkLesson(week2, CONTENT, 2)).toEqual({ errors: [], warnings: [] });
    expect(CONTENT.curriculum.weeks[1].status).toBe('published');
  });

  it('moves the strongest move to a different letter in each decision, never the same pattern as Week 1', () => {
    const letters = (l: Lesson) => l.decisions.map((d) => strongestChoice(d).key).join('');
    expect(letters(week2)).toBe('CADB');
    expect(letters(week2)).not.toBe(letters(week1));
  });

  it("shows Dana's mood in Decision 2 according to Decision 1", () => {
    const d2 = week2.decisions[1];
    for (const k of ['A', 'C'] as const) expect(scenarioText(d2, { d1: k })).toContain('thumbs-up');
    for (const k of ['B', 'D'] as const) expect(scenarioText(d2, { d1: k })).toContain('short all morning');
  });

  it('ranges from 20 to 140 XP like every lesson (only strongest moves earn)', () => {
    const pick = (r: string) => Object.fromEntries(week2.decisions.map((d) => [d.key, d.choices.find((c) => c.rating === r)!.key]));
    expect(proposeLesson(CONTENT.progression, week2, pick('backfires')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week2, pick('strongest')).xp).toBe(140);
  });
});

describe('Week 1 content', () => {
  it('is published, passes the lesson check, and the office shows it as open', () => {
    expect(week1.status).toBe('published');
    expect(checkLesson(week1, CONTENT, 1)).toEqual({ errors: [], warnings: [] });
    expect(CONTENT.curriculum.weeks[0].status).toBe('published');
    // The office shows a week as published exactly when its lesson file is published.
    for (const w of CONTENT.curriculum.weeks) expect(w.status).toBe(LESSONS.find((l) => l.week === w.week)?.status === 'published' ? 'published' : 'coming_soon');
  });

  it('has four decisions with one strongest move each, in a different position every time', () => {
    expect(week1.decisions).toHaveLength(4);
    const positions = week1.decisions.map((d) => d.choices.indexOf(strongestChoice(d)));
    expect(new Set(positions).size).toBe(4);
  });

  it('scores the worked example (strongest, almost there, strongest) as 80 XP: only strongest moves earn', () => {
    // Revision 3 lists the strongest move as A; on screen the choices are re-ordered, so
    // its "A, B, A" is B, A, C here.
    const picks = { d1: 'B', d2: 'A', d3: 'C' } as const;
    expect(week1.decisions[0].choices[1].rating).toBe('strongest');
    expect(week1.decisions[1].choices[0].rating).toBe('almost');
    expect(week1.decisions[2].choices[2].rating).toBe('strongest');
    const p = proposeLesson(CONTENT.progression, week1, picks);
    expect(p.xp).toBe(30 + 0 + 30 + 20);
    expect(p.traits).toEqual({ prioritization: 5, communication: 5, composure: 2, judgment: 1 });
  });

  it('ranges from 20 to 140 XP', () => {
    const pick = (r: string) => Object.fromEntries(week1.decisions.map((d) => [d.key, d.choices.find((c) => c.rating === r)!.key]));
    expect(proposeLesson(CONTENT.progression, week1, pick('backfires')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week1, pick('almost')).xp).toBe(20);
    expect(proposeLesson(CONTENT.progression, week1, pick('strongest')).xp).toBe(140);
  });

  it('adds the Decision 2 variant only after the matching Decision 1 choices', () => {
    const d2 = week1.decisions[1];
    expect(scenarioText(d2, { d1: 'B' })).not.toContain('emailed again');
    expect(scenarioText(d2, { d1: 'A' })).toContain('emailed again'); // Decision 1 A
    expect(scenarioText(d2, { d1: 'C' })).toContain('emailed again'); // Decision 1 C
    expect(scenarioText(d2, { d1: 'D' })).not.toContain('emailed again');
  });

  it('fills team tokens', () => {
    expect(fillTokens('[Name] of [Team]: [They] said [their] plan suits [them].', team)).toBe('Avery of Team Harbor: She said her plan suits her.');
    expect(fillTokens(week1.hook.text, team)).toMatch(/^Monday, 8:52 a\.m\. Avery unlocks the studio/);
  });

  it('lists every screen in order: Hook, Teach, Model, Practice, Wrap', () => {
    const steps = lessonSteps(week1);
    expect(steps.slice(0, 6)).toEqual(['intro', 'hook', 'teach:1', 'teach:2', 'teach:3', 'model']);
    expect(steps).toContain('d2:feedback');
    expect(steps.slice(-2)).toEqual(['takeaway', 'summary']);
    expect(steps).toHaveLength(6 + 12 + 2);
    expect(lessonSteps(week1, ['model', 'teach:3'])).not.toContain('model');
    // A redo moves only through the questions to answer again, then the summary.
    expect(pathSteps(week1, ['d1', 'd2'])).toEqual(['d1:present', 'd1:feedback', 'd2:present', 'd2:feedback', 'summary']);
    // Next in a redo: on to the question still waiting, the summary once none waits.
    expect(redoNext(week1, ['d1', 'd2'], 'd1:present', ['d1'])).toBe('d1:feedback');
    expect(redoNext(week1, ['d1', 'd2'], 'd1:feedback', ['d1'])).toBe('d2:present');
    expect(redoNext(week1, ['d1', 'd2'], 'd1:feedback', ['d1', 'd2'])).toBe('summary');
    expect(redoNext(week1, ['d1', 'd3'], 'd3:feedback', ['d1', 'd3'])).toBe('summary');
    expect(pathSteps(week1, null)).toEqual(lessonSteps(week1));
  });

  it('opens a step saved under the old layout on its nearest screen', () => {
    expect(normalizeStep(week1, 'opening')).toBe('hook');
    expect(normalizeStep(week1, 'reflection')).toBe('takeaway');
    expect(normalizeStep(week1, 'd2:debrief')).toBe('d2:debrief');
    expect(normalizeStep(week1, 'teach:9')).toBe('intro');
  });
});

describe('lesson timing', () => {
  it('every lesson runs 22-25 minutes and its core content fits 22', () => {
    for (const l of LESSONS) {
      const plan = timingPlan(l);
      expect(planTotal(plan), `week ${l.week}`).toBeGreaterThanOrEqual(22);
      expect(planTotal(plan), `week ${l.week}`).toBeLessThanOrEqual(25);
      expect(planCore(plan), `week ${l.week}`).toBeLessThanOrEqual(22);
      expect(l.minutes).toBe(planTotal(plan));
      expect(plan.filter((p) => p.section === 'Practice').map((p) => p.minutes)).toEqual([3.5, 3.5, 3.5, 3.5]);
      // Hook 2, Teach 4 (two core slides, one optional), Model 2 (optional), Practice 14, Wrap 3
      const by = (s: string) => plan.filter((p) => p.section === s).reduce((n, p) => n + p.minutes, 0);
      expect([by('Hook'), by('Teach'), by('Model'), by('Practice'), by('Wrap')]).toEqual([2, 4, 2, 14, 3]);
      expect(plan.filter((p) => p.section === 'Teach').map((p) => p.optional).filter(Boolean)).toHaveLength(1);
      expect(plan.find((p) => p.section === 'Model')!.optional).toBe(true);
    }
  });

  it('counts each step toward its section', () => {
    expect(['intro', 'hook', 'teach:2', 'model', 'd3:feedback', 'takeaway', 'summary'].map(stepSegment)).toEqual(['Hook', 'Hook', 'Teach 2', 'Model', 'Decision 3', 'Wrap', null]);
  });

  it('runs behind only when finished sections overran, or the current one runs past its plan', () => {
    const plan = timingPlan(week1);
    const min = 60_000;
    // Hook took 3 min (plan 2), Teach 1 is 1 min in (plan 1.5): one minute behind.
    expect(paceOf(plan, { Hook: 3 * min, 'Teach 1': min }, 'Teach 1')).toEqual({ elapsed: 4 * min, behind: min });
    // Teach 1 now at 3 min: that overrun counts too.
    expect(paceOf(plan, { Hook: 3 * min, 'Teach 1': 3 * min }, 'Teach 1').behind).toBe(2.5 * min);
    // A quick Hook makes up for it.
    expect(paceOf(plan, { Hook: min, 'Teach 1': 2.5 * min }, 'Teach 1').behind).toBe(0);
    // Each decision has 3.5 minutes: 4 minutes into Decision 2 after an on-plan lesson is half a minute behind.
    const onPlan = Object.fromEntries(plan.slice(0, plan.findIndex((p) => p.segment === 'Decision 2')).map((p) => [p.segment, p.minutes * min]));
    expect(paceOf(plan, { ...onPlan, 'Decision 2': 4 * min }, 'Decision 2').behind).toBe(0.5 * min);
  });

  it('skipping saves exactly the optional slides still ahead', () => {
    const optional = timingPlan(week1).filter((p) => p.optional).flatMap((p) => p.steps);
    expect(optional.length).toBeGreaterThan(0);
    expect(remainingOptional(week1, 'hook', [])).toEqual(optional);
    expect(remainingOptional(week1, 'd1:present', [])).toEqual([]);
    expect(remainingOptional(week1, 'hook', optional)).toEqual([]);
    // A skipped slide counts as time saved once the lesson passes it.
    const plan = timingPlan(week1);
    const spent = Object.fromEntries(plan.filter((p) => !p.optional && p.section !== 'Practice' && p.segment !== 'Wrap').map((p) => [p.segment, p.minutes * 60_000]));
    const saved = plan.filter((p) => p.optional).reduce((n, p) => n + p.minutes, 0);
    expect(paceOf(plan, spent, 'Decision 1').behind).toBe(-saved * 60_000);
  });
  it('writes copyable timing notes part by part, with no team in them', () => {
    const plan = timingPlan(week1);
    const optional = plan.filter((p) => p.optional);
    const min = 60_000;
    const spent = { Hook: 3 * min + 5_000, 'Teach 1': 2 * min, 'Decision 1': 3 * min };
    const notes = timingNotes(week1, spent, optional.flatMap((p) => p.steps));
    const lines = notes.split('\n');
    expect(lines[0]).toBe(`Week 1 · ${week1.title} · timing`);
    expect(lines[1]).toBe(`Total: 8:05 used of ${planTotal(plan)} min planned (lesson not finished)`);
    const all = Object.fromEntries(plan.map((p) => [p.segment, p.minutes * 60_000 - (p.segment === 'Wrap' ? 2 * min : 0)]));
    expect(timingNotes(week1, all).split('\n')[1]).toBe(`Total: ${planTotal(plan) - 2}:00 used of ${planTotal(plan)} min planned (2:00 under)`);
    expect(timingNotes(week1, { ...all, Hook: 5 * min }).split('\n')[1]).toMatch(/\(1:00 over\)$/);
    expect(lines).toHaveLength(2 + plan.length);
    expect(lines.find((l) => l.startsWith('Hook'))).toMatch(/2 min\s+3:05 \(\+1:05\)$/);
    expect(lines.find((l) => l.startsWith('Teach 1'))).toMatch(/1\.5 min\s+2:00 \(\+0:30\)$/);
    expect(lines.find((l) => l.startsWith('Decision 1'))).toMatch(/3\.5 min\s+3:00 \(−0:30\)$/);
    expect(lines.find((l) => l.startsWith('Decision 4'))).toMatch(/3\.5 min\s+not reached$/);
    expect(lines.find((l) => l.startsWith('Wrap'))).toMatch(/not reached$/);
    for (const p of optional) expect(lines.find((l) => l.startsWith(p.segment))).toMatch(/\(optional\)\s+skipped$/);
    expect(notes).not.toMatch(/Team|Avery|Harbor/);
  });
});

describe('lesson check', () => {
  const errors = (l: Lesson) => checkLesson(l, CONTENT, 1).errors.join('\n');

  it('reports a missing "Overlooks" with its location', () => {
    const l = clone();
    delete l.decisions[1].choices[2].overlooks;
    expect(errors(l)).toContain('Decision 2, Choice C: "Overlooks" is missing.');
  });

  it('requires exactly one strongest move and an almost-there choice', () => {
    const l = clone();
    l.decisions[0].choices[0].rating = 'strongest';
    l.decisions[0].choices[3].rating = 'partly';
    expect(errors(l)).toContain('Decision 1: needs exactly one strongest move (found 2).');
    expect(errors(l)).toContain('Decision 1: needs at least one "almost there" choice.');
  });

  it('enforces the trait pattern for each rating', () => {
    const l = clone();
    l.decisions[0].choices[2].traits = ['communication', 'empathy']; // backfires allows one
    expect(errors(l)).toContain('Decision 1, Choice C: a Backfires, here\'s why choice may list at most 1 trait(s); it lists 2.');
  });

  it('rejects unknown tokens, HTML, bad variants, unknown coworkers and curriculum mismatches', () => {
    const l = clone();
    l.decisions[0].scenario = 'Hi [Employee] <b>now</b>';
    l.decisions[1].variants = [{ after: 'd3', choices: ['A'], text: 'x' }];
    l.decisions[2].cast = [{ coworker: 'zoe', pose: 'conversation' }];
    l.ability = 'Clockwatcher';
    const e = errors(l);
    expect(e).toContain('unknown token [Employee]');
    expect(e).toContain("HTML isn't allowed");
    expect(e).toContain('a variant refers to "d3", which isn\'t an earlier decision');
    expect(e).toContain('unknown coworker "zoe"');
    expect(e).toContain('Ability "Clockwatcher" doesn\'t match the curriculum');
  });

  it('stops text that cannot fit on screen and warns when the strongest move is always in one place', () => {
    const l = clone();
    l.decisions[0].choices[0].text = Array(50).fill('word').join(' ');
    for (const d of l.decisions) {
      const s = strongestChoice(d);
      const first = d.choices[0];
      [s.rating, first.rating] = [first.rating, s.rating];
    }
    const r = checkLesson(l, CONTENT, 1);
    expect(r.errors.join('\n')).toContain('Decision 1, Choice A: the choice text is 50 words; on stage it can be at most 30.');
    expect(r.warnings.join('\n')).toContain('The strongest move is choice A in every decision');
  });

  it('keeps every slide readable on a shared screen (on-stage word limits are errors)', () => {
    const long = (n: number) => Array(n).fill('word').join(' ');
    const l = clone();
    l.teach[0].headline = long(STAGE_LIMITS.teachHeadline + 1);
    l.teach[1].points[0] = long(STAGE_LIMITS.teachPoint + 1);
    l.hook.question = long(STAGE_LIMITS.hookQuestion + 1);
    l.model.lines[1].note = long(STAGE_LIMITS.modelNote + 1);
    l.wrap.commitment = long(STAGE_LIMITS.commitment + 1);
    l.decisions[0].discussion = long(STAGE_LIMITS.discussion + 1);
    l.takeaway.points[0] = long(STAGE_LIMITS.takeawayPoint + 1);
    const e = checkLesson(l, CONTENT, 1).errors.join('\n');
    expect(e).toContain(`Teach 1: the headline is ${STAGE_LIMITS.teachHeadline + 1} words; on stage it can be at most ${STAGE_LIMITS.teachHeadline}.`);
    expect(e).toContain(`Teach 2: point 1 is ${STAGE_LIMITS.teachPoint + 1} words`);
    expect(e).toContain('Hook: the question is');
    expect(e).toContain('Model: the note on line 2 is');
    expect(e).toContain('Wrap: the commitment prompt is');
    expect(e).toContain('Decision 1: the discussion prompt is');
    expect(e).toContain('Wrap: takeaway point 1 is');
    const m = clone();
    m.model.lines = m.model.lines.map((x) => ({ ...x, text: long(STAGE_LIMITS.modelLine) }));
    expect(checkLesson(m, CONTENT, 1).errors.join('\n')).toMatch(/Model: the example and its notes are \d+ words; on stage they can be at most 100\./);
  });

  it('checks the timing plan: every section, 22-25 minutes, core content in 22', () => {
    const l = clone();
    l.timing = l.timing.filter((t) => t.segment !== 'Model');
    expect(checkLesson(l, CONTENT, 1).errors.join('\n')).toContain('Timing plan: list Hook, Teach 1, Teach 2, Teach 3, Model, Decision 1, Decision 2, Decision 3, Decision 4, Wrap in that order');
    const c = clone();
    c.teach.forEach((t) => (t.core = true));
    c.model.core = true;
    expect(checkLesson(c, CONTENT, 1).errors.join('\n')).toContain('Timing plan: core content alone runs 25 minutes; mark slides optional until it fits 22.');
    const t = clone();
    t.timing = t.timing.map((x) => (x.segment === 'Wrap' ? { ...x, minutes: 8 } : x));
    const te = checkLesson(t, CONTENT, 1).errors.join('\n');
    expect(te).toContain('Timing plan: the lesson runs 30 minutes; it must run 22-25.');
    expect(te).toContain('The header says 25 minutes but the timing plan adds up to 30.');
  });

  it('checks the model and the practice card', () => {
    const l = clone();
    l.model.lines = l.model.lines.map((x) => ({ ...x, note: undefined }));
    l.practiceCard = { ...l.practiceCard, format: 'role-play', roles: l.practiceCard.roles.slice(0, 1) };
    const e = checkLesson(l, CONTENT, 1).errors.join('\n');
    expect(e).toContain('Model: add at least one note that points out what good looks like.');
    expect(e).toContain('Practice card: a role-play needs at least two roles.');
  });

  it('requires the choices in a decision to be about the same length', () => {
    for (const d of week1.decisions) {
      const n = d.choices.map((c) => c.text.trim().split(/\s+/).length);
      expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(MAX_CHOICE_SPREAD);
    }
    const l = clone();
    l.decisions[1].choices[2].text = 'Decline the call.';
    expect(errors(l)).toContain('Decision 2: the choices must be about the same length (at most 4 words apart); they run from 3 to 26 words');
  });

  it('warns when the strongest move is always the longest choice', () => {
    const l = clone();
    for (const d of l.decisions) strongestChoice(d).text += ' Then check in again.';
    expect(checkLesson(l, CONTENT, 1).warnings.join('\n')).toContain('the single longest choice in every decision');
  });
});
