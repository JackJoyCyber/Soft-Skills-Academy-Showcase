// Stage 0.5, visible growth: each completed lesson adds its pin (and objects), each level a touch on the
// character and an upgrade in the office. Items follow the current record; the behind look never removes them.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SoftCharacter } from '../src/components/SoftCharacter';
import { deskUpgrades, OfficeScene } from '../src/office/OfficeScene';
import { itemsPhrase, LESSON_ITEMS, LEVEL_POLISH, newPins, pinWeeks, upgradesBetween } from '../shared/growth';
import { CONTENT } from '../shared/generated/content';
import { iso } from '../src/office/iso';
import { emblemFlag, OFFICE_LAYOUT, PIN_R, PIN_Z, propBox, zoneCenter, type LocationId } from '../src/office/layout';

const draw = (props: Partial<Parameters<typeof SoftCharacter>[0]>) =>
  renderToStaticMarkup(<SoftCharacter characterId="avery" accent="#2bb3a8" still {...props} />);
const has = (svg: string, part: string) => svg.includes(`data-part="${part}"`);
const pinCount = (svg: string) => Number(svg.match(/data-part="pins" data-count="(\d+)"/)?.[1] ?? 0);
const ALL = [1, 2, 3, 4, 5, 6, 7, 8];

describe('growth data', () => {
  it('lists the items of every week and the polish of levels 2 to 7', () => {
    for (const w of CONTENT.curriculum.weeks) expect(LESSON_ITEMS[w.week], `week ${w.week}`).toBeDefined();
    expect(Object.keys(LEVEL_POLISH).map(Number)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(itemsPhrase(1)).toBe('Hourglass pin and a wristwatch');
    expect(itemsPhrase(2)).toBe('Linked hands pin');
    expect(itemsPhrase(8)).toBe('Rosette pin and a gold team badge');
  });

  it('takes pins from the abilities in the record, in week order', () => {
    const weeks = CONTENT.curriculum.weeks;
    const ability = (n: number) => weeks.find((w) => w.week === n)!.ability;
    expect(pinWeeks(weeks, [ability(3), ability(1)])).toEqual([1, 3]);
    expect(pinWeeks(weeks, [])).toEqual([]);
    expect(pinWeeks(weeks, undefined)).toEqual([]);
    expect(newPins([1], [1, 3])).toEqual([3]);
    expect(newPins([1, 3], [1])).toEqual([]);
  });

  it('lists the upgrades a level-up adds, never past Level 7', () => {
    expect(upgradesBetween(1, 2).map((u) => u.level)).toEqual([2]);
    expect(upgradesBetween(2, 4).map((u) => u.level)).toEqual([3, 4]);
    expect(upgradesBetween(3, 3)).toEqual([]);
    expect(upgradesBetween(6, 9).map((u) => u.level)).toEqual([7]);
  });
});

describe('the character wears what the record holds', () => {
  it('adds one pin per lesson, with its objects', () => {
    expect(pinCount(draw({ stage: 2, pins: [1, 2, 3] }))).toBe(3);
    expect(has(draw({ pins: [] }), 'pins')).toBe(false);
    const only = (week: number, stage = 3) => draw({ stage, pins: [week] });
    expect(has(only(1), 'watch')).toBe(true);
    expect(has(only(2), 'watch')).toBe(false);
    expect(has(only(3), 'pen')).toBe(true);
    expect(has(only(4), 'headset')).toBe(true);
    expect(has(only(3), 'headset')).toBe(false);
    expect(has(only(7), 'pocket-square')).toBe(true);
    expect(only(8, 4)).toContain('data-part="gold-badge"');
    expect(only(7, 4)).not.toContain('data-part="gold-badge"');
  });

  it('keeps every pin and object at every stage and in every office pose', () => {
    for (const stage of [1, 2, 3, 4]) {
      const svg = draw({ stage, pins: ALL });
      expect(pinCount(svg), `stage ${stage}`).toBe(8);
      expect(has(svg, 'watch'), `stage ${stage}`).toBe(true);
      expect(has(svg, 'headset'), `stage ${stage}`).toBe(true);
    }
    for (const action of ['typing', 'tablet', 'phone', 'point'] as const) {
      const svg = draw({ stage: 2, pins: ALL, action, seated: action === 'typing' });
      expect(pinCount(svg), action).toBe(8);
      expect(has(svg, 'watch'), action).toBe(true);
    }
  });

  it('keeps pins and objects when behind; the behind look covers the polish', () => {
    for (const mess of [1, 2, 3]) {
      const svg = draw({ stage: 3, pins: ALL, level: 7, mess });
      expect(pinCount(svg), `mess ${mess}`).toBe(8);
      for (const part of ['watch', 'headset', 'pen']) expect(has(svg, part), `${part} at mess ${mess}`).toBe(true);
      expect(has(svg, 'level-glow')).toBe(false);
    }
    expect(has(draw({ stage: 3, level: 5, mess: 2 }), 'polished-shoes')).toBe(false);
  });

  it('adds a touch of polish per level', () => {
    const at = (level: number) => draw({ stage: 3, level });
    expect(has(at(1), 'neat-hair')).toBe(false);
    expect(has(at(2), 'neat-hair')).toBe(true);
    expect(at(3)).toContain('data-polish="3"');
    expect(at(3)).toContain('translate(0 -2.5)'); // straighter posture
    expect(at(2)).not.toContain('translate(0 -2.5)');
    expect(at(3)).not.toContain('data-bright');
    expect(at(4)).toContain('data-bright="true"');
    expect(has(at(4), 'polished-shoes')).toBe(false);
    expect(has(at(5), 'polished-shoes')).toBe(true);
    expect(at(5)).not.toContain('scale(1.035 1)');
    expect(at(6)).toContain('scale(1.035 1)'); // confident stance
    expect(has(at(6), 'level-glow')).toBe(false);
    expect(has(at(7), 'level-glow')).toBe(true);
  });

  it('never dresses a coworker or a silhouette in team items', () => {
    const cw = draw({ characterId: 'priya', pins: ALL, level: 7 });
    expect(has(cw, 'pins')).toBe(false);
    expect(has(cw, 'level-glow')).toBe(false);
    const sil = draw({ pins: ALL, silhouette: '#222' });
    expect(has(sil, 'pins')).toBe(false);
  });
});

describe('the office grows with the level', () => {
  const office = (level: number) => renderToStaticMarkup(<OfficeScene highlight={null} accent="#2bb3a8" level={level} />) + renderToStaticMarkup(<svg>{deskUpgrades(level)}</svg>);
  const upgrades = (level: number) => [...office(level).matchAll(/data-upgrade="([a-z-]+)"/g)].map((m) => m[1]).sort();

  it('adds one upgrade per level and keeps the earlier ones', () => {
    expect(upgrades(1)).toEqual([]);
    expect(upgrades(2)).toEqual(['plant']);
    expect(upgrades(3)).toEqual(['monitor', 'plant']);
    expect(upgrades(4)).toEqual(['certificate', 'monitor', 'plant']);
    expect(upgrades(5)).toEqual(['certificate', 'chair', 'monitor', 'plant']);
    expect(upgrades(6)).toEqual(['certificate', 'chair', 'monitor', 'plant', 'wins-board']);
    expect(upgrades(7)).toEqual(['certificate', 'chair', 'monitor', 'plant', 'trophy-shelf', 'wins-board']);
  });

  it('puts each upgrade clear of the week markers, the pennants and the ability props', () => {
    type Box = { left: number; right: number; top: number; bottom: number };
    const around = (pts: [number, number, number][]): Box => {
      const ps = pts.map((p) => iso(...p));
      return { left: Math.min(...ps.map((p) => p.x)), right: Math.max(...ps.map((p) => p.x)), top: Math.min(...ps.map((p) => p.y)), bottom: Math.max(...ps.map((p) => p.y)) };
    };
    const plant = iso(9.55, 10.05, 0.76);
    const boxes: Record<string, Box> = {
      plant: { left: plant.x - 14, right: plant.x + 14, top: plant.y - 36, bottom: plant.y + 4 },
      monitor: around([[8.98, 9.97, 0.76], [9.05, 10.59, 0.76], [8.98, 9.97, 1.44], [9.05, 10.59, 1.44]]),
      certificate: around([[0, 2.85, 1.85], [0, 3.7, 2.65]]),
      'wins-board': around([[7.7, 0, 1.05], [8.46, 0, 2.6]]),
      'trophy-shelf': around([[0.1, 2.7, 0.99], [0.3, 3.7, 1.6]]),
    };
    const hit = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const ids = Object.keys(OFFICE_LAYOUT) as LocationId[];
    for (const [name, box] of Object.entries(boxes))
      for (const id of ids) {
        const [cx, cy] = zoneCenter(id);
        const pin = iso(cx, cy, PIN_Z);
        expect(hit(box, { left: pin.x - PIN_R, right: pin.x + PIN_R, top: pin.y - PIN_R, bottom: pin.y + PIN_R }), `${name} vs the ${id} marker`).toBe(false);
        expect(hit(box, emblemFlag(id)), `${name} vs the ${id} pennant`).toBe(false);
        expect(hit(box, propBox(id)), `${name} vs the ${id} prop`).toBe(false);
      }
  });
});
