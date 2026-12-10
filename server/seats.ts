// Learner seats and solo, self-paced play (Academy Stage 4; migration 016_seats.sql, shared/seats.ts).
//
// The facilitator (between sessions) creates seats under a team, gives each a new code when one is lost,
// assigns its courses and removes it:
//   GET  /api/seats                    every seat with its own progress
//   POST /api/teams/:id/seats {id}     a new seat; the reply carries its sign-in code, once
//   POST /api/seats/:id/code           a new code on the same seat (the old one stops working, its sign-ins end)
//   PUT  /api/seats/:id/courses        {courses: [...]}
//   POST /api/seats/:id/remove
//
// A learner signs in with the code (POST /api/auth/seat) and then reaches only /api/me…, which never takes
// a seat id: the seat comes from the sign-in. Every learner request runs in a transaction that declares
// its seat to the database (ssa.seat) and reads through the my_seat_* views; the triggers refuse a run or
// an answer written for any other seat. Solo play needs no training session, so many seats can study at
// once. The self-paced module has no script and no answers: each answer comes back with its reveal.
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { hashPassphrase, recordScopeFailure, scopeLockedUntil, requireSeat, startAuthSession, verifyAgainstNothing, verifyPassphrase } from './auth.js';
import { assertNoActiveSession, getActiveSession, parseTeamId } from './scope.js';
import { loadAcademy } from './academy.js';
import { moduleFor, publishedModules } from './modules.js';
import { MODULE_COURSES } from '../shared/generated/modules.js';
import { CONTENT, CONTENT_VERSION } from '../shared/generated/content.js';
import { moduleXpFor } from '../shared/academy.js';
import { findQuestion, libraryTerms, moduleBlockedBy, moduleQuestions } from '../shared/modules.js';
import {
  defaultSeatCourses,
  learnerModule,
  MAX_SEATS_PER_TEAM,
  normalizeSeatCode,
  formatSeatCode,
  revealFor,
  seatCodeFrom,
  seatHandle,
  seatProgressOf,
  soloCourses,
  type SeatAdmin,
  type SeatAnswer,
  type SeatHome,
  type SeatProgress,
  type SeatRunInfo,
} from '../shared/seats.js';
import type { AcademyCatalog, CourseModuleProgress, ModuleRunKind, ModuleRunStatus } from '../shared/types.js';

const uuid = z.string().uuid();
const SLUG = /^[a-z0-9-]{1,40}$/;
/** Wrong codes for one seat, then for codes that match no seat (slows guessing without locking a whole group out). */
const SEAT_MAX_FAILURES = 8;
const UNKNOWN_MAX_FAILURES = 40;

interface SeatRow {
  id: string;
  team_id: number;
  handle: string;
  character_id: string;
  palette_key: string;
  courses: string[];
  stage_floor: number;
  stage_floor_units: number;
  created_at: Date;
  removed_at: Date | null;
}

/** Runs a learner request for one seat: the database then shows and accepts only that seat's records. */
async function asSeat<T>(seatId: string, fn: (c: Db) => Promise<T>): Promise<T> {
  return tx(async (c) => {
    await query(c, `select set_config('ssa.seat', $1, true)`, [seatId]);
    return fn(c);
  });
}

/** Estimated self-paced minutes per module of each course. */
function soloMinutes(): Record<string, Record<number, number>> {
  const out: Record<string, Record<number, number>> = {};
  for (const [course, c] of Object.entries(MODULE_COURSES)) out[course] = Object.fromEntries(c.modules.map((m) => [m.position, m.minutes.self]));
  return out;
}

