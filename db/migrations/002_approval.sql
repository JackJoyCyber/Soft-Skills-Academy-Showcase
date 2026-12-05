-- Day 4: approval, voids and replays.
-- A decision's ledger entry points at the decision, so a later void can be offset exactly.
alter table progression_events add column decision_id uuid references decisions(id);

-- The scoped view was created with the old column list; add the new column (still team-scoped).
create or replace view scoped_progression_events as
  select * from progression_events where active_session_team() is null or team_id = active_session_team();

-- One ledger entry per decision, one completion/focus/ability set per attempt, one void per entry.
create unique index progression_events_one_per_decision on progression_events (decision_id) where kind = 'decision';
create unique index progression_events_once_per_attempt on progression_events (attempt_id, kind) where kind in ('completion', 'focus', 'ability');
create unique index progression_events_one_void on progression_events (ref_event_id) where kind = 'void';

-- An abandoned lesson always carries the facilitator's reason.
alter table attempts add constraint attempts_abandon_reason
  check (status <> 'abandoned' or char_length(coalesce(abandon_reason, '')) >= 3);
