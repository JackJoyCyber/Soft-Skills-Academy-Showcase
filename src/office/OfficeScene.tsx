// The isometric office, drawn in SVG from simple boxes, cylinders and wall panels.
// Static apart from rug highlights, so it is memoised and only redraws when the highlight changes.
import { memo, type ReactNode } from 'react';
import { circleRadii, FLOOR, iso, points, shade } from './iso';
import { OFFICE_LAYOUT, SLOT, type LocationId } from './layout';

const WALL_H = 3.2;

function Box({ x, y, z = 0, w, d, h, color, stroke }: { x: number; y: number; z?: number; w: number; d: number; h: number; color: string; stroke?: string }) {
  const top = points(iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x, y + d, z + h));
  const left = points(iso(x, y + d, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x, y + d, z + h));
  const right = points(iso(x + w, y, z), iso(x + w, y + d, z), iso(x + w, y + d, z + h), iso(x + w, y, z + h));
  const s = stroke ?? shade(color, 0.55);
  return (
    <g strokeWidth="1" strokeLinejoin="round">
      <polygon points={left} fill={shade(color, 0.82)} stroke={s} />
      <polygon points={right} fill={shade(color, 0.64)} stroke={s} />
      <polygon points={top} fill={color} stroke={s} />
    </g>
  );
}

function Cylinder({ x, y, z = 0, r, h, color }: { x: number; y: number; z?: number; r: number; h: number; color: string }) {
  const b = iso(x, y, z);
  const t = iso(x, y, z + h);
  const { rx, ry } = circleRadii(r);
  return (
    <g>
      <path d={`M${b.x - rx} ${t.y} L${b.x - rx} ${b.y} A${rx} ${ry} 0 0 0 ${b.x + rx} ${b.y} L${b.x + rx} ${t.y} Z`} fill={shade(color, 0.7)} />
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill={color} stroke={shade(color, 0.6)} strokeWidth="1" />
    </g>
  );
}

/** A rectangle on the left wall (plane x = 0) or the right wall (plane y = 0). */
function WallRect({ wall, a, b, z1, z2, fill, stroke, offset = 0.02, children }: { wall: 'left' | 'right'; a: number; b: number; z1: number; z2: number; fill: string; stroke?: string; offset?: number; children?: ReactNode }) {
  const p = (u: number, z: number) => (wall === 'left' ? iso(offset, u, z) : iso(u, offset, z));
  return (
    <g>
      <polygon points={points(p(a, z1), p(b, z1), p(b, z2), p(a, z2))} fill={fill} stroke={stroke} strokeWidth={stroke ? 2 : 0} />
      {children}
    </g>
  );
}

/** A rectangle on a vertical plane facing the viewer's lower left (constant y). */
function FrontRect({ y, x1, x2, z1, z2, fill }: { y: number; x1: number; x2: number; z1: number; z2: number; fill: string }) {
  return <polygon points={points(iso(x1, y, z1), iso(x2, y, z1), iso(x2, y, z2), iso(x1, y, z2))} fill={fill} />;
}

