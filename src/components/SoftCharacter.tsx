// The team characters (ten looks), drawn in SVG as finished "soft 3D" illustrations (art bible, Revision 2
// §6–7): rounded volumes, key light from the upper left, soft fill, a faint cool rim light from
// behind on the right, ambient shadow under the jaw, nose, hair and clothing folds, no outlines.
//
// One shared base: every character has the same body, face, proportions, expressions and stage
// outfits; only skin tone and hair (style, colour, facial hair) vary (LOOKS below).
// Stage 1 (New Hire): knit cardigan over a tee, sneakers, spiral notebook clutched to the chest,
// visitor badge, a nervous resting face. Stage 2 (Developing): overshirt jacket with accent piping,
// team lanyard, notebook under one arm, a relaxed face. Stage 3 (Capable): navy blazer with lapels over
// a pale blue collared shirt, brown leather shoes, a tablet, a sure smile and a cool glow. Stage 4
// (Leader): charcoal suit, white shirt and accent tie, polished black shoes, leather portfolio, a team
// badge at the hip, chin up, a warm golden glow. Cheeks get rosier with each stage.
//
// Visible growth (shared/growth.ts): each completed lesson adds its ability pin (the week's glyph, the
// office pennant's too) and its objects: W1 wristwatch, W3 pocket pen, W4 headset, W7 pocket square, W8
// gold team badge (`pins`). Each level adds polish (`level`): L2 tidier hair, L3 straighter posture, L4
// brighter badge ribbon, L5 polished shoes, L6 confident stance, L7 a subtle glow in the team colour.
// The behind look draws over the polish (and puts the glow out) but never removes a pin or an object.
//
// Behind the point path (`mess`, shared/progression.ts messFor): 1 one step behind (loose strands,
// shirt tail out, crooked badge or tie, slightly tired eyes, colour draining); 2 further behind (the
// whole tangle of hair, stubble on the looks that shave, heavy lids and dark circles, a flat mouth,
// coffee on the shirt, misbuttoned cardigan or a jacket hanging crooked, a popped collar, papers
// spilling out, an untied lace, wrinkled trousers, a slump); 3 right after a miss (also a cowlick,
// sweat, a worried face, ketchup and mustard on the shirt, a spill on the trousers and a frazzled
// scribble over the head). No glow while behind.
//
// Built-in motion (CSS in styles.css, all switched off under prefers-reduced-motion): blinking,
// breathing and a slow idle sway; one-shot cues: a nod when a choice is locked in, and at the
// reveal a small hop (strongest move) or a thoughtful head tilt (any other move).
//
// Frame: 300 x 560, feet on y = 540, centre line x = 150 (shared with processed art).
import { useId, type CSSProperties, type ReactNode } from 'react';
import { AbilityGlyph } from './AbilityGlyph';
import { SignatureGlyph } from './SignatureGlyph';
import type { SignatureIcon } from '../../shared/constants';
import { limb, type P } from './svgShapes';

export type Expression = 'neutral' | 'thinking' | 'pleased' | 'concerned';
export type CueKind = 'nod' | 'cheer' | 'ponder';
export type Action = 'typing' | 'tablet' | 'phone' | 'point';
export interface Cue {
  kind: CueKind;
  /** Changes for every new cue, so the same kind can play again. */
  id: string;
}

type HairStyle = 'puff' | 'wavy' | 'asym' | 'curls' | 'lowbun' | 'long' | 'locs' | 'headscarf' | 'crop' | 'sidepart' | 'buzz';

export interface SoftLook {
  skin: string;
  hair: string;
  hairLight: string;
  hairStyle: HairStyle;
  /** A lock of a second colour at the front (Elena's silver streak). */
  streak?: string;
  facialHair?: 'beard' | 'stubble';
  beard?: string;
  /** Small cuffs on the locs. */
  cuffs?: string;
  freckles?: boolean;
  /** Shows stubble in the rough look (mess 2 and 3). */
  shaves?: boolean;
  /** Fine lines on the forehead and at the eyes (an older face). */
  age?: boolean;
}

/**
 * A coworker's own outfit (Revision 2 §7). Coworkers don't grow, fall behind or glow: they always
 * wear this, whatever stage or mess level is passed.
 */
export interface Dress {
  /** A blazer over a top, or a button-down shirt with the sleeves rolled up and no jacket. */
  cut: 'blazer' | 'shirt';
  jacket: string;
  top: string;
  /** A collared shirt; otherwise a crew-neck knit top. */
  collar: boolean;
  trousers: string;
  shoes: string;
  carry: 'tablet' | 'laptop' | 'none';
  lanyard?: boolean;
  /** A phone in the free hand. */
  phone?: boolean;
  /** Reading glasses hooked on the shirt front. */
  readingGlasses?: boolean;
}

/** The three coworkers in the lessons, drawn on the same base as the team characters. */
export const COWORKER_LOOKS: Record<string, SoftLook & { dress: Dress }> = {
  // Priya Shah, team lead: early 40s, sleek low bun, knit blazer, lanyard (deep green).
  priya: {
    skin: '#b47650', hair: '#1a1313', hairLight: '#4a3936', hairStyle: 'lowbun',
    dress: { cut: 'blazer', jacket: '#2d5a48', top: '#efe7d8', collar: false, trousers: '#2b2f3a', shoes: '#1c1e26', carry: 'tablet', lanyard: true },
  },
  // Marcus Bell, senior systems engineer: mid-50s, short grey beard, button-down shirt with rolled
  // sleeves, reading glasses hooked on the collar (rust).
  marcus: {
    skin: '#eac2a3', hair: '#9c9ea3', hairLight: '#d2d4d8', hairStyle: 'crop', facialHair: 'beard', beard: '#b4b5b8', age: true,
    dress: { cut: 'shirt', jacket: '#000000', top: '#dbe5f0', collar: true, trousers: '#4a4537', shoes: '#5a3823', carry: 'laptop', readingGlasses: true },
  },
  // Dana Okafor, client success manager: mid-30s, close-cropped hair, smart-casual jacket over a
  // fine-knit top, phone in hand (sky blue).
  dana: {
    skin: '#4e2f20', hair: '#120d0b', hairLight: '#3d2f28', hairStyle: 'buzz',
    dress: { cut: 'blazer', jacket: '#3a4a5f', top: '#cfe2f2', collar: false, trousers: '#262d3d', shoes: '#2a211d', carry: 'none', phone: true },
  },
};

/** Skin and hair per character; everything else is shared. */
export const LOOKS: Record<string, SoftLook> = {
  avery: { skin: '#8a5536', hair: '#1f1612', hairLight: '#4a3a30', hairStyle: 'puff' },
  theo: { skin: '#f0c8a4', hair: '#d4ab55', hairLight: '#f4dc98', hairStyle: 'wavy', facialHair: 'beard', beard: '#b4843e', shaves: true },
  sam: { skin: '#e9c6a2', hair: '#1d1c25', hairLight: '#4a4858', hairStyle: 'asym' },
  elena: { skin: '#c98d61', hair: '#2e1c14', hairLight: '#5a3e2e', hairStyle: 'curls', streak: '#a6a9b0' },
  kai: { skin: '#9c6440', hair: '#19130f', hairLight: '#43342a', hairStyle: 'lowbun', facialHair: 'stubble', shaves: true },
  // Extra looks for teams 6-10.
  maya: { skin: '#f2d0b0', hair: '#17141c', hairLight: '#4c4858', hairStyle: 'long' },
  jordan: { skin: '#5e3a26', hair: '#1b1310', hairLight: '#4e3628', hairStyle: 'locs', cuffs: '#d9b45a' },
  // For the headscarf, hair and hairLight are the scarf's colours.
  noor: { skin: '#d9a47c', hair: '#6d4c63', hairLight: '#987590', hairStyle: 'headscarf' },
  leo: { skin: '#f4d5c0', hair: '#b4532a', hairLight: '#e48a55', hairStyle: 'crop', freckles: true, shaves: true },
  ravi: { skin: '#a86e47', hair: '#15100d', hairLight: '#43372f', hairStyle: 'sidepart', facialHair: 'beard', beard: '#1a1410', shaves: true },
};

export function hasSoftLook(characterId: string): boolean {
  return characterId in LOOKS || characterId in COWORKER_LOOKS;
}

// ---------- colour ----------
function rgb(c: string): [number, number, number] {
  const n = parseInt(c.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
/** Highlights lean warm (key light), shadows lean cool violet (sky fill), as in soft 3D renders. */
const lit = (c: string, t: number) => mix(c, '#fff4e4', t);
const dim = (c: string, t: number) => mix(c, '#1c1633', t);
const RIM = '#bfe0ff';

// ---------- shared outfit colours ----------
const TEE = '#f1ede6';
const KNIT = '#c9bca6';
const TROUSERS = '#2b3450';
const SNEAKER = '#f3f4f7';
const SOLE = '#c7ccd8';
const JACKET = '#34485c';

/** Collects gradients and clip paths while the figure is built, then renders them once. */
class Defs {
  items = new Map<string, ReactNode>();
  constructor(readonly uid: string) {}
  private add(id: string, node: () => ReactNode) {
    if (!this.items.has(id)) this.items.set(id, node());
    return `url(#${id})`;
  }
  /** Rounded volume lit from the upper left. */
  soft(c: string, strength = 1) {
    const id = `${this.uid}s${c.slice(1)}${Math.round(strength * 10)}`;
    return this.add(id, () => (
      <radialGradient key={id} id={id} cx="0.4" cy="0.32" r="0.82" fx="0.3" fy="0.2">
        <stop offset="0" stopColor={lit(c, 0.15 * strength)} />
        <stop offset="0.5" stopColor={c} />
        <stop offset="1" stopColor={dim(c, 0.28 * strength)} />
      </radialGradient>
    ));
  }
  /** Long, cylindrical volume (limbs, trouser legs) lit from the left. */
  tube(c: string) {
    const id = `${this.uid}t${c.slice(1)}`;
    return this.add(id, () => (
      <linearGradient key={id} id={id} x1="0" y1="0.2" x2="1" y2="0.35">
        <stop offset="0" stopColor={lit(c, 0.12)} />
        <stop offset="0.38" stopColor={c} />
        <stop offset="1" stopColor={dim(c, 0.38)} />
      </linearGradient>
    ));
  }
  /** Cool rim light on the right-hand edge (used as a stroke clipped to the shape). */
  rim() {
    const id = `${this.uid}rim`;
    return this.add(id, () => (
      <linearGradient key={id} id={id} x1="0" y1="0" x2="1" y2="0.15">
        <stop offset="0.7" stopColor={RIM} stopOpacity="0" />
        <stop offset="1" stopColor={RIM} stopOpacity="0.75" />
      </linearGradient>
    ));
  }
  /** Soft ambient shadow / glow blob. */
  blob(c: string) {
    const id = `${this.uid}b${c.slice(1)}`;
    return this.add(id, () => (
      <radialGradient key={id} id={id}>
        <stop offset="0" stopColor={c} stopOpacity="1" />
        <stop offset="0.55" stopColor={c} stopOpacity="0.45" />
        <stop offset="1" stopColor={c} stopOpacity="0" />
      </radialGradient>
    ));
  }
  clip(name: string, d: string, evenodd = false) {
    const id = `${this.uid}c${name}`;
    this.add(id, () => (
      <clipPath key={id} id={id}>
        <path d={d} clipRule={evenodd ? 'evenodd' : undefined} />
      </clipPath>
    ));
    return `url(#${id})`;
  }
}

const SHADOW = '#140e2a';

/** A shaded shape: volume gradient, optional inner shading, and the cool rim light on its right edge. */
function vol(D: Defs, name: string, d: string, fill: string, opts: { rim?: number; inner?: ReactNode; tube?: boolean; strength?: number; evenodd?: boolean } = {}) {
  const needsClip = opts.inner || opts.rim !== 0;
  const clip = needsClip ? D.clip(name, d, opts.evenodd) : undefined;
  return (
    <g key={name}>
      <path d={d} fill={opts.tube ? D.tube(fill) : D.soft(fill, opts.strength)} fillRule={opts.evenodd ? 'evenodd' : undefined} />
      {needsClip && (
        <g clipPath={clip}>
          {opts.inner}
          {opts.rim !== 0 && <path d={d} fill="none" stroke={D.rim()} strokeWidth={(opts.rim ?? 1) * 3} opacity="0.32" />}
        </g>
      )}
    </g>
  );
}

/** Ambient occlusion or glow ellipse. */
function blob(D: Defs, cx: number, cy: number, rx: number, ry: number, opacity: number, color = SHADOW, rotate = 0) {
  return (
    <ellipse
      key={`${cx}-${cy}-${rx}-${color}`}
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      fill={D.blob(color)}
      opacity={opacity}
      transform={rotate ? `rotate(${rotate} ${cx} ${cy})` : undefined}
    />
  );
}

/** A bumpy closed outline around an ellipse (curls, coils, puffs). */
function cloud(cx: number, cy: number, rx: number, ry: number, n: number, bump: number, phase = 0): string {
  const pt = (a: number, k: number): P => [cx + (rx + k) * Math.cos(a), cy + (ry + k) * Math.sin(a)];
  let d = '';
  for (let i = 0; i <= n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    const p = pt(a, 0);
    if (i === 0) d = `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    else {
      const am = phase + ((i - 0.5) / n) * Math.PI * 2;
      const c = pt(am, bump * 2.2);
      d += ` Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    }
  }
  return `${d}Z`;
}

/** Deterministic scatter for hair texture. */
function scatter(seed: number, n: number, inside: (x: number, y: number) => boolean, box: [number, number, number, number]): P[] {
  const out: P[] = [];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; out.length < n && i < n * 20; i++) {
    const x = box[0] + rnd() * (box[2] - box[0]);
    const y = box[1] + rnd() * (box[3] - box[1]);
    if (inside(x, y)) out.push([x, y]);
  }
  return out;
}

// ---------- proportions ----------
// The head, torso and arms are drawn in their own coordinates and fitted onto long legs: the upper
// body is scaled to UPPER (the crotch at y 390 lands on y 330, shoulders a little broader than the
// scale alone), and the head is scaled again on its neck so the figure stands about six and a half heads tall.
const UPPER_FIT = 'translate(150 330) scale(0.86 0.82) translate(-150 -390)';
/** How far the upper body drops when sitting (seat height instead of standing hips). */
const SEAT_DROP = 86;
const HEAD_FIT = 'translate(150 157) scale(0.81 0.85) translate(-150 -158)';

// ---------- head geometry ----------
const HEAD = 'M150 54 C177 54 195 73 195 101 C195 121 191 134 183 144 C174 154 162 159 150 159 C138 159 126 154 117 144 C109 134 105 121 105 101 C105 73 123 54 150 54Z';
const EYE_Y = 111;
const EYES: [number, number] = [131, 169];

