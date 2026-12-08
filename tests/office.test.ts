import { describe, expect, it } from 'vitest';
import { CONTENT } from '../shared/generated/content.js';
import { iso, FLOOR } from '../src/office/iso.js';
import { CHAR_H, COWORKER_H, emblemFlag, propBox, FEET, FRAME_RATIO, SEATED_DROP, isLocationId, OFFICE_LAYOUT, PIN_R, PIN_Z, SLOT, zoneCenter, zonePoint, type LocationId } from '../src/office/layout.js';
import { destinationStatus, flagLines, nextWeek, statusLine, stepWeek, weekFlag } from '../src/office/model.js';
import { earnedEmblems } from '../src/office/Emblems.js';
import type { TeamProgressSummary } from '../shared/types.js';

const weeks = CONTENT.curriculum.weeks;
const progress = (completedWeeks: number[], unlockedWeeks: number[] = [], retakenWeeks: number[] = [], redoQuestions: Record<number, number> = {}): TeamProgressSummary => ({
  xp: 0, level: 1, levelFloor: 0, nextLevelAt: 100, stage: 1, stageName: 'New Hire', lessonsCompleted: completedWeeks.length,
  completedWeeks, outcomes: [], steps: 0, par: 0, rough: false, mess: 0, lessonsApproved: completedWeeks.length, awaitingApproval: [], unlockedWeeks, redoWeeks: Object.keys(redoQuestions).map(Number), redoQuestions, retakenWeeks, abilities: [], traits: {} as TeamProgressSummary['traits'],
});

