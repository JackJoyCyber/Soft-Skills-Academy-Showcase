import { HttpError, type ApiRequest, type ApiResult, type Dispatch } from './http.js';
import { authStatus, changePassphrase, login, logout, requireAuth, requireFacilitator, resetPassphrase, setPresenter, setup } from './auth.js';
import { answerMine, closeMine, completeMine, createSeat, getMe, getMyLibrary, getMyModule, getMyRun, listSeats, newSeatCode, removeSeat, saveMyStep, seatLogin, setSeatCourses, startMyRun } from './seats.js';
import { completeAttempt, getLesson, getTeamLesson, lockDecision, openRedo, saveProgress, startAttempt, undoDecision } from './lessons.js';
import { abandonAttempt, addBonus, addCorrection, approveAttempt, getHistory, retakeAttempt, unlockWeek, voidDecision } from './progress.js';
import { backupStatus, downloadExport, restoreExport } from './backup.js';
import { endSession, getState, getTeam, health, startSession, updateIdentity } from './handlers.js';
import { createTeam, removeTeam, restoreTeam } from './team-admin.js';
import { deleteRuns } from './cleanup.js';
import { getResults, resetAll, restartTeam } from './cohort.js';
import { addDepartment, removeDepartment, renameDepartment, updateOrganization, updateSchool } from './academy.js';
import { answerQuestion, closeRun, completeRun, getLibrary, getModule, getRun, saveRunStep, startRun } from './modules.js';

type Handler = (req: ApiRequest, ...params: string[]) => Promise<ApiResult>;
interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  public?: boolean;
  /** Facilitator sign-in only; the presenter sign-in gets 403 facilitator_only. */
  admin?: boolean;
  /** A learner seat's own pages (Academy Stage 4): the handler checks the seat's sign-in; staff sign-ins are refused there. */
  learner?: boolean;
}

