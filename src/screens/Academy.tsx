// The Academy on stage (Stage 1: the shell). Academy home → school → course. The Academy is shown for the
// team in focus (the session team during a session): its home department's school is marked. Soft Skills
// opens today's office, unchanged; a course that isn't open yet shows its tracks and modules.
// Keys: 1–9 open a school or course, Esc goes up one level (Shell.tsx).
import type { ReactNode } from 'react';
import { paletteHex, WEEKS } from '../lib/content';
import { useStore } from '../store';
import { LogoMark } from './Home';
import { courseMeter, departmentName, findCourse, findSchool, homeSchool, moduleCountLabel, modulesForTrack, schoolAudience, schoolMeter, TRACK_LABEL, TRACK_MEANING } from '../../shared/academy';
import { moduleAction, playModule } from '../modules/controls';
import { useModule } from '../modules/store';
import type { AcademyCatalog, AcademyCourse, AcademyModule, AcademySchool, TeamCard, TeamProgressSummary } from '../../shared/types';
import { SignatureBadge } from '../components/SignatureBadge';

export function useFocusTeam(): TeamCard {
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const id = state.session?.teamId ?? selectedTeamId;
  return state.teams.find((t) => t.id === id) ?? state.teams[0];
}

export function TeamChip({ team, academy }: { team: TeamCard; academy: AcademyCatalog }) {
  const session = useStore((s) => s.state?.session);
  const dept = departmentName(academy, team.departmentId);
  return (
    <div className="glass absolute right-16 top-14 flex items-center gap-3 rounded-full px-6 py-3 text-[22px]" data-testid="academy-team" data-team-id={team.id}>
      <span className="h-3 w-3 rounded-full" style={{ background: paletteHex(team.paletteKey) }} />
      {session?.teamId === team.id && <span className="text-ink-soft">Today's session</span>}
      <span className="font-semibold text-ink">{team.teamName}</span>
      {dept && <span className="text-ink-soft">· {dept}</span>}
    </div>
  );
}

export function BackButton({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="focus-ring absolute bottom-12 left-16 rounded-full bg-white/8 px-6 py-3 text-[22px] font-semibold text-ink-soft hover:bg-white/15 hover:text-ink"
      data-testid={testId}
    >
      ← {label}
    </button>
  );
}

export function Crumbs({ items }: { items: { label: string; onClick?: () => void; testId?: string }[] }) {
  return (
    <nav aria-label="Where you are" className="flex items-center gap-3 text-[22px] font-semibold uppercase tracking-[0.14em] text-ink-faint" data-testid="academy-crumbs">
      {items.map((it, i) => (
        <span key={it.label} className="flex items-center gap-3">
          {i > 0 && <span aria-hidden="true">›</span>}
          {it.onClick ? (
            <button type="button" className="focus-ring rounded-md uppercase hover:text-ink" onClick={it.onClick} data-testid={it.testId}>
              {it.label}
            </button>
          ) : (
            <span className="text-ink-soft">{it.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function StatusPill({ course }: { course: AcademyCourse }) {
  const open = course.status === 'open';
  return (
    <span
      className={`whitespace-nowrap rounded-full px-3 py-1 text-[16px] font-bold uppercase tracking-[0.1em] ${open ? 'bg-[#2BB3A8]/20 text-[#7fe3da]' : 'bg-white/8 text-ink-faint'}`}
      data-testid="course-status"
      data-status={course.status}
    >
      {open ? 'Open' : 'Coming soon'}
    </span>
  );
}

function Key({ n }: { n: number }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 text-[18px] font-bold text-ink-faint" aria-hidden="true">
      {n}
    </span>
  );
}

/** Modules completed of all, for the team in focus (a per-school or per-course meter). */
function Meter({ meter, accent, testId }: { meter: { done: number; total: number } | null; accent: string; testId: string }) {
  if (!meter) return null;
  const pct = meter.total ? Math.round((meter.done / meter.total) * 100) : 0;
  return (
    <div className="mt-4" data-testid={testId} data-done={meter.done} data-total={meter.total}>
      <div className="flex justify-between text-[18px] font-semibold text-ink-soft">
        <span>Progress</span>
        <span>
          {meter.done} of {meter.total}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: accent }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Academy home: the schools
// ---------------------------------------------------------------------------
export function AcademyHome() {
  const academy = useStore((s) => s.state!.academy);
  const openSchool = useStore((s) => s.openSchool);
  const setScreen = useStore((s) => s.setScreen);
  const team = useFocusTeam();
  const home = homeSchool(academy, team);
  const org = academy.organization;
  const wide = academy.schools.length > 3;

  return (
    <div className="absolute inset-0" data-testid="academy">
      <header className="absolute left-16 top-12 flex items-center gap-5">
        <LogoMark />
        <div>
          <h1 className="text-[54px] font-extrabold leading-none tracking-tight text-ink">Academy</h1>
          <div className="mt-2 text-[22px] text-ink-soft" data-testid="academy-org">
            {org.name}
            {org.industry ? ` · ${org.industry}` : ''}
          </div>
        </div>
      </header>
      <TeamChip team={team} academy={academy} />
      {team.progress?.overall && (
        // Academy Stage 3: the outfit stage follows the team's progress on all of its courses.
        <div className="absolute right-16 top-[128px] text-right text-[22px] text-ink-soft" data-testid="academy-overall" data-done={team.progress.overall.done} data-total={team.progress.overall.total}>
          All of its courses: <b className="text-ink">{team.progress.overall.done} of {team.progress.overall.total}</b> lessons and modules · Level {team.progress.level} ·{' '}
          {team.progress.xp} XP · {team.progress.stageName}
        </div>
      )}

      <div className={`absolute left-16 right-16 top-[230px] grid gap-8 ${wide ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {academy.schools.map((school, i) => (
          <SchoolCard key={school.id} n={i + 1} school={school} academy={academy} home={home?.id === school.id} accent={paletteHex(team.paletteKey)} progress={team.progress} onOpen={() => openSchool(school.id)} />
        ))}
      </div>

      <BackButton label="Team ring" onClick={() => setScreen('home')} testId="academy-back" />
    </div>
  );
}

function SchoolCard({ n, school, academy, home, accent, progress, onOpen }: { n: number; school: AcademySchool; academy: AcademyCatalog; home: boolean; accent: string; progress: TeamProgressSummary | null; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="focus-ring glass flex min-h-[520px] flex-col rounded-[32px] p-9 text-left transition hover:bg-white/10"
      style={home ? { boxShadow: `inset 0 0 0 3px ${accent}` } : undefined}
      data-testid={`academy-school-${school.id}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[20px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{schoolAudience(academy, school)}</span>
        <Key n={n} />
      </div>
      <div className="mt-3 text-[46px] font-extrabold leading-tight text-ink">{school.title}</div>
      {home && (
        <div className="mt-2 text-[20px] font-bold uppercase tracking-[0.12em]" style={{ color: accent }} data-testid="home-school">
          Home school
        </div>
      )}
      <p className="mt-4 text-[22px] leading-snug text-ink-soft">{school.summary}</p>
      <Meter meter={schoolMeter(school, progress)} accent={accent} testId={`school-meter-${school.id}`} />
      <SchoolResultLine school={school} progress={progress} />
      <ul className="mt-auto space-y-3 pt-6">
        {school.courses.length === 0 && <li className="text-[22px] text-ink-faint">No courses yet</li>}
        {school.courses.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 px-5 py-3">
            <span className="text-[24px] font-semibold text-ink">{c.title}</span>
            <StatusPill course={c} />
          </li>
        ))}
      </ul>
    </button>
  );
}

/** Academy Stage 3: the team's XP in a school and its signature item (earned, or still to earn). */
function SchoolResultLine({ school, progress }: { school: AcademySchool; progress: TeamProgressSummary | null }) {
  const result = progress?.schools?.[school.id];
  if (!result) return null;
  const earned = !!progress?.signatures?.some((x) => x.schoolId === school.id);
  return (
    <div className="mt-4 flex items-center gap-4" data-testid={`school-result-${school.id}`} data-xp={result.xp} data-earned={earned}>
      <SignatureBadge icon={school.signatureIcon} size={40} earned={earned} />
      <div className="text-[20px] leading-snug text-ink-soft">
        <b className="text-ink">{result.xp} XP</b> here
        <br />
        {earned ? `${school.signatureName}: earned` : `${school.signatureName}: complete every course`}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// School: its courses
// ---------------------------------------------------------------------------
export function SchoolScreen() {
  const academy = useStore((s) => s.state!.academy);
  const schoolId = useStore((s) => s.academySchoolId);
  const setScreen = useStore((s) => s.setScreen);
  const openCourse = useStore((s) => s.openCourse);
  const team = useFocusTeam();
  const school = findSchool(academy, schoolId);
  if (!school) return <Missing onBack={() => setScreen('academy')} />;

  return (
    <div className="absolute inset-0" data-testid="school" data-school-id={school.id}>
      <header className="absolute left-16 right-[620px] top-12">
        <Crumbs items={[{ label: 'Academy', onClick: () => setScreen('academy'), testId: 'crumb-academy' }, { label: schoolAudience(academy, school) }]} />
        <h1 className="mt-3 text-[64px] font-extrabold leading-none tracking-tight text-ink" data-testid="school-title">
          {school.title}
        </h1>
        <p className="mt-4 text-[24px] text-ink-soft">{school.summary}</p>
      </header>
      <TeamChip team={team} academy={academy} />

      <div className="absolute left-16 right-16 top-[330px] grid grid-cols-3 gap-8">
        {school.courses.length === 0 && (
          <div className="glass col-span-3 rounded-[32px] p-10 text-[26px] text-ink-soft" data-testid="school-empty">
            No courses in this school yet.
          </div>
        )}
        {school.courses.map((course, i) => (
          <CourseCard key={course.id} n={i + 1} course={course} progress={team.progress} accent={paletteHex(team.paletteKey)} onOpen={() => openCourse(course.id)} />
        ))}
      </div>
      <SchoolResults school={school} progress={team.progress} />

      <BackButton label="Academy" onClick={() => setScreen('academy')} testId="school-back" />
    </div>
  );
}

/** Academy Stage 3: what the team has earned in this school, and its signature item. */
function SchoolResults({ school, progress }: { school: AcademySchool; progress: TeamProgressSummary | null }) {
  const result = progress?.schools?.[school.id];
  if (!result) return null;
  const earned = !!progress?.signatures?.some((x) => x.schoolId === school.id);
  return (
    <div className="glass absolute bottom-12 right-16 flex items-center gap-6 rounded-[28px] px-8 py-5" data-testid="school-results" data-xp={result.xp} data-earned={earned}>
      <SignatureBadge icon={school.signatureIcon} size={60} earned={earned} testId="school-signature" />
      <div className="text-[22px] leading-snug text-ink-soft">
        <div className="text-[18px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Signature item</div>
        <div className="text-[26px] font-bold text-ink">{school.signatureName}</div>
        <div>{earned ? 'Earned: a patch on the sleeve' : 'Complete every course here to earn it'}</div>
      </div>
      <div className="ml-4 border-l border-white/10 pl-8 text-[22px] text-ink-soft">
        <div className="text-[18px] font-semibold uppercase tracking-[0.14em] text-ink-faint">This school</div>
        <div className="text-[30px] font-extrabold text-ink">{result.xp} XP</div>
        <div>
          {result.done} of {result.total} completed
        </div>
      </div>
    </div>
  );
}

function CourseCard({ n, course, progress, accent, onOpen }: { n: number; course: AcademyCourse; progress: TeamProgressSummary | null; accent: string; onOpen: () => void }) {
  const opensOffice = course.player === 'office' && course.status === 'open';
  return (
    <button type="button" onClick={onOpen} className="focus-ring glass flex min-h-[500px] flex-col rounded-[32px] p-9 text-left transition hover:bg-white/10" data-testid={`school-course-${course.id}`}>
      <div className="flex items-center justify-between gap-3">
        <StatusPill course={course} />
        <Key n={n} />
      </div>
      <div className="mt-4 text-[44px] font-extrabold leading-tight text-ink">{course.title}</div>
      <p className="mt-4 text-[22px] leading-snug text-ink-soft">{course.summary}</p>
      <Meter meter={courseMeter(course, progress)} accent={accent} testId={`course-meter-${course.id}`} />
      <div className="mt-auto pt-6">
        <div className="flex flex-wrap gap-2">
          {course.tracks.map((t) => (
            <span key={t.kind} className="rounded-full border border-white/15 px-4 py-1.5 text-[18px] font-semibold text-ink-soft" data-testid="course-track">
              {TRACK_LABEL[t.kind]}
            </span>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between text-[22px]">
          <span className="text-ink-faint">{moduleCountLabel(course)}</span>
          <span className="font-semibold text-ink">{opensOffice ? 'Open the office ▸' : 'See the course ▸'}</span>
        </div>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Course: tracks and modules
// ---------------------------------------------------------------------------
export function CourseScreen() {
  const academy = useStore((s) => s.state!.academy);
  const courseId = useStore((s) => s.academyCourseId);
  const setScreen = useStore((s) => s.setScreen);
  const openSchool = useStore((s) => s.openSchool);
  const team = useFocusTeam();
  const course = findCourse(academy, courseId);
  const school = course ? findSchool(academy, course.schoolId) : null;
  if (!course || !school) return <Missing onBack={() => setScreen('academy')} />;
  const soon = course.status !== 'open';
  // A module course plays its modules here, with the reference library beside them (Stage 2).
  const playable = !soon && course.player === 'modules';
  const lessonTitle = (week: number | null) => (week ? WEEKS.find((w) => w.week === week)?.title : undefined);

  return (
    <div className="absolute inset-0" data-testid="course" data-course-id={course.id}>
      <header className="absolute left-16 right-[620px] top-12">
        <Crumbs
          items={[
            { label: 'Academy', onClick: () => setScreen('academy'), testId: 'crumb-academy' },
            { label: school.title, onClick: () => openSchool(school.id), testId: 'crumb-school' },
          ]}
        />
        <h1 className="mt-3 text-[64px] font-extrabold leading-none tracking-tight text-ink" data-testid="course-title">
          {course.title}
        </h1>
        <p className="mt-4 text-[24px] text-ink-soft">{course.summary}</p>
      </header>
      <TeamChip team={team} academy={academy} />

      <div className="absolute left-16 top-[350px] w-[520px] space-y-6">
        {soon && (
          <div className="rounded-[28px] border border-[#ffd27a]/40 bg-[#ffd27a]/10 p-7 text-[24px] text-ink" data-testid="course-soon">
            <b>Coming soon.</b> The modules open in a later update.
          </div>
        )}
        {playable && (
          <div className="glass rounded-[28px] p-7" data-testid="course-play">
            <Meter meter={courseMeter(course, team.progress)} accent={paletteHex(team.paletteKey)} testId={`course-meter-${course.id}`} />
            <button
              type="button"
              className="focus-ring mt-5 flex w-full items-center justify-between rounded-2xl bg-white/10 px-5 py-3 text-[22px] font-semibold text-ink hover:bg-white/15"
              onClick={() => void useModule.getState().openLibrary(course.id)}
              data-testid="open-library"
            >
              <span>Reference library</span>
              <span className="flex items-center gap-2 text-ink-faint">
                <span className="rounded-md border border-white/15 px-2 text-[16px]">L</span> ▸
              </span>
            </button>
          </div>
        )}
        {course.tracks.map((t) => (
          <div key={t.kind} className="glass rounded-[28px] p-7" data-testid="course-track">
            <div className="text-[18px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{TRACK_LABEL[t.kind]} track</div>
            <div className="mt-1 text-[30px] font-bold text-ink">{t.title}</div>
            <p className="mt-2 text-[20px] text-ink-soft">{t.summary}</p>
            <div className="mt-3 text-[18px] text-ink-faint">
              {TRACK_MEANING[t.kind]} · {modulesForTrack(course, t.kind).length} of {course.modules.length}
            </div>
          </div>
        ))}
      </div>

      <ol className="absolute left-[640px] right-16 top-[350px] grid grid-cols-3 gap-4" data-testid="course-modules">
        {course.modules.map((m) =>
          playable ? (
            <PlayableModule key={m.position} courseId={course.id} module={m} progress={team.progress} />
          ) : (
            <ModuleTile key={m.position} n={m.position} title={m.title} detail={lessonTitle(m.week)} tag={TRACK_LABEL[m.tag]} soon={soon} />
          ),
        )}
      </ol>

      <BackButton label={school.title} onClick={() => openSchool(school.id)} testId="course-back" />
    </div>
  );
}

function ModuleTile({ n, title, detail, tag, soon }: { n: number; title: string; detail?: string; tag: string; soon: boolean }) {
  return (
    <li className={`glass rounded-[24px] p-6 ${soon ? 'opacity-80' : ''}`} data-testid="course-module">
      <div className="flex items-center justify-between text-[18px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
        <span>Module {n}</span>
        <span>{tag}</span>
      </div>
      <div className="mt-2 text-[28px] font-bold leading-tight text-ink">{title}</div>
      {detail && <div className="mt-1 text-[20px] text-ink-soft">{detail}</div>}
    </li>
  );
}

/** A module of a module course: what it offers the team in focus (start, resume, practice) or why it waits. */
function PlayableModule({ courseId, module: m, progress }: { courseId: string; module: AcademyModule; progress: TeamProgressSummary | null }) {
  useModule((s) => s.run); // re-read after a run changes
  const action = moduleAction(courseId, m.position);
  const p = progress?.modules?.[courseId];
  const done = p?.done.includes(m.position) ?? false;
  const score = p?.scores[m.position];
  const running = p?.running?.module === m.position;
  const status = !m.ready ? 'Coming soon' : running ? 'In progress' : done ? `Done${score ? ` · ${score.right} of ${score.total}` : ''}` : action.kind === 'start' ? 'Ready' : action.kind === 'none' ? action.why : '';
  const cta = action.kind === 'resume' ? 'Resume ▸' : action.kind === 'start' ? 'Start ▸' : action.kind === 'practice' ? 'Practice ▸' : null;
  return (
    <li data-testid="course-module" data-position={m.position} data-state={!m.ready ? 'soon' : running ? 'running' : done ? 'done' : action.kind}>
      <button
        type="button"
        onClick={() => playModule(courseId, m.position)}
        disabled={!cta}
        className={`focus-ring glass flex h-full w-full flex-col rounded-[24px] p-6 text-left transition ${cta ? 'hover:bg-white/10' : 'cursor-default'} ${!m.ready ? 'opacity-70' : ''}`}
        style={running ? { boxShadow: 'inset 0 0 0 3px #ffd27a' } : undefined}
        data-testid={`play-module-${m.position}`}
      >
        <div className="flex w-full items-center justify-between text-[18px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
          <span>Module {m.position}</span>
          <Key n={m.position} />
        </div>
        <div className="mt-2 text-[28px] font-bold leading-tight text-ink">{m.title}</div>
        <div className="mt-auto flex w-full items-center justify-between pt-3 text-[20px]">
          <span className={done ? 'text-[#7fe3da]' : running ? 'text-[#ffd27a]' : 'text-ink-faint'} data-testid="module-status">
            {status}
          </span>
          {cta && <span className="font-semibold text-ink">{cta}</span>}
        </div>
      </button>
    </li>
  );
}

function Missing({ onBack }: { onBack: () => void }): ReactNode {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="glass rounded-[32px] p-10 text-center">
        <div className="text-[34px] font-bold text-ink">That part of the Academy isn't here any more.</div>
        <button type="button" className="focus-ring mt-6 rounded-full bg-white/10 px-6 py-3 text-[22px] font-semibold text-ink hover:bg-white/15" onClick={onBack}>
          ← Academy
        </button>
      </div>
    </div>
  );
}

/** Keys 1–9 on the Academy home and a school page open that card. */
export function openNth(n: number): boolean {
  const s = useStore.getState();
  const academy = s.state?.academy;
  if (!academy) return false;
  if (s.screen === 'academy') {
    const school = academy.schools[n - 1];
    if (!school) return false;
    s.openSchool(school.id);
    return true;
  }
  if (s.screen === 'school') {
    const course = findSchool(academy, s.academySchoolId)?.courses[n - 1];
    if (!course) return false;
    s.openCourse(course.id);
    return true;
  }
  return false;
}
