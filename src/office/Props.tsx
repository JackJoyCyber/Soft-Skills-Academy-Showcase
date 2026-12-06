// Earned ability props in the office (criterion 9, with the pennants): a small object that appears
// on a surface in each destination once the team has earned that week's ability (approved lessons
// only). Each sits on a soft glow in the team's colour. Drawn in screen space around the surface
// point from layout.ts (`prop`), about 40 px tall at stage scale.
import type { ReactNode } from 'react';
import type { WeekInfo } from '../../shared/schema';
import { iso, shade, type Pt } from './iso';
import { OFFICE_LAYOUT, zonePoint, type LocationId } from './layout';

const GOLD = '#e8c35a';
const GOLD_DARK = '#a8842c';
const GOLD_LIGHT = '#fff1c2';
const BRASS = '#c9a24a';

function star(cx: number, cy: number, outer: number, inner: number): string {
  return Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ') + 'Z';
}

/** Week 1, Timekeeper: an hourglass on the desk. */
function Hourglass({ x, y }: Pt) {
  return (
    <>
      <ellipse cx={x} cy={y - 2} rx={12} ry={4.5} fill="#5e3f27" />
      <ellipse cx={x} cy={y - 36} rx={12} ry={4.5} fill="#7a5434" />
      <path d={`M${x - 10} ${y - 4} V${y - 35} M${x + 10} ${y - 4} V${y - 35}`} stroke="#5e3f27" strokeWidth={2.4} strokeLinecap="round" />
      <path d={`M${x - 8} ${y - 33} L${x + 8} ${y - 33} L${x + 1.6} ${y - 19} L${x + 8} ${y - 5} L${x - 8} ${y - 5} L${x - 1.6} ${y - 19}Z`} fill="#dcecff" fillOpacity={0.5} stroke="#ffffff" strokeOpacity={0.7} strokeWidth={1.2} />
      <path d={`M${x - 5.5} ${y - 29} L${x + 5.5} ${y - 29} L${x} ${y - 21}Z`} fill={GOLD} />
      <path d={`M${x} ${y - 21} V${y - 9}`} stroke={GOLD} strokeWidth={1.2} />
      <path d={`M${x - 7} ${y - 6} L${x + 7} ${y - 6} C${x + 4} ${y - 11} ${x - 4} ${y - 11} ${x - 7} ${y - 6}Z`} fill={GOLD} />
    </>
  );
}

/** Week 2, Connector: two mugs side by side, a heart rising from them. */
function Mugs({ x, y }: Pt, accent: string) {
  const mug = (cx: number, color: string) => (
    <g key={cx}>
      <path d={`M${cx + 6} ${y - 15} c6 0 6 9 0 9`} fill="none" stroke={shade(color, 0.75)} strokeWidth={2.2} />
      <path d={`M${cx - 7} ${y - 18} L${cx - 6} ${y - 3} C${cx - 6} ${y} ${cx + 6} ${y} ${cx + 6} ${y - 3} L${cx + 7} ${y - 18}Z`} fill={color} />
      <ellipse cx={cx} cy={y - 18} rx={7} ry={2.6} fill={shade(color, 0.7)} />
      <ellipse cx={cx} cy={y - 18} rx={5} ry={1.6} fill="#5a3a24" />
    </g>
  );
  return (
    <>
      {mug(x - 8, '#f4f6fb')}
      {mug(x + 8, accent)}
      <path d={`M${x} ${y - 25} c-5 -4 -9 -8 -6 -12 c2 -3 5 -2 6 1 c1 -3 4 -4 6 -1 c3 4 -1 8 -6 12z`} fill="#f2715a" />
    </>
  );
}

