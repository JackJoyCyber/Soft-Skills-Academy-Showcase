import { HttpError, type ApiRequest, type ApiResult, type Dispatch } from './http.js';
import { authStatus, login, logout, requireAuth, setup } from './auth.js';
import { completeAttempt, getLesson, getTeamLesson, lockDecision, saveProgress, startAttempt, undoDecision } from './lessons.js';
import { abandonAttempt, approveAttempt, getHistory, unlockWeek, voidDecision } from './progress.js';
import { backupStatus, downloadExport, restoreExport } from './backup.js';
import { endSession, getState, getTeam, health, startSession, updateIdentity } from './handlers.js';
import { createTeam, removeTeam, restoreTeam } from './team-admin.js';
import { getResults, resetAll, restartTeam } from './cohort.js';

type Handler = (req: ApiRequest, ...params: string[]) => Promise<ApiResult>;
interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  public?: boolean;
}

const routes: Route[] = [
  { method: 'GET', pattern: /^\/api\/health$/, handler: () => health(), public: true },
  { method: 'GET', pattern: /^\/api\/auth\/status$/, handler: authStatus, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/setup$/, handler: setup, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/login$/, handler: login, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/logout$/, handler: logout, public: true },
  { method: 'GET', pattern: /^\/api\/state$/, handler: () => getState() },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)$/, handler: getTeam },
  { method: 'PUT', pattern: /^\/api\/teams\/(\d+)\/identity$/, handler: updateIdentity },
  { method: 'POST', pattern: /^\/api\/teams$/, handler: createTeam },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/remove$/, handler: removeTeam },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/restore$/, handler: restoreTeam },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/restart$/, handler: restartTeam },
  { method: 'POST', pattern: /^\/api\/session\/start$/, handler: startSession },
  { method: 'POST', pattern: /^\/api\/session\/end$/, handler: endSession },
  { method: 'GET', pattern: /^\/api\/lessons\/(\d+)$/, handler: getLesson },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)\/lesson$/, handler: getTeamLesson },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/attempts$/, handler: startAttempt },
  { method: 'PUT', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/progress$/, handler: saveProgress },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/decisions$/, handler: lockDecision },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/complete$/, handler: completeAttempt },
  { method: 'POST', pattern: /^\/api\/decisions\/([0-9a-f-]{36})\/undo$/, handler: undoDecision },
  { method: 'POST', pattern: /^\/api\/decisions\/([0-9a-f-]{36})\/void$/, handler: voidDecision },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/approve$/, handler: approveAttempt },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/abandon$/, handler: abandonAttempt },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/unlocks$/, handler: unlockWeek },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)\/history$/, handler: getHistory },
  { method: 'GET', pattern: /^\/api\/export$/, handler: downloadExport },
  { method: 'POST', pattern: /^\/api\/import$/, handler: restoreExport },
  { method: 'GET', pattern: /^\/api\/backups$/, handler: backupStatus },
  { method: 'GET', pattern: /^\/api\/results$/, handler: getResults },
  { method: 'POST', pattern: /^\/api\/reset$/, handler: resetAll },
];

export const dispatch: Dispatch = async (req) => {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.pattern.exec(req.path);
    if (!m) continue;
    if (!r.public) await requireAuth(req);
    return r.handler(req, ...m.slice(1));
  }
  throw new HttpError(404, 'not_found', 'No such endpoint.');
};
