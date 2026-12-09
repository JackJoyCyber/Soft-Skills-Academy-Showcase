-- Four decisions per lesson (2026-12-09). Each run records how many decisions it plays, so lessons
-- started before the change (null here) keep their three decisions, their scores and their redo, while
-- new runs and retakes play four. Null means three: every lesson had three decisions before this.
alter table attempts add column decision_count smallint check (decision_count between 1 and 8);

-- The scoped view lists the attempt columns it was created with: create it again to include the new one.
create or replace view scoped_attempts as
  select * from attempts where active_session_team() is null or team_id = active_session_team();