/** Per seat and course: modules completed (original runs), scores, XP and the run in progress. */
async function loadSeatModules(db: Db, seatIds: string[], mine = false): Promise<Map<string, Record<string, CourseModuleProgress>>> {
  const [runs, answers] = mine ? ['my_seat_runs', 'my_seat_answers'] : ['seat_runs', 'seat_answers'];
  const rows = await query<{ id: string; seat_id: string; course_id: string; module: number; kind: ModuleRunKind; status: ModuleRunStatus; right: string; answered: string }>(
    db,
    `select r.id, r.seat_id, r.course_id, r.module, r.kind, r.status,
            count(a.id) filter (where a.correct) as right, count(a.id) as answered
       from ${runs} r left join ${answers} a on a.run_id = r.id
      where r.seat_id = any($1::uuid[])
      group by r.id, r.seat_id, r.course_id, r.module, r.kind, r.status, r.started_at order by r.started_at, r.id`,
    [seatIds],
  );
  const out = new Map<string, Record<string, CourseModuleProgress>>();
  for (const r of rows) {
    const courses = out.get(r.seat_id) ?? {};
    const p = (courses[r.course_id] ??= { done: [], scores: {}, xp: 0, running: null });
    const position = Number(r.module);
    if (r.status === 'in_progress') p.running = { id: r.id, module: position, kind: r.kind };
    if (r.kind === 'original' && r.status === 'completed' && !p.done.includes(position)) {
      p.done.push(position);
      p.scores[position] = { right: Number(r.right), total: Number(r.answered) };
      p.xp = (p.xp ?? 0) + moduleXpFor(CONTENT.progression, Number(r.right));
    }
    out.set(r.seat_id, courses);
  }
  for (const courses of out.values()) for (const p of Object.values(courses)) p.done.sort((a, b) => a - b);
  return out;
}

function progressOf(academy: AcademyCatalog, row: SeatRow, modules: Record<string, CourseModuleProgress> | undefined): SeatProgress {
  return seatProgressOf(
    CONTENT.progression,
    academy,
    { courses: row.courses, stageFloor: Number(row.stage_floor), stageFloorUnits: Number(row.stage_floor_units) },
    modules ?? {},
    soloMinutes(),
  );
}

/** Keeps the stage a seat has reached when a course is assigned later (as for teams, migration 014). */
async function raiseSeatFloor(db: Db, seatId: string) {
  const rows = await query<SeatRow>(db, 'select * from seats where id = $1', [seatId]);
  if (!rows.length) return;
  const academy = await loadAcademy(db);
  const modules = (await loadSeatModules(db, [seatId])).get(seatId) ?? {};
  const progress = progressOf(academy, rows[0], modules);
  const units = Object.values(modules).reduce((n, c) => n + c.done.length, 0);
  await query(db, 'update seats set stage_floor = $2, stage_floor_units = $3 where id = $1 and stage_floor < $2', [seatId, progress.stage, units]);
}

// ---------------------------------------------------------------------------
// Facilitator: seats
// ---------------------------------------------------------------------------
export async function loadSeatsAdmin(db: Db, teamIds?: number[]): Promise<SeatAdmin[]> {
  const rows = await query<SeatRow & { has_code: boolean; last_sign_in: Date | null }>(
    db,
    `select s.*, exists (select 1 from seat_codes c where c.seat_id = s.id) as has_code,
            (select max(a.created_at) from auth_sessions a where a.seat_id = s.id) as last_sign_in
       from seats s where ($1::smallint[] is null or s.team_id = any($1::smallint[]))
      order by s.team_id, s.removed_at nulls first, s.created_at, s.id`,
    [teamIds ?? null],
  );
  const academy = await loadAcademy(db);
  const modules = await loadSeatModules(db, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    teamId: Number(r.team_id),
    handle: r.handle,
    characterId: r.character_id,
    paletteKey: r.palette_key,
    courses: r.courses,
    createdAt: r.created_at.toISOString(),
    removedAt: r.removed_at?.toISOString() ?? null,
    hasCode: r.has_code,
    lastSignInAt: r.last_sign_in?.toISOString() ?? null,
    progress: progressOf(academy, r, modules.get(r.id)),
  }));
}

async function seatsReply(db: Db) {
  // During a session only the session team's seats are listed (session-team separation).
  const session = await getActiveSession(db);
  const academy = await loadAcademy(db);
  return {
    seats: await loadSeatsAdmin(db, session ? [session.teamId] : undefined),
    courses: soloCourses(academy).map((c) => ({ id: c.id, title: c.title })),
    maxPerTeam: MAX_SEATS_PER_TEAM,
  };
}

export async function listSeats(): Promise<ApiResult> {
  return { status: 200, body: await seatsReply(getPool()) };
}

/** Sets a new code on the seat and returns it (the only time it exists in plain text). */
async function issueCode(c: Db, seatId: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = seatCodeFrom(randomBytes(12));
    const tag = code.slice(0, 4);
    const taken = await query(c, 'select 1 from seat_codes where tag = $1 and seat_id <> $2', [tag, seatId]);
    if (taken.length) continue;
    await query(
      c,
      `insert into seat_codes (seat_id, tag, code_hash) values ($1, $2, $3)
       on conflict (seat_id) do update set tag = excluded.tag, code_hash = excluded.code_hash, set_at = now()`,
      [seatId, tag, await hashPassphrase(code)],
    );
    // Whoever was signed in with the old code is signed out.
    await query(c, 'update auth_sessions set revoked_at = now() where seat_id = $1 and revoked_at is null', [seatId]);
    return formatSeatCode(code);
  }
  throw new HttpError(500, 'server_error', 'Could not make a sign-in code. Try again.');
}

