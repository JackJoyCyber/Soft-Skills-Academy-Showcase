-- A void after approval can change how many missed steps a team has won back. The server then
-- voids recovery rows that no longer hold and, if needed, writes a correcting recovery row with a
-- reason. The approval itself still writes at most one recovery row per lesson (no reason).
drop index if exists progression_events_one_recovery;
create unique index progression_events_one_recovery on progression_events (attempt_id) where kind = 'recovery' and reason is null;
