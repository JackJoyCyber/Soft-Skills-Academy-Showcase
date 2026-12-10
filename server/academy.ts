// The Academy (Stage 1: the shell; migration 012_academy.sql). One organization: its settings record,
// its departments (each one a school) and the catalog of schools, courses, tracks and modules.
//
// - Every signed-in user reads the catalog (it comes with GET /api/state).
// - The facilitator edits the organization's name and industry and its departments, between sessions only
//   (PUT /api/organization, POST /api/departments, PUT /api/departments/:id, POST /api/departments/:id/remove).
//   Adding a department adds its school; renaming one renames its school. A department is removed only
//   while no team (removed teams included) has it as its home and its school has no courses.
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertNoActiveSession, getActiveSession } from './scope.js';
import { getState } from './handlers.js';
import type { AcademyCatalog, AcademyCourse, AcademySchool, TrackKind } from '../shared/types.js';
import { SIGNATURE_ICONS, type SignatureIcon } from '../shared/constants.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { MODULE_COURSES } from '../shared/generated/modules.js';

/** A module can be played when its content is published: the week's lesson, or the module course's file. */
function moduleReady(courseId: string, position: number, week: number | null): boolean {
  if (week !== null) return LESSONS.some((l) => l.week === week && l.status === 'published');
  return MODULE_COURSES[courseId]?.modules.some((m) => m.position === position && m.status === 'published') ?? false;
}

export async function loadAcademy(db: Db): Promise<AcademyCatalog> {
  const [org] = await query<{ name: string; industry: string }>(db, 'select name, industry from organization where id = 1');
  const departments = await query<{ id: string; name: string }>(db, 'select id, name from departments order by position, created_at, id');
  const schools = await query<{ id: string; title: string; summary: string; department_id: string | null; behind_look: boolean; signature_name: string; signature_icon: SignatureIcon }>(
    db,
    `select s.id, s.title, s.summary, s.department_id, s.behind_look, s.signature_name, s.signature_icon from schools s left join departments d on d.id = s.department_id
      order by s.department_id is not null, d.position, d.created_at, s.position, s.id`,
  );
  const courses = await query<{ id: string; school_id: string; title: string; summary: string; status: AcademyCourse['status']; player: AcademyCourse['player'] }>(
    db,
    'select id, school_id, title, summary, status, player from courses order by position, id',
  );
  const tracks = await query<{ course_id: string; kind: TrackKind; title: string; summary: string }>(
    db,
    // Familiarity before Job training: Job training builds on it.
    `select course_id, kind, title, summary from tracks order by course_id, kind = 'job'`,
  );
  const modules = await query<{ course_id: string; position: number; title: string; tag: TrackKind; week: number | null }>(
    db,
    'select course_id, position, title, tag, week from modules order by course_id, position',
  );
  const school = (s: (typeof schools)[number]): AcademySchool => ({
    id: s.id,
    title: s.title,
    summary: s.summary,
    departmentId: s.department_id,
    behindLook: s.behind_look,
    signatureName: s.signature_name,
    signatureIcon: s.signature_icon,
    courses: courses
      .filter((c) => c.school_id === s.id)
      .map((c) => ({
        id: c.id,
        schoolId: c.school_id,
        title: c.title,
        summary: c.summary,
        status: c.status,
        player: c.player,
        tracks: tracks.filter((t) => t.course_id === c.id).map((t) => ({ kind: t.kind, title: t.title, summary: t.summary })),
        modules: modules
          .filter((m) => m.course_id === c.id)
          .map((m) => {
            const week = m.week === null ? null : Number(m.week);
            return { position: Number(m.position), title: m.title, tag: m.tag, week, ready: moduleReady(c.id, Number(m.position), week) };
          }),
      })),
  });
  return {
    organization: { name: org?.name ?? '', industry: org?.industry ?? '' },
    departments: departments.map((d) => ({ id: d.id, name: d.name })),
    schools: schools.map(school),
  };
}

/** The department new teams get when none is chosen: the first one, or none if there are none. */
export async function defaultDepartment(db: Db): Promise<string | null> {
  const r = await query<{ id: string }>(db, 'select id from departments order by position, created_at, id limit 1');
  return r[0]?.id ?? null;
}

/** Throws 409 no_department unless the department exists. */
export async function assertDepartment(db: Db, id: string) {
  const r = await query(db, 'select 1 from departments where id = $1', [id]);
  if (!r.length) throw new HttpError(409, 'no_department', 'That department no longer exists. Choose another one.');
}

const text = (max: number) => z.string().trim().max(max);
const orgSchema = z.object({ name: text(80).min(1), industry: text(80) });
const departmentSchema = z.object({ name: text(40).min(1) });

async function betweenSessions(action: string) {
  assertNoActiveSession(await getActiveSession(getPool()), action);
}