function Plant({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  const top = iso(x, y, 0.55 * size);
  return (
    <g>
      <Cylinder x={x} y={y} r={0.28 * size} h={0.55 * size} color="#c7b9a3" />
      <g fill="#3f8f5f">
        <circle cx={top.x} cy={top.y - 30 * size} r={24 * size} />
        <circle cx={top.x - 18 * size} cy={top.y - 14 * size} r={18 * size} fill="#357a51" />
        <circle cx={top.x + 18 * size} cy={top.y - 16 * size} r={17 * size} fill="#4ea36d" />
        <circle cx={top.x + 4 * size} cy={top.y - 52 * size} r={15 * size} fill="#4ea36d" />
      </g>
    </g>
  );
}

function Chair({ x, y, color = '#3b4868', back = 'up' }: { x: number; y: number; color?: string; back?: 'up' | 'left' }) {
  return (
    <g>
      <Box x={x} y={y} w={0.6} d={0.6} h={0.45} color={color} />
      {back === 'up' ? <Box x={x} y={y} z={0.45} w={0.6} d={0.12} h={0.5} color={color} /> : <Box x={x} y={y} z={0.45} w={0.12} d={0.6} h={0.5} color={color} />}
    </g>
  );
}

function Monitor({ x, y, z, w = 0.9 }: { x: number; y: number; z: number; w?: number }) {
  return (
    <g>
      <Box x={x + w / 2 - 0.05} y={y + 0.02} z={z} w={0.1} d={0.08} h={0.22} color="#2a2f3d" />
      <Box x={x} y={y} z={z + 0.22} w={w} d={0.08} h={0.55} color="#1c2130" />
      <FrontRect y={y + 0.081} x1={x + 0.06} x2={x + w - 0.06} z1={z + 0.27} z2={z + 0.72} fill="#3d7fc4" />
    </g>
  );
}

function Rug({ id, highlight, accent }: { id: LocationId; highlight: boolean; accent: string }) {
  const { slot, rug } = OFFICE_LAYOUT[id];
  const x = slot[0] * SLOT + 0.25;
  const y = slot[1] * SLOT + 0.25;
  const s = SLOT - 0.5;
  return (
    <polygon
      points={points(iso(x, y), iso(x + s, y), iso(x + s, y + s), iso(x, y + s))}
      fill={rug}
      fillOpacity={highlight ? 0.75 : 0.38}
      stroke={highlight ? accent : shade(rug, 1.35)}
      strokeOpacity={highlight ? 1 : 0.5}
      strokeWidth={highlight ? 4 : 2}
      style={{ transition: 'fill-opacity 300ms, stroke 300ms' }}
      data-testid={`rug-${id}`}
    />
  );
}

function Floor() {
  const lines: ReactNode[] = [];
  for (let i = 1; i < FLOOR; i++) {
    lines.push(<line key={`a${i}`} x1={iso(i, 0).x} y1={iso(i, 0).y} x2={iso(i, FLOOR).x} y2={iso(i, FLOOR).y} />);
    lines.push(<line key={`b${i}`} x1={iso(0, i).x} y1={iso(0, i).y} x2={iso(FLOOR, i).x} y2={iso(FLOOR, i).y} />);
  }
  const slab = 0.4;
  return (
    <g>
      {/* slab edges */}
      <polygon points={points(iso(0, FLOOR), iso(FLOOR, FLOOR), iso(FLOOR, FLOOR, -slab), iso(0, FLOOR, -slab))} fill="#141d33" />
      <polygon points={points(iso(FLOOR, 0), iso(FLOOR, FLOOR), iso(FLOOR, FLOOR, -slab), iso(FLOOR, 0, -slab))} fill="#0f1628" />
      <polygon points={points(iso(0, 0), iso(FLOOR, 0), iso(FLOOR, FLOOR), iso(0, FLOOR))} fill="url(#office-floor)" />
      <g stroke="#ffffff" strokeOpacity="0.045" strokeWidth="1.2">
        {lines}
      </g>
    </g>
  );
}

function Walls() {
  return (
    <g>
      <polygon points={points(iso(0, 0), iso(0, FLOOR), iso(0, FLOOR, WALL_H), iso(0, 0, WALL_H))} fill="url(#wall-left)" />
      <polygon points={points(iso(0, 0), iso(FLOOR, 0), iso(FLOOR, 0, WALL_H), iso(0, 0, WALL_H))} fill="url(#wall-right)" />
      {/* skirting and top caps */}
      <polyline points={points(iso(0, FLOOR, 0.12), iso(0, 0, 0.12), iso(FLOOR, 0, 0.12))} fill="none" stroke="#33446b" strokeWidth="3" />
      <polygon points={points(iso(0, 0, WALL_H), iso(0, FLOOR, WALL_H), iso(-0.25, FLOOR, WALL_H), iso(-0.25, -0.25, WALL_H), iso(FLOOR, -0.25, WALL_H), iso(FLOOR, 0, WALL_H))} fill="#3a4a72" />
      {/* end faces of the walls */}
      <polygon points={points(iso(0, FLOOR, 0), iso(-0.25, FLOOR, 0), iso(-0.25, FLOOR, WALL_H), iso(0, FLOOR, WALL_H))} fill="#1a2440" />
      <polygon points={points(iso(FLOOR, 0, 0), iso(FLOOR, -0.25, 0), iso(FLOOR, -0.25, WALL_H), iso(FLOOR, 0, WALL_H))} fill="#141c33" />
      {/* windows */}
      {[
        [8.5, 11.5],
        [4.5, 6.8],
      ].map(([a, b]) => (
        <WallRect key={`rw${a}`} wall="right" a={a} b={b} z1={1.1} z2={2.75} fill="url(#window)" stroke="#4a5d8c">
          <line x1={iso((a + b) / 2, 0.03, 1.1).x} y1={iso((a + b) / 2, 0.03, 1.1).y} x2={iso((a + b) / 2, 0.03, 2.75).x} y2={iso((a + b) / 2, 0.03, 2.75).y} stroke="#4a5d8c" strokeWidth="3" />
        </WallRect>
      ))}
      <WallRect wall="left" a={3.9} b={4.3} z1={0.3} z2={2.9} fill="#2b3a60" />
      <WallRect wall="left" a={7.9} b={8.3} z1={0.3} z2={2.9} fill="#2b3a60" />
      {/* ceiling light glow on the walls */}
      <ellipse cx={iso(0, 0, 2.9).x} cy={iso(0, 0, 2.9).y + 30} rx="420" ry="90" fill="url(#glow)" />
    </g>
  );
}

function StageZone() {
  return (
    <g>
      <WallRect wall="right" a={0.6} b={3.5} z1={1.0} z2={2.7} fill="#121a2e" stroke="#3a4a72">
        <WallRect wall="right" a={0.8} b={3.3} z1={1.15} z2={2.55} fill="url(#screen-warm)" offset={0.04} />
      </WallRect>
      <WallRect wall="left" a={0.8} b={2.6} z1={1.2} z2={2.8} fill="#e0a526" offset={0.03}>
        <WallRect wall="left" a={1.0} b={2.4} z1={1.4} z2={2.6} fill="#f2c45a" offset={0.05} />
      </WallRect>
      <Box x={0.4} y={0.4} w={3.2} d={3.2} h={0.22} color="#46557a" />
      <polyline points={points(iso(0.4, 3.6, 0.22), iso(3.6, 3.6, 0.22), iso(3.6, 0.4, 0.22))} fill="none" stroke="#ffd27a" strokeOpacity="0.8" strokeWidth="3" />
      <Cylinder x={1.3} y={2.5} z={0.22} r={0.3} h={0.45} color="#e0a526" />
      <Cylinder x={2.5} y={2.6} z={0.22} r={0.3} h={0.45} color="#4a7bea" />
    </g>
  );
}

function LabZone() {
  const leds = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75];
  return (
    <g>
      <WallRect wall="right" a={5.8} b={7.7} z1={1.35} z2={2.55} fill="#dfe6f1" stroke="#9aa6bd">
        <polyline points={points(iso(6.0, 0.04, 1.6), iso(6.5, 0.04, 2.1), iso(7.0, 0.04, 1.8), iso(7.5, 0.04, 2.3))} fill="none" stroke="#4a7bea" strokeWidth="3" />
        <polyline points={points(iso(6.0, 0.04, 1.5), iso(6.6, 0.04, 1.7), iso(7.5, 0.04, 1.55))} fill="none" stroke="#f2715a" strokeWidth="3" />
      </WallRect>
      <Box x={4.4} y={0.25} w={0.9} d={0.9} h={2.3} color="#2a3550" />
      {leds.map((z, i) => (
        <g key={z}>
          <FrontRect y={1.151} x1={4.5} x2={5.2} z1={z} z2={z + 0.16} fill="#1a2238" />
          <FrontRect y={1.152} x1={4.55} x2={4.65} z1={z + 0.05} z2={z + 0.11} fill={i % 3 === 1 ? '#f5a623' : '#3bdc8a'} />
        </g>
      ))}
      <Chair x={6.45} y={0.25} back="up" />
    </g>
  );
}

