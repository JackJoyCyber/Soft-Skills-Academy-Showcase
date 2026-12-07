// Earned ability emblems in the office (criterion 9): a team-coloured pennant with the ability's
// glyph, standing in each destination whose ability the team has earned (approved lessons only), and
// the ability's prop on a surface there (Props.tsx). Drawn SVG until office art arrives.
import { memo } from 'react';
import type { WeekInfo } from '../../shared/schema';
import { AbilityGlyph } from '../components/AbilityGlyph';
import { AbilityProp, propBase } from './Props';
import { iso, points, shade } from './iso';
import { EMBLEM_FLAG, EMBLEM_Z, emblemFlag, isLocationId, OFFICE_LAYOUT, zonePoint, type LocationId } from './layout';

/** The weeks whose ability the team has earned, in week order. */
export function earnedEmblems(weeks: WeekInfo[], abilities: string[] | undefined): WeekInfo[] {
  const have = new Set(abilities ?? []);
  return weeks.filter((w) => have.has(w.ability) && isLocationId(w.location)).sort((a, b) => a.week - b.week);
}

function Pennant({ week, id, accent }: { week: WeekInfo; id: LocationId; accent: string }) {
  const [x, y] = zonePoint(id, OFFICE_LAYOUT[id].emblem);
  const base = OFFICE_LAYOUT[id].emblemBase ?? 0;
  const foot = iso(x, y, base);
  const f = emblemFlag(id);
  const { w, h } = EMBLEM_FLAG;
  const pole = 0.06;
  const p = (dx: number, dy: number, z: number) => iso(x + dx, y + dy, base + z);
  const notch = 14;
  const flag = points({ x: f.left, y: f.top + 4 }, { x: f.right, y: f.top + 4 }, { x: f.right, y: f.bottom }, { x: f.left + w / 2, y: f.bottom - notch }, { x: f.left, y: f.bottom });
  return (
    <g data-testid={`office-emblem-${week.week}`} data-ability={week.ability}>
      <ellipse cx={foot.x} cy={foot.y} rx={26} ry={11} fill={accent} fillOpacity={0.3} />
      <ellipse cx={foot.x} cy={foot.y} rx={12} ry={5} fill="#0b1120" fillOpacity={0.6} />
      <polygon points={points(p(-pole, pole, 0), p(pole, pole, 0), p(pole, pole, EMBLEM_Z + 0.08), p(-pole, pole, EMBLEM_Z + 0.08))} fill="#9aa6bd" />
      <polygon points={points(p(pole, -pole, 0), p(pole, pole, 0), p(pole, pole, EMBLEM_Z + 0.08), p(pole, -pole, EMBLEM_Z + 0.08))} fill="#66718c" />
      <circle cx={p(0, 0, EMBLEM_Z + 0.1).x} cy={p(0, 0, EMBLEM_Z + 0.1).y} r={5} fill="#c8cfdc" />
      <polygon points={flag} transform="translate(4 5)" fill="#000" fillOpacity={0.3} />
      <polygon points={flag} fill={accent} stroke={shade(accent, 0.6)} strokeWidth={2} strokeLinejoin="round" data-role="flag" />
      <line x1={f.left + 6} y1={f.top + 10} x2={f.right - 6} y2={f.top + 10} stroke="#ffffff" strokeOpacity={0.35} strokeWidth={2} />
      <AbilityGlyph week={week.week} color="#0b1120" size={32} x={f.left + w / 2 - 16} y={f.top + (h - notch) / 2 - 12} />
    </g>
  );
}

/** `part`: the pennants stand on the floor behind the people; the props sit on surfaces, some of them in
 *  front of someone seated, so they are drawn after the people and the front furniture. */
export const OfficeEmblems = memo(function OfficeEmblems({ weeks, abilities, accent, part }: { weeks: WeekInfo[]; abilities: string[] | undefined; accent: string; part: 'pennants' | 'props' }) {
  const earned = earnedEmblems(weeks, abilities);
  // Back to front, so a nearer pennant overlaps a farther one.
  const ordered = earned
    .map((w) => ({ w, id: w.location as LocationId }))
    .sort((a, b) => {
      const [ax, ay] = zonePoint(a.id, OFFICE_LAYOUT[a.id].emblem);
      const [bx, by] = zonePoint(b.id, OFFICE_LAYOUT[b.id].emblem);
      return ax + ay - (bx + by);
    });
  return (
    <svg viewBox="0 0 1920 1080" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" data-testid={part === 'pennants' ? 'office-emblems' : 'office-props'} data-count={earned.length}>
      {part === 'props' &&
        [...ordered]
        .sort((a, b) => propBase(a.id).y - propBase(b.id).y)
        .map(({ w, id }) => (
          <AbilityProp key={`prop${w.week}`} week={w} id={id} accent={accent} />
        ))}
      {part === 'pennants' && ordered.map(({ w, id }) => <Pennant key={w.week} week={w} id={id} accent={accent} />)}
    </svg>
  );
});
