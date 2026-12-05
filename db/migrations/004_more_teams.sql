-- More teams: up to 10 active teams (the limit is checked by the server), each with its own look.
-- A removed team with history is archived (kept, hidden from the ring) so its history stays;
-- a team with no history at all is deleted. Archived teams keep their id, so ids run up to 99.
alter table teams drop constraint if exists teams_id_check;
alter table teams add constraint teams_id_range check (id between 1 and 99);
alter table teams add column archived_at timestamptz;

-- One look per active team.
create unique index teams_active_look on teams (character_id) where archived_at is null;

-- A session can only start for an active team.
create or replace function require_active_team() returns trigger language plpgsql as $$
begin
  if new.ended_at is null and exists (select 1 from teams where id = new.team_id and archived_at is not null) then
    raise exception 'team % is archived', new.team_id using errcode = 'P0003';
  end if;
  return new;
end $$;

create trigger training_sessions_active_team before insert on training_sessions
  for each row execute function require_active_team();
