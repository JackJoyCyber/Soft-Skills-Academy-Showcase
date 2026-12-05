// Path helpers shared by the drawn characters.
export type P = [number, number];

/** Smooth path through points (Catmull-Rom as cubic Béziers), starting with a line/move already placed. */
export function through(pts: P[]): string {
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1: P = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: P = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** A tapered limb along a centre line, with rounded ends. */
export function limb(pts: P[], widths: number[]): string {
  const left: P[] = [];
  const right: P[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    left.push([p[0] + nx * widths[i], p[1] + ny * widths[i]]);
    right.push([p[0] - nx * widths[i], p[1] - ny * widths[i]]);
  });
  const wEnd = widths[widths.length - 1];
  const w0 = widths[0];
  const r = [...right].reverse();
  return `M${left[0][0].toFixed(1)} ${left[0][1].toFixed(1)}${through(left)} A${wEnd} ${wEnd} 0 0 1 ${r[0][0].toFixed(1)} ${r[0][1].toFixed(1)}${through(r)} A${w0} ${w0} 0 0 1 ${left[0][0].toFixed(1)} ${left[0][1].toFixed(1)}Z`;
}
