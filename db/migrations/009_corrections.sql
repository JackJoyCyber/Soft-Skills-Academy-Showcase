-- Corrections to past lessons.
-- A session can be opened only to correct one team's record: it is a 'corrections' session, which
-- starts no lessons and is not counted as a training session in the results. The same session-team
-- rule applies to it as to any other session.
alter table training_sessions add column purpose text not null default 'training';
alter table training_sessions add constraint training_sessions_purpose check (purpose in ('training', 'corrections'));

-- A correction is its own ledger kind, optionally linked to the lesson it corrects (attempt_id).
-- Corrections saved before this migration are 'adjustment' rows with no attempt; they stay as they are
-- (history is add-only) and are read as corrections.
alter table progression_events drop constraint if exists progression_events_kind_check;
alter table progression_events add constraint progression_events_kind_check
  check (kind in ('decision', 'completion', 'focus', 'ability', 'bonus', 'adjustment', 'recovery', 'correction', 'void'));
