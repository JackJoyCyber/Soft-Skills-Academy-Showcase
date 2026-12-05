// Earlier placeholder figures drawn in SVG, now used for the coworker silhouettes (the team
// characters are drawn by SoftCharacter). Follows the art bible (Revision 2 §7, with the
// Theo change recorded in CLAUDE.md): neutral clothes plus one accent prop, tapered limbs, real
// hands and shoes, expressive faces. Final generated artwork replaces these through the art
// manifest (see CharacterArt) without code changes elsewhere.
// Frame: 300 x 560, feet on y = 540, centre line x = 150 (shared with processed art).
import { useId, type ReactNode } from 'react';
import { limb, type P } from './svgShapes';

export type Expression = 'neutral' | 'thinking' | 'pleased' | 'concerned';

type Hair = 'puff' | 'wavy' | 'asym' | 'curls' | 'lowbun' | 'sleekbun' | 'grey' | 'crop';
type Top = 'tee' | 'crew' | 'quarterzip' | 'blouse' | 'polo' | 'shirt' | 'knit';
type Pose = 'chest' | 'front' | 'cup' | 'under' | 'relaxed' | 'phone';
type Build = 'slim' | 'medium' | 'curvy' | 'broad';

interface Look {
  skin: string;
  skinShade: string;
  hair: string;
  hairLight: string;
  hairStyle: Hair;
  top: string;
  topStyle: Top;
  /** Open layer over the top (cardigan, blazer); its colour also dresses the sleeves. */
  layer?: string;
  longLayer?: boolean;
  bottoms: string;
  shoes: string;
  sole: string;
  build: Build;
  pose: Pose;
  /** Stage 2 jacket colour. */
  jacket: string;
  tall?: boolean;
  glasses?: string;
  beard?: string;
  headphones?: boolean;
  badge?: boolean;
  tote?: boolean;
  strap?: string;
  /** Head half-width (default 37) and brow weight (default 3). */
  headW?: number;
  browW?: number;
  stubble?: boolean;
}

const LOOKS: Record<string, Look> = {
  // Avery: warm brown skin, high coily puff; cardigan over a tee, notebook held close, visitor badge.
  avery: {
    skin: '#8a5536', skinShade: '#6b3f26', hair: '#1c130f', hairLight: '#3a2a22', hairStyle: 'puff',
    top: '#f3efe8', topStyle: 'tee', layer: '#c8bca8', bottoms: '#2c3550', shoes: '#eef0f4', sole: '#c9ced8',
    build: 'medium', pose: 'chest', jacket: '#33475a', badge: true,
  },
  // Theo: fair skin, wavy blonde hair, round tortoiseshell glasses, short trimmed beard; crewneck,
  // chinos, backpack strap, tablet in both hands.
  theo: {
    skin: '#f0c8a4', skinShade: '#d7a37c', hair: '#d9b45f', hairLight: '#f2d892', hairStyle: 'wavy',
    top: '#3e4a66', topStyle: 'crew', bottoms: '#cbb994', shoes: '#6b4a32', sole: '#3b2a1e',
    build: 'slim', pose: 'front', jacket: '#4a4e5c', glasses: '#7a4a26', beard: '#c49a52', strap: '#56606f',
  },
  // Sam: asymmetric cut with a longer top; quarter-zip, headphones around the neck, laptop hugged.
  sam: {
    skin: '#e9c6a2', skinShade: '#cda681', hair: '#1b1a22', hairLight: '#3a3846', hairStyle: 'asym',
    top: '#5d6c80', topStyle: 'quarterzip', bottoms: '#262c3d', shoes: '#eef0f4', sole: '#c9ced8',
    build: 'slim', pose: 'chest', jacket: '#3a4150', headphones: true,
  },
  // Elena: shoulder-length curls with a silver streak; blouse, long cardigan, tote, coffee tumbler.
  elena: {
    skin: '#c98d61', skinShade: '#a96f46', hair: '#2b1a13', hairLight: '#4a3226', hairStyle: 'curls',
    top: '#efe7da', topStyle: 'blouse', layer: '#4b4354', longLayer: true, bottoms: '#2f2a38', shoes: '#3b3240', sole: '#221d27',
    build: 'curvy', pose: 'cup', jacket: '#3d3446', tote: true,
  },
  // Kai: tall and broad, dark wavy hair in a low bun; polo, dark jeans, laptop sleeve under one arm.
  kai: {
    skin: '#9c6440', skinShade: '#7c4a2b', hair: '#17110d', hairLight: '#352820', hairStyle: 'lowbun',
    top: '#7d8aa0', topStyle: 'polo', bottoms: '#24304a', shoes: '#eef0f4', sole: '#c9ced8',
    build: 'broad', pose: 'under', jacket: '#3b4256', tall: true, headW: 39.5, browW: 3.8, stubble: true,
  },
  // Coworkers are drawn as neutral silhouettes until their art arrives; the outlines keep them distinct.
  priya: {
    skin: '#a8754f', skinShade: '#8a5a38', hair: '#16100c', hairLight: '#2e231c', hairStyle: 'sleekbun',
    top: '#3b4a42', topStyle: 'knit', layer: '#2f3c35', bottoms: '#222838', shoes: '#2a2f3d', sole: '#1a1d26',
    build: 'medium', pose: 'relaxed', jacket: '#2f3c35',
  },
  marcus: {
    skin: '#e2b896', skinShade: '#c69a76', hair: '#a7adb5', hairLight: '#c8cdd4', hairStyle: 'grey',
    top: '#d8dde6', topStyle: 'shirt', bottoms: '#2a3040', shoes: '#4a3a2c', sole: '#2a2018',
    build: 'medium', pose: 'relaxed', jacket: '#3a4050', beard: '#a7adb5', tall: true,
  },
  dana: {
    skin: '#6e4529', skinShade: '#55331d', hair: '#120c09', hairLight: '#2a1d15', hairStyle: 'crop',
    top: '#cfd5df', topStyle: 'knit', layer: '#3a4256', bottoms: '#242a3a', shoes: '#2a2f3d', sole: '#1a1d26',
    build: 'broad', pose: 'phone', jacket: '#3a4256',
  },
};

