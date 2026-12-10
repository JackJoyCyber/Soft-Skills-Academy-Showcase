// Draws a character or coworker from the art manifest, falling back to the drawn SVG characters.
// Missing expressions show the neutral image plus a small interface effect; missing stages use
// the nearest lower stage (rules in shared/art.ts). Every image shares the drawn figure's
// 300 x 560 frame and baseline, so swapping art never moves the layout.
// The team characters (ten looks) are drawn by SoftCharacter (finished soft-3D style with its own
// expressions and motion); the coworkers (Priya, Marcus, Dana) are drawn by it too, each in their own
// outfit (COWORKER_LOOKS). An unknown coworker id falls back to a neutral silhouette.
import { resolveCharacterArt, resolveCoworkerArt, type ArtEffect, type ArtImage, type CoworkerPose, type Reaction } from '../../shared/art';
import { ART } from '../../shared/generated/art';
import { CONTENT } from '../../shared/generated/content';
import { pinWeeks } from '../../shared/growth';
import type { TeamProgressSummary } from '../../shared/types';
import type { SignatureIcon } from '../../shared/constants';
import { CharacterFigure } from './CharacterFigure';
import { SoftCharacter, hasSoftLook, type Action, type Cue } from './SoftCharacter';

interface Props {
  characterId: string;
  accent: string;
  stage?: number;
  expression?: Reaction;
  className?: string;
  title?: string;
  /** Show a flat silhouette in the character's accent colour (style frame, not-yet-introduced characters). */
  silhouette?: boolean;
  /** One-shot movement for the drawn figure (nod at lock-in, cheer or ponder at the reveal). Images ignore it. */
  cue?: Cue | null;
  /** How far the look is from where it should be, 0–3 (drawn figure; images show the concern effect). */
  mess?: number;
  /** Office pose of the drawn figure (images keep their standing pose). */
  seated?: boolean;
  action?: Action;
  /** Weeks whose pin and objects the character wears (shared/growth.ts); drawn figure only. */
  pins?: readonly number[];
  /** Team level, for the level polish (drawn figure only). */
  level?: number;
  /** Emblems of the schools completed: one sleeve patch each (Academy Stage 3; drawn figure only). */
  signatures?: readonly SignatureIcon[];
}

/** The growth a team's character shows: pins from the abilities in its current record, polish from its level. */
export function growthOf(progress: TeamProgressSummary | null | undefined): { pins: number[]; level: number; signatures: SignatureIcon[] } {
  return {
    pins: pinWeeks(CONTENT.curriculum.weeks, progress?.abilities),
    level: progress?.level ?? 1,
    // Academy Stage 3: a patch per completed school.
    signatures: (progress?.signatures ?? []).map((s) => s.icon),
  };
}

export function CharacterArt({ characterId, accent, stage = 1, expression = 'neutral', className = '', title, silhouette, cue, mess = 0, seated, action, pins, level, signatures }: Props) {
  const soft = hasSoftLook(characterId);
  const label = title ?? 'Character';
  if (silhouette) {
    return (
      <div className={`relative ${className}`} data-art="silhouette">
        {soft ? (
          <SoftCharacter characterId={characterId} accent={accent} stage={stage} silhouette={accent} className="h-full w-full" title={label} />
        ) : (
          <CharacterFigure characterId={characterId} accent={accent} silhouette={accent} className="h-full w-full" title={label} />
        )}
      </div>
    );
  }
  const r = resolveCharacterArt(ART, characterId, stage, expression);
  const effect = r.effect ?? (mess > 0 && r.kind === 'image' ? 'concerned' : null);
  return (
    <div
      className={`relative ${className}`}
      style={{ containerType: 'size' }}
      data-art={r.kind === 'image' ? `image:${r.image.file}` : 'placeholder'}
      data-effect={effect ?? ''}
      data-rough={mess > 0 || undefined}
    >
      {r.kind === 'image' ? (
        <ArtImg image={r.image} label={label} accent={accent} />
      ) : soft ? (
        <SoftCharacter characterId={characterId} accent={accent} stage={stage} expression={expression} cue={cue} mess={mess} seated={seated} action={action} pins={pins} level={level} signatures={signatures} className="h-full w-full" title={label} />
      ) : (
        <CharacterFigure
          characterId={characterId}
          accent={accent}
          stage={stage}
          expression={expression === 'concerned' ? 'neutral' : expression}
          className="h-full w-full"
          title={label}
        />
      )}
      <Effect effect={effect} />
    </div>
  );
}

