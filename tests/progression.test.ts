import { describe, expect, it } from 'vitest';
import { CONTENT } from '../shared/generated/content.js';
import { approvalEntries, checkAward, developmentFrom, levelForXp, lookFor, recoveredBy, stageForCompleted, sumEntries, totalsFromLedger, traitPointsFor, type LedgerEvent, type Outcome } from '../shared/progression.js';

const p = CONTENT.progression;

describe('progression rules', () => {
  it('awards XP and trait points for the strongest move only; any other move earns nothing (never negative)', () => {
    expect(traitPointsFor(p, 'strongest', ['prioritization', 'composure', 'communication'])).toEqual({ prioritization: 3, composure: 1, communication: 1 });
    expect(traitPointsFor(p, 'almost', ['prioritization', 'initiative'])).toEqual({});
    expect(traitPointsFor(p, 'partly', ['initiative'])).toEqual({});
    expect(traitPointsFor(p, 'backfires', ['initiative'])).toEqual({});
    expect([p.ratings.strongest.xp, p.ratings.almost.xp, p.ratings.partly.xp, p.ratings.backfires.xp]).toEqual([30, 0, 0, 0]);
    expect(() => traitPointsFor(p, 'backfires', ['initiative', 'empathy'])).toThrow();
  });

  it('reproduces the Week 1 worked example (B, A, C: strongest, almost, strongest)', () => {
    const ev = (id: string, kind: LedgerEvent['kind'], xp: number, traits: LedgerEvent['traits']): LedgerEvent => ({ id, kind, xp, traits, ability: null, refEventId: null });
    const events = [
      ev('d1', 'decision', 30, traitPointsFor(p, 'strongest', ['prioritization', 'composure', 'communication'])),
      ev('d2', 'decision', 0, traitPointsFor(p, 'almost', ['prioritization', 'communication'])),
      ev('d3', 'decision', 30, traitPointsFor(p, 'strongest', ['communication', 'prioritization', 'judgment'])),
      ev('c', 'completion', 20, {}),
      ev('f', 'focus', 0, { prioritization: 1, composure: 1, communication: 1 }),
    ];
    const t = totalsFromLedger(p, events);
    expect(t.xp).toBe(80);
    expect(t.traits.prioritization).toBe(15);
    expect(t.traits.communication).toBe(15);
    expect(t.traits.composure).toBe(12);
    expect(t.traits.judgment).toBe(11);
  });

  it('excludes voided events and caps traits at 0..50', () => {
    const events: LedgerEvent[] = [
      { id: 'a', kind: 'bonus', xp: 15, traits: { empathy: 60 }, ability: null, refEventId: null },
      { id: 'b', kind: 'adjustment', xp: 10, traits: { judgment: -40 }, ability: null, refEventId: null },
      { id: 'v', kind: 'void', xp: 0, traits: {}, ability: null, refEventId: 'b' },
    ];
    const t = totalsFromLedger(p, events);
    expect(t.xp).toBe(15);
    expect(t.traits.empathy).toBe(50);
    expect(t.traits.judgment).toBe(10);
  });

  it('computes levels and stages', () => {
    expect(levelForXp(p, 0).level).toBe(1);
    expect(levelForXp(p, 129).level).toBe(1);
    expect(levelForXp(p, 130).level).toBe(2);
    expect(levelForXp(p, 1099)).toMatchObject({ level: 6, nextAt: 1100 });
    expect(levelForXp(p, 1100)).toMatchObject({ level: 7, nextAt: null });
    expect(stageForCompleted(p, 1).stage).toBe(1);
    expect(stageForCompleted(p, 2).name).toBe('Developing');
    expect(stageForCompleted(p, 5).name).toBe('Capable');
    expect(stageForCompleted(p, 8).name).toBe('Leader');
  });
});