const BUILDS: Record<Build, { sh: number; ch: number; wa: number; hi: number; leg: number; arm: number }> = {
  slim: { sh: 44, ch: 39, wa: 33, hi: 36, leg: 17, arm: 11.5 },
  medium: { sh: 47, ch: 42, wa: 35, hi: 39, leg: 18, arm: 12.5 },
  curvy: { sh: 46, ch: 44, wa: 37, hi: 46, leg: 20, arm: 13 },
  broad: { sh: 53, ch: 49, wa: 42, hi: 44, leg: 20, arm: 14.5 },
};

interface Props {
  characterId: string;
  accent: string;
  stage?: number;
  expression?: Expression;
  className?: string;
  title?: string;
  /** Draw a flat silhouette in this colour instead of the full figure. */
  silhouette?: string;
}

const CX = 150;

export function CharacterFigure({ characterId, accent, stage = 1, expression = 'neutral', className, title, silhouette }: Props) {
  const uid = useId().replace(/:/g, '');
  const L = LOOKS[characterId] ?? LOOKS.avery;
  const B = BUILDS[L.build];
  const developing = stage >= 2;
  const scale = L.tall ? 1.035 : 1;
  const sleeve = developing ? L.jacket : L.layer ?? L.top;
  const sleeveShade = shade(sleeve, 0.78);

  // Key heights
  const SHOULDER = 170;
  const WAIST = 272;
  const HIP = 322;
  const ANKLE = 522;

  // ---- arms (centre lines) ----
  const shL: P = [CX - B.sh + 9, SHOULDER + 10];
  const shR: P = [CX + B.sh - 9, SHOULDER + 10];
  const relaxedL: P[] = [shL, [CX - B.sh - 5, 258], [CX - B.sh - 1, 326]];
  const relaxedR: P[] = [shR, [CX + B.sh + 5, 258], [CX + B.sh + 1, 326]];
  let armL = relaxedL;
  let armR = relaxedR;
  let handL: P = [CX - B.sh - 1, 336];
  let handR: P = [CX + B.sh + 1, 336];
  let handLAngle = 6;
  let handRAngle = -6;
  // Character's right arm is on the viewer's left.
  if (L.pose === 'chest') {
    armL = [shL, [CX - B.sh - 3, 252], [CX - 16, 236]];
    handL = [CX - 8, 232];
    handLAngle = 70;
  } else if (L.pose === 'front') {
    armL = [shL, [CX - B.sh - 2, 250], [CX - 30, 292]];
    armR = [shR, [CX + B.sh + 2, 250], [CX + 30, 292]];
    handL = [CX - 30, 294];
    handR = [CX + 30, 294];
    handLAngle = 40;
    handRAngle = -40;
  } else if (L.pose === 'cup') {
    armR = [shR, [CX + B.sh + 6, 254], [CX + 32, 280]];
    handR = [CX + 30, 282];
    handRAngle = -60;
  } else if (L.pose === 'under') {
    armR = [shR, [CX + B.sh + 12, 256], [CX + B.sh + 9, 324]];
    handR = [CX + B.sh + 9, 334];
  } else if (L.pose === 'phone') {
    armR = [shR, [CX + B.sh + 6, 254], [CX + 34, 270]];
    handR = [CX + 32, 268];
    handRAngle = -70;
  }
  const armW = [B.arm, B.arm - 1.5, B.arm - 3.5];

  // ---- torso ----
  const neckHalf = 19;
  const torso = (h: number, sh: number, ch: number, wa: number, hi: number) =>
    `M${CX - neckHalf} ${SHOULDER - 8} C${CX - sh + 10} ${SHOULDER - 6} ${CX - sh - 2} ${SHOULDER} ${CX - sh} ${SHOULDER + 18}` +
    ` C${CX - ch - 1} ${205} ${CX - wa - 1} ${238} ${CX - wa} ${WAIST} C${CX - wa} ${290} ${CX - hi} ${300} ${CX - hi} ${h}` +
    ` L${CX + hi} ${h} C${CX + hi} ${300} ${CX + wa} ${290} ${CX + wa} ${WAIST} C${CX + wa + 1} ${238} ${CX + ch + 1} ${205} ${CX + sh} ${SHOULDER + 18}` +
    ` C${CX + sh + 2} ${SHOULDER} ${CX + sh - 10} ${SHOULDER - 6} ${CX + neckHalf} ${SHOULDER - 8} Z`;
  const torsoPath = torso(HIP + 4, B.sh, B.ch, B.wa, B.hi);

  // ---- legs ----
  const legL: P[] = [[CX - B.hi / 2 + 1, HIP - 4], [CX - B.hi / 2 + 2, 430], [CX - 17, ANKLE]];
  const legR: P[] = [[CX + B.hi / 2 - 1, HIP - 4], [CX + B.hi / 2 - 2, 430], [CX + 17, ANKLE]];
  const legW = [B.leg, B.leg - 3.5, 10.5];

  const g = (id: string) => `url(#${id}-${uid})`;

  const hw = L.headW ?? 37;
  const face = <Face expression={expression} look={L} />;

  const body: ReactNode = (
    <g>
      {/* back hair (behind head and shoulders) */}
      <BackHair look={L} />

      {/* legs and shoes */}
      <path d={limb(legL, legW)} fill={L.bottoms} />
      <path d={limb(legR, legW)} fill={L.bottoms} />
      <path d={limb(legR, legW)} fill={g('legshade')} />
      <path d={`M${CX - B.hi / 2 + 2} 360 L${CX - B.hi / 2 + 3} 500`} stroke={shade(L.bottoms, 0.75)} strokeWidth="1.5" opacity="0.6" />
      <path d={`M${CX + B.hi / 2 - 2} 360 L${CX + B.hi / 2 - 3} 500`} stroke={shade(L.bottoms, 0.75)} strokeWidth="1.5" opacity="0.6" />
      <Shoe x={CX - 17} dir={-1} look={L} />
      <Shoe x={CX + 17} dir={1} look={L} />
      {/* hips (bottoms) */}
      <path d={`M${CX - B.hi} ${HIP - 14} L${CX + B.hi} ${HIP - 14} L${CX + B.hi - 2} ${HIP + 22} Q${CX} ${HIP + 34} ${CX - B.hi + 2} ${HIP + 22} Z`} fill={L.bottoms} />

      {/* tote strap behind the arm, bag at the hip */}
      {L.tote && (
        <g>
          <path d={`M${CX - B.sh + 14} ${SHOULDER - 2} L${CX - B.sh - 14} 318`} stroke="#b8ab90" strokeWidth="6" strokeLinecap="round" />
          <path d={`M${CX - B.sh - 40} 312 L${CX - B.sh + 6} 312 L${CX - B.sh + 2} 372 L${CX - B.sh - 36} 372 Z`} fill="#d8cdb5" stroke="#b8ab90" strokeWidth="2" />
          <rect x={CX - B.sh - 30} y={328} width={22} height={14} rx={3} fill={accent} opacity="0.85" />
        </g>
      )}

      {/* torso: top */}
      <path d={torsoPath} fill={g('top')} />
      <TopDetails look={L} accent={accent} b={B} shoulder={SHOULDER} />
      {/* open layer: cardigan / blazer, or the Stage 2 jacket */}
      {(L.layer || developing) && <Layer color={developing ? L.jacket : L.layer!} long={!!L.longLayer && !developing} b={B} shoulder={SHOULDER} hip={HIP} accent={developing ? accent : undefined} />}
      {/* backpack strap over one shoulder */}
      {L.strap && <path d={`M${CX + B.sh - 18} ${SHOULDER - 6} C${CX + B.sh - 8} 210 ${CX + B.sh - 6} 250 ${CX + B.sh - 8} 280`} stroke={L.strap} strokeWidth="8" fill="none" strokeLinecap="round" opacity="0.95" />}
      {/* rim light from behind right, soft accent */}
      <path d={torsoPath} fill={g('rim')} opacity="0.3" />

      {/* Stage 2: team lanyard in the accent colour */}
      {developing && (
        <g>
          <path d={`M${CX - 13} ${SHOULDER - 6} L${CX - 3} 238 M${CX + 13} ${SHOULDER - 6} L${CX + 3} 238`} stroke={accent} strokeWidth="4" strokeLinecap="round" />
          <rect x={CX - 11} y={236} width={22} height={28} rx={4} fill="#f4f6fb" stroke={accent} strokeWidth="2.5" />
          <rect x={CX - 7} y={242} width={14} height={4} rx={2} fill={accent} />
        </g>
      )}
      {/* Stage 1 visitor badge clipped at the hip */}
      {L.badge && !developing && (
        <g>
          <rect x={CX + 18} y={HIP - 30} width={20} height={26} rx={3} fill="#f4f6fb" stroke="#9aa6bd" strokeWidth="1.5" />
          <rect x={CX + 18} y={HIP - 30} width={20} height={7} rx={2} fill={accent} />
        </g>
      )}

      {/* props held under the arm or in front */}

      {/* arms */}
      <path d={limb(armL, armW)} fill={sleeve} />
      <path d={limb(armR, armW)} fill={sleeve} />
      <path d={limb(armR, armW)} fill={sleeveShade} opacity="0.35" />
      {/* cuffs */}
      <Cuff p={armL[2]} from={armL[1]} color={shade(sleeve, 0.85)} w={B.arm - 3} />
      <Cuff p={armR[2]} from={armR[1]} color={shade(sleeve, 0.85)} w={B.arm - 3} />

      {/* held items */}
      {L.pose === 'under' && (
        <g transform={`rotate(-8 ${CX + B.sh} 270)`}>
          <rect x={CX + B.sh - 20} y={222} width={34} height={100} rx={7} fill={accent} stroke={shade(accent, 0.65)} strokeWidth="2" />
          <path d={`M${CX + B.sh - 13} 230 L${CX + B.sh - 13} 314`} stroke={shade(accent, 0.7)} strokeWidth="2" strokeDasharray="4 3" />
        </g>
      )}
      {L.pose === 'chest' && characterId === 'sam' && (
        <g transform={`rotate(-8 ${CX - 6} 232)`}>
          <rect x={CX - 40} y={190} width={66} height={86} rx={7} fill="#c9cfd8" stroke="#8e97a6" strokeWidth="2" />
          <circle cx={CX - 7} cy={226} r={9} fill={accent} />
        </g>
      )}
      {L.pose === 'chest' && characterId !== 'sam' && (
        <g transform={`rotate(-7 ${CX - 6} 232)`}>
          <rect x={CX - 34} y={198} width={52} height={68} rx={5} fill={accent} stroke={shade(accent, 0.7)} strokeWidth="2" />
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={CX - 34} cy={206 + i * 13} r={3} fill="none" stroke="#e9ecf2" strokeWidth="2" />
          ))}
          <rect x={CX - 24} y={212} width={30} height={4} rx={2} fill="#ffffff" opacity="0.6" />
        </g>
      )}
      {L.pose === 'front' && (
        <g>
          <rect x={CX - 38} y={268} width={76} height={52} rx={7} fill={shade(accent, 0.75)} />
          <rect x={CX - 34} y={272} width={68} height={44} rx={5} fill="#1d2433" />
          <rect x={CX - 30} y={276} width={60} height={36} rx={3} fill="#3d7fc4" opacity="0.85" />
        </g>
      )}
      {L.pose === 'cup' && (
        <g>
          <path d={`M${CX + 21} 248 L${CX + 41} 248 L${CX + 39} 290 L${CX + 23} 290 Z`} fill={accent} stroke={shade(accent, 0.7)} strokeWidth="1.5" />
          <rect x={CX + 19} y={242} width={24} height={8} rx={3} fill="#e9ecf2" />
          <rect x={CX + 23} y={262} width={16} height={10} rx={2} fill="#ffffff" opacity="0.35" />
        </g>
      )}
      {L.pose === 'phone' && <rect x={CX + 22} y={244} width={16} height={28} rx={4} fill="#1d2433" stroke="#5b6884" strokeWidth="1.5" />}

      {/* hands */}
      <Hand p={handL} angle={handLAngle} look={L} mirror={false} />
      <Hand p={handR} angle={handRAngle} look={L} mirror />
      {/* Stage 2 smartwatch */}
      {developing && (
        <g>
          <rect x={armL[2][0] - 8} y={armL[2][1] - 9} width={16} height={11} rx={3} fill="#1b2133" stroke={accent} strokeWidth="2" transform={`rotate(${handLAngle * 0.5} ${armL[2][0]} ${armL[2][1]})`} />
        </g>
      )}

      {/* headphones around the neck */}
      {L.headphones && (
        <g>
          <path d={`M${CX - 30} ${SHOULDER - 2} Q${CX} ${SHOULDER + 26} ${CX + 30} ${SHOULDER - 2}`} stroke="#1d2230" strokeWidth="6" fill="none" strokeLinecap="round" />
          <rect x={CX - 40} y={SHOULDER - 12} width={18} height={24} rx={8} fill="#1d2230" />
          <rect x={CX + 22} y={SHOULDER - 12} width={18} height={24} rx={8} fill="#1d2230" />
          <rect x={CX - 37} y={SHOULDER - 8} width={12} height={16} rx={5} fill="none" stroke={accent} strokeWidth="2.5" />
          <rect x={CX + 25} y={SHOULDER - 8} width={12} height={16} rx={5} fill="none" stroke={accent} strokeWidth="2.5" />
        </g>
      )}

      {/* neck, ears and head */}
      <path d={`M${CX - 11} 136 L${CX + 11} 136 L${CX + 13} ${SHOULDER - 4} Q${CX} ${SHOULDER + 6} ${CX - 13} ${SHOULDER - 4} Z`} fill={L.skinShade} />
      <ellipse cx={CX - hw + 1} cy={108} rx={6} ry={9.5} fill={L.skinShade} />
      <ellipse cx={CX + hw - 1} cy={108} rx={6} ry={9.5} fill={L.skinShade} />
      <path d={`M${CX} 60 C${CX + 25} 60 ${CX + hw} 79 ${CX + hw} 101 C${CX + hw} 124 ${CX + hw - 12} 143 ${CX} 147 C${CX - hw + 12} 143 ${CX - hw} 124 ${CX - hw} 101 C${CX - hw} 79 ${CX - 25} 60 ${CX} 60 Z`} fill={g('head')} />
      {L.stubble && <path d={`M${CX - hw + 3} 112 C${CX - hw + 6} 134 ${CX - 16} 146 ${CX} 147 C${CX + 16} 146 ${CX + hw - 6} 134 ${CX + hw - 3} 112 C${CX + 20} 128 ${CX - 20} 128 ${CX - hw + 3} 112 Z`} fill={L.hair} opacity="0.13" />}
      {L.beard && <Beard color={L.beard} />}
      {face}
      <FrontHair look={L} />
      {L.glasses && (
        <g fill="none" stroke={L.glasses} strokeWidth="2.6">
          <circle cx={CX - 13} cy={106} r={10.5} fill="#ffffff" fillOpacity="0.08" />
          <circle cx={CX + 13} cy={106} r={10.5} fill="#ffffff" fillOpacity="0.08" />
          <path d={`M${CX - 2.5} 105 Q${CX} 102.5 ${CX + 2.5} 105 M${CX - 23.5} 104 L${CX - 35} 101 M${CX + 23.5} 104 L${CX + 35} 101`} />
        </g>
      )}
    </g>
  );

  return (
    <svg viewBox="0 0 300 560" className={className} role="img" aria-label={title ?? 'Character'}>
      <defs>
        <radialGradient id={`head-${uid}`} cx="38%" cy="34%" r="72%">
          <stop offset="0%" stopColor={shade(L.skin, 1.08)} />
          <stop offset="70%" stopColor={L.skin} />
          <stop offset="100%" stopColor={L.skinShade} />
        </radialGradient>
        <linearGradient id={`top-${uid}`} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0%" stopColor={shade(L.top, 1.06)} />
          <stop offset="60%" stopColor={L.top} />
          <stop offset="100%" stopColor={shade(L.top, 0.8)} />
        </linearGradient>
        <linearGradient id={`legshade-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`rim-${uid}`} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0%" stopColor={accent} stopOpacity="0.55" />
          <stop offset="18%" stopColor={accent} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`shadow-${uid}`}>
          <stop offset="0%" stopColor="#000" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        {silhouette && (
          <filter id={`sil-${uid}`} x="-10%" y="-10%" width="120%" height="120%">
            <feFlood floodColor={silhouette} />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        )}
      </defs>
      <ellipse cx="150" cy="541" rx="84" ry="13" fill={`url(#shadow-${uid})`} />
      <g transform={`translate(150 540) scale(${scale}) translate(-150 -540)`} filter={silhouette ? `url(#sil-${uid})` : undefined}>
        {body}
      </g>
    </svg>
  );
}

function Shoe({ x, dir, look }: { x: number; dir: 1 | -1; look: Look }) {
  const d = `M${x - 11 * dir} 516 C${x - 13 * dir} 528 ${x - 13 * dir} 536 ${x - 9 * dir} 539 L${x + 18 * dir} 540 C${x + 25 * dir} 540 ${x + 25 * dir} 531 ${x + 19 * dir} 527 C${x + 13 * dir} 523 ${x + 9 * dir} 518 ${x + 8 * dir} 515 Z`;
  return (
    <g>
      <path d={d} fill={look.shoes} />
      <path d={`M${x - 11 * dir} 537 L${x + 22 * dir} 538`} stroke={look.sole} strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

function Cuff({ p, from, color, w }: { p: P; from: P; color: string; w: number }) {
  const ang = (Math.atan2(p[1] - from[1], p[0] - from[0]) * 180) / Math.PI - 90;
  return <rect x={p[0] - w} y={p[1] - 5} width={w * 2} height={7} rx={3} fill={color} transform={`rotate(${ang} ${p[0]} ${p[1]})`} />;
}

function Hand({ p, angle, look, mirror }: { p: P; angle: number; look: Look; mirror: boolean }) {
  const s = mirror ? -1 : 1;
  return (
    <g transform={`translate(${p[0]} ${p[1]}) rotate(${angle}) scale(${s} 1)`}>
      <path d="M-8 -6 C-9 4 -6 12 0 13 C6 12 9 5 8 -6 C5 -10 -5 -10 -8 -6 Z" fill={look.skin} />
      <path d="M-8 -3 C-13 0 -13 6 -9 7" stroke={look.skinShade} strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M-3 8 L-3 11 M1 8.5 L1 12 M5 7 L5 10" stroke={look.skinShade} strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
    </g>
  );
}

function TopDetails({ look, accent, b, shoulder }: { look: Look; accent: string; b: (typeof BUILDS)[Build]; shoulder: number }) {
  const ink = shade(look.top, 0.72);
  switch (look.topStyle) {
    case 'tee':
      return <path d={`M${CX - 17} ${shoulder - 7} Q${CX} ${shoulder + 12} ${CX + 17} ${shoulder - 7}`} stroke={ink} strokeWidth="2.5" fill="none" />;
    case 'crew':
      return (
        <g>
          <path d={`M${CX - 18} ${shoulder - 8} Q${CX} ${shoulder + 12} ${CX + 18} ${shoulder - 8}`} stroke={shade(look.top, 0.8)} strokeWidth="6" fill="none" />
          <path d={`M${CX - b.wa + 2} 300 L${CX + b.wa - 2} 300`} stroke={shade(look.top, 0.8)} strokeWidth="7" opacity="0.8" />
        </g>
      );
    case 'quarterzip':
      return (
        <g>
          <path d={`M${CX - 17} ${shoulder - 12} L${CX - 15} ${shoulder + 4} L${CX + 15} ${shoulder + 4} L${CX + 17} ${shoulder - 12}`} fill={shade(look.top, 0.88)} />
          <path d={`M${CX} ${shoulder - 10} L${CX} ${shoulder + 44}`} stroke={shade(look.top, 0.6)} strokeWidth="2.5" />
          <rect x={CX - 2.5} y={shoulder + 38} width={5} height={12} rx={2} fill={accent} />
        </g>
      );
    case 'blouse':
      return <path d={`M${CX - 16} ${shoulder - 8} L${CX} ${shoulder + 22} L${CX + 16} ${shoulder - 8}`} stroke={ink} strokeWidth="2" fill={look.skinShade} />;
    case 'polo':
      return (
        <g>
          <path d={`M${CX - 20} ${shoulder - 9} L${CX - 4} ${shoulder + 8} L${CX - 10} ${shoulder + 14} Z M${CX + 20} ${shoulder - 9} L${CX + 4} ${shoulder + 8} L${CX + 10} ${shoulder + 14} Z`} fill={shade(look.top, 1.2)} />
          <path d={`M${CX} ${shoulder + 6} L${CX} ${shoulder + 36}`} stroke={ink} strokeWidth="2" />
          <circle cx={CX} cy={shoulder + 18} r={2} fill="#e9ecf2" />
          <circle cx={CX} cy={shoulder + 29} r={2} fill="#e9ecf2" />
        </g>
      );
    case 'shirt':
      return (
        <g>
          <path d={`M${CX - 18} ${shoulder - 10} L${CX} ${shoulder + 8} L${CX + 18} ${shoulder - 10}`} stroke={ink} strokeWidth="2.5" fill="none" />
          <path d={`M${CX} ${shoulder + 8} L${CX} 318`} stroke={ink} strokeWidth="1.5" />
        </g>
      );
    case 'knit':
    default:
      return <path d={`M${CX - 16} ${shoulder - 8} Q${CX} ${shoulder + 8} ${CX + 16} ${shoulder - 8}`} stroke={ink} strokeWidth="3" fill="none" />;
  }
}

function Layer({ color, long, b, shoulder, hip, accent }: { color: string; long: boolean; b: (typeof BUILDS)[Build]; shoulder: number; hip: number; accent?: string }) {
  const bottom = long ? hip + 62 : hip + 6;
  const flare = long ? 6 : 2;
  const left = `M${CX - 19} ${shoulder - 8} C${CX - b.sh + 10} ${shoulder - 6} ${CX - b.sh - 2} ${shoulder} ${CX - b.sh - 1} ${shoulder + 18} C${CX - b.ch - 3} 205 ${CX - b.wa - 3} 240 ${CX - b.wa - 2} 272 C${CX - b.wa - 2} 292 ${CX - b.hi - flare} 302 ${CX - b.hi - flare} ${bottom} L${CX - 14} ${bottom} L${CX - 15} 236 C${CX - 16} 205 ${CX - 18} 182 ${CX - 19} ${shoulder - 8} Z`;
  const right = left.replace(/([MLC ])(-?[\d.]+) (-?[\d.]+)/g, (_m, c: string, x: string, y: string) => `${c}${(2 * CX - Number(x)).toFixed(1)} ${y}`);
  const dark = shade(color, 0.78);
  return (
    <g>
      <path d={left} fill={color} />
      <path d={right} fill={dark} />
      {/* lapel edges */}
      <path d={`M${CX - 15} 236 C${CX - 16} 205 ${CX - 18} 182 ${CX - 19} ${shoulder - 8}`} stroke={accent ?? shade(color, 0.6)} strokeWidth={accent ? 3 : 2} fill="none" />
      <path d={`M${CX + 15} 236 C${CX + 16} 205 ${CX + 18} 182 ${CX + 19} ${shoulder - 8}`} stroke={accent ?? shade(color, 0.6)} strokeWidth={accent ? 3 : 2} fill="none" />
      {/* pocket hints */}
      <path d={`M${CX - b.wa + 2} ${hip - 18} L${CX - 18} ${hip - 18}`} stroke={shade(color, 0.65)} strokeWidth="2" />
      <path d={`M${CX + b.wa - 2} ${hip - 18} L${CX + 18} ${hip - 18}`} stroke={shade(color, 0.55)} strokeWidth="2" />
    </g>
  );
}

function Beard({ color }: { color: string }) {
  return (
    <g fill={color}>
      <path d={`M${CX - 35} 106 C${CX - 33} 132 ${CX - 18} 149 ${CX} 150 C${CX + 18} 149 ${CX + 33} 132 ${CX + 35} 106 C${CX + 30} 122 ${CX + 22} 131 ${CX + 12} 133 C${CX + 6} 129 ${CX - 6} 129 ${CX - 12} 133 C${CX - 22} 131 ${CX - 30} 122 ${CX - 35} 106 Z`} />
      <path d={`M${CX - 13} 125 C${CX - 7} 120 ${CX + 7} 120 ${CX + 13} 125 C${CX + 7} 124 ${CX - 7} 124 ${CX - 13} 125 Z`} />
    </g>
  );
}

function Face({ expression, look }: { expression: Expression; look: Look }) {
  const brow = shade(look.hair, look.hairStyle === 'wavy' || look.hairStyle === 'grey' ? 0.7 : 1);
  const lip = '#6b3a33';
  const eyeY = 106;
  const lx = CX - 13;
  const rx = CX + 13;
  const look_ = expression === 'thinking' ? { dx: 1.8, dy: -2 } : { dx: 0, dy: 0 };

  const eyes =
    expression === 'pleased' ? (
      <g stroke="#1b1b22" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d={`M${lx - 5.5} ${eyeY + 1} Q${lx} ${eyeY - 5} ${lx + 5.5} ${eyeY + 1}`} />
        <path d={`M${rx - 5.5} ${eyeY + 1} Q${rx} ${eyeY - 5} ${rx + 5.5} ${eyeY + 1}`} />
      </g>
    ) : (
      <g>
        {[lx, rx].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy={eyeY} rx="5.6" ry="5" fill="#fbfaf7" />
            <circle cx={x + look_.dx} cy={eyeY + look_.dy} r="3.6" fill="#3a2a20" />
            <circle cx={x + look_.dx} cy={eyeY + look_.dy} r="1.9" fill="#120c09" />
            <circle cx={x + look_.dx + 1.2} cy={eyeY + look_.dy - 1.3} r="1" fill="#ffffff" />
            <path d={`M${x - 6} ${eyeY - 2.6} Q${x} ${eyeY - 6.2} ${x + 6} ${eyeY - 2.6}`} stroke="#1b1b22" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </g>
        ))}
      </g>
    );

  const brows = {
    neutral: [`M${lx - 7} 95 Q${lx} 91.5 ${lx + 7} 94.5`, `M${rx - 7} 94.5 Q${rx} 91.5 ${rx + 7} 95`],
    pleased: [`M${lx - 7} 94 Q${lx} 89.5 ${lx + 7} 93`, `M${rx - 7} 93 Q${rx} 89.5 ${rx + 7} 94`],
    thinking: [`M${lx - 7} 95.5 Q${lx} 93.5 ${lx + 7} 95.5`, `M${rx - 7} 92 Q${rx} 87 ${rx + 7} 91`],
    concerned: [`M${lx - 7} 95.5 Q${lx} 93.5 ${lx + 7} 91.5`, `M${rx - 7} 91.5 Q${rx} 93.5 ${rx + 7} 95.5`],
  }[expression];

  const mouth = {
    neutral: <path d={`M${CX - 8} 128 Q${CX} 132.5 ${CX + 8} 128`} stroke={lip} strokeWidth="2.4" fill="none" strokeLinecap="round" />,
    pleased: (
      <g>
        <path d={`M${CX - 11} 126 Q${CX} 140 ${CX + 11} 126 Z`} fill="#6b2f2b" />
        <path d={`M${CX - 9} 127 Q${CX} 130 ${CX + 9} 127 L${CX + 8} 129 Q${CX} 131.5 ${CX - 8} 129 Z`} fill="#fbfaf7" />
      </g>
    ),
    thinking: <path d={`M${CX - 5} 130 Q${CX + 1} 128.5 ${CX + 7} 129`} stroke={lip} strokeWidth="2.4" fill="none" strokeLinecap="round" />,
    concerned: <path d={`M${CX - 7} 131 Q${CX} 127.5 ${CX + 7} 131`} stroke={lip} strokeWidth="2.4" fill="none" strokeLinecap="round" />,
  }[expression];

  return (
    <g>
      <ellipse cx={lx - 6} cy={120} rx="6.5" ry="4" fill="#e0707a" opacity={expression === 'pleased' ? 0.28 : 0.14} />
      <ellipse cx={rx + 6} cy={120} rx="6.5" ry="4" fill="#e0707a" opacity={expression === 'pleased' ? 0.28 : 0.14} />
      {eyes}
      <g stroke={brow} strokeWidth={look.browW ?? 3} strokeLinecap="round" fill="none">
        <path d={brows[0]} />
        <path d={brows[1]} />
      </g>
      <path d={`M${CX - 1} 110 Q${CX - 4.5} 118 ${CX - 1.5} 119.5 Q${CX + 1} 120.5 ${CX + 3.5} 119`} stroke={look.skinShade} strokeWidth="2" fill="none" strokeLinecap="round" />
      {mouth}
    </g>
  );
}

function BackHair({ look }: { look: Look }) {
  const c = look.hair;
  if (look.hairStyle === 'curls') {
    const curls: [number, number, number][] = [
      [CX - 40, 92, 15], [CX - 44, 114, 15], [CX - 44, 136, 14], [CX - 38, 156, 13], [CX - 26, 166, 11],
      [CX + 40, 92, 15], [CX + 44, 114, 15], [CX + 44, 136, 14], [CX + 38, 156, 13], [CX + 26, 166, 11],
    ];
    return (
      <g fill={c}>
        {curls.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
        ))}
      </g>
    );
  }
  if (look.hairStyle === 'lowbun' || look.hairStyle === 'sleekbun') {
    return <ellipse cx={CX + 30} cy={130} rx={look.hairStyle === 'lowbun' ? 15 : 12} ry={look.hairStyle === 'lowbun' ? 13 : 11} fill={c} />;
  }
  return null;
}

