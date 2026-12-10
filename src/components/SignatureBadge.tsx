import type { SignatureIcon } from '../../shared/constants';
import { SignatureGlyph } from './SignatureGlyph';

// A school's signature item as the sleeve patch the character wears (Academy Stage 3): navy shield, gold
// stitching, the school's emblem. `earned` false draws it dimmed, as the item still to earn.
export function SignatureBadge({ icon, size = 64, earned = true, testId }: { icon: SignatureIcon; size?: number; earned?: boolean; testId?: string }) {
  const shield = 'M4 4 L36 4 L36 22 C36 32 26 38 20 42 C14 38 4 32 4 22Z';
  return (
    <svg viewBox="0 0 40 46" width={size} height={(size * 46) / 40} aria-hidden data-testid={testId} data-earned={earned} data-icon={icon} style={{ opacity: earned ? 1 : 0.38 }}>
      <path d={shield} fill={earned ? '#1b2a4a' : '#1b2233'} stroke={earned ? '#d9b04a' : '#8a93a8'} strokeWidth="2.6" strokeLinejoin="round" />
      <path d={shield} fill="none" stroke={earned ? '#f3dc8f' : '#8a93a8'} strokeWidth="0.9" strokeDasharray="2.2 1.8" transform="translate(20 22) scale(0.82) translate(-20 -22)" />
      <SignatureGlyph icon={icon} color={earned ? '#f1cf6b' : '#a9b2c6'} size={24} x={8} y={8.5} weight={2.8} />
    </svg>
  );
}