function LoungeZone() {
  return (
    <g>
      <Box x={8.7} y={0.3} w={2.9} d={0.35} h={1.0} color="#4f7a63" />
      <Box x={8.7} y={0.65} w={2.9} d={0.85} h={0.45} color="#5d8c73" />
      <Box x={9.0} y={0.75} z={0.45} w={0.6} d={0.5} h={0.3} color="#e8d6b0" />
      {/* the seat's front face and the arm: OFFICE_FRONT (lounge-sofa), so they hide the legs of whoever sits here */}
      <Cylinder x={9.6} y={2.5} r={0.55} h={0.38} color="#c9a87c" />
      <Box x={9.4} y={2.35} z={0.38} w={0.35} d={0.25} h={0.05} color="#f4f6fb" />
      <Plant x={11.3} y={3.4} size={1.2} />
      <Box x={8.5} y={3.2} w={0.12} d={0.12} h={1.7} color="#9aa6bd" />
      <Cylinder x={8.56} y={3.26} z={1.6} r={0.28} h={0.25} color="#ffd27a" />
    </g>
  );
}

function MeetingZone() {
  return (
    <g>
      <WallRect wall="left" a={4.7} b={7.5} z1={1.05} z2={2.65} fill="#121a2e" stroke="#3a4a72">
        {[0, 1].map((r) =>
          [0, 1].map((c) => {
            const a = 4.9 + c * 1.3;
            const z1 = 1.2 + r * 0.72;
            const p = iso(0.05, a + 0.6, z1 + 0.3);
            return (
              <g key={`${r}${c}`}>
                <WallRect wall="left" a={a} b={a + 1.2} z1={z1} z2={z1 + 0.62} fill={['#2c5a8f', '#6b4d8a', '#2d6f73', '#7a5a2a'][r * 2 + c]} offset={0.05} />
                <ellipse cx={p.x} cy={p.y} rx="9" ry="10" fill="#f4f6fb" fillOpacity="0.75" />
              </g>
            );
          }),
        )}
      </WallRect>
      <Chair x={0.9} y={5.0} back="left" color="#7d3f4f" />
      <Chair x={0.95} y={6.3} back="left" color="#7d3f4f" />
      <Chair x={3.25} y={5.0} back="up" color="#7d3f4f" />
      <Chair x={3.25} y={6.3} back="up" color="#7d3f4f" />
    </g>
  );
}

