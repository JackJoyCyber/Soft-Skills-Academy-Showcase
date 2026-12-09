import type { ReactNode } from 'react';

// One icon per week's ability, used everywhere the ability shows: the office pennant, the team card's ability
// slots, the lesson screens and the pin the character wears (shared/growth.ts): 1 hourglass, 2 linked hands,
// 3 chess knight, 4 microphone, 5 anchor, 6 balance scales, 7 star, 8 rosette. Bold strokes on a 32 × 32 grid
// so they still read when small (`weight` thickens them further for the pins).
export function AbilityGlyph({ week, color, size = 34, x, y, weight = 2.4 }: { week: number; color: string; size?: number; x?: number; y?: number; weight?: number }) {
  const common = { fill: 'none', stroke: color, strokeWidth: weight, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const solid = { fill: color, stroke: 'none' };
  const shapes: Record<number, ReactNode> = {
    // Hourglass: two caps, the glass, sand settling at the bottom.
    1: (
      <>
        <path d="M8 5h16 M8 27h16 M10.5 5 C10.5 11 15 13 15 16 C15 19 10.5 21 10.5 27 M21.5 5 C21.5 11 17 13 17 16 C17 19 21.5 21 21.5 27" {...common} />
        <path d="M12.5 25.6 L16 21.8 L19.5 25.6Z" {...solid} />
      </>
    ),
    // Linked hands: two cuffs and a handshake.
    2: (
      <>
        <path d="M2.5 13.5 L7.5 13.5 L7.5 22.5 L2.5 22.5 M29.5 13.5 L24.5 13.5 L24.5 22.5 L29.5 22.5" {...common} />
        <path d="M7.5 15 L13 12 C14.5 11.3 16 11.5 17.5 12.5 L24.5 17 M24.5 20 L18.5 23.5 C17 24.3 15.5 24 14 23 L7.5 19" {...common} />
        <path d="M12.5 15.5 L17 19 M15.5 14.5 L20 18" {...common} strokeWidth={weight * 0.75} />
      </>
    ),
    // Chess knight on a base.
    3: (
      <>
        <path d="M8.5 27h15" {...common} />
        <path d="M11 27 C11 22.5 13.5 20.5 16 18.5 C13 18.5 10 19.5 9.5 17.5 C9 15.5 12 12.5 14 10.5 L14 5.5 L17 8.3 C22 8.8 24 13.5 23.2 19 C22.8 22 22 24.5 22 27" {...common} />
        <circle cx="16.8" cy="12.6" r={weight * 0.55} {...solid} />
      </>
    ),
    // Desk microphone: capsule, cradle and stand.
    4: (
      <>
        <rect x="12" y="3.5" width="8" height="14" rx="4" {...common} />
        <path d="M7.5 13.5c0 5 3.8 8.5 8.5 8.5s8.5-3.5 8.5-8.5 M16 22v5 M10.5 27h11" {...common} />
      </>
    ),
    // Anchor.
    5: (
      <>
        <circle cx="16" cy="6.5" r="3" {...common} />
        <path d="M16 9.5v18 M10.5 13.5h11" {...common} />
        <path d="M5.5 18.5c0 5 4.5 9 10.5 9s10.5-4 10.5-9 M3.5 21l2-3 3 1.8 M28.5 21l-2-3-3 1.8" {...common} />
      </>
    ),
    // Balance scales.
    6: (
      <>
        <path d="M16 5.5v21 M10.5 27h11 M5.5 9h21" {...common} />
        <path d="M5.5 9 L2.5 18 M5.5 9 L8.5 18 M26.5 9 L23.5 18 M26.5 9 L29.5 18" {...common} strokeWidth={weight * 0.75} />
        <path d="M2 18h7c0 3-7 3-7 0Z M23 18h7c0 3-7 3-7 0Z" {...common} />
      </>
    ),
    7: <path d="M16 4l3.4 7.3 7.9 1-5.8 5.4 1.5 7.9L16 21.7l-7 3.9 1.5-7.9-5.8-5.4 7.9-1z" {...common} />,
    // Rosette: a medal with two ribbon tails.
    8: (
      <>
        <circle cx="16" cy="12.5" r="7.5" {...common} />
        <path d="M12.6 12.8l2.4 2.4 4.4-4.8 M11.5 19 L8.5 27.5 L13 25.6 L15 28.5 L16.5 20 M20.5 19 L23.5 27.5 L19 25.6 L17 28.5" {...common} />
      </>
    ),
  };
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" overflow="visible">
      {shapes[week]}
    </svg>
  );
}