describe('growth and setbacks', () => {
  const seq = (s: string): Outcome[] => [...s].map((c) => (c === 'x' ? 'miss' : 'hit'));
  const dev = (s: string) => developmentFrom(p, seq(s));

  it('a miss earns nothing and makes the character rough until the next strongest move', () => {
    expect(dev('ooo')).toMatchObject({ par: 3, steps: 3, behind: 0, rough: false, setback: false });
    expect(dev('oox')).toMatchObject({ par: 3, steps: 2, behind: 1, rough: true, setback: true, last: 'miss' });
    expect(dev('ooxo')).toMatchObject({ steps: 3, behind: 1, rough: false, setback: true, last: 'hit' });
  });

  it('two in a row after a miss win back the stage and one step; four in a row win back the rest', () => {
    // one miss: the first bump already puts the team back on par, so four in a row add nothing more
    expect(dev('xoo')).toMatchObject({ steps: 3, behind: 0, setback: false, last: 'tier-back', recovered: 1 });
    expect(dev('xoooo')).toMatchObject({ steps: 5, behind: 0, recovered: 1, last: 'hit' });
    // two misses: two in a row win one back, four in a row the other
    expect(dev('xxoo')).toMatchObject({ steps: 3, behind: 1, setback: true, recovered: 1 });
    expect(dev('xxoooo')).toMatchObject({ steps: 6, behind: 0, recovered: 2, last: 'on-pace' });
    // three misses: back on pace at four in a row as well
    expect(dev('xxxoooo')).toMatchObject({ steps: 7, behind: 0, recovered: 3 });
    // a miss in the middle of a streak starts it again
    expect(dev('xoxoo')).toMatchObject({ steps: 4, behind: 1, recovered: 1 });
    // never past par
    for (const s of ['xoooooooo', 'xxoooooo', 'oxoxoxoooo']) expect(dev(s).steps).toBeLessThanOrEqual(s.length);
  });

  it('looks clearly behind (one stage lower, messy) until the team is back on pace', () => {
    const six = 'oooooo';
    expect(lookFor(p, seq(six), 2)).toMatchObject({ stage: 2, stageName: 'Developing', rough: false, mess: 0 });
    expect(lookFor(p, seq(six + 'x'), 2)).toMatchObject({ stage: 1, earnedStage: 2, rough: true, mess: 3 });
    expect(lookFor(p, seq(six + 'xo'), 2)).toMatchObject({ stage: 1, mess: 1 }); // forward, still a step behind
    expect(lookFor(p, seq(six + 'xoo'), 2)).toMatchObject({ stage: 2, rough: false, mess: 0 }); // back on pace
    // two misses: messier, and two in a row only win one step back
    expect(lookFor(p, seq(six + 'xx'), 2)).toMatchObject({ stage: 1, mess: 3 });
    expect(lookFor(p, seq(six + 'xxo'), 2)).toMatchObject({ stage: 1, mess: 2 });
    expect(lookFor(p, seq(six + 'xxoo'), 2)).toMatchObject({ stage: 1, mess: 1 });
    expect(lookFor(p, seq(six + 'xxooo'), 2)).toMatchObject({ stage: 1, mess: 1 });
    expect(lookFor(p, seq(six + 'xxoooo'), 2)).toMatchObject({ stage: 2, mess: 0 });
    expect(lookFor(p, seq('x'), 0)).toMatchObject({ stage: 1, rough: true }); // never below the first stage
  });

  it('counts the steps an approval wins back', () => {
    expect(recoveredBy(p, seq('ox'), seq('ooo'))).toBe(1);
    expect(recoveredBy(p, seq('xx'), seq('oooo'))).toBe(2);
    expect(recoveredBy(p, seq('xxoo'), seq('oo'))).toBe(1);
    expect(recoveredBy(p, seq('ooo'), seq('ooo'))).toBe(0);
  });

  it('the fully developed character needs the team on pace: every missed step won back', () => {
    expect(lookFor(p, seq('o'.repeat(24)), 8).stageName).toBe('Leader');
    expect(lookFor(p, seq('ooxooooooooooooooooooooo'), 8).stageName).toBe('Leader'); // one miss, won back
    expect(lookFor(p, seq('xxxooooooooooooooooooooo'), 8).stageName).toBe('Leader'); // three misses, won back at four in a row
    expect(lookFor(p, seq('oooooooooooooooooooooxoo'), 8)).toMatchObject({ stageName: 'Leader' }); // the bump at two in a row is enough
    expect(lookFor(p, seq('ooooooooooooooooxxoxoxoo'), 8)).toMatchObject({ earnedStage: 4, stageName: 'Capable', mess: 2 }); // still three steps behind at the end
    expect(lookFor(p, seq('o'.repeat(23) + 'x'), 8)).toMatchObject({ earnedStage: 4, stageName: 'Capable', mess: 3 }); // a miss at the very end
    // a decision voided after approval leaves the pace intact
    expect(lookFor(p, seq('o'.repeat(23)), 8).stageName).toBe('Leader');
  });

  it('with four decisions per lesson the streaks still behave: lesson by lesson (32 decisions over eight weeks)', () => {
    // a perfect lesson is four in a row: it wins back every step missed before it
    expect(dev('xxxx' + 'oooo')).toMatchObject({ steps: 8, behind: 0, recovered: 4 });
    // a miss on Decision 4 is won back by the next lesson's first two strongest moves
    expect(dev('ooox' + 'oo')).toMatchObject({ steps: 6, behind: 0, recovered: 1 });
    // a lesson with two misses split up ("xoxo") wins nothing back: the streak never reaches two
    expect(dev('oooo' + 'xoxo')).toMatchObject({ steps: 6, behind: 2, recovered: 0 });
    // a miss in each lesson, always on Decision 1: the three after it win it back every time, never past par
    const missFirst = 'xooo'.repeat(8);
    expect(dev(missFirst)).toMatchObject({ steps: 32, behind: 0, recovered: 8 });
    expect(lookFor(p, seq(missFirst), 8).stageName).toBe('Leader');
    // a miss on the last decision of the course is still behind at the end
    expect(lookFor(p, seq('o'.repeat(31) + 'x'), 8)).toMatchObject({ earnedStage: 4, stageName: 'Capable', mess: 3 });
    expect(lookFor(p, seq('o'.repeat(32)), 8).stageName).toBe('Leader');
  });
});