export function CoworkerArt({ coworkerId, accent, pose, className = '', title, seated, action }: { coworkerId: string; accent: string; pose: CoworkerPose; className?: string; title?: string; seated?: boolean; action?: Action }) {
  const image = resolveCoworkerArt(ART, coworkerId, pose);
  const label = title ?? 'Coworker';
  return (
    <div className={`relative ${className}`} data-art={image ? `image:${image.file}` : hasSoftLook(coworkerId) ? 'placeholder' : 'silhouette'}>
      {image ? (
        <ArtImg image={image} label={label} accent={accent} />
      ) : hasSoftLook(coworkerId) ? (
        <SoftCharacter characterId={coworkerId} accent={accent} seated={seated} action={action} className="h-full w-full" title={label} />
      ) : (
        <CharacterFigure characterId={coworkerId} accent={accent} silhouette="#5b6884" className="h-full w-full" title={label} />
      )}
    </div>
  );
}

function ArtImg({ image, label, accent }: { image: ArtImage; label: string; accent: string }) {
  if (image.mode === 'card') {
    return (
      <div className="absolute inset-0 flex items-end justify-center pb-[2%]">
        <img
          src={image.lg}
          alt={label}
          draggable={false}
          className="max-h-[96%] max-w-full rounded-[8%] object-contain shadow-2xl"
          style={{ aspectRatio: String(image.aspect), border: `3px solid ${accent}66`, background: '#E9ECEF' }}
        />
      </div>
    );
  }
  return (
    <>
      <div
        className="pointer-events-none absolute bottom-[1%] left-1/2 h-[6%] w-[62%] -translate-x-1/2 rounded-[50%]"
        style={{ background: 'radial-gradient(closest-side, rgba(0,0,0,0.45), transparent)' }}
      />
      <img src={image.lg} srcSet={`${image.sm} 300w, ${image.lg} 600w`} sizes="600px" alt={label} draggable={false} className="relative h-full w-full object-contain" />
    </>
  );
}

/** Interface reactions used when an expression has no image of its own. */
function Effect({ effect }: { effect: ArtEffect }) {
  if (!effect) return null;
  if (effect === 'concerned') {
    return (
      <>
        <div className="effect-concern-pulse pointer-events-none absolute inset-x-[8%] inset-y-[2%] rounded-[40%]" />
        <Bubble className="text-[#ffd27a]">hmm</Bubble>
      </>
    );
  }
  if (effect === 'thinking') {
    return (
      <Bubble className="text-ink">
        <span className="effect-dots inline-flex gap-[0.18em]">
          <i />
          <i />
          <i />
        </span>
      </Bubble>
    );
  }
  return (
    <div className="pointer-events-none absolute right-[8%] top-[4%] h-[16%] w-[34%]" aria-hidden="true">
      <svg viewBox="0 0 100 50" className="effect-sparkle h-full w-full">
        <path d="M30 5l4 12 12 4-12 4-4 12-4-12-12-4 12-4z" fill="#ffd27a" />
        <path d="M72 18l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z" fill="#fff4d6" />
      </svg>
    </div>
  );
}

function Bubble({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`effect-bubble pointer-events-none absolute right-[4%] top-[3%] rounded-full border border-white/20 bg-[#0b1120]/85 px-[0.7em] py-[0.25em] text-[4.5cqh] font-bold ${className}`}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}