describe('office layout', () => {
  it('places every curriculum location exactly once, on its own slot', () => {
    const locs = weeks.map((w) => w.location);
    expect(new Set(locs).size).toBe(8);
    for (const l of locs) expect(isLocationId(l)).toBe(true);
    const slots = Object.values(OFFICE_LAYOUT).map((z) => z.slot.join(','));
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).not.toContain('1,1'); // the centre stays an open hub
  });

  it('keeps everyone on the floor, with no hotspot marker over a head or torso', () => {
    const people: { who: string; at: [number, number]; h: number; seated: boolean }[] = [];
    for (const [id, z] of Object.entries(OFFICE_LAYOUT) as [LocationId, (typeof OFFICE_LAYOUT)[LocationId]][]) {
      people.push({ who: `team@${id}`, at: zonePoint(id, z.stand), h: CHAR_H, seated: !!z.pose?.seated });
      if (z.coworkerStand) people.push({ who: `${z.coworker}@${id}`, at: zonePoint(id, z.coworkerStand), h: COWORKER_H, seated: !!z.coworkerPose?.seated });
    }
    const pins = (Object.keys(OFFICE_LAYOUT) as LocationId[]).map((id) => {
      const [x, y] = zoneCenter(id);
      return { id, p: iso(x, y, PIN_Z) };
    });
    for (const person of people) {
      const [x, y] = person.at;
      expect(x > 0 && x < FLOOR && y > 0 && y < FLOOR, person.who).toBe(true);
      const feet = iso(x, y);
      // A seated head is lower by SEATED_DROP of the frame.
      const top = feet.y - person.h * FEET + (person.seated ? person.h * SEATED_DROP : 0);
      const box = { left: feet.x - (person.h * FRAME_RATIO) / 2 + 12, right: feet.x + (person.h * FRAME_RATIO) / 2 - 12, top, bottom: feet.y - person.h * FEET * 0.4 };
      // A marker from a zone nearer the viewer may float in front of someone's legs; never their head or torso.
      for (const pin of pins) {
        const overlaps = pin.p.x + PIN_R > box.left && pin.p.x - PIN_R < box.right && pin.p.y + PIN_R > box.top && pin.p.y - PIN_R < box.bottom;
        expect(overlaps, `${person.who} overlaps the week marker for ${pin.id}`).toBe(false);
      }
    }
  });

  it('stands each ability pennant inside its zone, clear of every week marker and of everyone who can be there at the same time (criterion 9)', () => {
    const ids = Object.keys(OFFICE_LAYOUT) as LocationId[];
    const hit = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const id of ids) {
      const [ex, ey] = OFFICE_LAYOUT[id].emblem;
      expect(ex > 0.2 && ex < SLOT - 0.2 && ey > 0.2 && ey < SLOT - 0.2, `${id} pennant inside its zone`).toBe(true);
      const flag = emblemFlag(id);
      for (const other of ids) {
        const [cx, cy] = zoneCenter(other);
        const pin = iso(cx, cy, PIN_Z);
        expect(hit(flag, { left: pin.x - PIN_R, right: pin.x + PIN_R, top: pin.y - PIN_R, bottom: pin.y + PIN_R }), `${id} pennant vs the ${other} marker`).toBe(false);
        if (other !== id) expect(hit(flag, emblemFlag(other)), `${id} pennant vs the ${other} pennant`).toBe(false);
      }
      for (const [zid, z] of Object.entries(OFFICE_LAYOUT) as [LocationId, (typeof OFFICE_LAYOUT)[LocationId]][]) {
        // The team stands at its next destination, whose ability is not earned yet, so never beside that zone's own pennant.
        const people = [...(zid === id ? [] : [[`team@${zid}`, z.stand, CHAR_H] as const]), ...(z.coworkerStand ? [[`${z.coworker}@${zid}`, z.coworkerStand, COWORKER_H] as const] : [])];
        for (const [who, at, h] of people) {
          const feet = iso(...zonePoint(zid, at));
          const half = (h * FRAME_RATIO) / 2 - 12;
          const body = { left: feet.x - half, right: feet.x + half, top: feet.y - h * FEET, bottom: feet.y - h * FEET * 0.4 };
          expect(hit(flag, body), `${id} pennant covers ${who}`).toBe(false);
        }
      }
    }
  });

  it('sets each ability prop on a surface inside its zone, clear of the week markers, the pennants and everyone who can be there (criterion 9)', () => {
    const ids = Object.keys(OFFICE_LAYOUT) as LocationId[];
    const hit = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const id of ids) {
      const [px, py, pz] = OFFICE_LAYOUT[id].prop;
      expect(px > 0.2 && px < SLOT - 0.2 && py > 0.2 && py < SLOT - 0.2 && pz >= 0 && pz <= 2.3, `${id} prop inside its zone`).toBe(true);
      const box = propBox(id);
      for (const other of ids) {
        const [cx, cy] = zoneCenter(other);
        const pin = iso(cx, cy, PIN_Z);
        expect(hit(box, { left: pin.x - PIN_R, right: pin.x + PIN_R, top: pin.y - PIN_R, bottom: pin.y + PIN_R }), `${id} prop vs the ${other} marker`).toBe(false);
        expect(hit(box, emblemFlag(other)), `${id} prop vs the ${other} pennant`).toBe(false);
        if (other !== id) expect(hit(box, propBox(other)), `${id} prop vs the ${other} prop`).toBe(false);
      }
      for (const [zid, z] of Object.entries(OFFICE_LAYOUT) as [LocationId, (typeof OFFICE_LAYOUT)[LocationId]][]) {
        const people = [...(zid === id ? [] : [[`team@${zid}`, z.stand, CHAR_H] as const]), ...(z.coworkerStand ? [[`${z.coworker}@${zid}`, z.coworkerStand, COWORKER_H] as const] : [])];
        for (const [who, at, h] of people) {
          const feet = iso(...zonePoint(zid, at));
          const half = (h * FRAME_RATIO) / 2 - 12;
          const body = { left: feet.x - half, right: feet.x + half, top: feet.y - h * FEET, bottom: feet.y };
          expect(hit(box, body), `${id} prop hidden by ${who}`).toBe(false);
        }
      }
    }
  });

  it('shows an emblem only for abilities the team has earned', () => {
    expect(earnedEmblems(weeks, undefined)).toEqual([]);
    expect(earnedEmblems(weeks, []).length).toBe(0);
    expect(earnedEmblems(weeks, ['Connector', 'Timekeeper']).map((w) => w.week)).toEqual([1, 2]);
    expect(earnedEmblems(weeks, weeks.map((w) => w.ability)).length).toBe(8);
  });

  it('keeps hotspots within their zone', () => {
    for (const id of Object.keys(OFFICE_LAYOUT) as LocationId[]) {
      const [x, y] = zoneCenter(id);
      const [i, j] = OFFICE_LAYOUT[id].slot;
      expect(x).toBe(i * SLOT + SLOT / 2);
      expect(y).toBe(j * SLOT + SLOT / 2);
    }
  });
});

