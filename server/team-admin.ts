// Adding, removing and bringing back teams (between sessions only). Up to MAX_ACTIVE_TEAMS teams
// are active, each with its own look. A removed team is archived (off the ring, history kept) and can be
// brought back for REMOVED_KEEP_DAYS; after that a team with history stays listed under Removed teams
// without Bring back, and one with no history is deleted (`purgeRemoved`, at the next team change).
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertNoActiveSession, getActiveSession, parseTeamId } from './scope.js';
import { getState, identitySchema, lookIds } from './handlers.js';
import { CONTENT } from '../shared/generated/content.js';
import { MAX_ACTIVE_TEAMS, MAX_TEAM_ID, REMOVED_KEEP_DAYS } from '../shared/constants.js';
import { HAS_HISTORY, RESTORABLE } from './teams.js';
import { assertDepartment, defaultDepartment } from './academy.js';

const createSchema = identitySchema.extend({ characterId: z.enum(lookIds) });

async function lockTeams(c: Db) {
  // Serialises team changes so two quick requests can't both take the last slot or the same look.
  await query(c, 'lock table teams in share row exclusive mode');
  await purgeRemoved(c);
}

/** Removed teams with no history whose days to be brought back are over are deleted (their id is free again). */
export async function purgeRemoved(c: Db) {
  const gone = `t.archived_at is not null and not ${HAS_HISTORY('t')} and not ${RESTORABLE('t')}`;
  // Their learner seats (none has played, or the team would have history) go with them.
  await query(c, `delete from seats st using teams t where st.team_id = t.id and ${gone}`);
  await query(c, `delete from teams t where ${gone}`);
}

async function activeCount(c: Db) {
  const r = await query<{ n: string }>(c, 'select count(*) as n from teams where archived_at is null');
  return Number(r[0].n);
}

function full(): never {
  throw new HttpError(409, 'teams_full', `The app holds up to ${MAX_ACTIVE_TEAMS} teams. Remove one first.`);
}

export async function createTeam(req: ApiRequest): Promise<ApiResult> {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Please check the team details.');
  const d = parsed.data;
  assertNoActiveSession(await getActiveSession(getPool()), 'add a team');
  let id = 0;
  await tx(async (c) => {
    await lockTeams(c);
    assertNoActiveSession(await getActiveSession(c), 'add a team');
    if ((await activeCount(c)) >= MAX_ACTIVE_TEAMS) full();
    const taken = await query(c, 'select 1 from teams where character_id = $1 and archived_at is null', [d.characterId]);
    if (taken.length) throw new HttpError(409, 'look_taken', 'Another team already has that look. Choose a different one.');
    const used = new Set((await query<{ id: number }>(c, 'select id from teams')).map((r) => Number(r.id)));
    for (let n = 1; n <= MAX_TEAM_ID; n++) if (!used.has(n)) { id = n; break; }
    if (!id) full();
    if (d.departmentId) await assertDepartment(c, d.departmentId);
    const department = d.departmentId ?? (await defaultDepartment(c));
    await query(
      c,
      `insert into teams (id, team_name, character_name, character_id, pronoun_subject, pronoun_object, pronoun_possessive, palette_key, department_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, d.teamName, d.characterName, d.characterId, d.pronouns.subject, d.pronouns.object, d.pronouns.possessive, d.paletteKey, department],
    );
  });
  const state = await getState();
  return { status: 200, body: { teamId: id, state: state.body } };
}

export async function removeTeam(_req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  const outcome = 'archived';
  await tx(async (c) => {
    await lockTeams(c);
    assertNoActiveSession(await getActiveSession(c), 'remove a team');
    const team = await query(c, 'select 1 from teams where id = $1 and archived_at is null', [teamId]);
    if (!team.length) throw new HttpError(404, 'no_team', 'Team not found.');
    if ((await activeCount(c)) <= 1) throw new HttpError(409, 'last_team', 'The app needs at least one team.');
    await query(c, 'update teams set archived_at = now(), updated_at = now() where id = $1', [teamId]);
  });
  const state = await getState();
  return { status: 200, body: { outcome, state: state.body } };
}

export async function restoreTeam(_req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  let lookChanged = false;
  await tx(async (c) => {
    await lockTeams(c);
    assertNoActiveSession(await getActiveSession(c), 'bring a team back');
    const rows = await query<{ character_id: string; restorable: boolean }>(c, `select t.character_id, ${RESTORABLE('t')} as restorable from teams t where t.id = $1 and t.archived_at is not null`, [teamId]);
    if (!rows.length) throw new HttpError(404, 'no_team', 'That team is not in the removed list.');
    if (!rows[0].restorable) throw new HttpError(409, 'restore_closed', `A removed team can be brought back for ${REMOVED_KEEP_DAYS} days. Its history stays in the results.`);
    if ((await activeCount(c)) >= MAX_ACTIVE_TEAMS) full();
    // Its look may have gone to another team meanwhile: then it takes the first free look.
    const inUse = new Set((await query<{ character_id: string }>(c, 'select character_id from teams where archived_at is null')).map((r) => r.character_id));
    let look = rows[0].character_id;
    if (inUse.has(look)) {
      look = CONTENT.cast.characters.find((ch) => !inUse.has(ch.id))!.id;
      lookChanged = true;
    }
    await query(c, 'update teams set archived_at = null, character_id = $2, updated_at = now() where id = $1', [teamId, look]);
  });
  const state = await getState();
  return { status: 200, body: { lookChanged, state: state.body } };
}