interface Face {
  tilt: number;
  drop: number;
  gaze: P;
  lid: number;
  smileEyes: boolean;
  wide: number;
  brows: [P[], P[]];
  mouth: 'soft' | 'open' | 'pressed' | 'worried' | 'smile' | 'small' | 'flat';
  blush: number;
}

function faceFor(expression: Expression): Face {
  const mirror = (pts: P[]): P[] => pts.map(([x, y]) => [300 - x, y]);
  switch (expression) {
    case 'thinking': {
      const left: P[] = [[140, 96], [130, 94.5], [119.5, 96.5]];
      const right: P[] = [[160, 91.5], [170, 85], [181, 88.5]];
      return { tilt: 4, drop: 0, gaze: [3.4, -4.2], lid: 2.6, smileEyes: false, wide: 0, brows: [left, right], mouth: 'pressed', blush: 0.1 };
    }
    case 'pleased': {
      const left: P[] = [[140, 92.5], [130, 87.5], [119.5, 90.5]];
      return { tilt: -3, drop: 0, gaze: [0.4, 0.4], lid: 1.5, smileEyes: true, wide: 0, brows: [left, mirror(left)], mouth: 'open', blush: 0.34 };
    }
    case 'concerned': {
      const left: P[] = [[141, 89.5], [131, 90.5], [120.5, 95]];
      return { tilt: -2.5, drop: 2, gaze: [-0.6, 0.8], lid: 0, smileEyes: false, wide: 0.8, brows: [left, mirror(left)], mouth: 'worried', blush: 0.08 };
    }
    default: {
      const left: P[] = [[140, 94], [130, 90.5], [119.5, 93.5]];
      return { tilt: 0, drop: 0, gaze: [0.6, 0.2], lid: 1.6, smileEyes: false, wide: 0, brows: [left, mirror(left)], mouth: 'soft', blush: 0.14 };
    }
  }
}

/**
 * The face as the character grows or falls behind. On pace, the resting face gains confidence by
 * stage (a nervous New Hire, a relaxed Developing, a sure smile and a higher chin from Capable up)
 * and the cheeks get rosier. Behind, the colour drains, the lids get heavy and, right after a miss,
 * the resting face turns worried whatever it was.
 */
function adjustFace(base: Face, expression: Expression, tier: number, mess: number): Face {
  const mirror = (pts: P[]): P[] => pts.map(([x, y]) => [300 - x, y]);
  let f: Face = { ...base };
  const resting = expression === 'neutral' || expression === 'thinking';
  if (mess >= 3 && resting) f = { ...faceFor('concerned') };
  if (mess === 0 && expression === 'neutral') {
    if (tier >= 3) {
      const left: P[] = [[140, 92.5], [130, 88.5], [119.5, 91.5]];
      f = { ...f, mouth: 'smile', drop: tier >= 4 ? -2.5 : -1.5, tilt: -1, brows: [left, mirror(left)], gaze: [0.4, -0.4] };
    } else if (tier === 1) {
      const left: P[] = [[140, 91], [130, 90], [119.5, 94.5]];
      f = { ...f, mouth: 'small', drop: 1, brows: [left, mirror(left)], gaze: [-1.2, 1.2] };
    }
  }
  if (mess === 2 && expression === 'neutral') f = { ...f, mouth: 'flat', drop: f.drop + 1.5 };
  f.blush = mess ? f.blush * 0.3 : f.blush + (tier - 1) * 0.07;
  if (!f.smileEyes) f.lid += mess >= 2 ? 3.4 : mess === 1 ? 1.4 : 0;
  return f;
}

function eye(D: Defs, cx: number, f: Face, side: 'l' | 'r', look: SoftLook, blink: boolean): ReactNode {
  // Almond-shaped eyes, a little wider than tall; the inner corner sits slightly lower.
  const rx = 9 + f.wide * 0.3;
  const ry = 6.4 + f.wide * 0.8;
  const cy = EYE_Y;
  const inner = side === 'l' ? 1 : -1;
  const sclera = `M${cx - rx} ${cy + (inner > 0 ? 0 : 0.8)} C${cx - rx * 0.5} ${cy - ry * 1.3} ${cx + rx * 0.5} ${cy - ry * 1.3} ${cx + rx} ${cy + (inner > 0 ? 0.8 : 0)} C${cx + rx * 0.5} ${cy + ry * 1.05} ${cx - rx * 0.5} ${cy + ry * 1.05} ${cx - rx} ${cy + (inner > 0 ? 0 : 0.8)}Z`;
  const clip = D.clip(`eye${side}${f.wide}`, sclera);
  const ix = cx + f.gaze[0] * 0.6;
  const iy = cy + f.gaze[1] * 0.6;
  // Upper lid edge: a curve whose apex sits `lid` (scaled to the eye) below the top of the eye.
  const e = cy + f.lid * 0.6;
  const lidEdge = `M${cx - rx - 1} ${e + 1} Q${cx} ${e - 2 * ry + 0.5} ${cx + rx + 1} ${e + 1}`;
  const outer = side === 'l' ? -1 : 1;
  const lash = dim(look.hair, 0.4);
  const skinLid = dim(look.skin, 0.06);
  if (f.smileEyes) {
    // Smiling eyes: closed, arched upward, with a soft crease below.
    return (
      <g key={`eye${side}`}>
        {blob(D, cx, cy - 2, rx + 5, ry, 0.18)}
        <path d={`M${cx - rx} ${cy + 2} Q${cx} ${cy - 7} ${cx + rx} ${cy + 2}`} fill="none" stroke={lash} strokeWidth="2.6" strokeLinecap="round" />
        <path d={`M${cx + outer * (rx - 0.5)} ${cy + 2.5} q${outer * 3.2} -0.6 ${outer * 5} -3.6`} fill="none" stroke={lash} strokeWidth="2.2" strokeLinecap="round" />
        <path d={`M${cx - rx + 2} ${cy + 8} Q${cx} ${cy + 3} ${cx + rx - 2} ${cy + 8}`} fill="none" stroke={dim(look.skin, 0.3)} strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
      </g>
    );
  }
  return (
    <g key={`eye${side}`}>
      {blob(D, cx, cy - 3, rx + 5, ry + 4, 0.18)}
      <path d={sclera} fill="#fbfaf7" />
      <g clipPath={clip}>
        <ellipse cx={cx} cy={cy - ry * 0.55} rx={rx * 1.2} ry={ry * 0.7} fill={SHADOW} opacity="0.16" />
        <circle cx={ix} cy={iy} r={5} fill={D.soft('#5a3622', 1)} />
        <circle cx={ix} cy={iy} r={5} fill="none" stroke="#24140c" strokeWidth="0.9" opacity="0.6" />
        <circle cx={ix} cy={iy} r={2.2} fill="#120a06" />
        <circle cx={ix - 1.6} cy={iy - 1.8} r={1.2} fill="#ffffff" opacity="0.85" />
        <path d={`${lidEdge} L${cx + rx + 2} ${cy - ry - 3} L${cx - rx - 2} ${cy - ry - 3}Z`} fill={skinLid} />
      </g>
      {/* lash line with a small flick at the outer corner */}
      <path d={lidEdge} fill="none" stroke={lash} strokeWidth="2.2" strokeLinecap="round" />
      <path
        d={`M${cx + outer * (rx + 0.5)} ${e + 0.8} q${outer * 2.4} -0.8 ${outer * 3.4} -2.6`}
        fill="none"
        stroke={lash}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* blink: a lid that closes over the whole eye */}
      {blink && (
      <g className="char-blink">
        <path d={`M${cx - rx - 1.5} ${cy - ry - 2} L${cx + rx + 1.5} ${cy - ry - 2} L${cx + rx + 1.5} ${cy + 1} Q${cx} ${cy + 7} ${cx - rx - 1.5} ${cy + 1}Z`} fill={skinLid} />
        <path d={`M${cx - rx - 1} ${cy + 1.5} Q${cx} ${cy + 7} ${cx + rx + 1} ${cy + 1.5}`} fill="none" stroke={lash} strokeWidth="2.6" strokeLinecap="round" />
      </g>
      )}
    </g>
  );
}

