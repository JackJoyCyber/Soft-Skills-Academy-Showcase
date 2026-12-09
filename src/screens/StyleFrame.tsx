// Gate B style frame: the visual direction in three frames, built around Avery.
//   1. The team ring with Avery and four accent-coloured silhouettes
//   2. Avery's office, zoomed into the Week 1 destination
//   3. One lesson screen (layout preview; the lesson engine arrives with Week 1)
// Avery uses generated art as soon as char-avery-s1-*.png is in content/art/; until then, the drawn soft-3D Avery.
import { useState } from 'react';
import { Carousel } from '../carousel/Carousel';
import { CharacterArt, growthOf } from '../components/CharacterArt';
import { paletteHex, WEEKS } from '../lib/content';
import { useStore } from '../store';
import { LogoMark, TeamDetails } from './Home';
import { OfficeView } from './Office';
import type { TeamCard } from '../../shared/types';

export const STYLE_FRAMES = ['Team ring', 'Office', 'Lesson screen'] as const;

export function StyleFrame() {
  const state = useStore((s) => s.state)!;
  const frame = useStore((s) => s.styleFrame);
  const avery = state.teams.find((t) => t.characterId === 'avery') ?? state.teams[0];
  return (
    <div className="absolute inset-0" data-testid="style-frame" data-frame={frame}>
      <div key={frame} className="screen-in absolute inset-0">
        {frame === 0 && <RingFrame teams={state.teams} avery={avery} />}
        {frame === 1 && <OfficeView team={avery} focusWeek={1} onFocus={() => undefined} />}
        {frame === 2 && <LessonFrame team={avery} />}
      </div>
      <div className="absolute bottom-6 right-12 flex items-center gap-3 rounded-full border border-white/15 bg-[#0b1120]/80 px-5 py-2 text-[18px] text-ink-soft" data-testid="style-frame-tag">
        <span className="font-semibold text-ink">Style frame</span>
        {STYLE_FRAMES.map((name, i) => (
          <span key={name} className={i === frame ? 'font-semibold text-[#ffd27a]' : ''}>
            {i + 1}. {name}
          </span>
        ))}
      </div>
    </div>
  );
}

function RingFrame({ teams, avery }: { teams: TeamCard[]; avery: TeamCard }) {
  const [selected, setSelected] = useState(avery.id);
  const team = teams.find((t) => t.id === selected) ?? avery;
  return (
    <div className="absolute inset-0">
      <header className="absolute left-16 top-12 flex items-center gap-5">
        <LogoMark />
        <div>
          <div className="text-[44px] font-extrabold leading-none tracking-tight text-ink">Soft Skills Academy</div>
          <div className="mt-2 text-[22px] text-ink-soft">Demo · Eight weeks of practice</div>
        </div>
      </header>
      <Carousel teams={teams} selectedTeamId={selected} onSelect={setSelected} onOpen={() => undefined} cx={730} radius={520} silhouetteExcept={avery.characterId} />
      <TeamDetails team={team} sessionRunning={false} />
    </div>
  );
}

const CHOICES = [
  "Take ten minutes to list everything by deadline and impact, start on the missing caterer, and post the plan for the team.",
  "Phone every caterer in town yourself right away, without telling anyone, because Saturday's wedding clearly comes first.",
  "Answer the quick emails first so the inbox looks calmer, then give your full attention to the caterer and the bigger items.",
  "Keep every notification on and reply to each message the moment it arrives, so no client or vendor is ever kept waiting.",
];

function LessonFrame({ team }: { team: TeamCard }) {
  const accent = paletteHex(team.paletteKey);
  const week = WEEKS[0];
  const selected = 1;
  const context = [
    ['9', 'unread client emails'],
    ['1', 'caterer cancelled for Saturday'],
    ['Fri', 'seating charts due'],
    ['10:00', 'team huddle'],
  ];
  return (
    <div className="absolute inset-0" data-testid="lesson-frame">
      {/* top bar */}
      <div className="absolute left-16 right-16 top-10 flex items-center justify-between">
        <div>
          <div className="text-[20px] font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
            Week {week.week} · {week.skill}
          </div>
          <div className="text-[36px] font-extrabold text-ink">{week.title}</div>
        </div>
        <div className="flex items-center gap-4 text-[22px] text-ink-soft">
          Decision 1 of 3
          <span className="flex gap-2">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-3.5 w-10 rounded-full" style={{ background: i === 0 ? accent : 'rgba(255,255,255,0.14)' }} />
            ))}
          </span>
        </div>
        <div className="flex items-center gap-3 rounded-full border border-[#ffd27a]/50 bg-[#ffd27a]/10 px-6 py-2.5 text-[22px] font-semibold text-[#ffd27a]">
          <span className="h-3 w-3 rounded-full bg-[#ffd27a]" /> Discuss as a team
        </div>
      </div>

      {/* character */}
      <div className="absolute bottom-0 left-10 h-[860px] w-[460px]">
        <div className="absolute bottom-[70px] left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full" style={{ background: `radial-gradient(closest-side, ${accent}40, transparent)` }} />
        <CharacterArt characterId={team.characterId} accent={accent} stage={team.progress?.stage ?? 1} {...growthOf(team.progress)} expression="thinking" title={`${team.characterName}, thinking`} className="absolute bottom-[40px] left-1/2 h-[780px] w-[418px] -translate-x-1/2" />
      </div>

      {/* scenario */}
      <section className="glass absolute left-[520px] right-16 top-[150px] rounded-[32px] p-9" style={{ background: 'rgba(14,21,38,0.78)' }}>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-white/10 px-4 py-1.5 text-[19px] font-semibold text-ink-soft">The first ten minutes</span>
          <span className="text-[19px] text-ink-faint">Monday · 8:55 a.m. · at the studio</span>
        </div>
        <p className="mt-4 text-[34px] font-semibold leading-snug text-ink">Saturday's caterer has just cancelled. What should {team.characterName} do first?</p>
        <div className="mt-5 flex flex-wrap gap-3">
          {context.map(([n, label]) => (
            <span key={label} className="flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-4 py-1.5 text-[19px] text-ink-soft">
              <b className="text-ink">{n}</b> {label}
            </span>
          ))}
        </div>
      </section>

      {/* choices */}
      <div className="absolute bottom-[92px] left-[520px] right-16 top-[440px] grid grid-cols-2 gap-6">
        {CHOICES.map((text, i) => {
          const isSel = i === selected;
          return (
            <div
              key={i}
              className="flex gap-5 rounded-[28px] border-2 p-7 transition-colors"
              style={{ borderColor: isSel ? accent : 'rgba(255,255,255,0.12)', background: isSel ? `${accent}1f` : 'rgba(255,255,255,0.045)' }}
            >
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-[28px] font-extrabold" style={{ background: isSel ? accent : 'rgba(255,255,255,0.1)', color: isSel ? '#0b1120' : '#f4f6fb' }}>
                {'ABCD'[i]}
              </span>
              <span className="text-[25px] leading-snug text-ink">{text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
