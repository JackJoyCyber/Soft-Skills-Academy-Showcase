// Cleaning up a team's record: deleting runs that no longer count, 2026-12-08 ("a way to clear or
// clean up" the tries left by testing). Between sessions only, facilitator only, after a full download.
//
// A run can go when deleting it changes nothing that counts:
// - it is a practice run that finished, an abandoned lesson, or a retaken first run (never one in
//   progress, never a completed original lesson: those count; Retake sets one aside first);
// - none of its ledger rows still count (each is offset by a void), and none of its void rows offsets
//   another run's row (deleting that void would bring the other row back);
// - no other run's row points at its decisions;
// - a retaken first run only once the week has a completed new run: until then the retaken run is what
//   keeps the week's place in the lesson order and the "Retake · up next" flag.
// Its void rows, the void rows of other runs that offset its rows (each pair adds up to nothing), its
// decisions and their voids go with it. Team totals stay exactly the same.
//
// - POST /api/teams/:id/runs/delete { ids: [...] }  deletes those runs (every one must qualify).
import { z } from 'zod';
import { query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertNoActiveSession, getActiveSession, parseTeamId } from './scope.js';
import { assertFreshDownload } from './cohort.js';
import type { AttemptStatus } from '../shared/types.js';

export interface RunLite {
  id: string;
  week: number;
  kind: 'original' | 'replay';
  status: AttemptStatus;
}
export interface EventLite {
  id: string;
  attempt_id: string | null;
  kind: string;
  ref_event_id: string | null;
  decision_id: string | null;
}

/** The runs of one team that can be deleted without changing anything that counts. */
export function removableRuns(runs: RunLite[], events: EventLite[], decisionRun: Map<string, string>): Set<string> {
  const byId = new Map(events.map((e) => [e.id, e]));
  const offset = new Set(events.filter((e) => e.kind === 'void' && e.ref_event_id).map((e) => e.ref_event_id!));
  const out = new Set<string>();
  for (const r of runs) {
    const kindOk =
      r.status === 'abandoned' ||
      (r.kind === 'replay' && r.status === 'completed') ||
      (r.status === 'retaken' && runs.some((o) => o.id !== r.id && o.week === r.week && o.kind === 'original' && o.status === 'completed'));
    if (!kindOk) continue;
    const own = events.filter((e) => e.attempt_id === r.id);
    if (own.some((e) => e.kind !== 'void' && !offset.has(e.id))) continue; // still counts
    if (own.some((e) => e.kind === 'void' && byId.get(e.ref_event_id!)?.attempt_id !== r.id)) continue; // offsets another run's row
    if (events.some((e) => e.attempt_id !== r.id && e.decision_id && decisionRun.get(e.decision_id) === r.id)) continue;
    out.add(r.id);
  }
  return out;
}

async function loadTeam(c: Db, teamId: number) {
  const runs = (await query<RunLite>(c, 'select id, week, kind, status from attempts where team_id = $1', [teamId])).map((r) => ({ ...r, week: Number(r.week) }));
  const events = await query<EventLite>(c, 'select id, attempt_id, kind, ref_event_id, decision_id from progression_events where team_id = $1', [teamId]);
  const decisions = await query<{ id: string; attempt_id: string }>(c, 'select id, attempt_id from decisions where team_id = $1', [teamId]);
  return { runs, events, decisionRun: new Map(decisions.map((d) => [d.id, d.attempt_id])) };
}

const deleteSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

export async function deleteRuns(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = deleteSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose the runs to delete.');
  const ids = [...new Set(parsed.data.ids)];
  return tx(async (c) => {
    await query(c, 'lock table teams in share row exclusive mode'); // no session starts meanwhile
    assertNoActiveSession(await getActiveSession(c), 'delete runs');
    await assertFreshDownload(c, 'Download all data first: deleting runs needs a full export taken after the last change, so nothing is lost.');
    const team = await loadTeam(c, teamId);
    const known = new Set(team.runs.map((r) => r.id));
    if (ids.some((id) => !known.has(id))) throw new HttpError(404, 'no_attempt', 'One of these runs was not found for this team.');
    const ok = removableRuns(team.runs, team.events, team.decisionRun);
    if (ids.some((id) => !ok.has(id))) throw new HttpError(409, 'not_removable', 'Only runs that no longer count can be deleted: practice runs, abandoned lessons, and retaken first runs once the new run is completed.');
    const evIds = team.events.filter((e) => e.attempt_id && ids.includes(e.attempt_id)).map((e) => e.id);
    await query(c, `set local ssa.reset = 'on'`);
    // Void rows first (theirs, and other runs' that offset their rows), then their rows, decisions and the runs.
    await query(c, `delete from progression_events where kind = 'void' and (ref_event_id = any($1::uuid[]) or attempt_id = any($2::uuid[]))`, [evIds, ids]);
    await query(c, 'delete from progression_events where attempt_id = any($1::uuid[])', [ids]);
    await query(c, 'delete from decision_voids where decision_id in (select id from decisions where attempt_id = any($1::uuid[]))', [ids]);
    await query(c, 'delete from decisions where attempt_id = any($1::uuid[])', [ids]);
    const gone = await query(c, 'delete from attempts where id = any($1::uuid[]) and team_id = $2 returning id', [ids, teamId]);
    await query(c, `set local ssa.reset = 'off'`);
    return { status: 200, body: { deleted: gone.length } };
  });
}
