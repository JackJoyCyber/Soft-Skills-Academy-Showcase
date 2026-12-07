// Where each weekly destination sits in the isometric office. The week -> location mapping lives in
// content/curriculum.json; this file only places each location id on the floor. The floor is a
// 3 x 3 grid of 4 x 4 slots: Week 1 at the front, Week 8 at the back, an open hub in the middle.
import { iso } from './iso';

/** What a person in the office is doing there (drawn by SoftCharacter's `seated` and `action`). */
export interface OfficePose {
  seated?: boolean;
  action?: 'typing' | 'tablet' | 'phone' | 'point';
  /** Height of the floor they stand on (the stage platform), world units. */
  z?: number;
}

export type LocationId = 'desk' | 'collab' | 'board' | 'comms' | 'lounge' | 'meeting' | 'lab' | 'stage';

export interface ZoneLayout {
  /** Slot on the 3 x 3 grid: i along x (down-right), j along y (down-left). */
  slot: [number, number];
  /** Rug colour for the zone. */
  rug: string;
  /** Where the team's character is when this is the next destination, relative to the slot's back
   *  corner (world units; the feet, or the feet in front of the seat), and what it is doing there.
   *  Kept clear of the hotspot, which floats above the zone centre (tests/office.test.ts). */
  stand: [number, number];
  pose?: OfficePose;
  /** Coworker who works here, where, and doing what. */
  coworker?: 'priya' | 'marcus' | 'dana';
  coworkerStand?: [number, number];
  coworkerPose?: OfficePose;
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
export const CHAR_H = 134;
export const COWORKER_H = 130;
export const FRAME_RATIO = 300 / 560;
export const FEET = 540 / 560;
/** How much lower a seated figure's head is, as a share of the frame (SoftCharacter's SEAT_DROP). */
export const SEATED_DROP = 86 / 560;
/** Hotspot marker: height above the zone centre (world units) and radius (px). */
export const PIN_Z = 2.5;
export const PIN_R = 31;

export const OFFICE_LAYOUT: Record<LocationId, ZoneLayout> = {
  // Week 1: at the desk, typing (the desk faces the room, the character sits behind it).
  desk: { slot: [2, 2], rug: '#2d6f73', stand: [2.7, 1.55], pose: { seated: true, action: 'typing' }, emblem: [2.0, 3.5], prop: [3.2, 2.35, 0.76] },
  // Week 2: at the round table with Priya, who sits behind it with her tablet and a mug.
  collab: { slot: [1, 2], rug: '#6b4d8a', stand: [2.9, 0.25], pose: { seated: true }, coworker: 'priya', coworkerStand: [2.2, 0.95], coworkerPose: { seated: true, action: 'tablet' }, emblem: [1.5, 3.5], prop: [3.42, 0.97, 0.76] },
  // Week 3: beside the board, pointing at it.
  board: { slot: [2, 1], rug: '#7a5a2a', stand: [3.75, 1.6], pose: { action: 'point' }, emblem: [3.5, 2.9], prop: [2.4, 2.6, 1.05] },
  // Week 4: on a call at the comms desk; Dana on the phone at its end.
  comms: { slot: [0, 2], rug: '#2c5a8f', stand: [1.9, 0.6], pose: { action: 'phone' }, coworker: 'dana', coworkerStand: [1.2, 3.6], coworkerPose: { action: 'phone' }, emblem: [2.6, 2.9], prop: [1.4, 2.2, 0.75] },
  // Week 5: sitting on the sofa.
  lounge: { slot: [2, 0], rug: '#3f6b4c', stand: [2.85, 1.4], pose: { seated: true }, emblem: [1.4, 3.3], prop: [3.4, 1.9, 0.6] },
  // Week 6: in a chair at the meeting table.
  meeting: { slot: [0, 1], rug: '#7d3f4f', stand: [1.55, 2.6], pose: { seated: true }, emblem: [3.2, 3.5], prop: [2.5, 1.2, 0.74] },
  // Week 7: checking the server rack with a tablet while Marcus types at the lab desk.
  lab: { slot: [1, 0], rug: '#36507a', stand: [1.1, 2.5], pose: { action: 'tablet' }, coworker: 'marcus', coworkerStand: [2.75, 0.95], coworkerPose: { seated: true, action: 'typing' }, emblem: [2.6, 3.5], prop: [0.85, 0.7, 2.3] },
  // Week 8: at the lectern on the stage.
  stage: { slot: [0, 0], rug: '#8a6a2c', stand: [3.0, 1.35], pose: { z: 0.22 }, emblem: [2.9, 3.2], emblemBase: 0.22, prop: [0.8, 1.5, 0.22] },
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
