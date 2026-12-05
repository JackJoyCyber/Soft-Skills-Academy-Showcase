-- Finishing a group of teams: after the final results and a full export have been downloaded, the
-- facilitator can reset the app to empty for the next group. History stays add-only in normal use;
-- only the reset (server/cohort.ts) may delete it, by setting ssa.reset = 'on' for its own
-- transaction. Every other update or delete is still refused.
create or replace function forbid_history_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('ssa.reset', true) = 'on' then
    return old;
  end if;
  raise exception 'history is add-only: % on % is not allowed', tg_op, tg_table_name
    using errcode = 'P0001';
end $$;

create or replace function guard_attempt_identity() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('ssa.reset', true) = 'on' then
      return old;
    end if;
    raise exception 'attempts cannot be deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.team_id <> old.team_id or new.week <> old.week or new.kind <> old.kind then
    raise exception 'attempt identity cannot change' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- The data record notes each reset (with the fingerprint of the export taken before it).
alter table data_transfers drop constraint if exists data_transfers_kind_check;
alter table data_transfers add constraint data_transfers_kind_check check (kind in ('download', 'restore', 'nightly', 'reset'));
