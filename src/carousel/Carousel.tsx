// Genuine rotating ring of the team characters, 1 to 10 of them (2.5D: positions, scale and
// depth computed from one rotation value). Arrows, wheel, drag and clicks all turn the same ring.
import { animate, type AnimationPlaybackControls } from 'motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterArt, growthOf } from '../components/CharacterArt';
import { paletteHex } from '../lib/content';
import type { TeamCard } from '../../shared/types';

const BASE_Y = 900;

const mod = (a: number, n: number) => ((a % n) + n) % n;
const wrapOffset = (o: number, n: number) => mod(o + n / 2, n) - n / 2;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface CarouselHandle {
  step: (dir: 1 | -1) => void;
}

interface Props {
  teams: TeamCard[];
  selectedTeamId: number;
  onSelect: (teamId: number) => void;
  onOpen: (teamId: number) => void;
  register?: (h: CarouselHandle) => void;
  /** During a session the ring stays on the session team. */
  locked?: boolean;
  cx?: number;
  radius?: number;
  /** Style frame: draw every character except this one as an accent-coloured silhouette. */
  silhouetteExcept?: string;
}

export function Carousel({ teams, selectedTeamId, onSelect, onOpen, register, locked = false, cx = 960, radius = 600, silhouetteExcept }: Props) {
  const CX = cx;
  const ordered = [...teams].sort((a, b) => a.id - b.id);
  const N = Math.max(1, ordered.length);
  // A wider ring when it holds more than five, so neighbours keep their space.
  const RADIUS = N > 5 ? radius * 1.1 : radius;
  const [rot, setRot] = useState(() => Math.max(0, ordered.findIndex((t) => t.id === selectedTeamId)));
  const rotRef = useRef(rot);
  // Where the ring is heading. Quick repeated presses build on this, not on the
  // mid-animation position, so two fast presses always move two places.
  const targetRef = useRef(rot);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  const drag = useRef<{ x: number; rot: number; moved: boolean } | null>(null);
  const lastWheel = useRef(0);
  const wasDrag = useRef(false);

  const animateTo = useCallback((target: number) => {
    targetRef.current = target;
    anim.current?.stop();
    if (prefersReducedMotion()) {
      rotRef.current = target;
      setRot(target);
      return;
    }
    anim.current = animate(rotRef.current, target, {
      type: 'spring',
      stiffness: 150,
      damping: 24,
      onUpdate: (v) => {
        rotRef.current = v;
        setRot(v);
      },
    });
  }, []);

  const goToIndex = useCallback(
    (index: number) => {
      const base = targetRef.current;
      const diff = Math.round(wrapOffset(index - mod(base, N), N));
      animateTo(base + diff);
      onSelect(ordered[mod(index, N)].id);
    },
    [animateTo, onSelect, ordered, N],
  );

  const step = useCallback(
    (dir: 1 | -1) => {
      if (locked) return;
      const target = targetRef.current + dir;
      animateTo(target);
      onSelect(ordered[mod(target, N)].id);
    },
    [animateTo, onSelect, ordered, locked, N],
  );

  useEffect(() => register?.({ step }), [register, step]);

  // Follow selection changes made elsewhere (a session starting, a team added or removed).
  const teamKey = ordered.map((t) => t.id).join(',');
  useEffect(() => {
    const current = mod(targetRef.current, N);
    if (ordered[current]?.id !== selectedTeamId) {
      const idx = ordered.findIndex((t) => t.id === selectedTeamId);
      if (idx >= 0) {
        const base = targetRef.current;
        animateTo(base + Math.round(wrapOffset(idx - mod(base, N), N)));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTeamId, teamKey]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (locked || e.button !== 0) return;
    anim.current?.stop();
    drag.current = { x: e.clientX, rot: rotRef.current, moved: false };
    wasDrag.current = false;
    // Capture only once a drag starts, so plain clicks still reach the character buttons.
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (!drag.current.moved && Math.abs(dx) > 6) {
      drag.current.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (!drag.current.moved) return;
    const v = drag.current.rot - dx / 380;
    rotRef.current = v;
    targetRef.current = Math.round(v);
    setRot(v);
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    const moved = drag.current.moved;
    wasDrag.current = moved;
    drag.current = null;
    if (moved) {
      const target = Math.round(rotRef.current);
      animateTo(target);
      onSelect(ordered[mod(target, N)].id);
    } else if (rotRef.current !== targetRef.current) {
      animateTo(targetRef.current); // a click interrupted a turn: finish it
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    if (locked) return;
    const now = performance.now();
    if (now - lastWheel.current < 320) return;
    const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(d) < 4) return;
    lastWheel.current = now;
    step(d > 0 ? 1 : -1);
  };

  const frontIndex = mod(Math.round(rot), N);

  return (
    <div
      className="absolute inset-0 touch-none select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      data-testid="carousel"
      aria-roledescription="carousel"
    >
      {/* floor ring */}
      <div
        className="pointer-events-none absolute rounded-[50%]"
        style={{
          left: CX - RADIUS - 80,
          top: BASE_Y - 120,
          width: (RADIUS + 80) * 2,
          height: 240,
          background: 'radial-gradient(closest-side, rgba(255,255,255,0.10), rgba(255,255,255,0.02) 70%, transparent)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      />
      {ordered.map((t, i) => {
        const off = wrapOffset(i - rot, N);
        const angle = (off * 2 * Math.PI) / N;
        const depth = Math.cos(angle);
        const t01 = (depth + 1) / 2;
        const scale = 0.42 + 0.58 * Math.pow(t01, 1.3);
        const x = CX + Math.sin(angle) * RADIUS;
        const y = BASE_Y - (1 - t01) * 150;
        const isFront = i === frontIndex;
        // With more than five teams only the front five show; the rest fade out behind the ring.
        const shown = N > 5 ? Math.min(1, Math.max(0, (depth + 0.3) / 0.6)) : 1;
        const accent = paletteHex(t.paletteKey);
        const outOfSession = locked && !t.inSession;
        const dimmed = !isFront;
        return (
          <div
            key={t.id}
            className="absolute"
            style={{
              left: x,
              top: y,
              zIndex: Math.round(t01 * 100),
              transform: `translate(-50%, -100%) scale(${scale})`,
              transformOrigin: 'bottom center',
              opacity: (0.4 + 0.6 * t01) * shown,
              visibility: shown < 0.02 ? 'hidden' : undefined,
              filter: dimmed ? `brightness(${0.55 + 0.45 * t01}) saturate(${0.7 + 0.3 * t01})` : undefined,
            }}
            data-testid={`carousel-item-${t.id}`}
            data-front={isFront ? 'true' : 'false'}
            aria-hidden={shown < 0.02 ? true : undefined}
          >
            <button
              type="button"
              className="focus-ring block cursor-pointer rounded-3xl"
              aria-label={`${t.teamName}: ${t.characterName}`}
              onClick={() => {
                if (wasDrag.current) return;
                if (isFront) onOpen(t.id);
                else if (!locked) goToIndex(i);
              }}
            >
              <div
                className="pointer-events-none absolute left-1/2 top-[38%] -translate-x-1/2 rounded-full"
                style={{ width: 420, height: 420, background: `radial-gradient(closest-side, ${accent}55, transparent)`, opacity: isFront ? 1 : 0.4 }}
              />
              <CharacterArt
                characterId={t.characterId}
                accent={accent}
                stage={t.progress?.stage ?? 1}
                mess={t.progress?.mess ?? 0}
                {...growthOf(t.progress)}
                expression={t.progress?.mess === 3 ? 'concerned' : isFront ? 'pleased' : 'neutral'}
                className="relative h-[600px] w-[320px]"
                title={`${t.characterName}, ${t.teamName}`}
                silhouette={silhouetteExcept !== undefined && t.characterId !== silhouetteExcept}
              />
            </button>
            <div className="mt-2 text-center">
              <div className="text-[34px] font-bold leading-tight text-ink">{t.characterName}</div>
              <div className="text-[24px] font-semibold" style={{ color: accent }}>
                {t.teamName}
              </div>
              {outOfSession && <div className="mt-1 text-[22px] text-ink-faint">Not in today's session</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