function HubZone() {
  return (
    <g>
      <Plant x={4.7} y={4.7} size={1.1} />
      <Box x={7.0} y={4.4} w={0.6} d={0.6} h={1.1} color="#d6dce8" />
      <Cylinder x={7.3} y={4.7} z={1.1} r={0.22} h={0.45} color="#7fc4f0" />
    </g>
  );
}

function CommsZone() {
  return (
    <g>
      <WallRect wall="left" a={8.6} b={11.4} z1={1.05} z2={2.65} fill="#121a2e" stroke="#3a4a72">
        {[
          [8.9, 10.4, 2.2, '#4a7bea'],
          [9.8, 11.1, 1.75, '#2bb3a8'],
          [8.9, 10.1, 1.3, '#4a7bea'],
        ].map(([a, b, z, c]) => (
          <WallRect key={String(z)} wall="left" a={a as number} b={b as number} z1={z as number} z2={(z as number) + 0.32} fill={c as string} offset={0.05} />
        ))}
      </WallRect>
      <Box x={0.35} y={8.8} w={1.1} d={2.6} h={0.75} color="#5f6f8f" />
      <Monitor x={0.45} y={9.1} z={0.75} w={0.8} />
      <Monitor x={0.45} y={10.2} z={0.75} w={0.8} />
      <Chair x={1.7} y={9.7} back="up" />
    </g>
  );
}

function BoardZone() {
  const notes = [
    [8.8, 2.0, '#ffd27a'],
    [9.3, 2.0, '#f2715a'],
    [9.8, 2.05, '#7fc4f0'],
    [8.8, 1.55, '#7fd8a8'],
    [9.4, 1.5, '#ffd27a'],
    [10.3, 1.6, '#c79be0'],
    [10.6, 2.05, '#7fd8a8'],
  ] as const;
  return (
    <g>
      <Box x={8.75} y={5.0} w={0.08} d={0.08} h={0.95} color="#9aa6bd" />
      <Box x={11.05} y={5.0} w={0.08} d={0.08} h={0.95} color="#9aa6bd" />
      <Box x={8.6} y={4.95} z={0.9} w={2.7} d={0.12} h={1.55} color="#eef2f8" />
      {notes.map(([x, z, c]) => (
        <FrontRect key={`${x}${z}`} y={5.072} x1={x} x2={x + 0.38} z1={z} z2={z + 0.32} fill={c} />
      ))}
      <polyline points={points(iso(9.0, 5.073, 1.15), iso(10.0, 5.073, 1.3), iso(11.0, 5.073, 1.1))} fill="none" stroke="#4a5d8c" strokeWidth="3" />
      <Box x={9.3} y={6.5} w={1.3} d={0.9} h={1.05} color="#8b6f55" />
    </g>
  );
}

