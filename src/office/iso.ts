// Isometric projection for the office scene. World units: x runs down-right, y runs down-left,
// z is height. The floor is FLOOR x FLOOR units; (0,0) is the back corner.
export const FLOOR = 12;
export const UNIT = 56;
export const ORIGIN = { x: 1180, y: 300 };
const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

export interface Pt {
  x: number;
  y: number;
}

export function iso(x: number, y: number, z = 0, origin: Pt = ORIGIN): Pt {
  return { x: origin.x + (x - y) * COS * UNIT, y: origin.y + (x + y) * SIN * UNIT - z * UNIT };
}

export function points(...ps: Pt[]): string {
  return ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

/** Darken (f < 1) or lighten (f > 1) a #rrggbb colour. */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => {
    const out = f < 1 ? v * f : v + (255 - v) * (f - 1);
    return Math.max(0, Math.min(255, Math.round(out)));
  };
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/** Ellipse radii for a floor circle of radius r (world units). */
export function circleRadii(r: number) {
  return { rx: r * UNIT * COS * Math.SQRT2, ry: r * UNIT * SIN * Math.SQRT2 };
}
