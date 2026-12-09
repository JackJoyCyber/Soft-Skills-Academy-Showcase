// Review sheets for visible growth (Stage 0.5): one per lesson (the pin and objects it adds) and one per level
// (the polish on the character and the upgrade in the office). Each shows before and after, a close-up, and
// the character as it reaches a Jitsi share at 720p (the lesson screen's figure scaled from 1080p, rendered at
// 1 device pixel per pixel). No server needed; saved as JPEG.
// Usage: npx tsx e2e/growth-sheets.tsx [outDir=docs/review/growth] [character=avery] [only, e.g. lesson-3 or level-5]
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import sharp from 'sharp';
import { SoftCharacter } from '../src/components/SoftCharacter';
import { AbilityGlyph } from '../src/components/AbilityGlyph';
import { deskUpgrades, OFFICE_FRONT, OfficeScene } from '../src/office/OfficeScene';
import { iso } from '../src/office/iso';
import { CONTENT } from '../shared/generated/content';
import { itemsPhrase, LESSON_ITEMS, LEVEL_POLISH } from '../shared/growth';

const OUT = resolve(process.argv[2] ?? 'docs/review/growth');
const WHO = process.argv[3] ?? 'avery';
const ONLY = process.argv[4];
mkdirSync(OUT, { recursive: true });
const cast = CONTENT.cast.characters;
const me = cast.find((c) => c.id === WHO)!;
const others = cast.filter((c) => c.id !== WHO && ['theo', 'elena', 'kai'].includes(c.id)).slice(0, 2);
const STAGE_NAME: Record<number, string> = { 1: 'New Hire', 2: 'Developing', 3: 'Capable', 4: 'Leader' };

// A perfect run: after N lessons, 140·N XP.
const levelAfter = (n: number) => CONTENT.progression.levels.filter((t) => 140 * n >= t).length;
const stageAfter = (n: number) => (n >= 8 ? 4 : n >= 5 ? 3 : n >= 2 ? 2 : 1);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

interface Look {
  id?: string;
  accent?: string;
  stage: number;
  pins: number[];
  level: number;
  mess?: number;
}
const svgOf = (l: Look, viewBox?: string) => {
  let m = renderToStaticMarkup(
    <SoftCharacter characterId={l.id ?? me.id} accent={l.accent ?? me.accent} stage={l.stage} pins={l.pins} level={l.level} mess={l.mess ?? 0} expression={l.mess === 3 ? 'concerned' : 'neutral'} still />,
  );
  if (viewBox) m = m.replace('viewBox="0 0 300 560"', `viewBox="${viewBox}"`);
  return m;
};
const cell = (title: string, body: string, w: number, h: number, note = '') =>
  `<figure style="width:${w}px"><div class="frame" style="width:${w}px;height:${h}px">${body}</div><figcaption><b>${title}</b>${note ? `<br>${note}` : ''}</figcaption></figure>`;

// Close-ups in the figure's own 300 x 560 frame.
const CROP = { items: '84 138 150 225', head: '92 8 116 150', feet: '88 468 124 84', upper: '70 20 160 340' };

/** The lesson screen's figure (760 px on a 1080p stage) as a 720p share shows it: 507 px tall, 1 px per px. */
async function jitsiPng(page: Page, looks: Look[]): Promise<string> {
  const w = Math.round(507 * (300 / 560));
  const html = `<body style="margin:0;background:#121b31;display:flex;gap:12px;padding:8px">${looks
    .map((l) => `<div style="width:${w}px;height:507px">${svgOf(l)}</div>`)
    .join('')}</body>`;
  await page.setViewportSize({ width: looks.length * (w + 12) + 8, height: 523 });
  await page.setContent(html);
  const buf = await page.screenshot({ type: 'png' });
  return `data:image/png;base64,${buf.toString('base64')}`;
}