export async function updateOrganization(req: ApiRequest): Promise<ApiResult> {
  const parsed = orgSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give the organization a name (up to 80 characters).');
  await betweenSessions('change the organization settings');
  await query(getPool(), 'update organization set name = $1, industry = $2, updated_at = now() where id = 1', [parsed.data.name, parsed.data.industry]);
  return getState();
}

/** A slug from a name, made unique among the existing ids. */
export function slugFor(name: string, taken: Set<string>): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
      .replace(/-+$/, '') || 'department';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

function nameTaken(e: unknown): never {
  if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'department_exists', 'There is already a department with that name.');
  throw e;
}

export async function addDepartment(req: ApiRequest): Promise<ApiResult> {
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give the department a name (up to 40 characters).');
  await betweenSessions('add a department');
  const name = parsed.data.name;
  await tx(async (c) => {
    await query(c, 'lock table departments in share row exclusive mode');
    const taken = new Set([
      ...(await query<{ id: string }>(c, 'select id from departments')).map((r) => r.id),
      ...(await query<{ id: string }>(c, 'select id from schools')).map((r) => r.id),
    ]);
    const id = slugFor(name, taken);
    const [{ next }] = await query<{ next: number }>(c, 'select coalesce(max(position), 0) + 1 as next from departments');
    await query(c, 'insert into departments (id, name, position) values ($1, $2, $3)', [id, name, next]).catch(nameTaken);
    await query(c, `insert into schools (id, title, summary, department_id, position, signature_name) values ($1, $2, $3, $1, $4, $5)`, [
      id,
      name,
      `Courses for the ${name} department.`,
      next,
      `${name} badge`.slice(0, 40),
    ]);
  });
  return getState();
}

export async function renameDepartment(req: ApiRequest, id: string): Promise<ApiResult> {
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give the department a name (up to 40 characters).');
  await betweenSessions('rename a department');
  const name = parsed.data.name;
  await tx(async (c) => {
    const r = await query(c, 'update departments set name = $2 where id = $1 returning id', [id, name]).catch(nameTaken);
    if (!r.length) throw new HttpError(404, 'no_department', 'Department not found.');
    await query(c, 'update schools set title = $2, summary = $3 where department_id = $1', [id, name, `Courses for the ${name} department.`]);
  });
  return getState();
}

export async function removeDepartment(_req: ApiRequest, id: string): Promise<ApiResult> {
  await betweenSessions('remove a department');
  await tx(async (c) => {
    await query(c, 'lock table departments, teams in share row exclusive mode');
    const exists = await query(c, 'select 1 from departments where id = $1', [id]);
    if (!exists.length) throw new HttpError(404, 'no_department', 'Department not found.');
    const [{ n }] = await query<{ n: string }>(c, 'select count(*) as n from departments');
    if (Number(n) <= 1) throw new HttpError(409, 'last_department', 'The organization needs at least one department.');
    const teams = await query(c, 'select 1 from teams where department_id = $1 limit 1', [id]);
    if (teams.length) throw new HttpError(409, 'department_in_use', 'A team (or a removed team) has this as its home department. Move it to another department first.');
    const courses = await query(c, 'select 1 from courses c join schools s on s.id = c.school_id where s.department_id = $1 limit 1', [id]);
    if (courses.length) throw new HttpError(409, 'department_has_courses', "This department's school has courses, so it stays.");
    await query(c, 'delete from departments where id = $1', [id]); // its school goes with it
  });
  return getState();
}

// ---------------------------------------------------------------------------
// School settings (Stage 2): the falling-behind look, per school.
// ---------------------------------------------------------------------------
// Stage 3: each school's signature item (a name and one of the drawn emblems), earned by completing the school.
const schoolSchema = z
  .object({
    behindLook: z.boolean().optional(),
    signatureName: z.string().trim().min(1).max(40).optional(),
    signatureIcon: z.enum(SIGNATURE_ICONS).optional(),
  })
  .strict()
  .refine((v) => v.behindLook !== undefined || v.signatureName !== undefined || v.signatureIcon !== undefined);

export async function updateSchool(req: ApiRequest, id: string): Promise<ApiResult> {
  const parsed = schoolSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose the falling-behind look, or give the signature item a name (up to 40 characters) and an emblem.');
  const d = parsed.data;
  await tx(async (c) => {
    assertNoActiveSession(await getActiveSession(c), 'change a school');
    const r = await query(
      c,
      `update schools set behind_look = coalesce($2, behind_look), signature_name = coalesce($3, signature_name),
         signature_icon = coalesce($4, signature_icon) where id = $1 returning id`,
      [id, d.behindLook ?? null, d.signatureName ?? null, d.signatureIcon ?? null],
    );
    if (!r.length) throw new HttpError(404, 'no_school', 'That school no longer exists.');
  });
  return getState();
}