export async function createSeat(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = z.object({ id: uuid }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The seat could not be added.');
  const id = parsed.data.id;
  const code = await tx(async (c) => {
    assertNoActiveSession(await getActiveSession(c), 'add a learner seat');
    await query(c, 'lock table seats in share row exclusive mode');
    const existing = await query<{ team_id: number }>(c, 'select team_id from seats where id = $1', [id]);
    if (existing.length) {
      if (Number(existing[0].team_id) !== teamId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return null; // retried request: the seat is there; its code was shown (or a new one can be made)
    }
    const team = await query<{ department_id: string | null }>(c, 'select department_id from teams where id = $1 and archived_at is null', [teamId]);
    if (!team.length) throw new HttpError(404, 'no_team', 'Team not found.');
    const count = await query<{ n: string }>(c, 'select count(*) as n from seats where team_id = $1 and removed_at is null', [teamId]);
    if (Number(count[0].n) >= MAX_SEATS_PER_TEAM) throw new HttpError(409, 'seats_full', `A team holds up to ${MAX_SEATS_PER_TEAM} learner seats. Remove one first.`);
    const handles = new Set((await query<{ handle: string }>(c, 'select lower(handle) as handle from seats')).map((r) => r.handle));
    let handle = '';
    for (let i = 0; i < 200 && !handle; i++) {
      const h = seatHandle(Math.random(), Math.random(), Math.random());
      if (!handles.has(h.toLowerCase())) handle = h;
    }
    if (!handle) handle = `Seat ${randomUUID().slice(0, 8)}`;
    const looks = CONTENT.cast.characters;
    const palette = CONTENT.cast.palette;
    const pick = <T>(list: readonly T[]) => list[randomBytes(1)[0] % list.length];
    const academy = await loadAcademy(c);
    await query(c, 'insert into seats (id, team_id, handle, character_id, palette_key, courses) values ($1, $2, $3, $4, $5, $6)', [
      id,
      teamId,
      handle,
      pick(looks).id,
      pick(palette).key,
      defaultSeatCourses(academy, team[0].department_id),
    ]);
    return issueCode(c, id);
  });
  const reply = await seatsReply(getPool());
  return { status: 200, body: { ...reply, seatId: id, code } };
}

async function seatForChange(c: Db, id: string, action: string): Promise<SeatRow> {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'no_seat', 'That seat was not found.');
  assertNoActiveSession(await getActiveSession(c), action);
  const rows = await query<SeatRow>(c, 'select * from seats where id = $1 for update', [id]);
  if (!rows.length) throw new HttpError(404, 'no_seat', 'That seat was not found.');
  return rows[0];
}

export async function newSeatCode(_req: ApiRequest, id: string): Promise<ApiResult> {
  const code = await tx(async (c) => {
    const seat = await seatForChange(c, id, 'give a seat a new code');
    if (seat.removed_at) throw new HttpError(409, 'seat_removed', 'This seat was removed.');
    return issueCode(c, id);
  });
  return { status: 200, body: { ...(await seatsReply(getPool())), seatId: id, code } };
}

export async function setSeatCourses(req: ApiRequest, id: string): Promise<ApiResult> {
  const parsed = z.object({ courses: z.array(z.string().regex(SLUG)).max(20) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose the courses for this seat.');
  await tx(async (c) => {
    const seat = await seatForChange(c, id, "change a seat's courses");
    if (seat.removed_at) throw new HttpError(409, 'seat_removed', 'This seat was removed.');
    const allowed = soloCourses(await loadAcademy(c)).map((x) => x.id);
    const courses = [...new Set(parsed.data.courses)];
    const unknown = courses.filter((x) => !allowed.includes(x));
    if (unknown.length) throw new HttpError(409, 'not_self_paced', 'That course has no self-paced version yet.');
    // A course assigned later never lowers the stage the seat has reached.
    await raiseSeatFloor(c, id);
    await query(c, 'update seats set courses = $2 where id = $1', [id, allowed.filter((x) => courses.includes(x))]);
  });
  return { status: 200, body: await seatsReply(getPool()) };
}

/** Removes a seat: it can't sign in any more. One that has played stays listed with its results; an unused one is deleted. */
export async function removeSeat(_req: ApiRequest, id: string): Promise<ApiResult> {
  await tx(async (c) => {
    const seat = await seatForChange(c, id, 'remove a learner seat');
    await query(c, 'delete from seat_codes where seat_id = $1', [id]);
    await query(c, 'update auth_sessions set revoked_at = now() where seat_id = $1 and revoked_at is null', [id]);
    const played = await query(c, 'select 1 from seat_runs where seat_id = $1 limit 1', [id]);
    if (played.length) {
      if (!seat.removed_at) await query(c, 'update seats set removed_at = now() where id = $1', [id]);
    } else {
      await query(c, 'delete from seats where id = $1', [id]);
    }
  });
  return { status: 200, body: await seatsReply(getPool()) };
}

// ---------------------------------------------------------------------------
// Learner: sign-in
// ---------------------------------------------------------------------------
const WRONG_CODE = 'That code is not correct. Check it, or ask your facilitator for a new one.';
const pausedUntil = (until: Date) => new HttpError(429, 'locked', `Too many wrong codes. Try again after ${until.toLocaleTimeString('en-US')}, or ask your facilitator for a new code.`);

export async function seatLogin(req: ApiRequest): Promise<ApiResult> {
  const code = normalizeSeatCode((req.body as { code?: unknown } | undefined)?.code);
  const unknownLock = await scopeLockedUntil('seat', UNKNOWN_MAX_FAILURES);
  if (unknownLock) throw pausedUntil(unknownLock);
  if (!code) {
    await recordScopeFailure('seat');
    throw new HttpError(401, 'wrong_code', WRONG_CODE);
  }
  const tag = code.slice(0, 4);
  const rows = await query<{ seat_id: string; code_hash: string }>(
    getPool(),
    `select c.seat_id, c.code_hash from seat_codes c join seats s on s.id = c.seat_id join teams t on t.id = s.team_id
      where c.tag = $1 and s.removed_at is null and t.archived_at is null`,
    [tag],
  );
  if (!rows.length) {
    await verifyAgainstNothing(code);
    await recordScopeFailure('seat');
    throw new HttpError(401, 'wrong_code', WRONG_CODE);
  }
  const scope = `seat:${tag}`;
  const seatLock = await scopeLockedUntil(scope, SEAT_MAX_FAILURES);
  if (seatLock) throw pausedUntil(seatLock);
  if (!(await verifyPassphrase(code, rows[0].code_hash))) {
    await recordScopeFailure(scope);
    throw new HttpError(401, 'wrong_code', WRONG_CODE);
  }
  return { status: 200, body: { ok: true, role: 'learner' }, setCookies: [await startAuthSession(req, 'learner', rows[0].seat_id)] };
}

// ---------------------------------------------------------------------------
// Learner: home, content, runs. Everything below acts for the signed-in seat only.
// ---------------------------------------------------------------------------
async function mySeat(c: Db): Promise<SeatRow> {
  const rows = await query<SeatRow>(c, 'select * from my_seat');
  if (!rows.length) throw new HttpError(401, 'signed_out', 'This seat is closed. Ask your facilitator.');
  return rows[0];
}

async function homeOf(c: Db): Promise<SeatHome> {
  const seat = await mySeat(c);
  const academy = await loadAcademy(c);
  const modules = (await loadSeatModules(c, [seat.id], true)).get(seat.id);
  const team = await query<{ team_name: string }>(c, 'select team_name from teams where id = $1', [seat.team_id]);
  return {
    seat: { handle: seat.handle, characterId: seat.character_id, paletteKey: seat.palette_key, teamName: team[0]?.team_name ?? '' },
    organization: academy.organization.name,
    progress: progressOf(academy, seat, modules),
    contentVersion: CONTENT_VERSION,
  };
}

export async function getMe(req: ApiRequest): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return { status: 200, body: await asSeat(seatId, homeOf) };
}

/** The course must be one assigned to this seat. */
async function assigned(c: Db, courseId: string): Promise<SeatRow> {
  const seat = await mySeat(c);
  if (!SLUG.test(courseId) || !seat.courses.includes(courseId) || !MODULE_COURSES[courseId]) throw new HttpError(404, 'no_course', 'That course is not one of yours.');
  return seat;
}

export async function getMyModule(req: ApiRequest, courseId: string, positionRaw: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return asSeat(seatId, async (c) => {
    await assigned(c, courseId);
    const m = moduleFor(courseId, Number(positionRaw));
    if (!m) throw new HttpError(404, 'no_module', 'That module has not been written yet.');
    const content = MODULE_COURSES[courseId];
    const termNames = Object.fromEntries(content.modules.flatMap((x) => x.terms.map((t) => [t.id, t.term])));
    return { status: 200, body: { module: learnerModule(m), roles: content.handoff.roles, termNames } };
  });
}

/** The reference library: always open to a seat for its courses; earns nothing. */
export async function getMyLibrary(req: ApiRequest, courseId: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return asSeat(seatId, async (c) => {
    await assigned(c, courseId);
    const content = MODULE_COURSES[courseId];
    const terms = libraryTerms(publishedModules(courseId)).map(({ module, moduleTitle, term: { ask: _ask, ...term } }) => ({ module, moduleTitle, term }));
    return { status: 200, body: { courseId, terms, roles: content.handoff.roles } };
  });
}

interface RunRow {
  id: string;
  seat_id: string;
  course_id: string;
  module: number;
  kind: ModuleRunKind;
  status: ModuleRunStatus;
  step: string;
  started_at: Date;
  completed_at: Date | null;
}

async function readMyRun(c: Db, id: string): Promise<SeatRunInfo> {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'no_run', 'That module run was not found.');
  const rows = await query<RunRow>(c, 'select * from my_seat_runs where id = $1', [id]);
  if (!rows.length) throw new HttpError(404, 'no_run', 'That module run was not found.');
  const r = rows[0];
  const content = moduleFor(r.course_id, Number(r.module));
  const answers = await query<{ id: string; item: string; choice: SeatAnswer['choice']; answer: SeatAnswer['answer']; correct: boolean }>(
    c,
    'select id, item, choice, answer, correct from my_seat_answers where run_id = $1 order by created_at, id',
    [id],
  );
  return {
    id: r.id,
    courseId: r.course_id,
    module: Number(r.module),
    kind: r.kind,
    status: r.status,
    step: r.step,
    startedAt: r.started_at.toISOString(),
    completedAt: r.completed_at?.toISOString() ?? null,
    // The reveal comes only with an answer already given.
    answers: answers.map((a) => ({ ...a, ...(content ? revealFor(content, a.item) : { explain: '', handledBy: null }) })),
  };
}

/** The run with its progress afterwards (the learner's home needs no second request). */
async function runReply(c: Db, id: string): Promise<ApiResult> {
  return { status: 200, body: { run: await readMyRun(c, id), home: await homeOf(c) } };
}

export async function getMyRun(req: ApiRequest, id: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return asSeat(seatId, (c) => runReply(c, id));
}

const startSchema = z.object({ id: uuid, course: z.string().regex(SLUG), module: z.number().int().min(1).max(50), practice: z.boolean().optional() });

export async function startMyRun(req: ApiRequest): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose a module to start.');
  const { id, course, module, practice = false } = parsed.data;
  return asSeat(seatId, async (c) => {
    await query(c, 'select 1 from seats where id = $1 for update', [seatId]); // one start at a time per seat
    const existing = await query<{ seat_id: string }>(c, 'select seat_id from seat_runs where id = $1', [id]);
    if (existing.length) {
      if (existing[0].seat_id !== seatId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return runReply(c, id); // retried request
    }
    await assigned(c, course);
    const m = moduleFor(course, module);
    if (!m) throw new HttpError(409, 'not_published', 'This module is not open yet.');
    const running = await query<{ id: string; module: number; kind: ModuleRunKind }>(c, `select id, module, kind from my_seat_runs where status = 'in_progress'`);
    if (running.length) {
      // Practice never holds anything back: an unfinished practice run closes on its own.
      if (running[0].kind === 'practice') await query(c, `update seat_runs set status = 'closed', closed_at = now(), updated_at = now() where id = $1`, [running[0].id]);
      else throw new HttpError(409, 'module_running', `Module ${running[0].module} is still in progress. Finish it first.`);
    }
    const done = (await query<{ module: number }>(c, `select distinct module from my_seat_runs where course_id = $1 and kind = 'original' and status = 'completed'`, [course])).map((r) => Number(r.module));
    if (practice) {
      if (!done.includes(module)) throw new HttpError(409, 'not_completed', 'A module can be practised once you have completed it.');
    } else {
      if (done.includes(module)) throw new HttpError(409, 'already_completed', 'You have already completed this module. You can practise it.');
      const blockedBy = moduleBlockedBy(module, publishedModules(course).map((x) => x.position), done);
      if (blockedBy !== null) throw new HttpError(409, 'out_of_order', `Module ${blockedBy} comes first.`);
    }
    await query(c, 'insert into seat_runs (id, seat_id, course_id, module, kind, content_version) values ($1, $2, $3, $4, $5, $6)', [id, seatId, course, module, practice ? 'practice' : 'original', CONTENT_VERSION]);
    return runReply(c, id);
  });
}

async function lockMyRun(c: Db, id: string) {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'no_run', 'That module run was not found.');
  const rows = await query<RunRow>(c, 'select * from seat_runs where id = $1 and seat_id = current_seat() for update', [id]);
  if (!rows.length) throw new HttpError(404, 'no_run', 'That module run was not found.');
  const content = moduleFor(rows[0].course_id, Number(rows[0].module));
  if (!content) throw new HttpError(409, 'no_module', 'The content for this module is missing.');
  return { row: rows[0], content };
}

