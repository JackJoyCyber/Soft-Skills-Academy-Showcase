// Review sheets of the drawn characters (no server needed): every expression at Stage 1 and
// Stage 2 for one character, or every look, five to a row; `growth` shows one character at Stages 1–4
// tidy and rough; `rough` shows every look in the rough look; `setback` plays two missed-answer stories
// for a Capable team through the real rules (lookFor) to show how the look drops and comes back;
// `coworkers` shows Priya, Marcus and Dana in all four expressions.
// Rendered still (no motion), saved as PNG.
// Usage: npx tsx e2e/character-sheet.tsx [avery|all|growth|rough|setback|coworkers] [outDir=test-results/characters] [character]
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SoftCharacter } from '../src/components/SoftCharacter';
import { CONTENT } from '../shared/generated/content';
import { lookFor, type Outcome } from '../shared/progression';

const WHO = process.argv[2] ?? 'avery';
const OUT = resolve(process.argv[3] ?? 'test-results/characters');
mkdirSync(OUT, { recursive: true });
const EXPRESSIONS = ['neutral', 'thinking', 'pleased', 'concerned'] as const;
const STAGE_NAME: Record<number, string> = { 1: 'Stage 1 · New Hire', 2: 'Stage 2 · Developing', 3: 'Stage 3 · Capable', 4: 'Stage 4 · Leader' };

const growthId = process.argv[4] ?? 'avery';
const chars = CONTENT.cast.characters.filter((c) => WHO === 'all' || WHO === 'rough' || c.id === (WHO === 'growth' || WHO === 'setback' ? growthId : WHO));
const figure = (id: string, accent: string, stage: number, e: (typeof EXPRESSIONS)[number], label: string, mess = 0) =>
  `<figure><div class="f">${renderToStaticMarkup(<SoftCharacter characterId={id} accent={accent} stage={stage} expression={e} mess={mess} still />)}</div><figcaption>${label}</figcaption></figure>`;

const rows =
  WHO === 'coworkers'
    ? CONTENT.cast.coworkers.map(
        (c) => `<h2>${c.name} · ${c.role}</h2><div class="row">${EXPRESSIONS.map((e) => figure(c.id, c.accent, 1, e, e)).join('')}</div>`,
      )
    : WHO === 'growth'
    ? (
        [
          ['growth by stage, at rest', 'neutral', 0],
          ['growth by stage, pleased', 'pleased', 0],
          ['two or more steps behind, at rest', 'neutral', 2],
          ['right after a miss', 'concerned', 3],
        ] as const
      ).map(
        ([title, e, mess]) =>
          `<h2>${chars[0].defaultName} · ${title}</h2><div class="row">${[1, 2, 3, 4].map((st) => figure(chars[0].id, chars[0].accent, st, e, STAGE_NAME[st], mess)).join('')}</div>`,
      )
    : WHO === 'rough'
    ? [0, 5].map((from) => `<h2>Rough look · Stage 2</h2><div class="row">${chars.slice(from, from + 5).map((c) => figure(c.id, c.accent, 2, 'concerned', c.defaultName, 3)).join('')}</div>`)
    : WHO === 'setback'
    ? [
        { title: 'One miss (Capable team)', story: [['On pace', []], ['Miss', ['miss']], ['Then a strongest move', ['miss', 'hit']], ['2 in a row: back on pace', ['miss', 'hit', 'hit']]] },
        { title: 'Two misses (Capable team)', story: [['Miss, miss', ['miss', 'miss']], ['Then a strongest move', ['miss', 'miss', 'hit']], ['2 in a row: 1 step back', ['miss', 'miss', 'hit', 'hit']], ['4 in a row: back on pace', ['miss', 'miss', 'hit', 'hit', 'hit', 'hit']]] },
      ].map(({ title, story }) => {
        const prefix: Outcome[] = Array(15).fill('hit'); // five approved lessons, all strongest moves
        const cells = (story as [string, Outcome[]][]).map(([label, o]) => {
          const look = lookFor(CONTENT.progression, [...prefix, ...o], 5);
          return figure(chars[0].id, chars[0].accent, look.stage, look.mess === 3 ? 'concerned' : 'neutral', `${label} · ${look.stageName}`, look.mess);
        });
        return `<h2>${chars[0].defaultName} · ${title}</h2><div class="row">${cells.join('')}</div>`;
      })
    : WHO === 'all'
    ? [1, 2].flatMap((stage) =>
        [0, 5].map((from) => `<h2>${STAGE_NAME[stage]}</h2><div class="row">${chars.slice(from, from + 5).map((c) => figure(c.id, c.accent, stage, 'neutral', c.defaultName)).join('')}</div>`),
      )
    : [1, 2].map((stage) => `<h2>${chars[0].defaultName} · ${STAGE_NAME[stage]}</h2><div class="row">${EXPRESSIONS.map((e) => figure(chars[0].id, chars[0].accent, stage, e, e)).join('')}</div>`);

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:28px 36px;font:600 22px system-ui,sans-serif;color:#b4bdd0;
background:radial-gradient(1200px 700px at 20% 10%,rgba(74,123,234,.18),transparent 60%),linear-gradient(160deg,#101a30,#0a1020)}
h2{margin:6px 0 4px;font-size:24px;color:#f4f6fb} .row{display:flex;gap:18px;margin-bottom:18px}
figure{margin:0;text-align:center;width:340px} .f svg{width:340px;height:635px;display:block} figcaption{margin-top:4px}
</style></head><body>${rows.join('')}</body></html>`;
const file = `${OUT}/${WHO}.html`;
writeFileSync(file, html);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: WHO === 'all' || WHO === 'rough' ? 1880 : 1520, height: 800 }, deviceScaleFactor: 2 });
await page.goto(`file://${file}`);
await page.screenshot({ path: `${OUT}/${WHO}.png`, fullPage: true });
await browser.close();
console.log(`Saved ${OUT}/${WHO}.png`);
