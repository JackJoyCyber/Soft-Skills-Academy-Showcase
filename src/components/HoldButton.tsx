// Press and hold to confirm important actions, so a stray click never triggers them.
import { useRef, useState, type ReactNode } from 'react';

export const HOLD_MS = 800;

export function HoldButton({ children, onConfirm, label, className = '', testId, disabled }: { children: ReactNode; onConfirm: () => void; label: string; className?: string; testId?: string; disabled?: boolean }) {
  const [progress, setProgress] = useState(0);
  const start = useRef<number | null>(null);
  const raf = useRef<number | null>(null);

  const tick = () => {
    if (start.current === null) return;
    const p = Math.min(1, (performance.now() - start.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      stop();
      onConfirm();
    } else raf.current = requestAnimationFrame(tick);
  };
  const begin = () => {
    if (start.current !== null) return;
    start.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  };
  const stop = () => {
    start.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    setProgress(0);
  };

  return (
    <button
      type="button"
      title={`${label}: press and hold`}
      data-testid={testId}
      disabled={disabled}
      className={`focus-ring relative overflow-hidden ${className}`}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          begin();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') stop();
      }}
    >
      <span className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${progress * 100}%` }} />
      <span className="relative">{children}</span>
      <span className="sr-only"> (press and hold)</span>
    </button>
  );
}
