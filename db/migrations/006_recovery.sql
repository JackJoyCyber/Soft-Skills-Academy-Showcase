-- Growth and setbacks: only the strongest move earns XP and trait points. After a miss, a streak of
-- strongest moves wins the missed steps back (shared/progression.ts, developmentFrom); the approval
-- that completes such a streak writes one 'recovery' ledger row for the XP won back.
alter table progression_events drop constraint if exists progression_events_kind_check;
alter table progression_events add constraint progression_events_kind_check
  check (kind in ('decision', 'completion', 'focus', 'ability', 'bonus', 'adjustment', 'recovery', 'void'));
create unique index progression_events_one_recovery on progression_events (attempt_id) where kind = 'recovery';