describe('facilitator approval rules', () => {
  const p = CONTENT.progression;
  const award = (xp: number, traits: Record<string, number> = {}, reason = 'Good discussion') => ({ xp, traits, reason });

  it('limits a bonus to 0–15 XP and 2 trait points in total, with a reason', () => {
    expect(checkAward(p, 'bonus', award(15, { empathy: 1, judgment: 1 }))).toBeNull();
    expect(checkAward(p, 'bonus', award(16))).toMatch(/0 to 15 XP/);
    expect(checkAward(p, 'bonus', award(5, { empathy: 3 }))).toMatch(/at most 2 trait points/);
    expect(checkAward(p, 'bonus', award(5, { empathy: -1 }))).toMatch(/only adds/);
    expect(checkAward(p, 'bonus', award(5, {}, ' '))).toMatch(/needs a reason/);
    expect(checkAward(p, 'bonus', award(0))).toMatch(/changes nothing/);
  });

  it('limits an adjustment to ±30 XP and ±3 per trait, with a reason', () => {
    expect(checkAward(p, 'adjustment', award(-30, { judgment: 3, composure: -3 }, 'Correction'))).toBeNull();
    expect(checkAward(p, 'adjustment', award(31))).toMatch(/±30 XP/);
    expect(checkAward(p, 'adjustment', award(0, { judgment: -4 }))).toMatch(/±3/);
    expect(checkAward(p, 'adjustment', award(1.5))).toMatch(/whole number/);
    expect(checkAward(p, 'adjustment', award(0, { charisma: 1 }))).toMatch(/Unknown trait/);
  });

  it('writes decisions, completion, focus and ability for an original lesson, and only a bonus for a replay', () => {
    const lesson = { focusTraits: ['empathy', 'communication'], ability: 'Connector' };
    const decisions = [{ id: 'd1', xp: 30, traits: { empathy: 3 } }];
    const original = approvalEntries(p, lesson, 'original', decisions, award(5), award(-2, {}, 'Fix'), 1);
    expect(original.map((e) => e.kind)).toEqual(['decision', 'completion', 'focus', 'ability', 'recovery', 'bonus', 'adjustment']);
    expect(sumEntries(original)).toEqual({ xp: 30 + 20 + 30 + 5 - 2, traits: { empathy: 4, communication: 1 } });
    const replay = approvalEntries(p, lesson, 'replay', decisions, award(5), null, 2);
    expect(replay).toEqual([{ kind: 'bonus', xp: 5, traits: {}, ability: null, reason: 'Good discussion', decisionId: null }]);
    expect(approvalEntries(p, lesson, 'replay', decisions, null, null)).toEqual([]);
  });

  it('pays nothing for a choice that does not earn, even if its snapshot carries older points', () => {
    const lesson = { focusTraits: ['empathy'], ability: 'Connector' };
    const decisions = [
      { id: 'd1', xp: 30, traits: { empathy: 3 }, rating: 'strongest' },
      { id: 'd2', xp: 20, traits: { empathy: 2, composure: 2 }, rating: 'almost' },
      { id: 'd3', xp: 10, traits: { empathy: 1 }, rating: 'partly' },
    ];
    const entries = approvalEntries(p, lesson, 'original', decisions, null, null).filter((e) => e.kind === 'decision');
    expect(entries.map((e) => [e.decisionId, e.xp, e.traits])).toEqual([
      ['d1', 30, { empathy: 3 }],
      ['d2', 0, {}],
      ['d3', 0, {}],
    ]);
  });

  it('cancels a voided entry and keeps traits within 0–50', () => {
    const events = [
      { id: 'a', kind: 'decision' as const, xp: 30, traits: { empathy: 45 }, ability: null, refEventId: null },
      { id: 'b', kind: 'void' as const, xp: 0, traits: {}, ability: null, refEventId: 'a' },
      { id: 'c', kind: 'adjustment' as const, xp: -5, traits: { judgment: -20 }, ability: null, refEventId: null },
    ];
    expect(totalsFromLedger(p, events)).toMatchObject({ xp: 0, traits: { empathy: 10, judgment: 0 } });
    expect(totalsFromLedger(p, events.slice(0, 1)).traits.empathy).toBe(50);
  });
});

