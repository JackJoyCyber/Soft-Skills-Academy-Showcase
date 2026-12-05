import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { buildArt } from '../scripts/art.js';
import { EMPTY_MANIFEST, parseArtName, resolveCharacterArt, resolveCoworkerArt, launchArtCoverage, type ArtImage, type ArtManifest } from '../shared/art.js';
import { ART } from '../shared/generated/art.js';
import { CONTENT } from '../shared/generated/content.js';

const img = (name: string): ArtImage => ({ file: `${name}.png`, sm: `/art/${name}.sm.webp`, lg: `/art/${name}.lg.webp`, mode: 'cutout', aspect: 0.5357 });

describe('art fallbacks', () => {
  const manifest: ArtManifest = {
    characters: {
      avery: {
        '1': { neutral: img('a1n'), thinking: img('a1t') },
        '2': { neutral: img('a2n') },
      },
      theo: { '1': { thinking: img('t1t') } }, // no neutral: stage not usable
    },
    coworkers: { priya: { conversation: img('pc') } },
  };

  it('uses the exact image when it exists', () => {
    const r = resolveCharacterArt(manifest, 'avery', 1, 'thinking');
    expect(r).toMatchObject({ kind: 'image', stageUsed: 1, expressionUsed: 'thinking', effect: null });
  });

  it('uses neutral plus an interface effect for a missing expression', () => {
    expect(resolveCharacterArt(manifest, 'avery', 1, 'pleased')).toMatchObject({ kind: 'image', expressionUsed: 'neutral', effect: 'pleased' });
    expect(resolveCharacterArt(manifest, 'avery', 2, 'thinking')).toMatchObject({ kind: 'image', stageUsed: 2, expressionUsed: 'neutral', effect: 'thinking' });
  });

  it('shows concerned as the neutral image plus the concern effect; the drawn character draws it itself', () => {
    expect(resolveCharacterArt(manifest, 'avery', 1, 'concerned')).toMatchObject({ kind: 'image', expressionUsed: 'neutral', effect: 'concerned' });
    expect(resolveCharacterArt(EMPTY_MANIFEST, 'avery', 1, 'concerned')).toEqual({ kind: 'placeholder', effect: null });
  });

  it('uses the nearest lower stage when a stage is missing', () => {
    const r = resolveCharacterArt(manifest, 'avery', 4, 'neutral');
    expect(r).toMatchObject({ kind: 'image', stageUsed: 2, effect: null });
    if (r.kind === 'image') expect(r.image.file).toBe('a2n.png');
  });

  it('falls back to the drawn SVG character with no usable image', () => {
    expect(resolveCharacterArt(manifest, 'theo', 1, 'thinking')).toEqual({ kind: 'placeholder', effect: null });
    expect(resolveCharacterArt(manifest, 'kai', 2, 'pleased')).toEqual({ kind: 'placeholder', effect: null });
  });

  it('coworker office pose falls back to conversation, then to a silhouette', () => {
    expect(resolveCoworkerArt(manifest, 'priya', 'office')?.file).toBe('pc.png');
    expect(resolveCoworkerArt(manifest, 'marcus', 'office')).toBeNull();
  });

  it('parses the agreed file names only', () => {
    expect(parseArtName('char-avery-s1-thinking.png')).toEqual({ kind: 'character', id: 'avery', stage: 1, expression: 'thinking' });
    expect(parseArtName('cw-priya-office.PNG')).toEqual({ kind: 'coworker', id: 'priya', pose: 'office' });
    expect(parseArtName('avery-final.png')).toBeNull();
    expect(parseArtName('char-avery-s5-neutral.png')).toBeNull();
    expect(parseArtName('char-avery-s1-concerned.png')).toBeNull();
  });

  it('the committed manifest matches the cast and counts 26 launch images', () => {
    const ids = CONTENT.cast.characters.map((c) => c.id);
    const cws = CONTENT.cast.coworkers.map((c) => c.id);
    expect(launchArtCoverage(ART, ids, cws).total).toBe(26);
    for (const id of Object.keys(ART.characters)) expect(ids).toContain(id);
  });
});