describe('destination status', () => {
  it('marks completed weeks and finds the next one', () => {
    expect(nextWeek(weeks, progress([]))).toBe(1);
    expect(nextWeek(weeks, progress([1, 2]))).toBe(3);
    expect(nextWeek(weeks, progress([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(destinationStatus(weeks[0], weeks, progress([1]))).toBe('completed');
  });

  it('shows unpublished weeks as coming soon, and keeps published ones in order unless opened early', () => {
    const soon = weeks.map((w) => (w.week === 5 ? { ...w, status: 'coming_soon' as const } : w));
    expect(destinationStatus(soon[4], soon, progress([]))).toBe('soon');
    const published = weeks.map((w) => (w.week <= 3 ? { ...w, status: 'published' as const } : w));
    expect(destinationStatus(published[0], published, progress([]))).toBe('next');
    expect(destinationStatus(published[1], published, progress([]))).toBe('locked');
    expect(destinationStatus(published[1], published, progress([], [2]))).toBe('open');
    expect(destinationStatus(published[1], published, progress([1]))).toBe('next');
    // A week set aside to be retaken is up next again, and never locks the weeks after it.
    expect(destinationStatus(published[0], published, progress([2], [], [1]))).toBe('next');
    expect(destinationStatus(published[2], published, progress([2], [], [1]))).toBe('open');
    // Week 2 done early: week 3 still waits for week 1.
    expect(destinationStatus(published[2], published, progress([2]))).toBe('locked');
    expect(destinationStatus(published[0], published, progress([2]))).toBe('next');
  });

  it('flags answers to give again and lessons to retake, in the index, on the marker and on the team card', () => {
    const all = weeks.map((w) => ({ ...w, status: 'published' as const }));
    const p = progress([1, 2], [], [3], { 2: 1 });
    expect(weekFlag(1, p)).toBeNull();
    expect(weekFlag(2, p)).toEqual({ kind: 'redo', count: 1 });
    expect(weekFlag(3, p)).toEqual({ kind: 'retake' });
    expect(statusLine(destinationStatus(all[1], all, p), weekFlag(2, p))).toBe('Completed · 1 to answer again');
    expect(statusLine(destinationStatus(all[2], all, p), weekFlag(3, p))).toBe('Retake · up next');
    expect(statusLine(destinationStatus(all[3], all, p), weekFlag(4, p))).toBe('Open'); // later weeks never held back
    expect(flagLines(p)).toEqual(['Week 2: 1 answer to redo', 'Week 3: set to retake']);
    expect(flagLines(progress([1], [], [], { 1: 2 }))).toEqual(['Week 1: 2 answers to redo']);
    expect(flagLines(progress([1]))).toEqual([]);
  });

  it('steps through the eight weeks with wrap-around', () => {
    expect(stepWeek(null, 1)).toBe(1);
    expect(stepWeek(null, -1)).toBe(8);
    expect(stepWeek(8, 1)).toBe(1);
    expect(stepWeek(1, -1)).toBe(8);
    expect(stepWeek(3, 1)).toBe(4);
  });
});
