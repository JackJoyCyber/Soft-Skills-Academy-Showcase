-- A second, run-only sign-in: the presenter passphrase (optional, set by the facilitator).
-- Each sign-in session records which passphrase opened it; the server checks the role per request.
alter table facilitator add column presenter_hash text;
alter table auth_sessions add column role text not null default 'facilitator';
alter table auth_sessions add constraint auth_sessions_role check (role in ('facilitator', 'presenter'));
