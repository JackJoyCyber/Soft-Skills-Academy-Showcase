// The reference library (Academy Stage 2): every term of a course's modules, always open, earning nothing.
// ←/→ step through the terms; the facilitator types a search in the side panel; Esc back to the course.
import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { findCourse, findSchool } from '../../shared/academy';
import { BackButton, Crumbs } from '../screens/Academy';
import { filterLibrary, useModule } from './store';
import { TermCardView } from './ModuleScreen';

export function LibraryScreen() {
  const library = useModule((s) => s.library);
  const index = useModule((s) => s.libraryIndex);
  const query = useModule((s) => s.libraryQuery);
  const setIndex = useModule((s) => s.setLibraryIndex);
  const loading = useModule((s) => s.loading);
  const academy = useStore((s) => s.state!.academy);
  const courseId = useStore((s) => s.academyCourseId);
  const setScreen = useStore((s) => s.setScreen);
  const openSchool = useStore((s) => s.openSchool);
  const course = findCourse(academy, library?.courseId ?? courseId);
  const school = course ? findSchool(academy, course.schoolId) : null;
  const shown = library ? filterLibrary(library.terms, query) : [];
  const current = shown[Math.min(index, shown.length - 1)];
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, query]);
  const names = Object.fromEntries((library?.terms ?? []).map((e) => [e.term.id, e.term.term]));

  return (
    <div className="absolute inset-0" data-testid="library" data-course-id={course?.id}>
      <header className="absolute left-16 right-16 top-12">
        <Crumbs
          items={[
            { label: 'Academy', onClick: () => setScreen('academy'), testId: 'crumb-academy' },
            ...(school ? [{ label: school.title, onClick: () => openSchool(school.id), testId: 'crumb-school' }] : []),
            ...(course ? [{ label: course.title, onClick: () => setScreen('course'), testId: 'crumb-course' }] : []),
          ]}
        />
        <h1 className="mt-2 text-[52px] font-extrabold leading-none tracking-tight text-ink">Reference library</h1>
        <p className="mt-3 text-[22px] text-ink-soft">
          Every term, always open. Nothing here is scored.
          {query && (
            <span className="ml-3 rounded-full bg-white/10 px-4 py-1 text-ink" data-testid="library-query">
              Search: “{query}” · {shown.length} {shown.length === 1 ? 'term' : 'terms'}
            </span>
          )}
        </p>
      </header>

      <ol ref={listRef} className="glass absolute bottom-[130px] left-16 top-[250px] w-[400px] space-y-1 overflow-y-auto rounded-[28px] p-4" data-testid="library-list">
        {loading && !library && <li className="p-4 text-[22px] text-ink-soft">Loading…</li>}
        {library && !shown.length && <li className="p-4 text-[22px] text-ink-soft">No term matches that search.</li>}
        {shown.map((e, i) => (
          <li key={e.term.id}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className={`focus-ring flex w-full items-baseline justify-between gap-3 rounded-xl px-4 py-2 text-left text-[22px] ${e === current ? 'bg-white/15 text-ink' : 'text-ink-soft hover:bg-white/8'}`}
              data-current={e === current}
              data-testid="library-term"
              data-term={e.term.id}
            >
              <span className="font-semibold">{e.term.term}</span>
              <span className="shrink-0 text-[16px] text-ink-faint">M{e.module}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="absolute bottom-[130px] left-[488px] right-16 top-[250px]">
        {current && (
          <>
            <div className="mb-3 text-[20px] font-semibold uppercase tracking-[0.14em] text-ink-faint" data-testid="library-module">
              Module {current.module} · {current.moduleTitle}
            </div>
            <div className="h-[calc(100%-44px)]">
              <TermCardView term={current.term} roles={library?.handoff.roles ?? []} names={names} compact />
            </div>
          </>
        )}
      </div>

      <BackButton label={course?.title ?? 'Course'} onClick={() => setScreen('course')} testId="library-back" />
    </div>
  );
}