function CollabZone() {
  return (
    <g>
      <Box x={4.4} y={8.6} w={0.8} d={2.6} h={0.42} color="#6b4d8a" />
      <Box x={4.4} y={8.6} w={0.25} d={2.6} h={0.85} color="#5c4178" />
      <Chair x={5.9} y={8.35} back="up" color="#f2715a" />
      <Chair x={6.6} y={7.65} back="up" color="#2bb3a8" />
      <Cylinder x={6.6} y={11.0} r={0.32} h={0.42} color="#ffd27a" />
    </g>
  );
}

function DeskZone() {
  return (
    <g>
      <Box x={8.7} y={8.7} w={0.1} d={0.1} h={1.7} color="#9aa6bd" />
      <Box x={8.6} y={8.6} z={1.7} w={2.4} d={0.08} h={0.9} color="#eef2f8" />
      {[0, 1, 2, 3].map((i) => (
        <FrontRect key={i} y={8.681} x1={8.75 + i * 0.55} x2={9.2 + i * 0.55} z1={1.85} z2={2.45} fill={i === 0 ? '#2bb3a8' : '#dfe6f1'} />
      ))}
      <Box x={10.9} y={8.7} w={0.1} d={0.1} h={1.7} color="#9aa6bd" />
      <Chair x={10.4} y={8.95} back="up" color="#2d6f73" />
      <Plant x={8.5} y={11.4} size={0.8} />
    </g>
  );
}

/** A monitor seen from behind (it faces the person sitting at the desk). */
function MonitorBack({ x, y, z, w = 0.9 }: { x: number; y: number; z: number; w?: number }) {
  return (
    <g>
      <Box x={x + w / 2 - 0.05} y={y - 0.06} z={z} w={0.1} d={0.08} h={0.22} color="#2a2f3d" />
      <Box x={x} y={y} z={z + 0.22} w={w} d={0.07} h={0.55} color="#2a3142" />
      <FrontRect y={y + 0.071} x1={x + w / 2 - 0.12} x2={x + w / 2 + 0.12} z1={z + 0.42} z2={z + 0.56} fill="#1c2130" />
    </g>
  );
}

/** Furniture that people sit behind. It is drawn in the office's front layer, sorted by depth with the
 *  people (Office.tsx), so a desk or table hides the legs of whoever sits behind it. `depth` is x + y of
 *  the point that separates "behind" from "in front". */
