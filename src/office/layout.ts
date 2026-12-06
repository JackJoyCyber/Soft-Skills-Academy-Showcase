// Where each weekly destination sits in the isometric office. The week -> location mapping lives in
// content/curriculum.json; this file only places each location id on the floor. The floor is a
// 3 x 3 grid of 4 x 4 slots: Week 1 at the front, Week 8 at the back, an open hub in the middle.
import { iso } from './iso';

export type LocationId = 'desk' | 'collab' | 'board' | 'comms' | 'lounge' | 'meeting' | 'lab' | 'stage';

export interface ZoneLayout {
  /** Slot on the 3 x 3 grid: i along x (down-right), j along y (down-left). */
  slot: [number, number];
  /** Rug colour for the zone. */
  rug: string;
  /** Where a character stands, relative to the slot's back corner (world units). Kept clear of the
   *  hotspot, which floats above the zone centre (tests/office.test.ts checks the spacing). */
  stand: [number, number];
  /** Coworker who usually works here (office pose). */
  coworker?: 'priya' | 'marcus' | 'dana';
  coworkerStand?: [number, number];
  /** Where the earned-ability pennant stands, relative to the slot's back corner: a clear spot
   *  away from the furniture (tests/office.test.ts checks it against markers and people). */
  emblem: [number, number];
  /** Height of the surface the pennant stands on (the stage platform), world units. */
  emblemBase?: number;
  /** Where the earned ability's prop sits: on a surface in the zone (x, y relative to the slot's back
   *  corner, z the surface height). Checked in tests/office.test.ts like the pennant. */
  prop: [number, number, number];
}

export const SLOT = 4;
/** Figure heights on the office floor (px at stage scale) and the shared 300 x 560 art frame. */
export const CHAR_H = 230;
export const COWORKER_H = 220;
export const FRAME_RATIO = 300 / 560;
export const FEET = 540 / 560;
/** Hotspot marker: height above the zone centre (world units) and radius (px). */
export const PIN_Z = 2.5;
export const PIN_R = 31;

export const OFFICE_LAYOUT: Record<LocationId, ZoneLayout> = {
  desk: { slot: [2, 2], rug: '#2d6f73', stand: [3.6, 1.4], emblem: [3.5, 0.7], prop: [2.6, 2.15, 0.76] },
  collab: { slot: [1, 2], rug: '#6b4d8a', stand: [3.6, 1.2], coworker: 'priya', coworkerStand: [1.0, 3.3], emblem: [3.5, 1.4], prop: [2.65, 1.95, 0.76] },
  board: { slot: [2, 1], rug: '#7a5a2a', stand: [3.6, 1.4], emblem: [3.5, 2.6], prop: [2.4, 2.6, 1.05] },
  comms: { slot: [0, 2], rug: '#2c5a8f', stand: [3.6, 1.4], coworker: 'dana', coworkerStand: [1.2, 3.6], emblem: [2.6, 2.9], prop: [1.4, 2.2, 0.75] },
  lounge: { slot: [2, 0], rug: '#3f6b4c', stand: [1.2, 3.6], emblem: [2.6, 3.2], prop: [3.4, 1.9, 0.6] },
  meeting: { slot: [0, 1], rug: '#7d3f4f', stand: [1.0, 3.7], emblem: [3.2, 3.5], prop: [2.5, 1.2, 0.74] },
  lab: { slot: [1, 0], rug: '#36507a', stand: [3.8, 1.6], coworker: 'marcus', coworkerStand: [1.2, 3.3], emblem: [2.6, 3.5], prop: [0.85, 0.7, 2.3] },
  stage: { slot: [0, 0], rug: '#8a6a2c', stand: [3.6, 1.4], emblem: [2.9, 3.2], emblemBase: 0.22, prop: [0.8, 1.5, 0.22] },
};

/** Ability pennant: pole height (world units) and the flag hanging from its top (px). */
export const EMBLEM_Z = 1.6;
export const EMBLEM_FLAG = { w: 50, h: 62 };

/** World position of a point inside a zone. */
export function zonePoint(id: LocationId, [dx, dy]: [number, number]): [number, number] {
  const z = OFFICE_LAYOUT[id];
  return [z.slot[0] * SLOT + dx, z.slot[1] * SLOT + dy];
}

export function zoneCenter(id: LocationId): [number, number] {
  return zonePoint(id, [SLOT / 2, SLOT / 2]);
}

export function isLocationId(id: string): id is LocationId {
  return id in OFFICE_LAYOUT;
}

/** Screen box of a zone's ability prop (the object and its glow), at stage scale. */
export const PROP_BOX = { w: 44, h: 48 };
export function propBox(id: LocationId): { left: number; top: number; right: number; bottom: number } {
  const [dx, dy, z] = OFFICE_LAYOUT[id].prop;
  const [x, y] = zonePoint(id, [dx, dy]);
  const b = iso(x, y, z);
  return { left: b.x - PROP_BOX.w / 2, right: b.x + PROP_BOX.w / 2, top: b.y - PROP_BOX.h + 8, bottom: b.y + 8 };
}

/** Screen box of a zone's ability pennant (flag only), at stage scale. */
export function emblemFlag(id: LocationId): { left: number; top: number; right: number; bottom: number } {
  const [x, y] = zonePoint(id, OFFICE_LAYOUT[id].emblem);
  const top = iso(x, y, (OFFICE_LAYOUT[id].emblemBase ?? 0) + EMBLEM_Z);
  return { left: top.x, top: top.y, right: top.x + EMBLEM_FLAG.w, bottom: top.y + EMBLEM_FLAG.h };
}
