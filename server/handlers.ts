import { z } from 'zod';
import { getPool, query, tx } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { requireFacilitator } from './auth.js';
import { assertNoActiveSession, assertTeamAccessible, getActiveSession, parseTeamId } from './scope.js';
import { loadArchived, loadIdentities, loadProgress, raiseStageFloor } from './teams.js';
import { recordPendingGrowth } from './lessons.js';
import { assertDepartment, loadAcademy } from './academy.js';
import { MAX_TEAM_ID } from '../shared/constants.js';
import { CONTENT, CONTENT_VERSION } from '../shared/generated/content.js';
import type { AppState, TeamCard } from '../shared/types.js';

const uuid = z.string().uuid();

export async function getState(): Promise<ApiResult> {
  const db = getPool();
  const session = await getActiveSession(db);
  const identities = await loadIdentities(db);
  const progress = await loadProgress(db, identities.map((t) => t.id));
  const teams: TeamCard[] = identities.map((t) => ({
    ...t,
    progress: progress.get(t.id) ?? null,
    inSession: session?.teamId === t.id,
  }));
  const archivedTeams = await loadArchived(db);
  const academy = await loadAcademy(db);
  const body: AppState = { session, teams, archivedTeams, contentVersion: CONTENT_VERSION, academy };
  return { status: 200, body };
}

export async function getTeam(req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  const db = getPool();
  assertTeamAccessible(await getActiveSession(db), teamId);
  const identity = (await loadIdentities(db)).find((t) => t.id === teamId);
  if (!identity) throw new HttpError(404, 'no_team', 'Team not found.');
  const progress = (await loadProgress(db, [teamId])).get(teamId) ?? null;
  return { status: 200, body: { team: { ...identity, progress } } };
}

const startSchema = z.object({ id: uuid, teamId: z.number().int().min(1).max(MAX_TEAM_ID), purpose: z.enum(['training', 'corrections']).default('training') });

export async function startSession(req: ApiRequest): Promise<ApiResult> {
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose a team to start the session.');
  const { id, teamId, purpose } = parsed.data;
  // Correcting a team's record is the facilitator's; a presenter only runs training sessions.
  if (purpose === 'corrections') await requireFacilitator(req);
  return tx(async (c) => {
    const active = await getActiveSession(c);
    if (active) {
      if (active.id === id) return { status: 200, body: { session: active } }; // retried request
      throw new HttpError(409, 'session_active', 'A training session is already running. End it first.');
    }
    const team = await query(c, 'select 1 from teams where id = $1 and archived_at is null', [teamId]);
    if (!team.length) throw new HttpError(409, 'team_archived', 'That team is not on the ring. Bring it back first.');
    await query(c, 'insert into training_sessions (id, team_id, purpose) values ($1, $2, $3)', [id, teamId, purpose]);
    // Lessons that were waiting for the old approval step count now, as proposed.
    await recordPendingGrowth(c, teamId);
    return { status: 200, body: { session: await getActiveSession(c) } };
  });
}

/** Ends the running session. Needs a signed-in facilitator (checked by the router); the stage asks
 *  for a press-and-hold, so no passphrase (owner decision: one person, one laptop). */
export async function endSession(_req: ApiRequest): Promise<ApiResult> {
  await query(getPool(), 'update training_sessions set ended_at = now() where ended_at is null');
  return { status: 200, body: { ok: true } };
}

const paletteKeys = CONTENT.cast.palette.map((p) => p.key) as [string, ...string[]];
export const lookIds = CONTENT.cast.characters.map((c) => c.id) as [string, ...string[]];
export const identitySchema = z.object({
  teamName: z.string().trim().min(1).max(40),
  characterName: z.string().trim().min(1).max(30),
  pronouns: z.object({
    subject: z.string().trim().min(1).max(12),
    object: z.string().trim().min(1).max(12),
    possessive: z.string().trim().min(1).max(12),
  }),
  paletteKey: z.enum(paletteKeys),
  /** The drawn look. Optional so a save queued before looks could change still applies. */
  characterId: z.enum(lookIds).optional(),
  /** The team's home department (Academy). Optional so a save queued before departments still applies. */
  departmentId: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
});

export async function updateIdentity(req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Please check the team details.');
  const db = getPool();
  assertNoActiveSession(await getActiveSession(db), 'edit team identities');
  const d = parsed.data;
  await tx(async (c) => {
    if (d.characterId) {
      const taken = await query(c, 'select 1 from teams where character_id = $1 and archived_at is null and id <> $2', [d.characterId, teamId]);
      if (taken.length) throw new HttpError(409, 'look_taken', 'Another team already has that look. Choose a different one.');
    }
    if (d.departmentId) await assertDepartment(c, d.departmentId);
    // A new home department never lowers the stage reached (Academy Stage 3): keep it before, and
    // whatever the new courses give after.
    if (d.departmentId) await raiseStageFloor(c, teamId);
    const updated = await query(
      c,
      `update teams set team_name=$2, character_name=$3, pronoun_subject=$4, pronoun_object=$5,
         pronoun_possessive=$6, palette_key=$7, character_id=coalesce($8, character_id), department_id=coalesce($9, department_id), updated_at=now()
       where id=$1 and archived_at is null returning id`,
      [teamId, d.teamName, d.characterName, d.pronouns.subject, d.pronouns.object, d.pronouns.possessive, d.paletteKey, d.characterId ?? null, d.departmentId ?? null],
    );
    if (!updated.length) throw new HttpError(404, 'no_team', 'Team not found.');
    if (d.departmentId) await raiseStageFloor(c, teamId);
  });
  return getState();
}

export async function health(): Promise<ApiResult> {
  const rows = await query<{ ok: number }>(getPool(), 'select 1 as ok');
  return { status: 200, body: { ok: rows[0].ok === 1, contentVersion: CONTENT_VERSION } };
}