function mouth(D: Defs, f: Face, look: SoftLook): ReactNode {
  const line = mix(dim(look.skin, 0.55), '#4a1418', 0.35);
  const lip = mix(dim(look.skin, 0.14), '#b8505a', 0.28);
  switch (f.mouth) {
    case 'open': {
      const d = 'M134.5 136.5 C141 138 159 137 166.5 133.5 C164 146.5 157 152.5 149.5 152.5 C141 152.5 135.5 146 134.5 136.5Z';
      const clip = D.clip('mouth', d);
      return (
        <g key="mouth">
          <path d={d} fill="#4b1a1e" />
          <g clipPath={clip}>
            <path d="M133 134 L168 131 L168 141.5 C158 143.5 142 143.5 133 141.5Z" fill="#fbf7f2" />
            <ellipse cx="151" cy="153" rx="11" ry="5.5" fill="#cf6a66" />
          </g>
          <path d="M141 154.5 C146 156.5 154 156.5 159 154" fill="none" stroke={lip} strokeWidth="2.4" strokeLinecap="round" opacity="0.7" />
          <path d="M133.5 136 c-1.6 -1 -2.6 -2.4 -2.8 -4 M167.5 133 c1.4 -1.2 2 -2.8 2 -4.2" fill="none" stroke={line} strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
        </g>
      );
    }
    case 'pressed':
      return (
        <g key="mouth">
          <path d="M144 143.5 C150 145.6 156.5 144.6 161 142.5" fill="none" stroke={lip} strokeWidth="3.2" strokeLinecap="round" opacity="0.55" />
          <path d="M142 141 C148.5 141.8 155.5 140.6 161.5 138" fill="none" stroke={line} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M161.5 138 c1.8 -0.4 2.8 0.8 2.4 2.6" fill="none" stroke={line} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        </g>
      );
    case 'worried':
      return (
        <g key="mouth">
          <path d="M143 146.5 C147 148 153 148 157 146.5" fill="none" stroke={lip} strokeWidth="3.2" strokeLinecap="round" opacity="0.55" />
          <path d="M140.5 144 C144.5 139.8 155.5 139.8 159.5 144" fill="none" stroke={line} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );
    case 'smile':
      // A sure, closed smile with small dimples (Capable and Leader at rest).
      return (
        <g key="mouth">
          <path d="M142 146.4 C147 149 153 149 158 146.4" fill="none" stroke={lip} strokeWidth="3.4" strokeLinecap="round" opacity="0.65" />
          <path d="M134.5 136.5 C141 146.5 159 146.5 165.5 136" fill="none" stroke={line} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M133.6 135.2 c-1.4 -0.8 -2.2 -2 -2.4 -3.4 M166.4 134.8 c1.4 -0.8 2.2 -2 2.4 -3.4" fill="none" stroke={line} strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />
        </g>
      );
    case 'small':
      // A small, unsure mouth (the New Hire at rest).
      return (
        <g key="mouth">
          <path d="M145 145 C148 146.3 152 146.3 155 145" fill="none" stroke={lip} strokeWidth="3" strokeLinecap="round" opacity="0.55" />
          <path d="M142.5 141.2 C146.5 143.4 153.5 143.4 157.5 141.2" fill="none" stroke={line} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    case 'flat':
      // Tired and flat, the corners turned down a little.
      return (
        <g key="mouth">
          <path d="M144 146 C148 147 152 147 156 146" fill="none" stroke={lip} strokeWidth="3" strokeLinecap="round" opacity="0.5" />
          <path d="M140.5 143 C145 141.4 155 141.4 159.5 143" fill="none" stroke={line} strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    default:
      return (
        <g key="mouth">
          <path d="M143 144.6 C147.5 147 152.5 147 157 144.6" fill="none" stroke={lip} strokeWidth="3.4" strokeLinecap="round" opacity="0.6" />
          <path d="M138 138.5 C143.5 143.6 156.5 143.6 162 138" fill="none" stroke={line} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M137.2 137.6 c-1 -0.6 -1.6 -1.4 -1.8 -2.4 M162.8 137.2 c1 -0.6 1.6 -1.4 1.8 -2.4" fill="none" stroke={line} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
        </g>
      );
  }
}

// ---------- hair ----------
interface HairParts {
  back: ReactNode;
  front: ReactNode;
  ears: boolean;
}

function hair(D: Defs, look: SoftLook): HairParts {
  const H = look.hair;
  const L = look.hairLight;
  switch (look.hairStyle) {
    case 'puff': {
      // High coily puff, hair pulled up smooth at the hairline.
      const puff = cloud(150, 52, 60, 43, 17, 3.6, 0.2);
      const coils = scatter(7, 70, (x, y) => ((x - 150) / 58) ** 2 + ((y - 52) / 41) ** 2 < 0.92, [90, 8, 210, 96]);
      const cap = 'M106.5 101 C103 72 123 51 150 51 C177 51 197 72 193.5 101 C190 90 184 82 176 77.5 C166 72 134 72 124 77.5 C116 82 110 90 106.5 101Z';
      return {
        ears: true,
        back: (
          <g key="hairback">
            {vol(D, 'puff', puff, H, {
              strength: 1.4,
              inner: (
                <>
                  {coils.map(([x, y], i) => {
                    const light = (150 - x) * 0.6 + (60 - y) > -10;
                    return (
                      <path
                        key={i}
                        d={`M${(x - 3.2).toFixed(1)} ${y.toFixed(1)} a3.4 3 0 1 1 ${6.4} 0.6`}
                        fill="none"
                        stroke={light ? L : dim(H, 0.2)}
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        opacity={light ? 0.75 : 0.5}
                      />
                    );
                  })}
                  {blob(D, 150, 96, 54, 20, 0.6)}
                </>
              ),
            })}
          </g>
        ),
        front: (
          <g key="hairfront">
            {vol(D, 'cap', cap, H, {
              strength: 1.2,
              rim: 0,
              inner: <path d="M120 70 C130 61 142 58 154 58.5" fill="none" stroke={L} strokeWidth="4" strokeLinecap="round" opacity="0.55" />,
            })}
            <path d="M112 86 C118 79 126 76 134 75 M188 86 C182 79 174 76 166 75" fill="none" stroke={L} strokeWidth="1.4" strokeLinecap="round" opacity="0.35" />
          </g>
        ),
      };
    }
    case 'wavy': {
      const back = 'M102 112 C96 70 118 44 152 43 C186 42 206 70 198 112 C194 96 104 96 102 112Z';
      const front =
        'M103.5 108 C99 70 121 45 153 43.5 C186 42 204 68 196.5 108 C194 96 190 88 184 82 C181 92 172 96 163 89 C156 97 142 99 134 90 C126 97 115 96 110 88 C107 94 105 101 103.5 108Z';
      return {
        ears: true,
        back: <g key="hairback">{vol(D, 'wback', back, dim(H, 0.15), { rim: 0 })}</g>,
        front: (
          <g key="hairfront">
            {vol(D, 'wfront', front, H, {
              strength: 1.2,
              inner: (
                <g fill="none" stroke={L} strokeLinecap="round">
                  <path d="M114 74 C124 60 140 53 158 54" strokeWidth="3.4" opacity="0.8" />
                  <path d="M126 82 C134 70 148 64 164 64 C174 64 182 68 188 76" strokeWidth="2.2" opacity="0.55" />
                  <path d="M160 50 C172 51 184 58 190 68" strokeWidth="2.4" opacity="0.6" />
                  <path d="M140 86 C146 78 156 74 166 76" strokeWidth="1.6" stroke={dim(H, 0.35)} opacity="0.6" />
                  <path d="M112 84 C118 76 128 72 136 72" strokeWidth="1.6" stroke={dim(H, 0.35)} opacity="0.55" />
                </g>
              ),
            })}
            <path d="M104.5 104 C105 110 106 116 108 120 L111 118 C109.5 112 109 106 109.5 100Z" fill={dim(H, 0.1)} />
            <path d="M195.5 104 C195 110 194 116 192 120 L189 118 C190.5 112 191 106 190.5 100Z" fill={dim(H, 0.25)} />
          </g>
        ),
      };
    }
    case 'asym': {
      // Short undercut on one side, a long top swept across to the other.
      const cap = 'M105 104 C102 70 122 47 152 45.5 C183 44 201 66 197 100 C196 104 195 108 194 111 C192 99 188 90 181 85 C171 80 159 80 150 78 Z';
      const sweep =
        'M188 64 C176 46 144 42 124 52 C108 60 101 78 104 104 C106 112 108 118 110 122 C110 108 113 98 121 92 C130 87 140 86 149 84 C162 81 175 76 188 64Z';
      return {
        ears: true,
        back: <g key="hairback">{vol(D, 'aback', 'M104 110 C98 72 120 46 152 45 C184 44 204 70 196 110 C190 96 110 96 104 110Z', dim(H, 0.1), { rim: 0 })}</g>,
        front: (
          <g key="hairfront">
            {vol(D, 'acap', cap, mix(H, '#6a6878', 0.18), { strength: 1, rim: 0.8 })}
            <path d="M184 86 C190 92 193 100 194 110" fill="none" stroke={mix(H, '#8a8898', 0.3)} strokeWidth="3" opacity="0.5" strokeLinecap="round" />
            {vol(D, 'asweep', sweep, H, {
              strength: 1.3,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M120 66 C134 54 154 50 176 56" stroke={L} strokeWidth="3.6" opacity="0.7" />
                  <path d="M112 88 C118 74 132 66 150 64" stroke={L} strokeWidth="2.2" opacity="0.5" />
                  <path d="M118 96 C124 88 136 84 152 80" stroke={dim(H, 0.5)} strokeWidth="1.6" opacity="0.7" />
                </g>
              ),
            })}
          </g>
        ),
      };
    }
    case 'curls': {
      // Shoulder-length curls with a silver streak at the front.
      const mass = cloud(150, 122, 72, 84, 20, 4.4, 0.1);
      const fringe = 'M103 112 C98 72 120 47 150 47 C180 47 202 72 197 112 C192 92 184 84 174 81 C162 78 150 84 138 80 C126 78 112 88 103 112Z';
      const tex = scatter(19, 60, (x, y) => ((x - 150) / 70) ** 2 + ((y - 122) / 82) ** 2 < 0.9 && !(Math.abs(x - 150) < 46 && y > 60), [78, 40, 222, 206]);
      const sideL = cloud(103, 134, 8, 30, 7, 2.4, 0.4);
      const sideR = cloud(197, 134, 8, 30, 7, 2.4, 0.9);
      return {
        ears: false,
        back: (
          <g key="hairback">
            {vol(D, 'cmass', mass, H, {
              strength: 1.3,
              inner: (
                <>
                  {tex.map(([x, y], i) => (
                    <path key={i} d={`M${(x - 4).toFixed(1)} ${y.toFixed(1)} a4 4.4 0 1 1 7 2`} fill="none" stroke={x < 150 ? L : dim(H, 0.25)} strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />
                  ))}
                  {blob(D, 150, 120, 48, 60, 0.7)}
                </>
              ),
            })}
          </g>
        ),
        front: (
          <g key="hairfront">
            {vol(D, 'cfringe', fringe, H, {
              strength: 1.2,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M118 70 a7 6 0 1 1 12 -6 M138 60 a7 6 0 1 1 13 -2 M160 60 a7 6 0 1 1 12 4 M178 70 a6 6 0 1 1 9 8" stroke={L} strokeWidth="2.2" opacity="0.7" />
                </g>
              ),
            })}
            {/* silver streak: one curly lock at the front */}
            {look.streak && (
              <g key="streak">
                {vol(D, 'streak', 'M131 50 C119 55 110 68 108.5 88 C111 84 114 82.5 117.5 82 C116 76 119 72 121.5 70 C121 64 124 57 131 50Z', look.streak, { strength: 0.9, rim: 0 })}
                <path d="M126 55 a4 4 0 1 0 -3 6 M119 66 a4 4 0 1 0 -2 6 M113 77 a3.5 3.5 0 1 0 -2 5" fill="none" stroke={dim(look.streak, 0.35)} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
              </g>
            )}
            {vol(D, 'cside-l', sideL, H, { rim: 0, inner: <path d="M99 114 a4 4 0 1 1 6 3 M98 134 a4 4 0 1 1 6 3 M99 152 a4 4 0 1 1 6 3" fill="none" stroke={L} strokeWidth="1.8" opacity="0.6" /> })}
            {vol(D, 'cside-r', sideR, dim(H, 0.08), { rim: 1 })}
          </g>
        ),
      };
    }
    case 'long': {
      // Long, straight hair with a centre part, falling behind the shoulders and over them in front.
      const back = 'M101 108 C93 66 119 44 150 44 C181 44 207 66 199 108 C203 150 206 196 210 236 C192 246 168 246 150 242 C132 246 108 246 90 236 C94 196 97 150 101 108Z';
      const left = 'M150 47 C125 47 104 64 102 98 C100 128 101 168 104 214 C108 216 113 216 117 213 C114 180 112 150 113 126 C114 104 120 86 133 74 C141 67 147 59 150 50Z';
      const right = 'M150 47 C175 47 196 64 198 98 C200 128 199 168 196 214 C192 216 187 216 183 213 C186 180 188 150 187 126 C186 104 180 86 167 74 C159 67 153 59 150 50Z';
      return {
        ears: false,
        back: (
          <g key="hairback">
            {vol(D, 'lback', back, dim(H, 0.12), {
              rim: 0.6,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M104 150 C104 180 100 210 96 236 M196 150 C196 180 200 210 204 236" stroke={L} strokeWidth="2" opacity="0.35" />
                  {blob(D, 150, 190, 46, 60, 0.75)}
                </g>
              ),
            })}
          </g>
        ),
        front: (
          <g key="hairfront">
            {vol(D, 'lleft', left, H, {
              strength: 1.3,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M146 54 C128 58 112 72 108 98 C106 120 107 160 109 206" stroke={L} strokeWidth="3.6" opacity="0.6" />
                  <path d="M138 64 C124 76 116 96 115 124" stroke={L} strokeWidth="1.8" opacity="0.45" />
                </g>
              ),
            })}
            {vol(D, 'lright', right, dim(H, 0.06), {
              strength: 1.2,
              inner: <path d="M160 60 C176 68 188 84 191 108 C193 140 192 176 190 206" fill="none" stroke={L} strokeWidth="2" opacity="0.4" strokeLinecap="round" />,
            })}
            <path d="M150 47 L150 56" stroke={dim(H, 0.5)} strokeWidth="1.6" strokeLinecap="round" />
          </g>
        ),
      };
    }
    case 'locs': {
      // Shoulder-length locs from a neat crown, a few falling in front, with small cuffs.
      const cap = 'M105.5 104 C102 71 123 49 150 49 C177 49 198 71 194.5 104 C191 90 184 81 174 76.5 C162 71.5 138 71.5 126 76.5 C116 81 109 90 105.5 104Z';
      const backLocs: P[][] = [];
      for (let i = 0; i < 13; i++) {
        const t = i / 12;
        const x0 = 104 + t * 92;
        const sway = (t - 0.5) * 26;
        backLocs.push([[x0, 70 + Math.abs(t - 0.5) * 30], [x0 + sway * 0.6, 130], [x0 + sway, 200 + Math.sin(i * 1.7) * 8]]);
      }
      const frontLocs: P[][] = [
        [[114, 72], [104, 110], [102, 150], [104, 178]],
        [[124, 66], [112, 104], [110, 140], [112, 164]],
        [[186, 72], [196, 110], [198, 150], [196, 178]],
        [[176, 66], [188, 104], [190, 140], [188, 164]],
      ];
      const loc = (pts: P[], i: number, color: string, w: number) => (
        <g key={`loc${i}`}>
          {vol(D, `loc${color.slice(1)}${i}`, limb(pts, pts.map((_, j) => w - j * 0.4)), color, {
            tube: true,
            rim: 0,
            inner: (
              <path
                d={pts.slice(1).map(([x, y], j) => `M${x - w} ${y - 6 - j} q${w} 3 ${w * 2} 0`).join(' ')}
                fill="none"
                stroke={dim(color, 0.4)}
                strokeWidth="1.2"
                opacity="0.6"
              />
            ),
          })}
          {look.cuffs && (i === 20 || i === 22) && (
            <rect x={pts[2][0] - w - 0.5} y={pts[2][1] - 4} width={w * 2 + 1} height="5" rx="2" fill={D.soft(look.cuffs)} />
          )}
        </g>
      );
      return {
        ears: false,
        back: <g key="hairback">{backLocs.map((pts, i) => loc(pts, i, dim(H, 0.1 + (i % 2) * 0.08), 6.2))}</g>,
        front: (
          <g key="hairfront">
            {vol(D, 'lcap', cap, H, {
              strength: 1.3,
              inner: (
                <g fill="none" strokeLinecap="round" stroke={L} opacity="0.55">
                  <path d="M120 74 C124 64 132 58 140 56 M134 74 C138 64 146 58 154 56 M150 74 C154 64 162 60 170 60 M166 76 C170 68 178 64 184 66" strokeWidth="2.6" />
                </g>
              ),
            })}
            {frontLocs.map((pts, i) => loc(pts, i + 20, i % 2 ? dim(H, 0.05) : H, 6))}
          </g>
        ),
      };
    }
    case 'headscarf': {
      // A softly draped headscarf framing the face, over the shoulders and upper chest.
      const outer = 'M150 40 C186 40 207 66 206 104 C205 138 200 162 194 180 C210 188 220 198 224 214 C202 226 176 230 150 230 C124 230 98 226 76 214 C80 198 90 188 106 180 C100 162 95 138 94 104 C93 66 114 40 150 40Z';
      const face = 'M150 69 C175 69 189 85 189.5 106 C190 128 183 146 171 156 C164 161.5 157 164 150 164 C143 164 136 161.5 129 156 C117 146 110 128 110.5 106 C111 85 125 69 150 69Z';
      const scarf = `${outer} ${face}`;
      return {
        ears: false,
        back: null,
        front: (
          <g key="hairfront">
            {vol(D, 'scarf', scarf, H, {
              strength: 1.2,
              evenodd: true,
              inner: (
                <g fill="none" strokeLinecap="round">
                  {/* soft folds: around the face, under the chin and across the drape */}
                  <path d={face} stroke={dim(H, 0.35)} strokeWidth="5" opacity="0.45" />
                  <path d="M124 52 C138 46 162 46 178 54" stroke={L} strokeWidth="4" opacity="0.5" />
                  <path d="M102 120 C104 148 112 168 128 182 M198 120 C196 148 188 168 172 182" stroke={dim(H, 0.3)} strokeWidth="2.4" opacity="0.5" />
                  <path d="M116 176 C130 192 170 192 184 176" stroke={dim(H, 0.35)} strokeWidth="3" opacity="0.55" />
                  <path d="M96 200 C116 212 136 216 150 216 M204 200 C184 212 164 216 150 216" stroke={L} strokeWidth="2.2" opacity="0.4" />
                  <path d="M112 190 C124 204 140 210 152 212" stroke={dim(H, 0.3)} strokeWidth="2" opacity="0.45" />
                  {blob(D, 182, 140, 14, 40, 0.3)}
                </g>
              ),
            })}
            {/* inner cap edge along the forehead */}
            <path d="M118 84 C128 72 140 69 150 69 C160 69 172 72 182 84" fill="none" stroke={lit(H, 0.25)} strokeWidth="3" strokeLinecap="round" opacity="0.7" />
          </g>
        ),
      };
    }
    case 'crop': {
      // Short textured crop, a little longer on top, tapered at the sides.
      const cap = 'M106 101 C104 76 116 56 136 50.5 C142 47 150 46.5 158 48 C180 51.5 197 70 194 101 C191 89 185 81 176 76.5 C164 71.5 136 71.5 124 76.5 C115 81 109 89 106 101Z';
      const tex = scatter(31, 46, (x, y) => y < 78 - Math.abs(x - 150) * 0.12 && ((x - 150) / 44) ** 2 + ((y - 76) / 28) ** 2 < 1, [106, 46, 194, 80]);
      return {
        ears: true,
        back: null,
        front: (
          <g key="hairfront">
            {vol(D, 'crop', cap, H, {
              strength: 1.3,
              inner: (
                <g fill="none" strokeLinecap="round">
                  {tex.map(([x, y], i) => (
                    <path key={i} d={`M${x.toFixed(1)} ${y.toFixed(1)} l${x < 150 ? -2.6 : 2.6} -3.2`} stroke={x < 160 ? L : dim(H, 0.3)} strokeWidth="1.8" opacity="0.65" />
                  ))}
                </g>
              ),
            })}
            <path d="M107 99 C107 104 107.5 108 108.5 112 M193 99 C193 104 192.5 108 191.5 112" stroke={dim(H, 0.15)} strokeWidth="3" strokeLinecap="round" opacity="0.6" />
          </g>
        ),
      };
    }
    case 'buzz': {
      // Close-cropped all over: a thin cap that follows the head, with a fine texture.
      const cap = 'M107 100 C104.5 74 123 53.5 150 53 C177 53.5 195.5 74 193 100 C190 88.5 184 80.5 175 76.5 C163 72.5 137 72.5 125 76.5 C116 80.5 110 88.5 107 100Z';
      const tex = scatter(47, 70, (x, y) => y < 80 && ((x - 150) / 43) ** 2 + ((y - 78) / 25) ** 2 < 1, [107, 53, 193, 80]);
      return {
        ears: true,
        back: null,
        front: (
          <g key="hairfront">
            {vol(D, 'buzz', cap, H, {
              strength: 1.1,
              rim: 0.4,
              inner: (
                <g>
                  {tex.map(([x, y], i) => (
                    <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="0.9" fill={L} opacity="0.55" />
                  ))}
                </g>
              ),
            })}
            <path d="M108 98 C108 103 108.5 107 109.5 111 M192 98 C192 103 191.5 107 190.5 111" stroke={dim(H, 0.1)} strokeWidth="2.4" strokeLinecap="round" opacity="0.5" />
          </g>
        ),
      };
    }
    case 'sidepart': {
      // Short hair with a side part, swept across the top.
      const cap = 'M105.5 104 C102 72 122 49 150 48.5 C178 48 198 70 194.5 104 C191 91 185 82 176 77.5 C164 72 136 72 124 77.5 C115 82 109 91 105.5 104Z';
      const sweep = 'M126 56 C142 44 170 44 186 56 C196 64 198 80 195 98 C190 86 182 78 170 74 C156 70 140 72 128 66 C124 63 124 59 126 56Z';
      return {
        ears: true,
        back: null,
        front: (
          <g key="hairfront">
            {vol(D, 'spcap', cap, dim(H, 0.04), { strength: 1.1, rim: 0.5 })}
            {vol(D, 'spsweep', sweep, H, {
              strength: 1.4,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M132 58 C146 50 166 49 182 58" stroke={L} strokeWidth="3.6" opacity="0.7" />
                  <path d="M136 66 C150 62 170 64 186 74" stroke={L} strokeWidth="1.8" opacity="0.45" />
                </g>
              ),
            })}
            {/* the part */}
            <path d="M127 57 C121 62 116 70 113 80" fill="none" stroke={lit(H, 0.3)} strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />
          </g>
        ),
      };
    }
    case 'lowbun':
    default: {
      // Dark hair pulled back smoothly into a low bun.
      const cap = 'M106 103 C102.5 71 123.5 50 150 50 C176.5 50 197.5 71 194 103 C190 89 182 79 170 74.5 C158 70 142 70 130 74.5 C118 79 110 89 106 103Z';
      return {
        ears: true,
        back: (
          <g key="hairback">
            {vol(D, 'bun', cloud(195, 128, 11, 11, 9, 1.2), dim(H, 0.05), { strength: 1.2, inner: <path d="M190 122 C196 118 203 120 206 126 M191 131 C197 128 203 130 205 134" fill="none" stroke={L} strokeWidth="1.6" opacity="0.6" /> })}
          </g>
        ),
        front: (
          <g key="hairfront">
            {vol(D, 'lcap', cap, H, {
              strength: 1.3,
              inner: (
                <g fill="none" strokeLinecap="round">
                  <path d="M118 74 C128 62 142 57 156 57" stroke={L} strokeWidth="3.6" opacity="0.7" />
                  <path d="M126 76 C138 66 156 62 176 68" stroke={L} strokeWidth="1.6" opacity="0.5" />
                  <path d="M136 72 C150 64 170 64 186 76" stroke={L} strokeWidth="1.4" opacity="0.4" />
                </g>
              ),
            })}
            <path d="M111 90 C106 100 108 112 105.5 120" fill="none" stroke={H} strokeWidth="2.2" strokeLinecap="round" />
          </g>
        ),
      };
    }
  }
}