describe('art intake pipeline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssa-art-'));
  const src = join(dir, 'src');
  const out = join(dir, 'out');
  mkdirSync(src);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const ids = { characterIds: ['avery', 'theo'], coworkerIds: ['priya'] };

  /** A transparent portrait with an opaque "figure" rectangle placed off-centre. */
  async function figure(path: string, w: number, h: number, box: { left: number; top: number; width: number; height: number }) {
    const body = await sharp({ create: { width: box.width, height: box.height, channels: 4, background: { r: 43, g: 179, b: 168, alpha: 1 } } }).png().toBuffer();
    await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: body, left: box.left, top: box.top }])
      .png()
      .toFile(path);
  }

  it('trims, aligns and scales a transparent image to the shared frame and baseline', async () => {
    await figure(join(src, 'char-avery-s1-neutral.png'), 1536, 2048, { left: 200, top: 150, width: 500, height: 1740 });
    const r = await buildArt({ srcDir: src, outDir: out, ...ids });
    expect(r.errors).toEqual([]);
    const entry = r.manifest.characters.avery?.['1']?.neutral;
    expect(entry?.mode).toBe('cutout');
    const lg = await sharp(join(out, entry!.lg.replace('/art/', ''))).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
    expect([lg.info.width, lg.info.height]).toEqual([600, 1120]);
    // Find the bounding box of the output figure.
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (let y = 0; y < lg.info.height; y++)
      for (let x = 0; x < lg.info.width; x++)
        if (lg.data[(y * lg.info.width + x) * 4 + 3] > 128) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
    expect(Math.abs(maxY + 1 - 1080)).toBeLessThanOrEqual(2); // feet on the 540/560 baseline
    expect(Math.abs((minX + maxX) / 2 - 300)).toBeLessThanOrEqual(2); // centred horizontally
    expect(maxY - minY).toBeGreaterThan(900); // scaled up to fill the frame
  });

  it('keeps unchanged files cached and shows opaque images on a card', async () => {
    await sharp({ create: { width: 1024, height: 1536, channels: 3, background: '#E9ECEF' } }).png().toFile(join(src, 'cw-priya-office.png'));
    const r = await buildArt({ srcDir: src, outDir: out, ...ids });
    expect(r.errors).toEqual([]);
    expect(r.cached).toBe(1);
    expect(r.processed).toBe(1);
    expect(r.manifest.coworkers.priya?.office).toMatchObject({ mode: 'card', aspect: 0.6667 });
  });

  it('refuses badly named, unknown, undersized or landscape files and removes stale outputs', async () => {
    writeFileSync(join(src, 'README.md'), 'ignored');
    await figure(join(src, 'avery-final.png'), 1536, 2048, { left: 10, top: 10, width: 100, height: 100 });
    await figure(join(src, 'char-zed-s1-neutral.png'), 1536, 2048, { left: 10, top: 10, width: 100, height: 100 });
    await figure(join(src, 'char-theo-s1-neutral.png'), 600, 900, { left: 10, top: 10, width: 100, height: 100 });
    await figure(join(src, 'char-theo-s1-pleased.png'), 2048, 1536, { left: 10, top: 10, width: 100, height: 100 });
    rmSync(join(src, 'cw-priya-office.png'));
    const r = await buildArt({ srcDir: src, outDir: out, ...ids });
    expect(r.errors).toHaveLength(4);
    expect(r.errors.join('\n')).toMatch(/avery-final\.png: name not recognized/);
    expect(r.errors.join('\n')).toMatch(/unknown character id "zed"/);
    expect(r.errors.join('\n')).toMatch(/too small/);
    expect(r.errors.join('\n')).toMatch(/not portrait/);
    expect(readdirSync(out).filter((f) => f.startsWith('cw-priya'))).toEqual([]);
  });
});