/** Week 3, Strategist: a chess knight. */
function Knight({ x, y }: Pt) {
  return (
    <>
      <ellipse cx={x} cy={y - 2} rx={12} ry={4.5} fill={GOLD_DARK} />
      <path d={`M${x - 11} ${y - 3} L${x + 11} ${y - 3} L${x + 9} ${y - 8} L${x - 9} ${y - 8}Z`} fill={GOLD} />
      <path
        d={`M${x - 7} ${y - 8} L${x + 7} ${y - 8} L${x + 6} ${y - 14} C${x + 11} ${y - 21} ${x + 10} ${y - 32} ${x + 1} ${y - 38} L${x - 3} ${y - 41} L${x - 4} ${y - 36} C${x - 10} ${y - 33} ${x - 13} ${y - 27} ${x - 11} ${y - 23} L${x - 4} ${y - 25} L${x - 6} ${y - 14}Z`}
        fill={GOLD}
        stroke={GOLD_DARK}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      <path d={`M${x + 4} ${y - 33} C${x + 8} ${y - 27} ${x + 7} ${y - 20} ${x + 4} ${y - 15}`} fill="none" stroke={GOLD_LIGHT} strokeWidth={2} strokeLinecap="round" opacity={0.7} />
      <circle cx={x - 3} cy={y - 32} r={1.4} fill={GOLD_DARK} />
    </>
  );
}

/** Week 4, Communicator: a desk microphone with sound waves. */
function Microphone({ x, y }: Pt, accent: string) {
  return (
    <>
      <ellipse cx={x} cy={y - 2} rx={10} ry={4} fill="#8a94ac" />
      <path d={`M${x} ${y - 4} V${y - 20}`} stroke="#c8cfdc" strokeWidth={2.6} strokeLinecap="round" />
      <path d={`M${x - 7} ${y - 26} C${x - 7} ${y - 18} ${x + 7} ${y - 18} ${x + 7} ${y - 26}`} fill="none" stroke="#c8cfdc" strokeWidth={2} />
      <rect x={x - 5} y={y - 40} width={10} height={18} rx={5} fill="#e3e8f1" />
      <path d={`M${x - 3.5} ${y - 35} h7 M${x - 3.5} ${y - 31} h7 M${x - 3.5} ${y - 27} h7`} stroke="#7d879f" strokeWidth={1.2} />
      <path d={`M${x + 11} ${y - 36} c4 3 4 9 0 12 M${x + 15} ${y - 39} c6 5 6 13 0 18`} fill="none" stroke={accent} strokeWidth={2} strokeLinecap="round" />
    </>
  );
}

/** Week 5, Anchor: a brass anchor ornament on a small stand. */
function AnchorOrnament({ x, y }: Pt) {
  return (
    <>
      <ellipse cx={x} cy={y - 2} rx={11} ry={4} fill="#3b4868" />
      <g fill="none" stroke={BRASS} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <circle cx={x} cy={y - 37} r={3.6} />
        <path d={`M${x} ${y - 33} V${y - 7}`} />
        <path d={`M${x - 7} ${y - 27} H${x + 7}`} />
        <path d={`M${x - 12} ${y - 15} C${x - 11} ${y - 8} ${x - 6} ${y - 6} ${x} ${y - 6} C${x + 6} ${y - 6} ${x + 11} ${y - 8} ${x + 12} ${y - 15}`} />
      </g>
      <path d={`M${x - 15} ${y - 13} L${x - 12} ${y - 18} L${x - 9} ${y - 13}Z M${x + 15} ${y - 13} L${x + 12} ${y - 18} L${x + 9} ${y - 13}Z`} fill={BRASS} />
      <path d={`M${x + 1.2} ${y - 31} V${y - 10}`} stroke="#fff1c2" strokeWidth={1} opacity={0.6} />
    </>
  );
}

/** Week 6, Mediator: balance scales, level. */
function Scales({ x, y }: Pt) {
  const pan = (cx: number) => (
    <g key={cx}>
      <path d={`M${cx} ${y - 32} L${cx - 7} ${y - 18} M${cx} ${y - 32} L${cx + 7} ${y - 18}`} stroke="#9aa6bd" strokeWidth={1} />
      <path d={`M${cx - 9} ${y - 18} H${cx + 9} C${cx + 7} ${y - 12} ${cx - 7} ${y - 12} ${cx - 9} ${y - 18}Z`} fill={GOLD} stroke={GOLD_DARK} strokeWidth={1} />
    </g>
  );
  return (
    <>
      <ellipse cx={x} cy={y - 2} rx={10} ry={4} fill={GOLD_DARK} />
      <path d={`M${x} ${y - 4} V${y - 36}`} stroke={GOLD} strokeWidth={3} strokeLinecap="round" />
      <path d={`M${x - 15} ${y - 33} H${x + 15}`} stroke={GOLD} strokeWidth={2.6} strokeLinecap="round" />
      <circle cx={x} cy={y - 38} r={3} fill={GOLD_LIGHT} stroke={GOLD_DARK} strokeWidth={1} />
      {pan(x - 15)}
      {pan(x + 15)}
    </>
  );
}

