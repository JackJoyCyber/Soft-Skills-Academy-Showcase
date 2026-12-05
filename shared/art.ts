// Art manifest: which generated images exist, and how the app falls back when one is missing.
// The manifest itself is written by scripts/art.ts (run by `npm run content`) from the files in
// content/art/, so adding or replacing art never needs a code change.

export const ART_EXPRESSIONS = ['neutral', 'thinking', 'pleased'] as const;
export type ArtExpression = (typeof ART_EXPRESSIONS)[number];
/** Reactions the app can show. "concerned" never has its own image: neutral plus an effect. */
export type Reaction = ArtExpression | 'concerned';

export const COWORKER_POSES = ['conversation', 'office'] as const;
export type CoworkerPose = (typeof COWORKER_POSES)[number];

export const ART_STAGES = [1, 2, 3, 4] as const;

/** Output frame shared with the SVG placeholders (300 x 560), so swapping art never moves layout. */
export const ART_FRAME = { width: 300, height: 560 } as const;

export interface ArtImage {
  /** Source file in content/art/. */
  file: string;
  /** Served paths, small (300 x 560 frame) and large (600 x 1120 frame). */
  sm: string;
  lg: string;
  /** cutout: transparent, trimmed and aligned to the shared baseline. card: opaque, shown on a rounded backdrop card. */
  mode: 'cutout' | 'card';
  /** Output width / height (cutouts always match ART_FRAME). */
  aspect: number;
}

export interface ArtManifest {
  characters: Record<string, Partial<Record<string, Partial<Record<ArtExpression, ArtImage>>>>>;
  coworkers: Record<string, Partial<Record<CoworkerPose, ArtImage>>>;
}

export const EMPTY_MANIFEST: ArtManifest = { characters: {}, coworkers: {} };

export type ArtEffect = 'thinking' | 'pleased' | 'concerned' | null;

export type ResolvedArt =
  | { kind: 'image'; image: ArtImage; stageUsed: number; expressionUsed: ArtExpression; effect: ArtEffect }
  | { kind: 'placeholder'; effect: ArtEffect };

/**
 * Character art for a team's visual stage and a reaction.
 * - A stage counts as available when its neutral image exists; a missing stage uses the nearest lower one.
 * - A missing expression uses that stage's neutral image plus the matching interface effect.
 * - "concerned" always uses neutral plus the concern effect.
 * - With no image at any stage up to the requested one, the drawn SVG character shows every expression
 *   itself, "concerned" included, so no effect is added.
 */
export function resolveCharacterArt(manifest: ArtManifest, characterId: string, stage: number, reaction: Reaction): ResolvedArt {
  const byStage = manifest.characters[characterId] ?? {};
  for (let s = Math.min(Math.max(1, Math.floor(stage)), 4); s >= 1; s--) {
    const set = byStage[String(s)];
    if (!set?.neutral) continue;
    if (reaction !== 'concerned' && reaction !== 'neutral' && set[reaction]) {
      return { kind: 'image', image: set[reaction]!, stageUsed: s, expressionUsed: reaction, effect: null };
    }
    return { kind: 'image', image: set.neutral, stageUsed: s, expressionUsed: 'neutral', effect: reaction === 'neutral' ? null : reaction };
  }
  return { kind: 'placeholder', effect: null };
}

/** Coworker art: the office pose falls back to the conversation pose, then to a neutral silhouette. */
export function resolveCoworkerArt(manifest: ArtManifest, coworkerId: string, pose: CoworkerPose): ArtImage | null {
  const set = manifest.coworkers[coworkerId] ?? {};
  return set[pose] ?? (pose === 'office' ? set.conversation : undefined) ?? null;
}

export type ParsedArtName =
  | { kind: 'character'; id: string; stage: number; expression: ArtExpression }
  | { kind: 'coworker'; id: string; pose: CoworkerPose };

export const ART_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg'] as const;

/** Parses `char-{id}-s{stage}-{expression}.png` and `cw-{id}-{pose}.png`. Returns null for any other name. */
export function parseArtName(file: string): ParsedArtName | null {
  const lower = file.toLowerCase();
  const ch = /^char-([a-z]+)-s([1-4])-(neutral|thinking|pleased)\.(png|webp|jpe?g)$/.exec(lower);
  if (ch) return { kind: 'character', id: ch[1], stage: Number(ch[2]), expression: ch[3] as ArtExpression };
  const cw = /^cw-([a-z]+)-(conversation|office)\.(png|webp|jpe?g)$/.exec(lower);
  if (cw) return { kind: 'coworker', id: cw[1], pose: cw[2] as CoworkerPose };
  return null;
}

/** The five launch characters. The extra looks (for teams 6–10) are drawn only; art for them is optional. */
export const LAUNCH_CHARACTER_IDS = ['avery', 'theo', 'sam', 'elena', 'kai'];

/** How many of the 26 launch images (Revision 2 §6) are present. */
export function launchArtCoverage(manifest: ArtManifest, characterIds: string[], coworkerIds: string[]) {
  let present = 0;
  let total = 0;
  for (const id of characterIds.filter((c) => LAUNCH_CHARACTER_IDS.includes(c))) {
    for (const e of ART_EXPRESSIONS) {
      total++;
      if (manifest.characters[id]?.['1']?.[e]) present++;
    }
    total++;
    if (manifest.characters[id]?.['2']?.neutral) present++;
  }
  for (const id of coworkerIds) {
    for (const p of COWORKER_POSES) {
      total++;
      if (manifest.coworkers[id]?.[p]) present++;
    }
  }
  return { present, total };
}
