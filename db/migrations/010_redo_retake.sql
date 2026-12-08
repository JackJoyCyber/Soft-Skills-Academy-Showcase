-- Redo a voided question, retake a whole lesson (2026-12-08).
--
-- Redo: a decision voided after its lesson was completed leaves that question unanswered. At the
-- team's next training session the lesson is opened again at that question (redo_keys: the questions
-- to answer again, in lesson order; redo_opened_at: when it was opened). The new answer is scored on
-- its own; the lesson's completion, focus traits and ability are not given twice.
--
-- Retake: a completed lesson can be set aside to be played again from the start. Its ledger rows are
-- offset by void rows and its decisions are voided (history stays add-only); the attempt keeps its
-- answers for the history with status 'retaken' and the reason, and the week opens again.
alter table attempts drop constraint if exists attempts_status_check;
alter table attempts add constraint attempts_status_check check (status in ('active', 'completed', 'abandoned', 'retaken'));
alter table attempts
  add column redo_keys jsonb,
  add column redo_opened_at timestamptz,
  add column retake_reason text,
  add column retaken_at timestamptz;
alter table attempts add constraint attempts_retake_reason
  check ((status = 'retaken') = (retake_reason is not null and retaken_at is not null) and (retake_reason is null or char_length(retake_reason) between 3 and 300));

-- The scoped view lists the attempt columns it was created with: create it again to include the new ones.
create or replace view scoped_attempts as
  select * from attempts where active_session_team() is null or team_id = active_session_team();