// The office, cropped to where an upgrade appears (the people are left out so the furniture shows).
function officeSvg(level: number, crop: string): string {
  const scene = renderToStaticMarkup(<OfficeScene highlight={null} accent={me.accent} level={level} />)
    .replace('viewBox="0 0 1920 1080"', `viewBox="${crop}"`)
    .replace(/class="[^"]*"/, 'style="position:absolute;inset:0;width:100%;height:100%"');
  const front = renderToStaticMarkup(
    <svg viewBox={crop} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      {[...OFFICE_FRONT].map((f) => (
        <g key={f.key}>{f.node}</g>
      ))}
      {deskUpgrades(level)}
    </svg>,
  );
  return `<div style="position:relative;width:100%;height:100%">${scene}${front}</div>`;
}
const box = (pts: { x: number; y: number }[], pad = 40) => {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  return `${x0.toFixed(0)} ${y0.toFixed(0)} ${(Math.max(...xs) - x0 + pad).toFixed(0)} ${(Math.max(...ys) - y0 + pad).toFixed(0)}`;
};
const DESK = box([iso(8.6, 8.6, 0), iso(11.6, 8.6, 1.6), iso(11.6, 10.9, 0), iso(8.6, 10.9, 1.6), iso(11.6, 10.9, 1.4)], 30);
const LEFT_WALL = box([iso(0, 2.5, 0.8), iso(0, 4.0, 2.5), iso(0.4, 4.0, 0.8), iso(0, 2.5, 2.5)], 40);
const RIGHT_WALL = box([iso(7.2, 0, 0.9), iso(9.0, 0, 2.8), iso(7.2, 0.6, 0.9), iso(9.0, 0, 0.9)], 40);
const OFFICE_CROP: Record<number, string> = { 2: DESK, 3: DESK, 4: LEFT_WALL, 5: DESK, 6: RIGHT_WALL, 7: LEFT_WALL };

const CSS = `body{margin:0;padding:30px 36px;font:500 20px system-ui,sans-serif;color:#b4bdd0;
background:radial-gradient(1200px 700px at 20% 10%,rgba(74,123,234,.18),transparent 60%),linear-gradient(160deg,#101a30,#0a1020)}
h1{margin:0 0 4px;font-size:34px;color:#f4f6fb} p.sub{margin:0 0 18px;font-size:21px} h2{margin:14px 0 8px;font-size:22px;color:#f4f6fb}
.row{display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap} figure{margin:0} figcaption{margin-top:6px;font-size:18px;line-height:1.35}
figcaption b{color:#e8ecf5} .frame{position:relative;border-radius:16px;overflow:hidden;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08)}
.frame svg{display:block;width:100%;height:100%} .frame img{display:block}
.pin{display:flex;align-items:center;gap:14px;padding:14px 18px;border-radius:16px;background:rgba(255,255,255,.05)}`;

async function save(page: Page, name: string, title: string, sub: string, body: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><h1>${title}</h1><p class="sub">${sub}</p>${body}</body></html>`;
  await page.setViewportSize({ width: 1700, height: 900 });
  await page.setContent(html);
  // Trim the sheet to its content, so it reads at full size on a phone too.
  const wide = await page.evaluate(() => Math.ceil(Math.max(...[...document.body.querySelectorAll('.row > *, .pin > *, figure')].map((e) => e.getBoundingClientRect().right))) + 40);
  await page.setViewportSize({ width: Math.min(1700, Math.max(900, wide)), height: 900 });
  const png = await page.screenshot({ fullPage: true, type: 'png' });
  await sharp(png).jpeg({ quality: 84 }).toFile(`${OUT}/${name}.jpg`);
  console.log(`Saved ${OUT}/${name}.jpg`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const shot = await browser.newPage({ deviceScaleFactor: 1 });
const page = await browser.newPage({ deviceScaleFactor: 2 });

for (let n = 1; n <= 8; n++) {
  if (ONLY && ONLY !== `lesson-${n}`) continue;
  const w = CONTENT.curriculum.weeks.find((x) => x.week === n)!;
  const items = LESSON_ITEMS[n];
  const at = { stage: stageAfter(n), level: levelAfter(n) };
  const before: Look = { ...at, pins: upTo(n - 1) };
  const after: Look = { ...at, pins: upTo(n) };
  const jitsi = await jitsiPng(shot, [after, ...others.map((o) => ({ ...after, id: o.id, accent: o.accent }))]);
  const body = `
  <div class="row">
    ${cell('Before', svgOf(before), 300, 560, `${n - 1} ${n - 1 === 1 ? 'pin' : 'pins'}`)}
    ${cell('After', svgOf(after), 300, 560, `+ ${itemsPhrase(n)}`)}
    ${cell('Close-up, after', svgOf(after, CROP.items), 340, 510, 'Pins in the order earned')}
    <div style="display:flex;flex-direction:column;gap:16px">
      <div class="pin">${renderToStaticMarkup(
        <svg width="120" height="120" viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="56" fill="#e2b84a" stroke="#6e4f12" strokeWidth="3" />
          <circle cx="60" cy="60" r="48" fill={me.accent} />
          <AbilityGlyph week={n} color="#0b1120" size={78} x={21} y={21} weight={2.8} />
        </svg>,
      )}<div><b style="color:#f4f6fb;font-size:22px">${items.pin}</b><br>${w.ability} · the office pennant uses the same icon${items.objects.length ? `<br>With it: ${items.objects.join(', ').toLowerCase()}` : ''}</div></div>
      <div class="pin">${renderToStaticMarkup(
        <svg width="62" height="76" viewBox="0 0 62 76">
          <polygon points="0,0 62,0 62,76 31,62 0,76" fill={me.accent} />
          <AbilityGlyph week={n} color="#0b1120" size={40} x={11} y={12} />
        </svg>,
      )}<div>The pennant in the office (Week ${n}, ${w.locationLabel})</div></div>
    </div>
  </div>
  <h2>On a Jitsi share at 720p (the lesson screen's figure, actual size): ${[me, ...others].map((c) => c.defaultName).join(', ')}</h2>
  <div class="row"><img src="${jitsi}" style="width:${Math.round(507 * (300 / 560) + 12) * 3 + 8}px"></div>`;
  await save(
    page,
    `lesson-${n}`,
    `Week ${n} · ${w.ability}: ${itemsPhrase(n)}`,
    `${me.defaultName} after Week ${n} of a perfect run: Stage ${at.stage} (${STAGE_NAME[at.stage]}), Level ${at.level}. Before and after differ only by this lesson's items.`,
    body,
  );
}

