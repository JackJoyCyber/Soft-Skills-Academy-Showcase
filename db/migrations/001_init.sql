-- Soft Skills Academy: initial schema
-- Team learning data only. No employee names, emails or personal data are stored.

-- ---------------------------------------------------------------------------
-- Facilitator sign-in
-- ---------------------------------------------------------------------------
create table facilitator (
  id smallint primary key default 1 check (id = 1),
  passphrase_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table auth_sessions (
  id uuid primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table login_failures (
  id bigserial primary key,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Teams (identity only; names here are team and character names, not people)
-- ---------------------------------------------------------------------------
create table teams (
  id smallint primary key check (id between 1 and 5),
  team_name text not null check (char_length(team_name) between 1 and 40),
  character_name text not null check (char_length(character_name) between 1 and 30),
  character_id text not null,
  pronoun_subject text not null default 'they',
  pronoun_object text not null default 'them',
  pronoun_possessive text not null default 'their',
  palette_key text not null,
  updated_at timestamptz not null default now()
);

insert into teams (id, team_name, character_name, character_id, pronoun_subject, pronoun_object, pronoun_possessive, palette_key) values
  (1, 'Team Harbor', 'Avery', 'avery', 'she', 'her', 'her', 'teal'),
  (2, 'Team Summit', 'Theo',  'theo',  'he',  'him', 'his', 'mustard'),
  (3, 'Team Ember',  'Sam',   'sam',   'they','them','their','coral'),
  (4, 'Team Grove',  'Elena', 'elena', 'she', 'her', 'her', 'plum'),
  (5, 'Team Comet',  'Kai',   'kai',   'he',  'him', 'his', 'cobalt');

-- ---------------------------------------------------------------------------
-- Training sessions: at most one active at a time
-- ---------------------------------------------------------------------------
create table training_sessions (
  id uuid primary key,
  team_id smallint not null references teams(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index training_sessions_one_active on training_sessions ((true)) where ended_at is null;

-- Facilitator override to open a week out of order
create table lesson_unlocks (
  id uuid primary key,
  team_id smallint not null references teams(id),
  week smallint not null check (week between 1 and 8),
  reason text,
  created_at timestamptz not null default now(),
  unique (team_id, week)
);

-- ---------------------------------------------------------------------------
-- Lesson attempts, decisions and progression (history is add-only)
-- ---------------------------------------------------------------------------
create table attempts (
  id uuid primary key,
  team_id smallint not null references teams(id),
  week smallint not null check (week between 1 and 8),
  kind text not null check (kind in ('original', 'replay')),
  content_version text not null,
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  progress jsonb not null default '{}'::jsonb,
  session_id uuid references training_sessions(id),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  approved_at timestamptz,
  abandon_reason text,
  updated_at timestamptz not null default now(),
  unique (id, team_id)
);
create unique index attempts_one_active_per_team on attempts (team_id) where status = 'active';
create unique index attempts_one_completed_original on attempts (team_id, week) where kind = 'original' and status = 'completed';

create table decisions (
  id uuid primary key,
  attempt_id uuid not null,
  team_id smallint not null,
  week smallint not null,
  decision_key text not null,
  choice_key text not null,
  rating text not null check (rating in ('strongest', 'almost', 'partly', 'backfires')),
  scenario_snapshot text not null,
  choice_snapshot text not null,
  xp integer not null check (xp between 0 and 50),
  traits jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (attempt_id, team_id) references attempts (id, team_id)
);

create table decision_voids (
  decision_id uuid primary key references decisions(id),
  team_id smallint not null,
  reason text not null check (char_length(reason) between 3 and 300),
  created_at timestamptz not null default now()
);

create table progression_events (
  id uuid primary key,
  team_id smallint not null references teams(id),
  attempt_id uuid references attempts(id),
  kind text not null check (kind in ('decision', 'completion', 'focus', 'ability', 'bonus', 'adjustment', 'void')),
  xp integer not null default 0,
  traits jsonb not null default '{}'::jsonb,
  ability text,
  reason text,
  ref_event_id uuid references progression_events(id),
  created_at timestamptz not null default now(),
  check (kind not in ('bonus', 'adjustment', 'void') or char_length(coalesce(reason, '')) >= 3),
  check (kind <> 'void' or ref_event_id is not null)
);

create table notes (
  id uuid primary key,
  team_id smallint not null references teams(id),
  week smallint check (week between 1 and 8),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Add-only enforcement: history rows can never be edited or deleted
-- ---------------------------------------------------------------------------
create function forbid_history_change() returns trigger language plpgsql as $$
begin
  raise exception 'history is add-only: % on % is not allowed', tg_op, tg_table_name
    using errcode = 'P0001';
end $$;

create trigger decisions_add_only before update or delete on decisions
  for each row execute function forbid_history_change();
create trigger decision_voids_add_only before update or delete on decision_voids
  for each row execute function forbid_history_change();
create trigger progression_events_add_only before update or delete on progression_events
  for each row execute function forbid_history_change();
create trigger notes_add_only before update or delete on notes
  for each row execute function forbid_history_change();

-- Attempts may change progress and status, but never their identity, and are never deleted
create function guard_attempt_identity() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'attempts cannot be deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.team_id <> old.team_id or new.week <> old.week or new.kind <> old.kind then
    raise exception 'attempt identity cannot change' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger attempts_guard before update or delete on attempts
  for each row execute function guard_attempt_identity();

-- ---------------------------------------------------------------------------
-- Session-team separation inside the database
-- ---------------------------------------------------------------------------
create function active_session_team() returns smallint language sql stable as $$
  select team_id from training_sessions where ended_at is null limit 1
$$;

create function enforce_session_team() returns trigger language plpgsql as $$
declare
  t smallint := active_session_team();
begin
  if t is not null and new.team_id <> t then
    raise exception 'team % is not in the active training session', new.team_id
      using errcode = 'P0002';
  end if;
  return new;
end $$;

create trigger attempts_session_team before insert or update on attempts
  for each row execute function enforce_session_team();
create trigger decisions_session_team before insert on decisions
  for each row execute function enforce_session_team();
create trigger decision_voids_session_team before insert on decision_voids
  for each row execute function enforce_session_team();
create trigger progression_events_session_team before insert on progression_events
  for each row execute function enforce_session_team();
create trigger notes_session_team before insert on notes
  for each row execute function enforce_session_team();
create trigger lesson_unlocks_session_team before insert on lesson_unlocks
  for each row execute function enforce_session_team();

-- Scoped views: while a session is active they only ever return the session team's rows
create view scoped_attempts as
  select * from attempts where active_session_team() is null or team_id = active_session_team();
create view scoped_decisions as
  select * from decisions where active_session_team() is null or team_id = active_session_team();
create view scoped_decision_voids as
  select * from decision_voids where active_session_team() is null or team_id = active_session_team();
create view scoped_progression_events as
  select * from progression_events where active_session_team() is null or team_id = active_session_team();
create view scoped_notes as
  select * from notes where active_session_team() is null or team_id = active_session_team();
create view scoped_lesson_unlocks as
  select * from lesson_unlocks where active_session_team() is null or team_id = active_session_team();