function facialHair(D: Defs, look: SoftLook): ReactNode {
  if (!look.facialHair) return null;
  const jaw =
    'M107 118 C109 138 124 160 150 162.5 C176 160 191 138 193 118 C190 128 185 136 176 140 C169 148.5 160 152 150 152 C140 152 131 148.5 124 140 C115 136 110 128 107 118Z';
  if (look.facialHair === 'stubble') {
    return (
      <g key="beard">
        <path d={jaw} fill={look.hair} opacity="0.2" />
        <path d="M139 135.5 C144 132.5 156 132.5 161 135.5 C156 136.8 144 136.8 139 135.5Z" fill={look.hair} opacity="0.2" />
      </g>
    );
  }
  const c = look.beard ?? look.hair;
  return (
    <g key="beard">
      {vol(D, 'beard', jaw, c, { strength: 1, rim: 0.7, inner: <path d="M134 152 C142 157 158 157 166 152" fill="none" stroke={lit(c, 0.4)} strokeWidth="2" opacity="0.5" /> })}
      <path d="M138.5 136 C143.5 131.6 156.5 131.6 161.5 136 C157 137.6 153 136.2 150 137.4 C147 136.2 143 137.6 138.5 136Z" fill={D.soft(c)} />
    </g>
  );
}

// ---------- level polish ----------
/** Level 2: tidier hair, a groomed sheen combed along the top (a pressed sheen on the headscarf). */
function neatHair(look: SoftLook): ReactNode {
  const puff = look.hairStyle === 'puff';
  const top = puff ? 11 : look.hairStyle === 'headscarf' ? 40 : look.hairStyle === 'buzz' ? 56 : 47;
  const c = lit(look.hairLight, 0.35);
  return (
    <g key="neatHair" data-part="neat-hair" fill="none" strokeLinecap="round">
      <path d={puff ? `M118 ${top + 22} C128 ${top + 8} 146 ${top + 2} 166 ${top + 6}` : `M122 ${top + 20} C130 ${top + 9} 146 ${top + 5} 164 ${top + 8}`} stroke={c} strokeWidth="3.2" opacity="0.55" />
      <path d={puff ? `M116 ${top + 32} C124 ${top + 20} 140 ${top + 14} 156 ${top + 14}` : `M118 ${top + 30} C126 ${top + 19} 140 ${top + 15} 154 ${top + 16}`} stroke={c} strokeWidth="2.2" opacity="0.4" />
      <path d={puff ? `M174 ${top + 9} C181 ${top + 12} 187 ${top + 17} 191 ${top + 24}` : `M172 ${top + 11} C179 ${top + 14} 184 ${top + 19} 187 ${top + 25}`} stroke={c} strokeWidth="2" opacity="0.3" />
    </g>
  );
}

// ---------- the rough look ----------
/** Flyaway strands over the hair (a loose fold for the headscarf). */
function roughHair(look: SoftLook, mess: number): ReactNode {
  const puff = look.hairStyle === 'puff';
  const top = puff ? 11 : look.hairStyle === 'headscarf' ? 40 : 47;
  const c = look.hairStyle === 'headscarf' ? look.hairLight : look.hair;
  const w = look.hairStyle === 'headscarf' ? 3.6 : 2.6;
  const side = puff ? 18 : 0; // the puff is wider: strands start further out
  const strands = [
    `M138 ${top + 6} C133 ${top - 6} 125 ${top - 12} 116 ${top - 10}`,
    `M150 ${top + 4} C152 ${top - 9} 159 ${top - 16} 169 ${top - 15}`,
    `M161 ${top + 7} C168 ${top - 2} 177 ${top - 3} 182 ${top + 3}`,
    `M${107 - side} 84 C${97 - side} 79 ${91 - side} 84 ${88 - side} 93`,
    `M${110 - side} 72 C${99 - side} 62 ${91 - side} 64 ${86 - side} 71`,
    `M${193 + side} 82 C${203 + side} 75 ${210 + side} 79 ${213 + side} 88`,
    `M${190 + side} 68 C${198 + side} 57 ${207 + side} 58 ${211 + side} 64`,
  ];
  // Right after a miss: a cowlick and strands sticking out everywhere.
  if (mess >= 3)
    strands.push(
      `M148 ${top + 2} C140 ${top - 18} 152 ${top - 26} 160 ${top - 20} C164 ${top - 16} 158 ${top - 10} 154 ${top - 14}`,
      `M126 ${top + 12} C116 ${top + 2} 106 ${top + 2} 100 ${top + 10}`,
      `M174 ${top + 12} C184 ${top + 2} 196 ${top + 3} 201 ${top + 12}`,
      `M${104 - side} 98 C${94 - side} 97 ${88 - side} 103 ${87 - side} 111`,
      `M${196 + side} 97 C${206 + side} 96 ${212 + side} 101 ${214 + side} 109`,
    );
  // One step behind: a few loose strands; further behind or just missed: the whole tangle.
  const shown = mess >= 2 ? strands : [strands[1], strands[4], strands[6]];
  return (
    <g key="roughHair" data-part="rough-hair">
      {shown.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" opacity="0.9" />
      ))}
      {mess >= 2 && look.hairStyle !== 'headscarf' && <path d={`M144 ${top + 5} C141 ${top - 2} 145 ${top - 6} 149 ${top - 9}`} fill="none" stroke={look.hairLight} strokeWidth="1.4" strokeLinecap="round" opacity="0.8" />}
    </g>
  );
}

/** Tired eyes and, on the looks that shave, stubble; right after a miss also a worried crease and a bead of sweat. */
function roughFace(D: Defs, look: SoftLook, mess: number): ReactNode {
  const shade = dim(look.skin, 0.35);
  const dots: [number, number][] = [];
  if (look.shaves) {
    // A fixed scatter along the jaw and upper lip (no randomness: the same on every render).
    for (let i = 0; i < 70; i++) {
      const t = (i * 0.618) % 1;
      const r = ((i * 7) % 11) / 11;
      dots.push([112 + t * 76, 128 + Math.sin(t * Math.PI) * 26 + r * 9]);
    }
  }
  const stubble = look.facialHair === 'beard' ? dim(look.beard ?? look.hair, 0.1) : look.hair;
  return (
    <g key="roughFace" data-part="rough-face">
      {/* the colour drains from the face */}
      {blob(D, 150, 112, 48, 52, 0.1 + mess * 0.07, '#7d9a8a')}
      {EYES.map((cx) => (
        <g key={cx}>
          {blob(D, cx, EYE_Y + 13, 11, 4.5, 0.15 + mess * 0.1, dim(look.skin, 0.5))}
          <path d={`M${cx - 9} ${EYE_Y + 11} C${cx - 4} ${EYE_Y + 15.5} ${cx + 4} ${EYE_Y + 15.5} ${cx + 9} ${EYE_Y + 11}`} fill="none" stroke={shade} strokeWidth="2.2" strokeLinecap="round" opacity={0.3 + mess * 0.15} />
          {mess >= 3 && <path d={`M${cx - 7} ${EYE_Y + 16.5} C${cx - 3} ${EYE_Y + 19.5} ${cx + 3} ${EYE_Y + 19.5} ${cx + 7} ${EYE_Y + 16.5}`} fill="none" stroke={shade} strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />}
        </g>
      ))}
      {mess >= 3 && (
        <g data-part="stress">
          <path d="M141 79 C146 77 154 77 159 79 M143 84 C147 82.5 153 82.5 157 84" fill="none" stroke={shade} strokeWidth="1.3" strokeLinecap="round" opacity="0.5" />
          <path d="M190 88 C186 95 185 99 189 101 C193 102.5 195 98 190 88Z" fill={D.soft('#bfe6ff', 0.4)} opacity="0.9" />
          <ellipse cx="188.6" cy="97" rx="1" ry="1.6" fill="#ffffff" opacity="0.8" />
          <path d="M111 96 C108 101.5 107.5 104.5 110.5 106 C113.5 107 115 103.5 111 96Z" fill={D.soft('#bfe6ff', 0.4)} opacity="0.85" />
          <path d="M193 110 C190.5 114.5 190 117 192.5 118.2 C195 119 196.2 116.2 193 110Z" fill={D.soft('#bfe6ff', 0.4)} opacity="0.8" />
        </g>
      )}
      {mess >= 2 && dots.map(([x, y], i) => (
        <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="0.85" fill={stubble} opacity="0.45" />
      ))}
      {mess >= 2 && look.shaves && <path d="M139 135.5 C144 132.8 156 132.8 161 135.5" fill="none" stroke={stubble} strokeWidth="2.4" strokeDasharray="0.8 1.6" opacity="0.5" />}
    </g>
  );
}

// ---------- the figure ----------
interface Props {
  characterId: string;
  accent: string;
  stage?: number;
  expression?: Expression;
  className?: string;
  title?: string;
  /** Draw a flat silhouette in this colour instead of the full figure (no motion). */
  silhouette?: string;
  /** One-shot movement: nod (choice locked in), cheer or ponder (the reveal). */
  cue?: Cue | null;
  /** Turn off the idle motion (blink, breathing, sway), e.g. for still review sheets. */
  still?: boolean;
  /** Sitting (office): the body drops to seat height and the legs bend toward the viewer. */
  seated?: boolean;
  /** What the hands are doing (office): typing on a keyboard, holding a tablet in both hands, on the
   *  phone, or pointing to the viewer's left (at a board). Without it, the stage's own carry pose. */
  action?: Action;
  /**
   * How far the character is from where it should be (shared/progression.ts, `messFor`):
   * 0 on pace; 1 one step behind (loose strands, shirt tail out, crooked badge); 2 further behind
   * (all the hair, stubble, tired eyes, creases); 3 right after a miss (also sweat, a worried crease,
   * a coffee stain and a slump).
   */
  mess?: number;
  /** Weeks whose ability is in the team's current record: one pin each, plus that lesson's objects. */
  pins?: readonly number[];
  /** The team's level (1–7): each level from 2 adds a touch of polish. */
  level?: number;
  /** Academy Stage 3: one sleeve patch per completed school, with that school's emblem. */
  signatures?: readonly SignatureIcon[];
}

/** Where the pins sit, in the upper body's coordinates, in the order they are earned. On a jacket or blazer
 *  two columns down the wearer's left chest; with the Stage 1 notebook held to the chest, on the cardigan
 *  below it. */
const PIN_R = 9.6;
const PIN_SLOTS_CHEST: [number, number][] = [[169, 215], [169, 234], [169, 253], [169, 272], [187, 254], [187, 273], [187, 292], [187, 311]];
const PIN_SLOTS_CARDIGAN: [number, number][] = [[166, 303], [185, 303], [166, 322], [185, 322], [147, 303], [147, 322], [128, 322], [128, 303]];