/** Week 7, Leader: a star trophy. */
function StarTrophy({ x, y }: Pt, accent: string) {
  return (
    <>
      <path d={`M${x - 10} ${y - 2} L${x + 10} ${y - 2} L${x + 8} ${y - 9} L${x - 8} ${y - 9}Z`} fill="#2a3142" />
      <path d={`M${x - 6} ${y - 7} h12`} stroke={accent} strokeWidth={2} />
      <path d={`M${x} ${y - 9} V${y - 18}`} stroke={GOLD_DARK} strokeWidth={3} />
      <path d={star(x, y - 29, 13, 5.5)} fill={GOLD} stroke={GOLD_DARK} strokeWidth={1.2} strokeLinejoin="round" />
      <path d={star(x - 1.5, y - 30.5, 5, 2.2)} fill={GOLD_LIGHT} opacity={0.75} />
    </>
  );
}

/** Week 8, Trusted Advisor: a trophy cup with a rosette in the team colour. */
function Cup({ x, y }: Pt, accent: string) {
  return (
    <>
      <path d={`M${x - 10} ${y - 2} L${x + 10} ${y - 2} L${x + 8} ${y - 8} L${x - 8} ${y - 8}Z`} fill="#2a3142" />
      <path d={`M${x} ${y - 8} V${y - 15}`} stroke={GOLD_DARK} strokeWidth={4} />
      <path d={`M${x - 11} ${y - 38} H${x + 11} C${x + 11} ${y - 24} ${x + 6} ${y - 16} ${x} ${y - 16} C${x - 6} ${y - 16} ${x - 11} ${y - 24} ${x - 11} ${y - 38}Z`} fill={GOLD} stroke={GOLD_DARK} strokeWidth={1.2} />
      <path d={`M${x - 11} ${y - 34} c-7 0 -7 9 0 10 M${x + 11} ${y - 34} c7 0 7 9 0 10`} fill="none" stroke={GOLD_DARK} strokeWidth={2} />
      <path d={`M${x - 6} ${y - 35} C${x - 6} ${y - 27} ${x - 4} ${y - 22} ${x - 1} ${y - 19}`} fill="none" stroke={GOLD_LIGHT} strokeWidth={2} opacity={0.7} strokeLinecap="round" />
      <path d={`M${x + 3} ${y - 22} l-3 9 l4 -2 l2 4 l1 -10z M${x + 7} ${y - 22} l3 9 l-4 -2 l-2 4 l-1 -10z`} fill={accent} />
      <circle cx={x + 5} cy={y - 25} r={5.5} fill={accent} stroke={shade(accent, 0.6)} strokeWidth={1} />
      <circle cx={x + 5} cy={y - 25} r={2.2} fill="#ffffff" opacity={0.7} />
    </>
  );
}

const DRAW: Record<LocationId, (b: Pt, accent: string) => ReactNode> = {
  desk: (b) => <Hourglass {...b} />,
  collab: Mugs,
  board: (b) => <Knight {...b} />,
  comms: Microphone,
  lounge: (b) => <AnchorOrnament {...b} />,
  meeting: (b) => <Scales {...b} />,
  lab: StarTrophy,
  stage: Cup,
};

/** The surface point a zone's prop stands on, in stage pixels. */
export function propBase(id: LocationId): Pt {
  const [dx, dy, z] = OFFICE_LAYOUT[id].prop;
  const [x, y] = zonePoint(id, [dx, dy]);
  return iso(x, y, z);
}

export function AbilityProp({ week, id, accent }: { week: WeekInfo; id: LocationId; accent: string }) {
  const b = propBase(id);
  return (
    <g data-testid={`office-prop-${week.week}`} data-ability={week.ability}>
      <ellipse cx={b.x} cy={b.y - 1} rx={20} ry={7.5} fill={accent} fillOpacity={0.35} />
      <ellipse cx={b.x} cy={b.y - 1} rx={11} ry={4} fill={accent} fillOpacity={0.4} />
      {DRAW[id](b, accent)}
    </g>
  );
}
