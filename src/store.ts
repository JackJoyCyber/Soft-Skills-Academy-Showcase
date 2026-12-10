import { create } from 'zustand';
import { api } from './api/client';
import type { AppState, AuthStatus } from '../shared/types';
import { MAX_TEAM_ID } from '../shared/constants';
import { findCourse } from '../shared/academy';

export type Mode = 'facilitator' | 'presentation';
/** academy → school → course: the Academy's catalog (Soft Skills opens the office); a course's module and its reference library. */
export type Screen = 'home' | 'academy' | 'school' | 'course' | 'module' | 'library' | 'office' | 'styleframe' | 'lesson';

const MODE_KEY = 'ssa-mode';
const TEAM_KEY = 'ssa-last-team';
const SCREEN_KEY = 'ssa-screen';

/** The lesson screen survives a refresh (the lesson itself resumes from the server). */
function readScreen(): Screen {
  try {
    return sessionStorage.getItem(SCREEN_KEY) === 'lesson' ? 'lesson' : 'home';
  } catch {
    return 'home';
  }
}

function readMode(): Mode {
  try {
    return sessionStorage.getItem(MODE_KEY) === 'presentation' ? 'presentation' : 'facilitator';
  } catch {
    return 'facilitator';
  }
}
function readTeam(): number {
  try {
    const n = Number(localStorage.getItem(TEAM_KEY));
    return Number.isInteger(n) && n >= 1 && n <= MAX_TEAM_ID ? n : 1;
  } catch {
    return 1;
  }
}

interface Store {
  auth: AuthStatus | null;
  state: AppState | null;
  loadError: string | null;
  mode: Mode;
  screen: Screen;
  selectedTeamId: number;
  controlsHidden: boolean;
  confirmFacilitatorOpen: boolean;
  /** Office destination in focus (week number), or null for the whole office. */
  officeWeek: number | null;
  /** Office destination under the pointer (highlighted on the floor and in the index). */
  officeHover: number | null;
  /** Style frame panel shown (0-2). */
  styleFrame: number;
  /** The Academy school and course on stage (screens 'school' and 'course'). */
  academySchoolId: string | null;
  academyCourseId: string | null;
  refreshAuth: () => Promise<void>;
  refreshState: () => Promise<void>;
  setState: (s: AppState) => void;
  setMode: (m: Mode) => void;
  setScreen: (s: Screen) => void;
  setOfficeWeek: (week: number | null) => void;
  setStyleFrame: (i: number) => void;
  openSchool: (id: string) => void;
  /** A course that plays in the office (Soft Skills) opens the office; any other opens its course page. */
  openCourse: (id: string) => void;
  /** Esc on an Academy screen: module or library → course → school → Academy → team ring. */
  academyBack: () => void;
  setOfficeHover: (week: number | null) => void;
  selectTeam: (id: number) => void;
  toggleControls: () => void;
  setConfirmFacilitatorOpen: (open: boolean) => void;
}

/** The presenter sign-in runs sessions and lessons; teams, data, corrections and settings are the facilitator's. */
export const useIsFacilitator = () => useStore((s) => s.auth?.role !== 'presenter');

export const useStore = create<Store>((set, get) => ({
  auth: null,
  state: null,
  loadError: null,
  mode: readMode(),
  screen: readScreen(),
  selectedTeamId: readTeam(),
  controlsHidden: false,
  confirmFacilitatorOpen: false,
  officeWeek: null,
  officeHover: null,
  styleFrame: 0,
  academySchoolId: null,
  academyCourseId: null,

  refreshAuth: async () => {
    try {
      set({ auth: await api<AuthStatus>('GET', '/api/auth/status'), loadError: null });
    } catch (e) {
      set({ loadError: (e as Error).message });
    }
  },
  refreshState: async () => {
    try {
      const s = await api<AppState>('GET', '/api/state');
      get().setState(s);
      set({ loadError: null });
    } catch (e) {
      const err = e as { status?: number; message: string };
      if (err.status === 401) await get().refreshAuth();
      else set({ loadError: err.message });
    }
  },
  setState: (s) => {
    const patch: Partial<Store> = { state: s };
    // During a session the session team is always the one in focus.
    if (s.session && get().selectedTeamId !== s.session.teamId) patch.selectedTeamId = s.session.teamId;
    // A removed team leaves the ring: focus the first team instead.
    else if (!s.teams.some((t) => t.id === get().selectedTeamId) && s.teams.length) patch.selectedTeamId = s.teams[0].id;
    set(patch);
  },
  setMode: (m) => {
    try {
      sessionStorage.setItem(MODE_KEY, m);
    } catch {
      /* ignore */
    }
    set({ mode: m, confirmFacilitatorOpen: false });
  },
  setScreen: (screen) => {
    try {
      sessionStorage.setItem(SCREEN_KEY, screen);
    } catch {
      /* ignore */
    }
    set({ screen, officeWeek: screen === 'office' ? get().officeWeek : null, officeHover: null });
  },
  setOfficeWeek: (officeWeek) => set({ officeWeek }),
  openSchool: (id) => {
    set({ academySchoolId: id });
    get().setScreen('school');
  },
  openCourse: (id) => {
    const course = get().state ? findCourse(get().state!.academy, id) : null;
    if (!course) return;
    set({ academySchoolId: course.schoolId, academyCourseId: id });
    get().setScreen(course.player === 'office' && course.status === 'open' ? 'office' : 'course');
  },
  academyBack: () => {
    const { screen, setScreen } = get();
    setScreen(screen === 'module' || screen === 'library' ? 'course' : screen === 'course' ? 'school' : screen === 'school' ? 'academy' : 'home');
  },
  setStyleFrame: (i) => set({ styleFrame: ((i % 3) + 3) % 3 }),
  setOfficeHover: (officeHover) => set({ officeHover }),
  selectTeam: (id) => {
    try {
      localStorage.setItem(TEAM_KEY, String(id));
    } catch {
      /* ignore */
    }
    set({ selectedTeamId: id });
  },
  toggleControls: () => set({ controlsHidden: !get().controlsHidden }),
  setConfirmFacilitatorOpen: (open) => set({ confirmFacilitatorOpen: open }),
}));