const stepSchema = z.object({ step: z.string().min(1).max(40).regex(/^[a-z]+(:[a-z0-9-]+)?$/) });

export async function saveMyStep(req: ApiRequest, id: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  const parsed = stepSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The position could not be saved.');
  return asSeat(seatId, async (c) => {
    const { row } = await lockMyRun(c, id);
    if (row.status === 'in_progress') await query(c, 'update seat_runs set step = $2, updated_at = now() where id = $1', [id, parsed.data.step]);
    return { status: 200, body: { ok: true } };
  });
}

const answerSchema = z.object({ id: uuid, item: z.string().regex(/^[cr][1-5]$/), choice: z.enum(['A', 'B', 'C', 'D']) });

export async function answerMine(req: ApiRequest, runId: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose an answer.');
  const { id, item, choice } = parsed.data;
  return asSeat(seatId, async (c) => {
    const { row, content } = await lockMyRun(c, runId);
    const same = await query<{ run_id: string; seat_id: string }>(c, 'select run_id, seat_id from seat_answers where id = $1', [id]);
    if (same.length) {
      if (same[0].run_id !== runId || same[0].seat_id !== seatId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return runReply(c, runId); // retried request
    }
    if (row.status !== 'in_progress') throw new HttpError(409, 'module_closed', 'This module run is no longer in progress.');
    const q = findQuestion(content, item);
    if (!q) throw new HttpError(404, 'no_question', 'That question is not in this module.');
    const taken = await query(c, 'select 1 from my_seat_answers where run_id = $1 and item = $2', [runId, item]);
    if (taken.length) throw new HttpError(409, 'already_answered', 'This question already has an answer.');
    await query(c, 'insert into seat_answers (id, run_id, seat_id, item, choice, answer, correct) values ($1, $2, $3, $4, $5, $6, $7)', [id, runId, seatId, item, choice, q.answer, choice === q.answer]);
    return runReply(c, runId);
  });
}

export async function completeMine(req: ApiRequest, id: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return asSeat(seatId, async (c) => {
    const { row, content } = await lockMyRun(c, id);
    if (row.status === 'completed') return runReply(c, id); // retried request
    if (row.status !== 'in_progress') throw new HttpError(409, 'module_closed', 'This module run was closed.');
    const answered = (await query<{ item: string }>(c, 'select item from my_seat_answers where run_id = $1', [id])).map((r) => r.item);
    if (moduleQuestions(content).some((q) => !answered.includes(q.item))) throw new HttpError(409, 'unanswered', 'Answer every question before completing the module.');
    await query(c, `update seat_runs set status = 'completed', completed_at = now(), step = 'summary', updated_at = now() where id = $1`, [id]);
    if (row.kind === 'original') await raiseSeatFloor(c, seatId);
    return runReply(c, id);
  });
}

/** Sets a run aside unfinished (its answers stay; the module can start again). */
export async function closeMine(req: ApiRequest, id: string): Promise<ApiResult> {
  const { seatId } = await requireSeat(req);
  return asSeat(seatId, async (c) => {
    const { row } = await lockMyRun(c, id);
    if (row.status === 'completed') throw new HttpError(409, 'module_completed', 'This module is already complete.');
    if (row.status === 'in_progress') await query(c, `update seat_runs set status = 'closed', closed_at = now(), updated_at = now() where id = $1`, [id]);
    return runReply(c, id);
  });
}
