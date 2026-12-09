// The drawn soft-3D characters: one shared base, only skin and hair vary; expressions, stage
// outfits, motion and silhouettes render as the stage expects.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SoftCharacter, LOOKS, COWORKER_LOOKS } from '../src/components/SoftCharacter';
import { CharacterArt, CoworkerArt } from '../src/components/CharacterArt';
import { CONTENT } from '../shared/generated/content';

const EXPRESSIONS = ['neutral', 'thinking', 'pleased', 'concerned'] as const;
const draw = (props: Parameters<typeof SoftCharacter>[0]) => renderToStaticMarkup(<SoftCharacter {...props} />);
/** The figure with skin and hair colours removed, to compare the shared base. */
function base(id: string, stage: number, expression: (typeof EXPRESSIONS)[number]) {
  const svg = draw({ characterId: id, accent: '#2bb3a8', stage, expression, still: true });
  const legs = svg.slice(0, svg.indexOf('<g transform="rotate'));
  const body = svg.slice(svg.indexOf('data-part="body"'), svg.lastIndexOf('<g transform="rotate'));
  return (legs + body).replace(/style="[^"]*"/, '').replace(/#[0-9a-f]{6}/gi, '').replace(/id="[^"]+"|url\(#[^)]+\)/g, '');
}

describe('drawn characters', () => {
  it('draws every team character in the cast', () => {
    for (const c of CONTENT.cast.characters) expect(LOOKS[c.id], c.id).toBeDefined();
  });

  it('draws all four expressions at every stage, and they differ', () => {
    for (const id of Object.keys(LOOKS))
      for (const stage of [1, 2, 3, 4]) {
        const svgs = EXPRESSIONS.map((e) => draw({ characterId: id, accent: '#2bb3a8', stage, expression: e }));
        svgs.forEach((s, i) => expect(s).toContain(`data-expression="${EXPRESSIONS[i]}"`));
        expect(new Set(svgs).size).toBe(4);
      }
  });

  it('shares one body and outfit: everything below the head is identical apart from skin colour', () => {
    for (const stage of [1, 2]) {
      const avery = base('avery', stage, 'neutral');
      expect(avery.length).toBeGreaterThan(3000);
      for (const id of Object.keys(LOOKS)) expect(base(id, stage, 'neutral'), id).toBe(avery);
    }
  });

  it('grows visibly by stage in clothing and carried items; worn objects come with lessons, not stages', () => {
    const at = (stage: number) => draw({ characterId: 'avery', accent: '#2bb3a8', stage });
    const [s1, s2, s3, s4] = [at(1), at(2), at(3), at(4)];
    expect(new Set([s1, s2, s3, s4]).size).toBe(4);
    expect(s2).toContain('#34485c'); // jacket
    expect(s1).not.toContain('#34485c');
    // Stage 0.5: the watch, headset, pen, star pin and pocket square are lesson items now
    for (const s of [s1, s2, s3, s4])
      for (const part of ['watch', 'headset', 'pen', 'pocket-square', 'pin']) expect(s).not.toContain(`data-part="${part}"`);
    expect(s4).not.toContain('leader-pin');
  });

  it('looks rough after a miss: hair, face and clothes, with stubble only on the looks that shave', () => {
    for (const id of ['avery', 'theo', 'noor', 'leo']) {
      const tidy = draw({ characterId: id, accent: '#2bb3a8', stage: 2 });
      const rough = draw({ characterId: id, accent: '#2bb3a8', stage: 2, mess: 3 });
      expect(tidy).not.toContain('rough');
      for (const part of ['rough-hair', 'rough-face', 'rough-clothes', 'stress', 'stain', 'coffee', 'frazzle', 'spill', 'lace']) expect(rough).toContain(`data-part="${part}"`);
      expect(rough).toContain('data-rough="true"');
      expect(rough).toContain('data-mess="3"');
    }
    const dots = (id: string, mess = 3) => (draw({ characterId: id, accent: '#2bb3a8', mess }).match(/r="0.85"/g) ?? []).length;
    expect(dots('leo')).toBeGreaterThan(50);
    expect(dots('leo', 2)).toBeGreaterThan(50);
    expect(dots('leo', 1)).toBe(0);
    expect(dots('avery')).toBe(0);
    // a silhouette never looks rough
    expect(draw({ characterId: 'avery', accent: '#2bb3a8', mess: 3, silhouette: '#222' })).not.toContain('rough');
  });

  it('gets tidier as the team catches up: further behind, then one step behind', () => {
    const behind = draw({ characterId: 'theo', accent: '#2bb3a8', stage: 2, mess: 2 });
    for (const part of ['rough-hair', 'rough-face', 'rough-clothes', 'coffee', 'papers', 'lace']) expect(behind).toContain(`data-part="${part}"`);
    for (const part of ['stress', 'stain', 'frazzle', 'spill']) expect(behind).not.toContain(`data-part="${part}"`);
    const oneStep = draw({ characterId: 'theo', accent: '#2bb3a8', stage: 2, mess: 1 });
    for (const part of ['rough-hair', 'rough-face', 'rough-clothes']) expect(oneStep).toContain(`data-part="${part}"`);
    for (const part of ['stress', 'stain', 'coffee', 'papers', 'lace', 'frazzle']) expect(oneStep).not.toContain(`data-part="${part}"`);
    expect((oneStep.match(/r="0.85"/g) ?? []).length).toBe(0); // no stubble yet
    const hairPaths = (svg: string) => (svg.match(/data-part="rough-hair"[\s\S]*?<\/g>/)?.[0].match(/<path/g) ?? []).length;
    expect(hairPaths(oneStep)).toBeLessThan(hairPaths(behind));
    expect(hairPaths(behind)).toBeLessThan(hairPaths(draw({ characterId: 'theo', accent: '#2bb3a8', stage: 2, mess: 3 })));
  });

  it('dresses up stage by stage, with a glow once Capable and on pace', () => {
    const at = (stage: number, mess = 0) => draw({ characterId: 'avery', accent: '#2bb3a8', stage, mess });
    expect(at(1)).not.toContain('data-part="shirt-collar"');
    expect(at(2)).not.toContain('data-part="shirt-collar"');
    for (const part of ['shirt-collar', 'tablet', 'glow']) expect(at(3)).toContain(`data-part="${part}"`);
    for (const part of ['shirt-collar', 'tie', 'portfolio', 'glow']) expect(at(4)).toContain(`data-part="${part}"`);
    expect(at(4)).not.toContain('data-part="tablet"');
    // behind: no glow, a popped collar and a swung tie
    const behind = at(4, 2);
    expect(behind).not.toContain('data-part="glow"');
    expect(behind).toContain('data-part="popped-collar"');
    expect(behind).toMatch(/data-part="tie" transform="translate\(0 8\) rotate\(16/);
  });

  it('moves (blink, breathing, sway) unless still or a silhouette', () => {
    const live = draw({ characterId: 'kai', accent: '#8a63d2' });
    for (const c of ['char-sway', 'char-breathe', 'char-blink']) expect(live).toContain(c);
    const still = draw({ characterId: 'kai', accent: '#8a63d2', still: true });
    const sil = draw({ characterId: 'kai', accent: '#8a63d2', silhouette: '#8a63d2' });
    for (const s of [still, sil]) expect(s).not.toMatch(/char-(sway|breathe|blink)/);
    expect(sil).toContain('feFlood');
  });

  it('plays a cue once: nod at lock-in, cheer or ponder at the reveal', () => {
    expect(draw({ characterId: 'sam', accent: '#4a7bea', cue: { kind: 'nod', id: '1' } })).toContain('char-nod');
    expect(draw({ characterId: 'sam', accent: '#4a7bea', cue: { kind: 'cheer', id: '2' } })).toContain('char-cheer');
    expect(draw({ characterId: 'sam', accent: '#4a7bea', cue: { kind: 'ponder', id: '3' } })).toContain('char-ponder');
    expect(draw({ characterId: 'sam', accent: '#4a7bea' })).not.toMatch(/char-(nod|cheer|ponder)/);
  });

  it('is what CharacterArt shows without generated images, concerned included, with no extra effect', () => {
    const html = renderToStaticMarkup(<CharacterArt characterId="elena" accent="#d9576b" expression="concerned" />);
    expect(html).toContain('data-art="placeholder"');
    expect(html).toContain('data-effect=""');
    expect(html).toContain('data-figure="soft"');
    expect(html).toContain('data-expression="concerned"');
  });

  it('draws each coworker in their own outfit, never behind and with no glow', () => {
    for (const c of CONTENT.cast.coworkers) expect(COWORKER_LOOKS[c.id], c.id).toBeDefined();
    const cw = (id: string, extra: Partial<Parameters<typeof SoftCharacter>[0]> = {}) => draw({ characterId: id, accent: '#2E8B57', still: true, ...extra });
    const [priya, marcus, dana] = ['priya', 'marcus', 'dana'].map((id) => cw(id));
    expect(new Set([priya, marcus, dana]).size).toBe(3);
    expect(priya).toContain('#2d5a48'); // deep green knit blazer
    expect(priya).toContain('data-part="tablet"');
    expect(marcus).toContain('data-part="reading-glasses"');
    expect(marcus).toContain('data-part="laptop"');
    expect(marcus).toContain('data-part="age-lines"');
    expect(dana).toContain('data-part="phone"');
    for (const svg of [priya, marcus, dana]) {
      expect(svg).not.toContain('data-part="glow"');
      expect(svg).not.toContain('data-part="headset"');
      expect(svg).not.toContain('data-part="leader-pin"');
    }
    // Stage and mess are a team's: a coworker looks the same whatever is passed.
    expect(cw('priya', { stage: 4, mess: 3 })).toBe(priya);
    // Four expressions, all different.
    expect(new Set((['neutral', 'thinking', 'pleased', 'concerned'] as const).map((e) => cw('dana', { expression: e }))).size).toBe(4);
  });

  it('shows the drawn coworker in CoworkerArt until a coworker image arrives', () => {
    const html = renderToStaticMarkup(<CoworkerArt coworkerId="marcus" accent="#B7472A" pose="office" />);
    expect(html).toContain('data-art="placeholder"');
    expect(html).toContain('data-figure="soft"');
    expect(renderToStaticMarkup(<CoworkerArt coworkerId="nobody" accent="#B7472A" pose="office" />)).toContain('data-art="silhouette"');
  });
});