const routes: Route[] = [
  { method: 'GET', pattern: /^\/api\/health$/, handler: () => health(), public: true },
  { method: 'GET', pattern: /^\/api\/auth\/status$/, handler: authStatus, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/setup$/, handler: setup, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/login$/, handler: login, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/logout$/, handler: logout, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/reset$/, handler: resetPassphrase, public: true },
  { method: 'POST', pattern: /^\/api\/auth\/passphrase$/, handler: changePassphrase, admin: true },
  { method: 'PUT', pattern: /^\/api\/auth\/presenter$/, handler: setPresenter, admin: true },
  // Learner seats: the facilitator manages them; a seat signs in with its code and reaches only /api/me…
  { method: 'POST', pattern: /^\/api\/auth\/seat$/, handler: seatLogin, public: true },
  { method: 'GET', pattern: /^\/api\/seats$/, handler: () => listSeats(), admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/seats$/, handler: createSeat, admin: true },
  { method: 'POST', pattern: /^\/api\/seats\/([0-9a-f-]{36})\/code$/, handler: newSeatCode, admin: true },
  { method: 'PUT', pattern: /^\/api\/seats\/([0-9a-f-]{36})\/courses$/, handler: setSeatCourses, admin: true },
  { method: 'POST', pattern: /^\/api\/seats\/([0-9a-f-]{36})\/remove$/, handler: removeSeat, admin: true },
  { method: 'GET', pattern: /^\/api\/me$/, handler: getMe, learner: true },
  { method: 'GET', pattern: /^\/api\/me\/courses\/([a-z0-9-]{1,40})\/modules\/(\d{1,2})$/, handler: getMyModule, learner: true },
  { method: 'GET', pattern: /^\/api\/me\/courses\/([a-z0-9-]{1,40})\/library$/, handler: getMyLibrary, learner: true },
  { method: 'POST', pattern: /^\/api\/me\/runs$/, handler: startMyRun, learner: true },
  { method: 'GET', pattern: /^\/api\/me\/runs\/([0-9a-f-]{36})$/, handler: getMyRun, learner: true },
  { method: 'PUT', pattern: /^\/api\/me\/runs\/([0-9a-f-]{36})\/step$/, handler: saveMyStep, learner: true },
  { method: 'POST', pattern: /^\/api\/me\/runs\/([0-9a-f-]{36})\/answers$/, handler: answerMine, learner: true },
  { method: 'POST', pattern: /^\/api\/me\/runs\/([0-9a-f-]{36})\/complete$/, handler: completeMine, learner: true },
  { method: 'POST', pattern: /^\/api\/me\/runs\/([0-9a-f-]{36})\/close$/, handler: closeMine, learner: true },
  { method: 'GET', pattern: /^\/api\/state$/, handler: () => getState() },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)$/, handler: getTeam },
  { method: 'PUT', pattern: /^\/api\/organization$/, handler: updateOrganization, admin: true },
  { method: 'POST', pattern: /^\/api\/departments$/, handler: addDepartment, admin: true },
  { method: 'PUT', pattern: /^\/api\/departments\/([a-z0-9-]{1,40})$/, handler: renameDepartment, admin: true },
  { method: 'POST', pattern: /^\/api\/departments\/([a-z0-9-]{1,40})\/remove$/, handler: removeDepartment, admin: true },
  { method: 'PUT', pattern: /^\/api\/schools\/([a-z0-9-]{1,40})$/, handler: updateSchool, admin: true },
  { method: 'GET', pattern: /^\/api\/courses\/([a-z0-9-]{1,40})\/modules\/(\d{1,2})$/, handler: getModule },
  { method: 'GET', pattern: /^\/api\/courses\/([a-z0-9-]{1,40})\/library$/, handler: getLibrary },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/module-runs$/, handler: startRun },
  { method: 'GET', pattern: /^\/api\/module-runs\/([0-9a-f-]{36})$/, handler: getRun },
  { method: 'PUT', pattern: /^\/api\/module-runs\/([0-9a-f-]{36})\/step$/, handler: saveRunStep },
  { method: 'POST', pattern: /^\/api\/module-runs\/([0-9a-f-]{36})\/answers$/, handler: answerQuestion },
  { method: 'POST', pattern: /^\/api\/module-runs\/([0-9a-f-]{36})\/complete$/, handler: completeRun },
  { method: 'POST', pattern: /^\/api\/module-runs\/([0-9a-f-]{36})\/close$/, handler: closeRun },
  { method: 'PUT', pattern: /^\/api\/teams\/(\d+)\/identity$/, handler: updateIdentity, admin: true },
  { method: 'POST', pattern: /^\/api\/teams$/, handler: createTeam, admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/remove$/, handler: removeTeam, admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/restore$/, handler: restoreTeam, admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/restart$/, handler: restartTeam, admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/runs\/delete$/, handler: deleteRuns, admin: true },
  { method: 'POST', pattern: /^\/api\/session\/start$/, handler: startSession },
  { method: 'POST', pattern: /^\/api\/session\/end$/, handler: endSession },
  { method: 'GET', pattern: /^\/api\/lessons\/(\d+)$/, handler: getLesson },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)\/lesson$/, handler: getTeamLesson },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/attempts$/, handler: startAttempt },
  { method: 'PUT', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/progress$/, handler: saveProgress },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/decisions$/, handler: lockDecision },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/complete$/, handler: completeAttempt },
  { method: 'POST', pattern: /^\/api\/decisions\/([0-9a-f-]{36})\/undo$/, handler: undoDecision },
  { method: 'POST', pattern: /^\/api\/decisions\/([0-9a-f-]{36})\/void$/, handler: voidDecision, admin: true },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/approve$/, handler: approveAttempt },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/bonus$/, handler: addBonus, admin: true },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/abandon$/, handler: abandonAttempt, admin: true },
  { method: 'POST', pattern: /^\/api\/attempts\/([0-9a-f-]{36})\/retake$/, handler: retakeAttempt, admin: true },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/redo$/, handler: openRedo },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/unlocks$/, handler: unlockWeek, admin: true },
  { method: 'GET', pattern: /^\/api\/teams\/(\d+)\/history$/, handler: getHistory },
  { method: 'POST', pattern: /^\/api\/teams\/(\d+)\/corrections$/, handler: addCorrection, admin: true },
  { method: 'GET', pattern: /^\/api\/export$/, handler: downloadExport, admin: true },
  { method: 'POST', pattern: /^\/api\/import$/, handler: restoreExport, admin: true },
  { method: 'GET', pattern: /^\/api\/backups$/, handler: backupStatus, admin: true },
  { method: 'GET', pattern: /^\/api\/results$/, handler: getResults, admin: true },
  { method: 'POST', pattern: /^\/api\/reset$/, handler: resetAll, admin: true },
];

export const dispatch: Dispatch = async (req) => {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.pattern.exec(req.path);
    if (!m) continue;
    if (r.admin) await requireFacilitator(req);
    else if (!r.public && !r.learner) await requireAuth(req);
    return r.handler(req, ...m.slice(1));
  }
  throw new HttpError(404, 'not_found', 'No such endpoint.');
};
