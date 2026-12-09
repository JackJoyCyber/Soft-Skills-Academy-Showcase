import { AbilityGlyph } from './AbilityGlyph';

/** Mix a #rrggbb colour toward warm white (t = 0..1), as the character's pins do. */
function lighten(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const w = [0xff, 0xf4, 0xe4];
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (w[i] - v) * t));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** A lesson's pin drawn large (the summary, review sheets): gold rim, team-colour face, the ability glyph,
 *  the same design the character wears on the chest and the office pennant carries. */
export function PinBadge({ week, accent, size = 96, testId }: { week: number; accent: string; size?: number; testId?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" data-testid={testId} data-week={week}>
      <circle cx="61" cy="63" r="56" fill="#000" opacity="0.25" />
      <circle cx="60" cy="60" r="56" fill="#e2b84a" stroke="#6e4f12" strokeWidth="3" />
      <circle cx="60" cy="60" r="46" fill={lighten(accent, 0.32)} stroke="#9c7420" strokeWidth="2" />
      <g transform="translate(22 22)">
        <AbilityGlyph week={week} color="#0b1120" size={76} weight={3.2} />
      </g>
      <path d="M28 40 A38 38 0 0 1 52 18" fill="none" stroke="#fff8e0" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}
