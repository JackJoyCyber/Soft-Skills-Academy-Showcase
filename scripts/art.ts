// Art intake: validates the images in content/art/, trims and aligns transparent ones to the shared
// baseline, exports WebP at two sizes into public/art/ and returns the art manifest.
// Opaque images are kept whole and shown on a rounded backdrop card.
// Called by scripts/build-content.ts; outputs are cached by content hash, so unchanged files are skipped.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_FRAME, ART_EXPRESSIONS, parseArtName, type ArtImage, type ArtManifest } from '../shared/art.js';

/** Bump when processing changes, so cached outputs are rebuilt. */
const PIPELINE_VERSION = 1;
export const MIN_WIDTH = 1024;
export const MIN_HEIGHT = 1536;
/** A nominal figure filling 85% of the source height ends up filling this share of the frame. */
const NOMINAL_SOURCE_FILL = 0.85;
const TARGET_FILL = 0.93;
const MAX_FILL = 0.96;
/** Feet sit on this line, the same baseline the SVG placeholders use. */
const BASELINE = 540 / 560;
const ALPHA_THRESHOLD = 12;
const IGNORED = new Set(['readme.md', '.gitkeep', '.ds_store', 'thumbs.db']);

export interface ArtBuildResult {
  manifest: ArtManifest;
  errors: string[];
  warnings: string[];
  processed: number;
  cached: number;
}

interface Options {
  srcDir: string;
  outDir: string;
  /** Path prefix the outputs are served from. */
  publicPrefix?: string;
  characterIds: string[];
  coworkerIds: string[];
}

export async function buildArt({ srcDir, outDir, publicPrefix = '/art', characterIds, coworkerIds }: Options): Promise<ArtBuildResult> {
  const manifest: ArtManifest = { characters: {}, coworkers: {} };
  const errors: string[] = [];
  const warnings: string[] = [];
  let processed = 0;
  let cached = 0;
  const keep = new Set<string>();
  const seen = new Map<string, string>();

  const files = existsSync(srcDir) ? readdirSync(srcDir).filter((f) => !IGNORED.has(f.toLowerCase())).sort() : [];
  mkdirSync(outDir, { recursive: true });

  for (const file of files) {
    const parsed = parseArtName(file);
    if (!parsed) {
      errors.push(`${file}: name not recognized. Use char-{id}-s{stage}-{neutral|thinking|pleased}.png or cw-{id}-{conversation|office}.png`);
      continue;
    }
    const known = parsed.kind === 'character' ? characterIds : coworkerIds;
    if (!known.includes(parsed.id)) {
      errors.push(`${file}: unknown ${parsed.kind} id "${parsed.id}" (expected one of ${known.join(', ')})`);
      continue;
    }
    const key = parsed.kind === 'character' ? `char-${parsed.id}-s${parsed.stage}-${parsed.expression}` : `cw-${parsed.id}-${parsed.pose}`;
    if (seen.has(key)) {
      errors.push(`${file}: duplicates ${seen.get(key)}; keep only one`);
      continue;
    }
    seen.set(key, file);

    let image: ArtImage;
    try {
      const result = await processOne(join(srcDir, file), key, outDir, publicPrefix);
      if ('error' in result) {
        errors.push(`${file}: ${result.error}`);
        continue;
      }
      image = { ...result.image, file };
      result.outputs.forEach((o) => keep.add(o));
      if (result.cached) cached++;
      else processed++;
    } catch (e) {
      errors.push(`${file}: could not be read as an image (${(e as Error).message})`);
      continue;
    }

    if (parsed.kind === 'character') {
      const byStage = (manifest.characters[parsed.id] ??= {});
      (byStage[String(parsed.stage)] ??= {})[parsed.expression] = image;
    } else {
      (manifest.coworkers[parsed.id] ??= {})[parsed.pose] = image;
    }
  }

  for (const [id, byStage] of Object.entries(manifest.characters)) {
    for (const [stage, set] of Object.entries(byStage)) {
      if (set && !set.neutral) {
        const others = ART_EXPRESSIONS.filter((e) => set[e]).join(', ');
        warnings.push(`char-${id}-s${stage}: has ${others} but no neutral image, so this stage is not used until the neutral arrives`);
      }
    }
  }

  // Remove outputs that no longer correspond to a source file.
  for (const f of readdirSync(outDir)) {
    if (f.endsWith('.webp') && !keep.has(f)) rmSync(join(outDir, f));
  }

  return { manifest, errors, warnings, processed, cached };
}