export const OFFICE_FRONT: { key: string; depth: number; node: ReactNode }[] = [
  {
    key: 'lounge-sofa',
    depth: 12.9,
    node: (
      <g>
        <polygon
          points={points(iso(8.7, 1.5, 0), iso(11.6, 1.5, 0), iso(11.6, 1.5, 0.45), iso(8.7, 1.5, 0.45))}
          fill={shade('#5d8c73', 0.82)}
          stroke={shade('#5d8c73', 0.55)}
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <Box x={11.2} y={0.65} w={0.4} d={2.2} h={0.6} color="#4f7a63" />
      </g>
    ),
  },
  {
    key: 'lab-desk',
    depth: 7.9,
    node: (
      <g>
        <Box x={5.8} y={1.05} w={1.8} d={0.8} h={0.76} color="#5f6f8f" />
        {/* laptop open toward Marcus: its lid seen from behind, a coffee cup beside it */}
        <Box x={6.45} y={1.2} z={0.76} w={0.55} d={0.38} h={0.025} color="#c8cfdc" />
        <Box x={6.45} y={1.17} z={0.76} w={0.55} d={0.04} h={0.36} color="#b8c0cf" />
        <Cylinder x={7.3} y={1.4} z={0.76} r={0.07} h={0.13} color="#f4f6fb" />
      </g>
    ),
  },
  {
    key: 'collab-table',
    depth: 15.6,
    node: (
      <g>
        <Cylinder x={6.925} y={8.975} r={0.1} h={0.7} color="#9aa6bd" />
        <Cylinder x={6.925} y={8.975} z={0.7} r={0.85} h={0.06} color="#e8d6b0" />
        <Box x={6.65} y={9.25} z={0.76} w={0.4} d={0.3} h={0.03} color="#f4f6fb" />
        {/* Priya's mug */}
        <Cylinder x={6.35} y={9.2} z={0.76} r={0.08} h={0.14} color="#2d6f73" />
      </g>
    ),
  },
  {
    key: 'desk',
    depth: 20.8,
    node: (
      <g>
        <Box x={8.9} y={9.75} w={2.6} d={1.0} h={0.76} color="#d8cfc0" />
        <MonitorBack x={9.0} y={9.85} z={0.76} w={1.0} />
        <Box x={10.2} y={9.95} z={0.76} w={0.72} d={0.25} h={0.03} color="#2a2f3d" />
        <Box x={9.1} y={10.25} z={0.76} w={0.45} d={0.4} h={0.1} color="#f4f6fb" />
        <Cylinder x={11.25} y={10.0} z={0.76} r={0.1} h={0.18} color="#2bb3a8" />
      </g>
    ),
  },
  {
    key: 'meeting-table',
    depth: 8.3,
    node: (
      <g>
        <Box x={1.6} y={4.8} w={1.5} d={2.5} h={0.74} color="#8b6f55" />
        <Box x={2.0} y={5.4} z={0.74} w={0.45} d={0.32} h={0.03} color="#c8cfdc" />
      </g>
    ),
  },
  {
    key: 'stage-lectern',
    depth: 4.8,
    node: (
      <g>
        <Box x={2.95} y={1.65} z={0.22} w={0.5} d={0.36} h={0.95} color="#6b4a2e" />
        <Box x={2.9} y={1.61} z={1.17} w={0.6} d={0.44} h={0.05} color="#8a6440" />
        <Cylinder x={3.2} y={1.83} z={1.22} r={0.03} h={0.18} color="#2a2f3d" />
      </g>
    ),
  },
];

export const OfficeScene = memo(function OfficeScene({ highlight, accent }: { highlight: LocationId | null; accent: string }) {
  const ids = Object.keys(OFFICE_LAYOUT) as LocationId[];
  return (
    <svg viewBox="0 0 1920 1080" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id="office-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#25324f" />
          <stop offset="1" stopColor="#1b2640" />
        </linearGradient>
        <linearGradient id="wall-left" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1d2845" />
          <stop offset="1" stopColor="#24315a" />
        </linearGradient>
        <linearGradient id="wall-right" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2b3a66" />
          <stop offset="1" stopColor="#223057" />
        </linearGradient>
        <linearGradient id="window" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#36508f" />
          <stop offset="0.65" stopColor="#c58a7a" />
          <stop offset="1" stopColor="#f2b36a" />
        </linearGradient>
        <linearGradient id="screen-warm" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2bb3a8" />
          <stop offset="1" stopColor="#4a7bea" />
        </linearGradient>
        <radialGradient id="glow">
          <stop offset="0" stopColor="#ffd27a" stopOpacity="0.16" />
          <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="floor-shadow">
          <stop offset="0" stopColor="#000" stopOpacity="0.5" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx={iso(FLOOR / 2, FLOOR / 2).x} cy={iso(FLOOR, FLOOR).y - 40} rx="760" ry="110" fill="url(#floor-shadow)" />
      <Floor />
      <Walls />
      {ids.map((id) => (
        <Rug key={id} id={id} highlight={highlight === id} accent={accent} />
      ))}
      {/* furniture, back to front */}
      <StageZone />
      <LabZone />
      <MeetingZone />
      <LoungeZone />
      <HubZone />
      <CommsZone />
      <BoardZone />
      <CollabZone />
      <DeskZone />
    </svg>
  );
});
