import type { ReactNode } from 'react';

/** Simple placeholder emblems, one per week, until the final ability art arrives. */
export function AbilityGlyph({ week, color, size = 34, x, y }: { week: number; color: string; size?: number; x?: number; y?: number }) {
  const common = { fill: 'none', stroke: color, strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const shapes: Record<number, ReactNode> = {
    1: (
      <>
        <circle cx="16" cy="16" r="10" {...common} />
        <path d="M16 10v6l4 3" {...common} />
      </>
    ),
    2: (
      <>
        <circle cx="11" cy="13" r="4" {...common} />
        <circle cx="21" cy="13" r="4" {...common} />
        <path d="M5 25c1-4 4-6 6-6s5 2 5 6M16 25c0-4 3-6 5-6s5 2 6 6" {...common} />
      </>
    ),
    3: <path d="M16 5l10 11-10 11L6 16z M16 10v12" {...common} />,
    4: <path d="M6 9h20v12H14l-6 5v-5H6z" {...common} />,
    5: <path d="M16 5v15 M10 26h12 M9 15c0 6 3 9 7 9s7-3 7-9" {...common} />,
    6: <path d="M5 16h8l3-4 3 8 3-4h5" {...common} />,
    7: <path d="M16 5l3 7 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1z" {...common} />,
    8: (
      <>
        <circle cx="16" cy="13" r="7" {...common} />
        <path d="M12.5 13l2.5 2.5 4.5-5 M11 19l-3 8 5-2 3 3 M21 19l3 8-5-2-3 3" {...common} />
      </>
    ),
  };
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {shapes[week]}
    </svg>
  );
}