export function SoftCharacter({ characterId, accent, stage = 1, expression = 'neutral', className, title, silhouette, cue, still, mess = 0, seated = false, action, pins = [], level: teamLevel = 1, signatures = [] }: Props) {
  const uid = `sc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const coworker = COWORKER_LOOKS[characterId];
  const look = LOOKS[characterId] ?? coworker ?? LOOKS.avery;
  const dress = coworker?.dress;
  const D = new Defs(uid);
  // A coworker is drawn as a settled professional: the Capable face and posture, their own outfit,
  // never behind and no glow.
  const tier = dress ? 3 : Math.max(1, Math.min(4, Math.round(stage)));
  const level0 = silhouette || dress ? 0 : Math.max(0, Math.min(3, Math.round(mess)));
  const f = adjustFace(faceFor(expression), expression, tier, level0);
  const developing = dress ? true : stage >= 2;
  const capable = dress ? true : stage >= 3;
  const leader = dress ? false : stage >= 4;
  const level = level0;
  const messy = level > 0;
  // Growth items and level polish belong to the team characters; coworkers and silhouettes have none.
  const owned = new Set(dress || silhouette ? [] : pins);
  const has = (week: number) => owned.has(week);
  const polish = dress ? 1 : Math.max(1, Math.min(7, Math.round(teamLevel)));
  const gold = has(8);
  // Level 4: the ribbon that carries the badge is brighter: lighter, wider, gold-edged, a sheen down the middle.
  const bright = polish >= 4;
  const ribbon = bright ? lit(accent, 0.3) : accent;
  // The team badge (visitor badge at Stage 1): white with an accent band, gold once Week 8 is earned.
  const badgeCard = (x: number, y: number, w: number, h: number, photo: boolean) => (
    <g data-part={gold ? 'gold-badge' : 'badge'}>
      <rect x={x} y={y} width={w} height={h} rx="3.2" fill={gold ? D.soft('#e2b84a', 1.4) : D.soft('#ffffff', 0.6)} stroke={gold ? '#9c7420' : 'none'} strokeWidth="1.2" />
      <rect x={x} y={y} width={w} height={h * 0.3} rx="3.2" fill={gold ? '#b8891f' : accent} />
      <rect x={x} y={y + h * 0.2} width={w} height={h * 0.1} fill={gold ? '#b8891f' : accent} />
      {gold ? (
        <path d={starPath(x + w / 2, y + h * 0.62, w * 0.26, w * 0.11)} fill="#fff4cf" />
      ) : photo ? (
        <>
          <circle cx={x + w / 2} cy={y + h * 0.56} r={w * 0.18} fill="#c9d0dc" />
          <path d={`M${x + 5} ${y + h * 0.83} h${w - 10}`} stroke="#aab3c4" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : (
        <path d={`M${x + 4} ${y + h * 0.48} h${w - 8} M${x + 4} ${y + h * 0.67} h${w - 12}`} stroke="#aab3c4" strokeWidth="1.8" strokeLinecap="round" />
      )}
    </g>
  );
  // A badge clipped at the hip on a short ribbon (Stage 1 visitor badge, the Leader's team badge).
  const hipBadge = (x: number, y: number, rotate: string) => (
    <g key="hip-badge" data-part="hip-badge" transform={rotate}>
      {bright && <path d={`M${x + 10} ${y - 18} L${x + 10} ${y - 3}`} stroke="#e2b84a" strokeWidth="7.6" strokeLinecap="round" />}
      <path d={`M${x + 10} ${y - 18} L${x + 10} ${y - 3}`} stroke={ribbon} strokeWidth={bright ? 5.4 : 4.6} strokeLinecap="round" data-part="badge-ribbon" data-bright={bright || undefined} />
      {bright && <path d={`M${x + 10} ${y - 17} L${x + 10} ${y - 4}`} stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />}
      <rect x={x + 6.5} y={y - 5} width="7" height="7" rx="1.5" fill={gold ? '#c99a2e' : '#b8bfcc'} />
      {badgeCard(x, y, 20, 27, false)}
    </g>
  );
  const skin = look.skin;
  const motion = !silhouette && !still;
  // Each stage dresses up: Developing an overshirt jacket over a tee; Capable a navy blazer over a pale
  // blue collared shirt, leather shoes and a tablet; Leader a charcoal suit, white shirt and an accent
  // tie, polished shoes and a leather portfolio.
  const blazer = dress ? dress.cut === 'blazer' : tier >= 3;
  const SHIRT = dress ? dress.top : tier >= 4 ? '#f7f8fb' : tier === 3 ? '#d3e1f2' : TEE;
  const J = dress ? dress.jacket : tier >= 4 ? '#272b37' : tier === 3 ? '#1f3657' : JACKET;
  const TR = dress ? dress.trousers : tier >= 4 ? '#2a2e3a' : TROUSERS;
  const leather = dress ? dress.shoes : tier >= 4 ? '#1c1e26' : tier === 3 ? '#5a3823' : null;
  // Desynchronise blinking and sway between characters on the ring.
  const seed = [...characterId].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const style = { '--char-delay': `${-(seed % 7) * 0.73}s` } as CSSProperties;

  // ---- legs and shoes ----
  const trousers = 'M110 276 L190 276 C192.5 296 192 318 188.5 340 C185.5 375 183 415 181.5 445 L180 517 L157 517 L153 352 C152.4 338 147.6 338 147 352 L143 517 L120 517 L118.5 445 C117 415 114.5 375 111.5 340 C108 318 107.5 296 110 276Z';
  const shoe = (x: number, dir: 1 | -1, key: string) => {
    const d = `M${x - 14 * dir} 514 C${x - 15 * dir} 506 ${x + 13 * dir} 505 ${x + 15 * dir} 513 L${x + 19 * dir} 527 C${x + 25 * dir} 530 ${x + 26 * dir} 540 ${x + 16 * dir} 540 L${x - 15 * dir} 540 C${x - 20 * dir} 540 ${x - 20 * dir} 532 ${x - 17 * dir} 527Z`;
    if (leather)
      return (
        <g key={key}>
          {vol(D, key, d, leather, { strength: 1.2, rim: 0.6, inner: blob(D, x, 512, 15, 6, 0.4) })}
          <path d={`M${x - 18.5 * dir} 537 L${x + 22 * dir} 537`} stroke="#121318" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx={x + 8 * dir} cy="526" rx="6" ry="2.2" fill="#ffffff" opacity={level >= 2 ? 0.08 : 0.35} transform={`rotate(${12 * dir} ${x + 8 * dir} 526)`} />
          <path d={`M${x - 5 * dir} 512 l${8 * dir} 2.5`} stroke={lit(leather, 0.25)} strokeWidth="1.4" strokeLinecap="round" />
          {shine && (
            // Level 5: a mirror polish, a bright streak along the toe and a second glint at the heel.
            <g data-part="polished-shoes">
              <path d={`M${x + 1 * dir} 519 C${x + 9 * dir} 518 ${x + 16 * dir} 522 ${x + 20 * dir} 530`} fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" opacity="0.75" />
              <ellipse cx={x - 10 * dir} cy="528" rx="3" ry="1.5" fill="#ffffff" opacity="0.6" />
            </g>
          )}
        </g>
      );
    return (
      <g key={key}>
        {vol(D, key, d, SNEAKER, { strength: 0.8, rim: 0.6, inner: blob(D, x, 512, 15, 6, 0.45) })}
        <path d={`M${x - 18.5 * dir} 535 L${x + 22 * dir} 535`} stroke={SOLE} strokeWidth="5" strokeLinecap="round" />
        <path d={`M${x - 6 * dir} 513 l${9 * dir} 3 M${x - 7 * dir} 518 l${10 * dir} 3`} stroke={dim(SNEAKER, 0.3)} strokeWidth="1.6" strokeLinecap="round" />
        <path d={`M${x + 9 * dir} 528 c${4 * dir} 0 ${8 * dir} 1 ${10 * dir} 3`} stroke={accent} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
        {shine && (
          // Level 5 on sneakers: spotless, with a bright glint on the toe cap.
          <g data-part="polished-shoes">
            <path d={`M${x + 4 * dir} 520 C${x + 11 * dir} 519 ${x + 16 * dir} 522 ${x + 19 * dir} 528`} fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" opacity="0.95" />
            <ellipse cx={x + 12 * dir} cy="523" rx="2.4" ry="1.3" fill="#ffffff" />
          </g>
        )}
      </g>
    );
  };
  // Level 5: polished shoes (dulled while behind); level 6: a confident stance, toes turned a little out.
  const shine = polish >= 5 && level < 2;
  const stance = polish >= 6 && level < 2 ? 5 : 0;
  const legs = (
    <g key="legs">
      {vol(D, 'trousers', trousers, TR, {
        tube: true,
        inner: (
          <>
            {blob(D, 150, 390, 7, 45, 0.75)}
            {blob(D, 150, 282, 50, 10, 0.7)}
            <path d="M131 320 C130 390 131 450 132 514" fill="none" stroke={lit(TR, 0.2)} strokeWidth="1.6" opacity="0.45" />
            <path d="M169 320 C170 390 169 450 168 514" fill="none" stroke={dim(TR, 0.4)} strokeWidth="1.6" opacity="0.55" />
            {blob(D, 132, 420, 9, 4, 0.25)}
            {blob(D, 168, 420, 9, 4, 0.25)}
            {blob(D, 132, 512, 14, 6, 0.55)}
            {blob(D, 168, 512, 14, 6, 0.55)}
          </>
        ),
      })}
      {level >= 3 && (
        <g data-part="spill" transform="translate(-2 -24)">
          <path d="M160 418 C166 412 176 414 178 421 C180 428 172 433 166 431 C162 436 156 431 160 426 C155 424 156 419 160 418Z" fill="#6b4226" opacity="0.6" />
          <circle cx="170" cy="440" r="2.2" fill="#6b4226" opacity="0.5" />
        </g>
      )}
      {level >= 2 && (
        // wrinkled trouser legs
        <path d="M124 452 l10 -4 M123 470 l12 -2 M160 446 l10 4 M159 464 l12 2" stroke={dim(TR, 0.45)} strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
      )}
      <g transform={`translate(132 540) scale(0.86) rotate(${-stance} 0 -8) translate(-132 -540)`}>{shoe(132, -1, 'shoeL')}</g>
      <g transform={`translate(168 540) scale(0.86) rotate(${stance} 0 -8) translate(-168 -540)`}>{shoe(168, 1, 'shoeR')}</g>
      {level >= 2 && (
        // an untied lace trailing on the floor
        <path data-part="lace" d="M172 516 C180 521 177 530 185 535 C191 539 200 537 206 540" fill="none" stroke={leather ? '#c9b89c' : '#e3e6ee'} strokeWidth="2" strokeLinecap="round" />
      )}
    </g>
  );

  // Sitting, seen from the front: the lap toward the viewer, shins down to the floor.
  const seatedLegs = (
    <g key="legs-seated" data-part="seated">
      {vol(D, 'lap', 'M108 382 L192 382 C195 402 195 428 191 444 C182 452 160 452 153 446 L147 446 C140 452 118 452 109 444 C105 428 105 402 108 382Z', TR, {
        inner: (
          <>
            {blob(D, 150, 392, 46, 9, 0.5)}
            {blob(D, 150, 440, 6, 12, 0.6)}
            <path d="M131 400 C131 420 131 432 131 442 M169 400 C169 420 169 432 169 442" stroke={lit(TR, 0.18)} strokeWidth="1.4" opacity="0.4" />
          </>
        ),
      })}
      {vol(D, 'shinL', 'M119 438 L145 438 L143 520 L122 520Z', dim(TR, 0.08), { tube: true, inner: blob(D, 132, 444, 14, 8, 0.55) })}
      {vol(D, 'shinR', 'M155 438 L181 438 L178 520 L157 520Z', dim(TR, 0.12), { tube: true, inner: blob(D, 168, 444, 14, 8, 0.55) })}
      <g transform="translate(132 540) scale(0.86) translate(-132 -540)">{shoe(132, -1, 'shoeL')}</g>
      <g transform="translate(168 540) scale(0.86) translate(-168 -540)">{shoe(168, 1, 'shoeR')}</g>
    </g>
  );

  // ---- neck ----
  const neck = 'M130 136 L130.5 172 C130.5 180 124.5 184 117 186 L183 186 C175.5 184 169.5 180 169.5 172 L170 136Z';
  const neckEl = vol(D, 'neck', neck, dim(skin, 0.08), { rim: 0.5, inner: <>{blob(D, 150, 150, 26, 16, 0.75)}{blob(D, 164, 170, 6, 18, 0.35)}</> });

  // ---- torso and outfit ----
  const torso = developing
    ? 'M127 179 C113 181 97 183 91 194 C87 204 89 220 91 238 C93 262 97 300 99 352 L201 352 C203 300 207 262 209 238 C211 220 213 204 209 194 C203 183 187 181 173 179 C165 188 135 188 127 179Z'
    : 'M128 181 C116 183 101 186 95 196 C91 205 92 221 94 237 C96 259 100 291 102 336 L198 336 C200 291 204 259 206 237 C208 221 209 205 205 196 C199 186 184 183 172 181 C164 189 136 189 128 181Z';
  const tee = vol(D, 'tee', 'M126 184 C134 194 166 194 174 184 L178 350 L122 350Z', SHIRT, {
    rim: 0,
    inner: (
      <>
        {blob(D, 150, 192, 26, 10, 0.4)}
        <path d="M128 185 C136 195 164 195 172 185" fill="none" stroke={dim(SHIRT, 0.18)} strokeWidth="4.5" />
        {blob(D, 150, 330, 30, 10, 0.25)}
      </>
    ),
  });

  // Collared shirt from Capable up; the Leader's tie (loosened and swung aside when behind).
  const tieTurn = level >= 2 ? 16 : level === 1 ? 8 : 0;
  const shirtFront = blazer && (!dress || dress.collar) ? (
    <g key="shirtFront" data-part="shirt-collar">
      {tier >= 4 && (
        <g key="tie" data-part="tie" transform={tieTurn ? `translate(0 ${level >= 2 ? 8 : 3}) rotate(${tieTurn} 150 200)` : undefined}>
          <path d="M146 203 L154 203 L159.5 270 L150 282 L140.5 270Z" fill={D.soft(accent, 1.1)} />
          <path d="M147.5 214 l8 -5 M146.8 232 l9.5 -6 M146 250 l11 -7 M145.5 266 l10 -6" stroke={dim(accent, 0.3)} strokeWidth="2" opacity="0.5" />
          <path d="M144 193 L156 193 L154.5 204 L145.5 204Z" fill={D.soft(dim(accent, 0.1), 1)} />
        </g>
      )}
      <path d={level >= 2 ? 'M127 183 L141 197 L133 207 L119 192Z' : 'M127 183 L146 198 L139 207 L123 191Z'} fill={D.soft(SHIRT, 0.6)} />
      <path d="M173 183 L154 198 L161 207 L177 191Z" fill={D.soft(dim(SHIRT, 0.05), 0.6)} />
      {level >= 2 && <path d="M128 184 C124 176 117 167 108 162 C109 170 112 180 115 186 C117 190 121 192 124 192Z" fill={D.soft(SHIRT, 0.7)} data-part="popped-collar" />}
    </g>
  ) : null;

  let outfit: ReactNode;
  if (!developing) {
    const panelL = 'M128 181 C116 183 101 186 95 196 C91 205 92 221 94 237 C96 259 100 291 102 336 L103 347 L141 347 C139 322 137.5 282 136 244 C135 220 133.5 199 128 181Z';
    const panelR = 'M172 181 C184 183 199 186 205 196 C209 205 208 221 206 237 C204 259 200 291 198 336 L197 347 L159 347 C161 322 162.5 282 164 244 C165 220 166.5 199 172 181Z';
    const ribs = (x0: number, x1: number) =>
      Array.from({ length: Math.floor((x1 - x0) / 4.5) }, (_, i) => `M${(x0 + 2 + i * 4.5).toFixed(1)} 337 L${(x0 + 2 + i * 4.5).toFixed(1)} 346`).join(' ');
    outfit = (
      <g key="outfit">
        {tee}
        {vol(D, 'panelL', panelL, KNIT, {
          inner: (
            <>
              {blob(D, 132, 220, 8, 60, 0.35)}
              {blob(D, 110, 300, 16, 40, 0.25)}
              <path d={ribs(102, 141)} stroke={dim(KNIT, 0.2)} strokeWidth="1.3" />
              <path d="M102 336 L141 336" stroke={dim(KNIT, 0.25)} strokeWidth="1.6" />
            </>
          ),
        })}
        <g transform={level >= 2 ? 'translate(0 8)' : undefined}>
        {vol(D, 'panelR', panelR, dim(KNIT, 0.05), {
          inner: (
            <>
              {blob(D, 196, 260, 18, 70, 0.35)}
              <path d={ribs(159, 198)} stroke={dim(KNIT, 0.25)} strokeWidth="1.3" />
              <path d="M159 336 L198 336" stroke={dim(KNIT, 0.3)} strokeWidth="1.6" />
            </>
          ),
        })}
        </g>
        {/* button bands */}
        <path d="M129 183 C134.5 201 136 222 137 246 C138.5 284 140 322 141.5 346" fill="none" stroke={lit(KNIT, 0.2)} strokeWidth="4.5" />
        <path d="M171 183 C165.5 201 164 222 163 246 C161.5 284 160 322 158.5 346" fill="none" stroke={KNIT} strokeWidth="4.5" />
        {[268, 296, 324].map((y) => (
          <circle key={y} cx={160.5 + (y - 268) * -0.02} cy={y} r="2.1" fill={dim(KNIT, 0.4)} />
        ))}
        {/* visitor badge clipped at the hip on a short ribbon (the other hip holds the pins) */}
        {hipBadge(109, 306, level >= 2 ? 'rotate(-28 119 300)' : messy ? 'rotate(-16 119 306)' : 'rotate(-4 119 318)')}
      </g>
    );
  } else if (dress?.cut === 'shirt') {
    // A button-down shirt tucked in with a belt, open at the neck; reading glasses hooked on the front.
    outfit = (
      <g key="outfit">
        {vol(D, 'shirtBody', torso, SHIRT, {
          inner: (
            <>
              {blob(D, 150, 200, 40, 12, 0.3)}
              {blob(D, 197, 262, 15, 72, 0.35)}
              {blob(D, 103, 280, 10, 60, 0.22)}
              <path d="M118 300 C124 318 128 332 130 346 M182 300 C176 318 172 332 170 346" fill="none" stroke={dim(SHIRT, 0.14)} strokeWidth="1.4" opacity="0.8" />
            </>
          ),
        })}
        {/* open neck */}
        <path d="M135 186 L150 207 L165 186Z" fill={dim(skin, 0.1)} />
        {/* placket and buttons */}
        <path d="M150 206 L150 342 M155 206 L155 342" stroke={dim(SHIRT, 0.16)} strokeWidth="1.3" />
        {[222, 248, 274, 300, 326].map((y) => (
          <circle key={y} cx="152.5" cy={y} r="1.9" fill={dim(SHIRT, 0.35)} />
        ))}
        {/* chest pocket with a pen in the accent colour */}
        <path d="M165 236 h22 v21 c0 3 -2 4.5 -4.5 4.5 h-13 c-2.5 0 -4.5 -1.5 -4.5 -4.5z" fill={lit(SHIRT, 0.05)} stroke={dim(SHIRT, 0.2)} strokeWidth="1.3" />
        <rect x="181" y="226" width="3.4" height="15" rx="1.5" fill={accent} />
        {/* collar points */}
        <path d="M127 181 L148 200 L140 210 L121 190Z" fill={D.soft(SHIRT, 0.6)} />
        <path d="M173 181 L152 200 L160 210 L179 190Z" fill={D.soft(dim(SHIRT, 0.05), 0.6)} />
        {/* belt */}
        <rect x="100" y="342" width="100" height="9" rx="2" fill="#3a2a20" />
        <rect x="143" y="341.5" width="13" height="10" rx="1.5" fill="none" stroke="#c9b48a" strokeWidth="1.8" />
        {dress.readingGlasses && (
          <g key="readers" data-part="reading-glasses" transform="rotate(-6 152 216)">
            <path d="M152.5 204 L151 211" stroke="#3a2f2a" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="144" cy="217" r="6.5" fill="#ffffff" fillOpacity="0.28" stroke="#3a2f2a" strokeWidth="2" />
            <circle cx="160" cy="217" r="6.5" fill="#ffffff" fillOpacity="0.28" stroke="#3a2f2a" strokeWidth="2" />
            <path d="M150.4 215.5 q1.6 -2.2 3.2 0" fill="none" stroke="#3a2f2a" strokeWidth="1.8" />
            <ellipse cx="142" cy="215" rx="2" ry="1.2" fill="#ffffff" opacity="0.6" />
          </g>
        )}
      </g>
    );
  } else {
    const jacketL = 'M127 179 C113 181 97 183 91 194 C87 204 89 220 91 238 C93 262 97 300 99 352 L143 352 C141 320 139.5 280 138 242 C137 222 136 200 127 179Z';
    const jacketR = 'M173 179 C187 181 203 183 209 194 C213 204 211 220 209 238 C207 262 203 300 201 352 L157 352 C159 320 160.5 280 162 242 C163 222 164 200 173 179Z';
    outfit = (
      <g key="outfit">
        {tee}
        {shirtFront}
        {vol(D, 'jacketL', jacketL, J, {
          inner: (
            <>
              {blob(D, 134, 230, 8, 60, 0.4)}
              {blob(D, 112, 300, 16, 40, 0.3)}
              <path d="M108 344 L143 344" stroke={dim(J, 0.3)} strokeWidth="1.5" />
            </>
          ),
        })}
        <g transform={level >= 2 ? 'translate(2 7) rotate(3 173 180)' : undefined}>
        {vol(D, 'jacketR', jacketR, dim(J, 0.04), {
          inner: (
            <>
              {blob(D, 198, 260, 18, 70, 0.4)}
              <path d="M157 344 L192 344" stroke={dim(J, 0.35)} strokeWidth="1.5" />
            </>
          ),
        })}
        </g>
        {/* accent piping down the front edges */}
        {!blazer && <path d="M127.5 181 C136 201 137.5 222 138.5 244 C140 282 141.5 320 143 351" fill="none" stroke={accent} strokeWidth="2.6" />}
        {!blazer && <path d="M172.5 181 C164 201 162.5 222 161.5 244 C160 282 158.5 320 157 351" fill="none" stroke={accent} strokeWidth="2.6" />}
        {/* chest pocket with an accent flap edge */}
        {!blazer && (
          <>
            <rect x="108" y="236" width="24" height="26" rx="3" fill={dim(J, 0.12)} />
            <path d="M107 236 h26 v7 h-26z" fill={lit(J, 0.08)} />
            <path d="M107 243 h26" stroke={accent} strokeWidth="1.8" />
          </>
        )}
        {blazer && <path d="M108 300 h24 M168 300 h24" stroke={dim(J, 0.35)} strokeWidth="1.8" strokeLinecap="round" />}
        {/* collar */}
        {!blazer && vol(D, 'collarL', 'M127 179 C133 191 139 199 146 205 L136.5 214 C130 204 124 194 119 184Z', lit(J, 0.08), { rim: 0 })}
        {!blazer && vol(D, 'collarR', 'M173 179 C167 191 161 199 154 205 L163.5 214 C170 204 176 194 181 184Z', J, { rim: 0.6 })}
        {/* blazer lapels with a notch; the right one sits crooked when behind */}
        {blazer && vol(D, 'lapelL', 'M127 180 C131 198 136 222 141 252 L133 241 L125 219 L130 214 L119 188Z', lit(J, 0.1), { rim: 0 })}
        {blazer && (
          <g transform={level >= 2 ? 'translate(2 7) rotate(3 173 180)' : undefined}>
            {vol(D, 'lapelR', 'M173 180 C169 198 164 222 159 252 L167 241 L175 219 L170 214 L181 188Z', J, { rim: 0.6 })}
          </g>
        )}
        {blazer && <circle cx="158" cy="300" r="2.6" fill={dim(J, 0.45)} />}
        {/* breast pocket (a pen and a pocket square go here once earned) */}
        {blazer && !dress && <path d="M176 245 h18" stroke={dim(J, 0.35)} strokeWidth="1.6" />}
        {/* team lanyard and badge */}
        {(dress ? dress.lanyard : tier <= 3) && (
        <g key="lanyard">
        {bright && <path d="M134 186 C139 214 144 240 148 262 M166 186 C161 214 156 240 152 262" fill="none" stroke="#e2b84a" strokeWidth="7.4" strokeLinecap="round" />}
        <path d="M134 186 C139 214 144 240 148 262 M166 186 C161 214 156 240 152 262" fill="none" stroke={ribbon} strokeWidth={bright ? 5 : 4.2} strokeLinecap="round" data-part="badge-ribbon" data-bright={bright || undefined} />
        <path d="M134 186 C139 214 144 240 148 262" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.35" />
        {bright && <path d="M134.5 188 C139.5 214 144.3 240 148 260 M165.5 188 C160.5 214 155.7 240 152 260" fill="none" stroke="#ffffff" strokeWidth="1.5" opacity="0.85" />}
        <rect x="146" y="258" width="8" height="8" rx="2" fill={gold ? '#c99a2e' : '#b8bfcc'} />
        <g transform={level >= 2 ? 'rotate(-24 150 262)' : messy ? 'rotate(-14 150 268)' : 'rotate(-2 150 280)'}>
          {badgeCard(139, 264, 22, 30, true)}
        </g>
        </g>
        )}
        {/* the Leader wears the team badge clipped at the hip on a short ribbon */}
        {!dress && tier >= 4 && hipBadge(177, 322, level >= 2 ? 'rotate(24 187 316)' : messy ? 'rotate(14 187 322)' : 'rotate(3 187 334)')}
      </g>
    );
  }

  // ---- growth: school signature items (Academy Stage 3) ----
  // Embroidered shield patches down the upper arm on the viewer's right (it hangs from the same shoulder in
  // every pose): gold stitching, a navy field and the school's emblem. Up to three; coworkers wear none.
  const patches = dress || silhouette ? [] : signatures.slice(0, 3);
  const patchLayer = patches.length ? (
    <g key="signatures" data-part="signatures" data-count={patches.length}>
      {patches.map((icon, i) => {
        const t = [0.27, 0.7, 1.1][i];
        const x = 194.5 + 11 * t;
        const y = 199 + 48 * t + 6;
        const w = 17.5;
        const h = 20;
        const shield = `M${x - w / 2} ${y - h / 2} L${x + w / 2} ${y - h / 2} L${x + w / 2} ${y + h * 0.05} C${x + w / 2} ${y + h * 0.3} ${x + 2} ${y + h * 0.45} ${x} ${y + h / 2} C${x - 2} ${y + h * 0.45} ${x - w / 2} ${y + h * 0.3} ${x - w / 2} ${y + h * 0.05}Z`;
        const g = 12.5;
        return (
          <g key={`sig${i}`} data-part="signature" data-icon={icon} transform={`rotate(-13 ${x} ${y})`}>
            <path d={shield} fill={SHADOW} opacity="0.3" transform="translate(0.8 1.2)" />
            <path d={shield} fill="#1b2a4a" stroke="#d9b04a" strokeWidth="1.5" strokeLinejoin="round" />
            <path d={shield} fill="none" stroke="#f3dc8f" strokeWidth="0.5" strokeDasharray="1.4 1.2" transform={`translate(${x} ${y}) scale(0.8) translate(${-x} ${-y})`} />
            <SignatureGlyph icon={icon} color="#f1cf6b" size={g} x={x - g / 2} y={y - g / 2 - 0.8} weight={3.2} />
          </g>
        );
      })}
    </g>
  ) : null;

  // ---- growth: lesson items (pins and objects) ----
  // The breast pocket: on the blazer the wearer's left chest; on the Developing jacket its chest pocket.
  const pocket: { x: number; y: number } | null = blazer ? { x: 176, y: 245 } : developing ? { x: 108, y: 236 } : null;
  const pin = (week: number, x: number, y: number) => {
    const g = 2 * (PIN_R - 1.5) * 1.08;
    return (
      <g key={`pin${week}`} data-part="pin" data-week={week}>
        <circle cx={x + 0.9} cy={y + 1.5} r={PIN_R} fill={SHADOW} opacity="0.35" />
        <circle cx={x} cy={y} r={PIN_R} fill={D.soft('#e2b84a', 1.5)} stroke="#6e4f12" strokeWidth="0.9" />
        <circle cx={x} cy={y} r={PIN_R - 1.5} fill={D.soft(lit(accent, 0.32), 0.5)} />
        <AbilityGlyph week={week} color="#0b1120" size={g} x={x - g / 2} y={y - g / 2} weight={3.6} />
        <path d={`M${x - 6.4} ${y - 3} A${PIN_R - 2.2} ${PIN_R - 2.2} 0 0 1 ${x - 2} ${y - 7}`} fill="none" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" opacity="0.6" />
      </g>
    );
  };
  const cardiganPins = tier === 1 && !developing && !action;
  const slots = cardiganPins ? PIN_SLOTS_CARDIGAN : PIN_SLOTS_CHEST;
  const pinWeeks = [...owned].sort((a, b) => a - b);
  const pinLayer = pinWeeks.length ? (
    <g key="pins" data-part="pins" data-count={pinWeeks.length} transform={level >= 2 ? (cardiganPins ? 'translate(0 8)' : 'translate(2 7) rotate(3 173 180)') : undefined}>
      {pinWeeks.slice(0, slots.length).map((w, i) => pin(w, slots[i][0], slots[i][1]))}
    </g>
  ) : null;
  const growth = owned.size ? (
    <g key="growth">
      {has(4) && (
        <g key="headset" data-part="headset">
          <path d="M124 183 C128 196 172 196 176 183" fill="none" stroke="#1d2230" strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="123" cy="181" r="8.5" fill="#262c3b" />
          <circle cx="123" cy="181" r="5" fill={accent} opacity="0.85" />
          <circle cx="177" cy="181" r="8.5" fill="#2a3142" />
          <circle cx="177" cy="181" r="5" fill={accent} opacity="0.7" />
          <path d="M171 187 C166 197 160 202 153 204" fill="none" stroke="#1d2230" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="152" cy="204.5" r="2.6" fill="#1d2230" />
        </g>
      )}
      {pocket && has(7) && (
        <g key="pocket-square" data-part="pocket-square" transform={blazer ? 'translate(4 0)' : undefined}>
          <path d={`M${pocket.x} ${pocket.y} L${pocket.x + 3.5} ${pocket.y - 9} L${pocket.x + 7} ${pocket.y - 3} L${pocket.x + 10.5} ${pocket.y - 9.5} L${pocket.x + 14} ${pocket.y}Z`} fill={lit(accent, 0.2)} />
          <path d={`M${pocket.x + 3.5} ${pocket.y - 9} L${pocket.x + 5} ${pocket.y}`} stroke={dim(accent, 0.25)} strokeWidth="0.9" opacity="0.6" />
        </g>
      )}
      {pocket && has(3) && (
        <g key="pen" data-part="pen" transform={`translate(${blazer ? 0.5 : has(7) ? 17 : 14} 0)`}>
          <rect x={pocket.x} y={pocket.y - 17} width="3.6" height="17" rx="1.6" fill={accent} />
          <rect x={pocket.x} y={pocket.y - 17} width="3.6" height="4" rx="1.6" fill="#e8ecf3" />
          <rect x={pocket.x + 2.6} y={pocket.y - 14} width="1.3" height="9" rx="0.6" fill="#c9ced8" />
        </g>
      )}
    </g>
  ) : null;
  // The watch (Week 1) sits just above the cuff of the arm on the viewer's right.
  const watch = (x: number, y: number, angle: number) =>
    has(1) ? (
      <g key="watch" data-part="watch" transform={`rotate(${angle} ${x} ${y})`}>
        <rect x={x - 10} y={y - 4} width="20" height="8" rx="3" fill="#1d2230" />
        <rect x={x - 6.5} y={y - 7} width="13" height="14" rx="4" fill={D.soft('#c9ced8', 1)} />
        <rect x={x - 4.5} y={y - 5} width="9" height="10" rx="2.5" fill="#1b2232" />
        <path d={`M${x} ${y - 3} v3 l2.4 1.6`} stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.85" />
      </g>
    ) : null;
  const hem = developing ? 350 : 345;
  const roughClothes = messy ? (
    <g key="roughClothes" data-part="rough-clothes">
      {/* shirt tail hanging out under the hem */}
      <path d={`M140 ${hem - 4} L170 ${hem - 4} C171 ${hem + 10} 163 ${hem + 17} 152 ${hem + 14} C146 ${hem + 13} 139 ${hem + 12} 140 ${hem - 4}Z`} fill={dim(SHIRT, 0.04)} />
      <path d={`M144 ${hem + 3} C150 ${hem + 8} 158 ${hem + 8} 166 ${hem + 3}`} fill="none" stroke={dim(SHIRT, 0.2)} strokeWidth="1.2" />
      {/* creases and a coffee stain on the shirt; right after a miss, lunch on it too */}
      {level >= 2 && <path d="M144 302 l9 5 M145 336 l9 -4 M152 228 l6 4" stroke={dim(SHIRT, 0.3)} strokeWidth="1.3" strokeLinecap="round" />}
      {level >= 2 && (
        <g data-part="coffee">
          <ellipse cx="150" cy="318" rx="6" ry="4.8" fill="#8a5a35" opacity="0.55" />
          <circle cx="154.5" cy="327" r="1.8" fill="#8a5a35" opacity="0.5" />
        </g>
      )}
      {level >= 3 && (
        <g data-part="stain">
          <path d="M146 226 C151 220 159 223 158 229 C162 233 157 239 152 236 C150 241 144 238 146 233 C141 231 142 226 146 226Z" fill="#c2412d" opacity="0.8" />
          <path d="M152 236 C152.5 241 153.5 245 152.5 248" stroke="#c2412d" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />
          <ellipse cx="147" cy="282" rx="4.5" ry="3.4" fill="#d9a520" opacity="0.85" />
          <path d="M147 285 C147.5 289 146.5 292 147 295" stroke="#d9a520" strokeWidth="2" strokeLinecap="round" opacity="0.75" />
        </g>
      )}
    </g>
  ) : null;

  // ---- arms, hands and the notebook ----
  const sleeve = dress ? (dress.cut === 'shirt' ? SHIRT : J) : developing ? JACKET : KNIT;
  const rolled = dress?.cut === 'shirt';
  const hand = (key: string, x: number, y: number, angle: number, flip: 1 | -1) => (
    // A relaxed hand: palm, four fingers curled a little, and the thumb along the side.
    <g key={key} transform={`translate(${x} ${y}) rotate(${angle}) scale(${flip * 1.05} 1.25)`}>
      {vol(D, `${key}palm`, 'M-8.5 -2 C-9.5 6 -9 12 -7.5 16 L-6.5 25 C-5.5 28 -3 28 -2.5 25 L-1.8 27 C-1 30 2 30 2.4 27 L3 26 C3.8 29 6.5 28.6 6.8 25.5 L7.2 22 C8.2 24 10 23 9.6 20 L8.8 13 C9.8 8 9.4 3 8.5 -2 C5 -4.5 -5 -4.5 -8.5 -2Z', skin, { rim: 0.4, inner: blob(D, 0, -1, 10, 5, 0.4) })}
      <path d="M-8 3 C-12 8 -12 15 -9 19" fill="none" stroke={dim(skin, 0.16)} strokeWidth="5" strokeLinecap="round" />
      <path d="M-2.4 16 v8 M2.2 16 v9 M6.4 15 v8" stroke={dim(skin, 0.32)} strokeWidth="0.9" strokeLinecap="round" opacity="0.6" />
    </g>
  );
  const cuff = (key: string, x: number, y: number, angle: number) => (
    <rect key={key} x={x - 10.5} y={y - 4} width="21" height="8" rx="4" fill={developing ? dim(JACKET, 0.15) : dim(KNIT, 0.12)} transform={`rotate(${angle} ${x} ${y})`} />
  );
  const notebook = (key: string, cx: number, cy: number, angle: number, w: number, h: number, rings: 'top' | 'side') => (
    <g key={key} transform={`rotate(${angle} ${cx} ${cy})`}>
      <rect x={cx - w / 2 + 2} y={cy - h / 2 + 3} width={w} height={h} rx="4" fill={SHADOW} opacity="0.25" />
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx="4" fill="#e9e4da" />
      <rect x={cx - w / 2 - 1.5} y={cy - h / 2 - 1.5} width={w} height={h} rx="4" fill={D.soft(accent, 1.1)} />
      <rect x={cx - w / 2 + 8} y={cy - h / 2 + 18} width={w - 22} height="12" rx="2" fill="#ffffff" opacity="0.85" />
      {rings === 'top'
        ? Array.from({ length: Math.floor(w / 8) }, (_, i) => (
            <path key={i} d={`M${cx - w / 2 + 6 + i * 8} ${cy - h / 2 + 3} a3 4 0 0 1 0 -7`} fill="none" stroke="#c9ced8" strokeWidth="2" strokeLinecap="round" />
          ))
        : null}
    </g>
  );

  // Loose papers and a sticky note poking out of whatever the character carries (behind).
  const papers = (key: string, cx: number, top: number, angle: number) =>
    level >= 2 ? (
      <g key={key} data-part="papers" transform={`rotate(${angle} ${cx} ${top})`}>
        <rect x={cx - 15} y={top - 14} width="20" height="24" rx="1.5" fill="#fbfaf6" transform={`rotate(-14 ${cx - 5} ${top})`} />
        <path d={`M${cx - 12} ${top - 8} h12 M${cx - 12} ${top - 4} h10`} stroke="#b8bfcc" strokeWidth="1.2" transform={`rotate(-14 ${cx - 5} ${top})`} />
        <rect x={cx - 2} y={top - 12} width="18" height="22" rx="1.5" fill="#f1efe8" transform={`rotate(18 ${cx + 7} ${top})`} />
        <rect x={cx + 4} y={top - 6} width="13" height="13" rx="1" fill="#ffe27a" transform={`rotate(34 ${cx + 10} ${top})`} />
      </g>
    ) : null;
  // What the character carries under the arm: notebook (Developing), tablet (Capable), leather
  // portfolio (Leader).
  const carried = (cx: number, cy: number, angle: number) => {
    if (dress?.carry === 'none') return null;
    if (dress?.carry === 'laptop')
      return (
        <g key="laptop" data-part="laptop" transform={`rotate(${angle} ${cx} ${cy})`}>
          <rect x={cx - 16} y={cy - 46} width="34" height="94" rx="5" fill={SHADOW} opacity="0.25" />
          <rect x={cx - 18} y={cy - 48} width="34" height="94" rx="5" fill={D.soft('#c4c9d2', 1)} />
          <rect x={cx - 18} y={cy - 48} width="5" height="94" rx="2.5" fill="#9aa1ad" />
          <circle cx={cx + 1} cy={cy - 1} r="4" fill="#eef0f4" opacity="0.8" />
        </g>
      );
    if (tier >= 4)
      return (
        <g key="portfolio" data-part="portfolio" transform={`rotate(${angle} ${cx} ${cy})`}>
          <rect x={cx - 16} y={cy - 42} width="36" height="88" rx="5" fill={SHADOW} opacity="0.25" />
          <rect x={cx - 18} y={cy - 44} width="36" height="88" rx="5" fill={D.soft('#5e3b25', 1.1)} />
          <rect x={cx - 15} y={cy - 41} width="30" height="82" rx="3.5" fill="none" stroke="#c99a6a" strokeWidth="1.1" strokeDasharray="2.5 2" opacity="0.8" />
          <rect x={cx + 12} y={cy - 6} width="7" height="12" rx="2" fill="#e8c35a" />
        </g>
      );
    if (tier === 3)
      return (
        <g key="tablet" data-part="tablet" transform={`rotate(${angle} ${cx} ${cy})`}>
          <rect x={cx - 16} y={cy - 42} width="36" height="88" rx="6" fill={SHADOW} opacity="0.25" />
          <rect x={cx - 18} y={cy - 44} width="36" height="88" rx="6" fill={D.soft('#2a2f3c', 1)} />
          <rect x={cx - 14.5} y={cy - 39} width="29" height="76" rx="3" fill={D.soft(accent, 0.8)} opacity="0.55" />
          <path d={`M${cx - 10} ${cy - 30} h18 M${cx - 10} ${cy - 23} h12 M${cx - 10} ${cy - 16} h15`} stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
        </g>
      );
    return notebook('notebook', cx, cy, angle, 36, 88, 'side');
  };

  let arms: ReactNode;
  if (!developing) {
    // Viewer-left arm holds the notebook to the chest; the other arm hangs relaxed.
    const upperL: P[] = [[107, 200], [96, 245], [99, 288]];
    const foreL: P[] = [[99, 288], [128, 283], [158, 264]];
    const armR: P[] = [[194, 201], [206, 248], [209, 296], [208, 345], [204, 392]];
    arms = (
      <>
        {papers('papersN', 150, 206, -7)}
        {notebook('notebook', 148, 250, -7, 62, 80, 'top')}
        {has(3) && (
          // No pocket yet: the pen clips to the notebook's cover.
          <g key="pen" data-part="pen" transform="rotate(-7 148 250)">
            <rect x="168" y="206" width="3.8" height="22" rx="1.7" fill={accent} />
            <rect x="168" y="206" width="3.8" height="4.5" rx="1.7" fill="#e8ecf3" />
            <rect x="170.6" y="209" width="1.4" height="11" rx="0.6" fill="#c9ced8" />
          </g>
        )}
        {vol(D, 'upperL', limb(upperL, [14, 12.8, 11.8]), sleeve, { tube: true, inner: blob(D, 108, 210, 10, 16, 0.3) })}
        <circle cx="99" cy="288" r="11.8" fill={D.tube(sleeve)} />
        {vol(D, 'foreL', limb(foreL, [11.8, 10.8, 9.4]), sleeve, { tube: true, inner: blob(D, 103, 288, 12, 10, 0.35) })}
        {cuff('cuffL', 158, 264, -30 + 90)}
        {hand('handL', 167, 259, -112, 1)}
        {vol(D, 'armR', limb(armR, [14, 12.8, 11.8, 10.6, 9.4]), dim(sleeve, 0.05), { tube: true, inner: blob(D, 194, 210, 10, 18, 0.35) })}
        {cuff('cuffR', 204, 392, 4)}
        {watch(205.5, 382, 4)}
        {hand('handR', 204, 396, 6, -1)}
      </>
    );
  } else {
    // Notebook tucked under the viewer-left arm, smartwatch on the other wrist, shoulders back.
    const armL: P[] = [[106, 199], [94, 247], [91, 295], [95, 345], [101, 390]];
    const armR: P[] = [[194, 199], [206, 247], [209, 295], [206, 345], [200, 390]];
    arms = (
      <>
        {papers('papersN', 113, 252, 6)}
        {carried(113, 296, 6)}
        {rolled ? (
          // sleeves rolled to the elbow, bare forearms
          <>
            {vol(D, 'foreL', limb(armL.slice(1), [11.8, 11.2, 10.6, 9.4]), skin, { tube: true, rim: 0.4 })}
            {vol(D, 'armL', limb(armL.slice(0, 3), [14.5, 13, 12.4]), sleeve, { tube: true, inner: blob(D, 106, 210, 10, 16, 0.3) })}
            <rect x="79" y="290" width="24" height="11" rx="5" fill={dim(sleeve, 0.08)} transform="rotate(-4 91 295)" />
            <path d="M81 294 h20" stroke={dim(sleeve, 0.22)} strokeWidth="1.2" transform="rotate(-4 91 295)" />
          </>
        ) : (
          <>
            {vol(D, 'armL', limb(armL, [14.5, 13, 12, 10.8, 9.6]), sleeve, { tube: true, inner: blob(D, 106, 210, 10, 16, 0.3) })}
            {cuff('cuffL', 101, 390, -10)}
          </>
        )}
        {hand('handL', 102, 394, -8, 1)}
        {rolled ? (
          <>
            {vol(D, 'foreR', limb(armR.slice(1), [11.8, 11.2, 10.6, 9.4]), dim(skin, 0.05), { tube: true, rim: 0.4 })}
            {vol(D, 'armR', limb(armR.slice(0, 3), [14.5, 13, 12.4]), dim(sleeve, 0.05), { tube: true, inner: blob(D, 194, 210, 10, 18, 0.4) })}
            <rect x="197" y="290" width="24" height="11" rx="5" fill={dim(sleeve, 0.12)} transform="rotate(4 209 295)" />
            <path d="M199 294 h20" stroke={dim(sleeve, 0.25)} strokeWidth="1.2" transform="rotate(4 209 295)" />
          </>
        ) : (
          <>
            {vol(D, 'armR', limb(armR, [14.5, 13, 12, 10.8, 9.6]), dim(sleeve, 0.05), { tube: true, inner: blob(D, 194, 210, 10, 18, 0.4) })}
            {cuff('cuffR', 200, 390, 8)}
          </>
        )}
        {hand('handR', 199, 394, 8, -1)}
        {dress?.phone && (
          <g key="phone" data-part="phone" transform="translate(-9 66) rotate(10 211 338)">
            <rect x="203" y="322" width="15.5" height="28" rx="3.2" fill="#1d2230" />
            <rect x="204.8" y="324.6" width="11.9" height="22" rx="2" fill={accent} opacity="0.6" />
            <rect x="206" y="326" width="5" height="6" rx="1.2" fill="#ffffff" opacity="0.5" />
          </g>
        )}
        {dress?.phone && <path transform="translate(-9 66)" d="M199.5 333 C201 337 203.5 339 206.5 339" fill="none" stroke={dim(skin, 0.15)} strokeWidth="5" strokeLinecap="round" />}
        {!rolled && watch(202, 381, 8)}
      </>
    );
  }

  // Office actions replace the stage's carry pose. Points are in the upper body's own coordinates.
  let overHead: ReactNode = null;
  if (action) {
    const skinArm = dim(skin, 0.05);
    const upper = (key: string, pts: P[], shadeBy = 0) =>
      vol(D, key, limb(pts, [14.5, 13, 12.2]), dim(sleeve, shadeBy), { tube: true, inner: blob(D, pts[0][0], pts[0][1] + 10, 10, 16, 0.3) });
    const fore = (key: string, pts: P[], shadeBy = 0) =>
      vol(D, key, limb(pts, [12.2, 11, 9.6]), rolled ? skinArm : dim(sleeve, shadeBy), { tube: true, rim: 0.4 });
    const elbow = (x: number, y: number, shadeBy = 0) => <circle key={`elbow${x}`} cx={x} cy={y} r="12.2" fill={D.tube(rolled ? skinArm : dim(sleeve, shadeBy))} />;
    const wrist = (key: string, x: number, y: number, angle: number) => (rolled ? null : cuff(key, x, y, angle));
    if (action === 'typing') {
      // Elbows by the sides, forearms toward the viewer, hands resting on the keys.
      arms = (
        <>
          {upper('upL', [[106, 199], [97, 246], [98, 292]])}
          {upper('upR', [[194, 199], [203, 246], [202, 292]], 0.05)}
          {elbow(98, 292)}
          {elbow(202, 292, 0.05)}
          {fore('foreL', [[98, 292], [108, 310], [120, 326]])}
          {fore('foreR', [[202, 292], [192, 310], [180, 326]], 0.05)}
          {wrist('cuffL', 120, 326, -35)}
          {wrist('cuffR', 180, 326, 35)}
          {watch(185.5, 318, 35)}
          {hand('handL', 124, 330, -40, 1)}
          {hand('handR', 176, 330, 40, -1)}
        </>
      );
    } else if (action === 'tablet') {
      // A tablet held in both hands in front of the body, screen toward the face.
      arms = (
        <>
          {upper('upL', [[106, 199], [97, 246], [99, 290]])}
          {upper('upR', [[194, 199], [203, 246], [201, 290]], 0.05)}
          {elbow(99, 290)}
          {elbow(201, 290, 0.05)}
          {fore('foreL', [[99, 290], [110, 298], [122, 300]])}
          {fore('foreR', [[201, 290], [190, 298], [178, 300]], 0.05)}
          {watch(191, 297, 80)}
          <g key="held-tablet" data-part="held-tablet" transform="rotate(-4 150 298)">
            <rect x="112" y="276" width="76" height="50" rx="5" fill={SHADOW} opacity="0.25" />
            <rect x="110" y="273" width="80" height="52" rx="5" fill={D.soft('#2a2f3c', 1)} />
            <rect x="114" y="276.5" width="72" height="45" rx="2.5" fill={D.soft(accent, 0.6)} opacity="0.35" />
          </g>
          {hand('handL', 116, 296, -75, 1)}
          {hand('handR', 184, 296, 75, -1)}
        </>
      );
    } else if (action === 'phone') {
      // Viewer-left hand holds the phone to the ear (drawn over the head); the other arm hangs.
      arms = (
        <>
          {upper('upL', [[106, 199], [90, 232], [84, 262]])}
          {elbow(84, 262)}
          {vol(D, 'armR', limb([[194, 199], [206, 247], [209, 295], [206, 345], [200, 390]], [14.5, 13, 12, 10.8, 9.6]), dim(sleeve, 0.05), { tube: true, inner: blob(D, 194, 210, 10, 18, 0.4) })}
          {wrist('cuffR', 200, 390, 8)}
          {watch(202, 381, 8)}
          {hand('handR', 199, 394, 8, -1)}
        </>
      );
      overHead = (
        <g key="phone-arm" data-part="phone-call">
          {fore('foreL', [[84, 262], [92, 214], [108, 176]])}
          {wrist('cuffL', 108, 176, 25 + 180)}
          <rect x="104" y="118" width="13" height="30" rx="3" fill="#1d2230" transform="rotate(-12 110 133)" />
          {hand('handL', 112, 168, 160, -1)}
        </g>
      );
    } else {
      // Pointing to the viewer's left (at a board); the other arm keeps what it carries.
      arms = (
        <>
          {upper('upL', [[106, 199], [82, 222], [60, 238]])}
          {elbow(60, 238)}
          {fore('foreL', [[60, 238], [40, 240], [22, 236]])}
          {wrist('cuffL', 22, 236, 85)}
          <g key="pointing" transform="translate(16 236) rotate(95) scale(1.05 1.25)">
            <path d="M-7 -1 C-8 6 -6 11 0 12 C6 11 8 6 7 -1 C4 -3.5 -4 -3.5 -7 -1Z" fill={D.soft(skin, 0.6)} />
            <path d="M-2.5 9 L-2.5 26" stroke={skin} strokeWidth="5" strokeLinecap="round" />
            <path d="M-6 4 C-10 7 -9 11 -6 12" fill="none" stroke={dim(skin, 0.16)} strokeWidth="4.4" strokeLinecap="round" />
          </g>
          {carried(196, 296, -6)}
          {vol(D, 'armR', limb([[194, 199], [206, 247], [209, 295], [206, 345], [200, 390]], [14.5, 13, 12, 10.8, 9.6]), dim(sleeve, 0.05), { tube: true, inner: blob(D, 194, 210, 10, 18, 0.4) })}
          {wrist('cuffR', 200, 390, 8)}
          {watch(202, 381, 8)}
          {hand('handR', 199, 394, 8, -1)}
        </>
      );
    }
  }

  // ---- head ----
  const hp = hair(D, look);
  const ears = hp.ears ? (
    <g key="ears">
      {vol(D, 'earL', 'M106 104 C97 102 95 112 97 120 C99 128 104 130 108 127Z', dim(skin, 0.04), { rim: 0, inner: blob(D, 103, 116, 4, 8, 0.6) })}
      {vol(D, 'earR', 'M194 104 C203 102 205 112 203 120 C201 128 196 130 192 127Z', dim(skin, 0.08), { inner: blob(D, 197, 116, 4, 8, 0.6) })}
    </g>
  ) : null;
  const head = (
    <g key="head">
      {ears}
      {vol(D, 'head', HEAD, skin, {
        inner: (
          <>
            {/* hairline and brow-ridge shadow, cheek glow, jaw turning away */}
            {blob(D, 150, 72, 50, 16, 0.5)}
            {blob(D, 124, 126, 13, 9, 0.22, '#fff1e0')}
            {blob(D, 176, 128, 12, 9, 0.12, '#fff1e0')}
            {blob(D, 186, 132, 12, 26, 0.28)}
            {blob(D, 124, 128, 11, 6.5, f.blush * 0.55, '#e8766e')}
            {blob(D, 176, 128, 11, 6.5, f.blush * 0.45, '#e8766e')}
            {blob(D, 150, 160, 30, 9, 0.35)}
          </>
        ),
      })}
      {facialHair(D, look)}
      {look.age && (
        <g key="age" data-part="age-lines" fill="none" stroke={dim(skin, 0.3)} strokeLinecap="round" opacity="0.5">
          <path d="M131 85 C141 82 159 82 169 85" strokeWidth="1.3" />
          <path d="M135 91 C144 89 156 89 165 91" strokeWidth="1.1" />
          <path d="M116 107 l-5 -2.5 M116 112 l-5.5 0.5" strokeWidth="1.2" />
          <path d="M184 107 l5 -2.5 M184 112 l5.5 0.5" strokeWidth="1.2" />
        </g>
      )}
      {look.freckles &&
        [[121, 124], [127, 128], [117, 130], [124, 133], [131, 123], [179, 124], [173, 128], [183, 130], [176, 133], [169, 123], [146, 121], [154, 121]].map(([x, y], i) => (
          <circle key={`fr${i}`} cx={x} cy={y} r={1.1} fill={dim(look.skin, 0.35)} opacity="0.55" />
        ))}
      {/* nose: ambient shadow below, soft wing line, highlights on bridge and tip */}
      {blob(D, 151, 131.5, 10, 4.2, 0.45)}
      <path d="M143.5 127.5 C145.5 131.8 154.5 131.8 156.5 127.5" fill="none" stroke={dim(skin, 0.3)} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
      <path d="M152.5 112 C154.5 118 155.5 122 155 126" fill="none" stroke={dim(skin, 0.18)} strokeWidth="2" strokeLinecap="round" opacity="0.45" />
      <ellipse cx="148" cy="118" rx="2.2" ry="5" fill="#ffffff" opacity="0.18" />
      <ellipse cx="148.5" cy="125.5" rx="3" ry="2.2" fill="#ffffff" opacity="0.26" />
      {eye(D, EYES[0], f, 'l', look, motion)}
      {eye(D, EYES[1], f, 'r', look, motion)}
      {f.brows.map((pts, i) => (
        <path key={`brow${i}`} d={limb(pts.map(([x, y]) => [x, y + 3] as P), [2.4, 2.1, 1.2])} fill={dim(look.hair, 0.15)} />
      ))}
      {messy && roughFace(D, look, level)}
      {mouth(D, f, look)}
      {hp.front}
      {polish >= 2 && !dress && neatHair(look)}
      {messy && roughHair(look, level)}
    </g>
  );
  const back = hp.back;

  // ---- assembly ----
  // Head held higher with each stage; it sinks and tips when behind, and the whole body slumps.
  // Level 3 straightens the posture (head and shoulders up, no nervous tilt); level 6 adds a confident stance
  // (chest a little broader, chin up). The behind look's slump draws over both.
  const straight = polish >= 3 && !messy;
  const confident = polish >= 6 && !messy;
  const posture = (level >= 3 ? 5 : level === 2 ? 3.5 : messy ? 2 : leader ? -3 : capable ? -2 : developing ? -1 : 1) - (straight ? 1.5 : 0) - (confident ? 1 : 0);
  const tilt = `rotate(${f.tilt + (developing || straight ? 0 : 0.8) - (straight ? 0.6 : 0) + (level >= 3 ? 3.5 : level === 2 ? 2 : level === 1 ? 1 : 0)} 150 166) translate(0 ${f.drop + posture})`;
  const carriage = `${straight ? 'translate(0 -2.5) ' : ''}${confident ? 'translate(150 300) scale(1.035 1) translate(-150 -300) ' : ''}`;
  const lean = level >= 3 ? 'rotate(2.2 150 540) translate(0 3)' : level === 2 ? 'rotate(1.2 150 540) translate(0 2)' : undefined;
  const headCue = motion && cue?.kind === 'nod' ? 'char-nod' : motion && cue?.kind === 'ponder' ? 'char-ponder' : '';
  const bodyCue = motion && cue?.kind === 'cheer' ? 'char-cheer' : '';
  const cueKey = cue?.id ?? 'none';
  const headGroup = (content: ReactNode, key: string) => (
    <g key={key} transform={`${tilt} ${HEAD_FIT}`}>
      <g key={cueKey} className={headCue}>
        {content}
      </g>
    </g>
  );

  const body = (
    <>
      {seated ? seatedLegs : legs}
      <g transform={lean}>
      <g transform={seated ? `translate(0 ${SEAT_DROP}) ${carriage}${UPPER_FIT}` : `${carriage}${UPPER_FIT}`} data-polish={polish > 1 ? polish : undefined}>
      <g className={motion ? 'char-breathe' : undefined}>
        {headGroup(back, 'back')}
        <g data-part="body">
          {neckEl}
          {vol(D, 'torso', torso, dress ? (dress.cut === 'shirt' ? SHIRT : J) : developing ? JACKET : KNIT, { rim: 0 })}
          {outfit}
          {roughClothes}
          {growth}
          {pinLayer}
          {arms}
          {patchLayer}
        </g>
        {headGroup(head, 'head')}
        {overHead}
      </g>
      </g>
      </g>
    </>
  );

  return (
    <svg viewBox="0 0 300 560" className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} data-figure="soft" data-expression={expression} data-stage={dress ? tier : stage} data-rough={messy || undefined} data-mess={level || undefined} style={style}>
      {title && <title>{title}</title>}
      <defs>
        {silhouette && (
          <filter id={`${uid}sil`} x="-10%" y="-10%" width="120%" height="120%">
            <feFlood floodColor={silhouette} />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        )}
        {/* filled in below once the figure has been built */}
      </defs>
      {!silhouette && !messy && !dress && tier >= 3 && (
        // a warm glow behind a Capable / Leader character on pace
        <ellipse data-part="glow" cx="150" cy="300" rx={tier >= 4 ? 125 : 108} ry={tier >= 4 ? 250 : 228} fill={D.blob(tier >= 4 ? '#ffd98a' : '#a8dcff')} opacity={tier >= 4 ? 0.3 : 0.18} />
      )}
      {!silhouette && !messy && !dress && polish >= 7 && (
        // Level 7: a subtle glow in the team colour (out while behind, like the stage glow)
        <ellipse data-part="level-glow" cx="150" cy="292" rx="136" ry="266" fill={D.blob(accent)} opacity="0.2" />
      )}
      {!silhouette && <ellipse cx="150" cy="541" rx="58" ry="10" fill={D.blob('#000000')} opacity="0.5" />}
      {level >= 3 && (
        // a frazzled scribble over the head
        <path data-part="frazzle" transform="translate(196 66) scale(1.3) translate(-226 -40)" d="M226 40 c-4 -9 8 -14 12 -7 c4 7 -8 12 -10 4 c-2 -9 12 -12 15 -4 c3 8 -9 11 -10 3 c-1 -8 13 -9 14 -1 c1 6 -6 9 -9 5" fill="none" stroke="#9aa3b8" strokeWidth="2" strokeLinecap="round" opacity="0.9" />
      )}
      <g className={motion ? 'char-sway' : undefined}>
        <g key={`body-${cueKey}`} className={bodyCue} filter={silhouette ? `url(#${uid}sil)` : undefined}>
          {body}
        </g>
      </g>
      <defs>{[...D.items.values()]}</defs>
    </svg>
  );
}

function starPath(cx: number, cy: number, outer: number, inner: number): string {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  });
  return `M${pts.join(' L')}Z`;
}