describe('the whole eight-week programme (acceptance 47)', () => {
  // Every lesson is simulated with its curriculum ability and four strongest moves (since 2026-12-09;
  // scripts/simulate.ts prints the same run week by week, before and after).
  const lessonFor = (week: number) => ({ focusTraits: ['judgment', 'communication'] as const, ability: CONTENT.curriculum.weeks[week - 1].ability });
  const strongest = (i: number) => ({ id: `w-d${i}`, xp: 30, traits: traitPointsFor(p, 'strongest', ['judgment', 'communication', 'composure']) });

  it('reaches every ability, the top level in week 8 and the Leader stage, with traits capped at 50', () => {
    const events: LedgerEvent[] = [];
    const stages: string[] = [];
    const levels: number[] = [];
    const plain: number[] = []; // the same run without the discussion bonus
    for (let week = 1; week <= 8; week++) {
      const entries = approvalEntries(p, lessonFor(week), 'original', [1, 2, 3, 4].map((i) => ({ ...strongest(i), id: `w${week}-d${i}` })), { xp: 15, traits: { judgment: 2 }, reason: 'Strong discussion' }, null);
      entries.forEach((e, i) => events.push({ id: `w${week}-${i}`, kind: e.kind, xp: e.xp, traits: e.traits, ability: e.ability, refEventId: null }));
      stages.push(lookFor(p, Array.from({ length: week * 4 }, (): Outcome => 'hit'), week).stageName);
      levels.push(levelForXp(p, totalsFromLedger(p, events).xp).level);
      plain.push(levelForXp(p, week * 140).level);
    }
    const totals = totalsFromLedger(p, events);
    expect(totals.abilities).toEqual(CONTENT.curriculum.weeks.map((w) => w.ability));
    expect(totals.abilities).toHaveLength(8);
    expect(totals.xp).toBe(8 * (120 + 20 + 15)); // 1240
    expect(levelForXp(p, totals.xp)).toMatchObject({ level: 7, nextAt: null });
    // Levels come in the same weeks as with three decisions (100/220/360/520/700/900 then): the top level in week 8.
    expect(levels).toEqual([2, 3, 4, 4, 5, 6, 6, 7]);
    expect(plain).toEqual([2, 3, 3, 4, 5, 5, 6, 7]);
    expect(stages).toEqual(['New Hire', 'Developing', 'Developing', 'Developing', 'Capable', 'Capable', 'Capable', 'Leader']);
    expect(totals.traits.judgment).toBe(50); // 10 + 8 × (12 + 1 + 2) = 130, capped
    expect(totals.traits.communication).toBe(50); // 10 + 8 × (4 + 1) = 50
    expect(totals.traits.empathy).toBe(10);
  });

  it('a replay of every week adds nothing but its optional bonus', () => {
    const replay = approvalEntries(p, lessonFor(1), 'replay', [strongest(1)], { xp: 5, traits: {}, reason: 'Good practice' }, null);
    expect(replay.map((e) => [e.kind, e.xp])).toEqual([['bonus', 5]]);
  });
});
