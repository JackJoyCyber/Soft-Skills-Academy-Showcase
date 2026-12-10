import type { ReactNode } from 'react';
import type { SignatureIcon } from '../../shared/constants';

// The emblem on a school's signature item (Academy Stage 3; chosen per school in Admin → Organization &
// Academy): laurel, compass, book, shield, star, key. Bold strokes on a 32 × 32 grid like the ability glyphs,
// so they still read on the sleeve patch.
export const SIGNATURE_LABEL: Record<SignatureIcon, string> = {
  laurel: 'Laurel',
  compass: 'Compass',
  book: 'Open book',
  shield: 'Shield',
  star: 'Star',
  key: 'Key',
};

export function SignatureGlyph({ icon, color, size = 34, x, y, weight = 2.4 }: { icon: SignatureIcon; color: string; size?: number; x?: number; y?: number; weight?: number }) {
  const common = { fill: 'none', stroke: color, strokeWidth: weight, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const solid = { fill: color, stroke: 'none' };
  const shapes: Record<SignatureIcon, ReactNode> = {
    // Two laurel branches meeting under a small star.
    laurel: (
      <>
        <path d="M14 27 C7 24 4.5 17 6.5 9 M18 27 C25 24 27.5 17 25.5 9" {...common} />
        <path d="M6.2 13 L10 14.5 M6.5 18.5 L10.5 19 M9 23.5 L12.5 22.5 M25.8 13 L22 14.5 M25.5 18.5 L21.5 19 M23 23.5 L19.5 22.5" {...common} strokeWidth={weight * 0.85} />
        <circle cx="16" cy="8.5" r={weight * 1.1} {...solid} />
      </>
    ),
    // A compass: the ring and a needle pointing north.
    compass: (
      <>
        <circle cx="16" cy="16" r="11.5" {...common} />
        <path d="M16 6.5 L19.5 16 L16 25.5 L12.5 16Z" {...common} strokeWidth={weight * 0.8} />
        <path d="M16 6.5 L19.5 16 L12.5 16Z" {...solid} />
      </>
    ),
    // An open book.
    book: (
      <>
        <path d="M16 9 C12.5 6.5 7.5 6.5 4 8 L4 25 C7.5 23.5 12.5 23.5 16 26 C19.5 23.5 24.5 23.5 28 25 L28 8 C24.5 6.5 19.5 6.5 16 9Z" {...common} />
        <path d="M16 9 L16 26" {...common} />
      </>
    ),
    // A shield with a check mark.
    shield: (
      <>
        <path d="M16 4 L26 8 C26 17 22.5 23.5 16 28 C9.5 23.5 6 17 6 8Z" {...common} />
        <path d="M11 16 L14.8 19.8 L21.5 12.5" {...common} />
      </>
    ),
    // A five-pointed star.
    star: <path d="M16 3.5 L19.6 11.6 L28.4 12.4 L21.8 18.3 L23.7 27 L16 22.4 L8.3 27 L10.2 18.3 L3.6 12.4 L12.4 11.6Z" {...common} />,
    // A key.
    key: (
      <>
        <circle cx="10.5" cy="16" r="6" {...common} />
        <path d="M16.5 16 L28 16 M24 16 L24 21 M28 16 L28 20" {...common} />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} x={x} y={y} aria-hidden data-signature-icon={icon}>
      {shapes[icon]}
    </svg>
  );
}
