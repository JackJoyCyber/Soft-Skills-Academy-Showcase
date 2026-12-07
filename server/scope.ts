// Session-team separation in the server. The database enforces the same rule with
// triggers and scoped views (db/migrations/001_init.sql); this layer gives clear errors
// and refuses all-team operations during a session.
import type { Db } from './db.js';
import { query } from './db.js';
import { HttpError } from './http.js';
import type { ActiveSessionInfo } from '../shared/types.js';
import { MAX_TEAM_ID } from '../shared/constants.js';

export async function getActiveSession(db: Db): Promise<ActiveSessionInfo | null> {
  const rows = await query<{ id: string; team_id: number; started_at: Date; purpose: 'training' | 'corrections' }>(
    db,
    'select id, team_id, started_at, purpose from training_sessions where ended_at is null limit 1',
  );
  if (!rows.length) return null;
  return { id: rows[0].id, teamId: Number(rows[0].team_id), startedAt: rows[0].started_at.toISOString(), purpose: rows[0].purpose };
}

/** Throws 403 if a session is active for a different team. */
export function assertTeamAccessible(active: ActiveSessionInfo | null, teamId: number) {
  if (active && active.teamId !== teamId) {
    throw new HttpError(403, 'team_not_in_session', 'That team is not in the active training session.');
  }
}

/** Throws 409 if any session is active (for operations that touch every team). */
export function assertNoActiveSession(active: ActiveSessionInfo | null, action: string) {
  if (active) {
    throw new HttpError(409, 'session_active', `End the training session before you ${action}.`);
  }
}

export function parseTeamId(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_TEAM_ID) throw new HttpError(404, 'no_team', 'Team not found.');
  return n;
}