function FrontHair({ look }: { look: Look }) {
  const c = look.hair;
  const hl = look.hairLight;
  switch (look.hairStyle) {
    case 'puff':
      return (
        <g>
          <circle cx={CX} cy={44} r={38} fill={c} />
          <circle cx={CX - 22} cy={56} r={22} fill={c} />
          <circle cx={CX + 22} cy={56} r={22} fill={c} />
          {[[-16, 30], [8, 22], [20, 40], [-26, 50], [-4, 46], [14, 58]].map(([dx, dy]) => (
            <circle key={`${dx}${dy}`} cx={CX + dx} cy={dy} r={6} fill={hl} opacity="0.5" />
          ))}
          <path d={`M${CX - 36} 96 C${CX - 37} 72 ${CX - 22} 62 ${CX} 62 C${CX + 22} 62 ${CX + 37} 72 ${CX + 36} 96 C${CX + 30} 80 ${CX + 18} 74 ${CX} 74 C${CX - 18} 74 ${CX - 30} 80 ${CX - 36} 96 Z`} fill={c} />
        </g>
      );
    case 'wavy':
      return (
        <g>
          <path d={`M${CX - 38} 104 C${CX - 44} 70 ${CX - 24} 50 ${CX + 2} 51 C${CX + 30} 52 ${CX + 44} 70 ${CX + 38} 104 C${CX + 35} 90 ${CX + 31} 82 ${CX + 25} 78 C${CX + 14} 84 ${CX - 4} 84 ${CX - 14} 76 C${CX - 22} 82 ${CX - 32} 90 ${CX - 38} 104 Z`} fill={c} />
          <path d={`M${CX - 14} 76 C${CX - 6} 66 ${CX + 12} 62 ${CX + 25} 78`} stroke={shade(c, 0.78)} strokeWidth="2" fill="none" />
          <path d={`M${CX - 26} 70 C${CX - 18} 58 ${CX - 2} 55 ${CX + 10} 58 M${CX + 6} 66 C${CX + 16} 63 ${CX + 26} 66 ${CX + 32} 74`} stroke={hl} strokeWidth="3" strokeLinecap="round" fill="none" />
        </g>
      );
    case 'asym':
      return (
        <g>
          <path d={`M${CX - 37} 104 C${CX - 40} 74 ${CX - 22} 54 ${CX + 4} 52 C${CX + 34} 52 ${CX + 46} 74 ${CX + 40} 104 C${CX + 36} 88 ${CX + 30} 80 ${CX + 22} 78 C${CX + 8} 92 ${CX - 12} 98 ${CX - 30} 98 C${CX - 33} 99 ${CX - 35} 101 ${CX - 37} 104 Z`} fill={c} />
          <path d={`M${CX - 37} 104 C${CX - 38} 96 ${CX - 36} 90 ${CX - 33} 86`} stroke={shade(c, 1.4)} strokeWidth="3" opacity="0.35" />
          <path d={`M${CX - 16} 62 C${CX} 56 ${CX + 22} 60 ${CX + 32} 76`} stroke={hl} strokeWidth="3" strokeLinecap="round" fill="none" />
        </g>
      );
    case 'curls':
      return (
        <g>
          <path d={`M${CX - 40} 112 C${CX - 46} 70 ${CX - 22} 50 ${CX} 50 C${CX + 22} 50 ${CX + 46} 70 ${CX + 40} 112 C${CX + 34} 90 ${CX + 24} 80 ${CX + 10} 78 C${CX} 84 ${CX - 18} 84 ${CX - 26} 80 C${CX - 32} 88 ${CX - 37} 98 ${CX - 40} 112 Z`} fill={c} />
          {/* front curls; a silver streak runs through the right side, half covered by dark curls */}
          {([[24, 63, 9, '#7d7f86'], [33, 77, 9, '#74767d'], [-30, 64, 10, c], [-12, 54, 10, c], [8, 52, 10, c], [29, 52, 7, c], [43, 68, 7, c], [-38, 82, 10, c]] as const).map(([dx, dy, r, fill]) => (
            <circle key={`${dx}${dy}`} cx={CX + dx} cy={dy} r={r} fill={fill} />
          ))}
          <path d={`M${CX + 19} 64 C${CX + 23} 60 ${CX + 29} 61 ${CX + 30} 66 M${CX + 28} 78 C${CX + 32} 74 ${CX + 38} 75 ${CX + 39} 80`} stroke="#a3a6ad" strokeWidth="1.8" fill="none" strokeLinecap="round" />

          {[[-20, 62], [2, 56], [-34, 78]].map(([dx, dy]) => (
            <circle key={`h${dx}${dy}`} cx={CX + dx} cy={dy} r={4} fill={hl} opacity="0.6" />
          ))}
        </g>
      );
    case 'lowbun':
    case 'sleekbun':
      return (
        <g>
          <path d={`M${CX - 37} 104 C${CX - 40} 72 ${CX - 22} 54 ${CX} 54 C${CX + 22} 54 ${CX + 40} 72 ${CX + 37} 104 C${CX + 33} 86 ${CX + 22} 72 ${CX} 72 C${CX - 22} 72 ${CX - 33} 86 ${CX - 37} 104 Z`} fill={c} />
          {look.hairStyle === 'lowbun' ? (
            <path d={`M${CX - 24} 66 C${CX - 10} 58 ${CX + 10} 58 ${CX + 26} 66 M${CX - 30} 78 C${CX - 16} 70 ${CX + 4} 68 ${CX + 18} 70`} stroke={hl} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          ) : (
            <path d={`M${CX} 54 L${CX} 70`} stroke={hl} strokeWidth="2" />
          )}
        </g>
      );
    case 'grey':
      return <path d={`M${CX - 37} 100 C${CX - 38} 74 ${CX - 22} 58 ${CX} 58 C${CX + 22} 58 ${CX + 38} 74 ${CX + 37} 100 C${CX + 33} 86 ${CX + 26} 76 ${CX + 14} 74 C${CX + 4} 70 ${CX - 8} 70 ${CX - 16} 74 C${CX - 26} 78 ${CX - 33} 86 ${CX - 37} 100 Z`} fill={c} />;
    case 'crop':
    default:
      return <path d={`M${CX - 36} 98 C${CX - 37} 72 ${CX - 20} 58 ${CX} 58 C${CX + 20} 58 ${CX + 37} 72 ${CX + 36} 98 C${CX + 31} 82 ${CX + 18} 72 ${CX} 72 C${CX - 18} 72 ${CX - 31} 82 ${CX - 36} 98 Z`} fill={c} />;
  }
}

/** Darken (f < 1) or lighten (f > 1) a #rrggbb colour. */
function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1))));
  return `#${((ch((n >> 16) & 255) << 16) | (ch((n >> 8) & 255) << 8) | ch(n & 255)).toString(16).padStart(6, '0')}`;
}