const LEVEL_AT: Record<number, number> = { 2: 1, 3: 2, 4: 4, 5: 5, 6: 7, 7: 8 }; // lessons completed when a perfect run reaches it
const LEVEL_CROP: Record<number, keyof typeof CROP | null> = { 2: 'head', 3: 'upper', 4: 'items', 5: 'feet', 6: null, 7: null };
for (let lv = 2; lv <= 7; lv++) {
  if (ONLY && ONLY !== `level-${lv}`) continue;
  const n = LEVEL_AT[lv];
  const base = { stage: stageAfter(n), pins: upTo(n) };
  const before: Look = { ...base, level: lv - 1 };
  const after: Look = { ...base, level: lv };
  const behind: Look = { ...after, stage: Math.max(1, base.stage - 1), mess: 2 };
  const crop = LEVEL_CROP[lv];
  const polish = LEVEL_POLISH[lv];
  const jitsi = await jitsiPng(shot, [after, ...others.map((o) => ({ ...after, id: o.id, accent: o.accent }))]);
  const body = `
  <div class="row">
    ${cell(`Level ${lv - 1}`, svgOf(before), 300, 560)}
    ${cell(`Level ${lv}`, svgOf(after), 300, 560, `+ ${polish.character.toLowerCase()}`)}
    ${crop ? `<div class="row" style="gap:10px">${cell(`Level ${lv - 1}, close-up`, svgOf(before, CROP[crop]), 200, crop === 'feet' ? 136 : crop === 'head' ? 258 : crop === 'upper' ? 425 : 300)}${cell(`Level ${lv}, close-up`, svgOf(after, CROP[crop]), 200, crop === 'feet' ? 136 : crop === 'head' ? 258 : crop === 'upper' ? 425 : 300)}</div>` : ''}
    ${cell('Level ' + lv + ', behind (mess 2)', svgOf(behind), 300, 560, 'The behind look draws over the polish;<br>pins and objects stay')}
  </div>
  <h2>In the office: ${polish.office.toLowerCase()}</h2>
  <div class="row">
    ${cell(`Level ${lv - 1}`, officeSvg(lv - 1, OFFICE_CROP[lv]), 620, 380)}
    ${cell(`Level ${lv}`, officeSvg(lv, OFFICE_CROP[lv]), 620, 380, `+ ${polish.office.toLowerCase()}`)}
  </div>
  <h2>On a Jitsi share at 720p (the lesson screen's figure, actual size)</h2>
  <div class="row"><img src="${jitsi}" style="width:${Math.round(507 * (300 / 560) + 12) * 3 + 8}px"></div>`;
  await save(
    page,
    `level-${lv}`,
    `Level ${lv}: ${polish.character.toLowerCase()} · ${polish.office.toLowerCase()}`,
    `${me.defaultName} when a perfect run reaches Level ${lv} (after Week ${n}: Stage ${base.stage}, ${STAGE_NAME[base.stage]}). Level upgrades follow the team's current XP.`,
    body,
  );
}
await browser.close();
