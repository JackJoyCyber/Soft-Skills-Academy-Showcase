-- Sign-in lockout per client (platform hardening, 2026-12-10; numbered 015 because the Academy branch holds
-- 012 to 014). Each failed sign-in, setup-code or reset attempt
-- records which client made it, so eight wrong tries from one browser no longer lock everyone out. The client is
-- an HMAC-SHA256 of its network address keyed with the server's SESSION_SECRET: never the address itself (the app
-- stores no personal data). Rows are still deleted after one day. Rows from before this migration have no client
-- and count only toward the global ceiling.
-- Safe to run where this change was applied under an earlier name (the branch's preview database ran it as
-- 012_login_failures_client.sql and 014_lockout_per_client.sql before it was renumbered): every step is skipped
-- if already there, and the old names are taken out of schema_migrations.
alter table login_failures add column if not exists client text;
create index if not exists login_failures_client_at on login_failures (client, at);
create index if not exists login_failures_at on login_failures (at);
delete from schema_migrations where name in ('012_login_failures_client.sql', '014_lockout_per_client.sql');