type ProcessResult =
  | { error: string }
  | { image: Omit<ArtImage, 'file'>; outputs: string[]; cached: boolean };

async function processOne(path: string, key: string, outDir: string, prefix: string): Promise<ProcessResult> {
  const bytes = readFileSync(path);
  const hash = createHash('sha256').update(bytes).update(`v${PIPELINE_VERSION}`).digest('hex').slice(0, 10);
  const smName = `${key}.${hash}.sm.webp`;
  const lgName = `${key}.${hash}.lg.webp`;
  const outputs = [smName, lgName];
  const serve = (n: string) => `${prefix}/${n}`;

  const meta = await sharp(bytes).metadata();
  const width = meta.autoOrient?.width ?? meta.width ?? 0;
  const height = meta.autoOrient?.height ?? meta.height ?? 0;
  if (width < MIN_WIDTH || height < MIN_HEIGHT) {
    return { error: `${width} x ${height} px is too small; portrait images need at least ${MIN_WIDTH} x ${MIN_HEIGHT} px` };
  }
  if (height <= width) return { error: `${width} x ${height} px is not portrait; use a tall image showing the full body` };

  const transparent = meta.hasAlpha === true && !(await sharp(bytes).stats()).isOpaque;

  if (existsSync(join(outDir, smName)) && existsSync(join(outDir, lgName))) {
    const lgMeta = await sharp(join(outDir, lgName)).metadata();
    const aspect = round((lgMeta.width ?? 1) / (lgMeta.height ?? 1));
    return { image: { sm: serve(smName), lg: serve(lgName), mode: transparent ? 'cutout' : 'card', aspect }, outputs, cached: true };
  }

  if (!transparent) {
    // Opaque: keep the whole picture, scaled to the frame height; shown on a rounded backdrop card.
    for (const [name, h] of [[smName, ART_FRAME.height], [lgName, ART_FRAME.height * 2]] as const) {
      await sharp(bytes).rotate().resize({ height: h }).webp({ quality: 86 }).toFile(join(outDir, name));
    }
    return { image: { sm: serve(smName), lg: serve(lgName), mode: 'card', aspect: round(width / height) }, outputs, cached: false };
  }

  // Transparent: find the figure's bounding box from the alpha channel.
  const { data, info } = await sharp(bytes).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
  for (let y = 0; y < info.height; y++) {
    const row = y * info.width * 4;
    for (let x = 0; x < info.width; x++) {
      if (data[row + x * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { error: 'the image is completely transparent' };
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;

  for (const [name, factor] of [[smName, 1], [lgName, 2]] as const) {
    const W = ART_FRAME.width * factor;
    const H = ART_FRAME.height * factor;
    // Keep relative heights between characters: scale from the source frame, not the trimmed figure.
    let scale = (H * TARGET_FILL) / (info.height * NOMINAL_SOURCE_FILL);
    scale = Math.min(scale, (H * MAX_FILL) / bh, (W * 0.98) / bw);
    const rw = Math.max(1, Math.round(bw * scale));
    const rh = Math.max(1, Math.round(bh * scale));
    const figure = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .extract({ left: minX, top: minY, width: bw, height: bh })
      .resize(rw, rh)
      .png()
      .toBuffer();
    const top = Math.max(0, Math.round(H * BASELINE) - rh);
    await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: figure, left: Math.round((W - rw) / 2), top }])
      .webp({ quality: 88, alphaQuality: 100 })
      .toFile(join(outDir, name));
  }
  return { image: { sm: serve(smName), lg: serve(lgName), mode: 'cutout', aspect: round(ART_FRAME.width / ART_FRAME.height) }, outputs, cached: false };
}

const round = (n: number) => Math.round(n * 10000) / 10000;
