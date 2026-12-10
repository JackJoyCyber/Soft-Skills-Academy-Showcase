-- Academy Stage 4 (2026-12-10; docs/planning/academy-handoff.md): learner seats and solo, self-paced play.
--
-- * A seat is created only by the facilitator, under a team. It has a generated handle and look, never a
--   name. Its sign-in code is shown once and kept only as a hash (seat_codes, never exported); a lost code
--   means a new code on the same seat.
-- * A seat plays module courses on its own, at its own pace, with its own points, path and character.
--   Solo runs live in their own tables, so team and solo points never mix, and they need no training
--   session: many seats may study at once while the one-live-session rule stays for teams.
-- * A seat sees only itself, enforced here: a learner request declares its seat for the transaction
--   (ssa.seat), reads only through the my_seat_* views, and the triggers refuse any solo run or answer
--   written for another seat (P0004).
--
-- Numbered 016 because the platform hardening on main took 015 (015_lockout_per_client.sql). Safe to run where
-- this was applied as 015_seats.sql (the branch's preview database): every step is skipped or redone in place
-- if already there, and the old name is taken out of schema_migrations.

-- ---------------------------------------------------------------------------
-- Seats and their sign-in
-- ---------------------------------------------------------------------------
create table if not exists seats (
  id uuid primary key,
  team_id smallint not null references teams(id),
  handle text not null check (char_length(handle) between 3 and 40),
  character_id text not null,
  palette_key text not null,
  -- The module courses assigned to this seat (course ids; checked by the server).
  courses text[] not null default '{}',
  -- The stage reached and the work completed then, as for teams (migration 014): a course assigned later
  -- never lowers it.
  stage_floor smallint not null default 1 check (stage_floor between 1 and 4),
  stage_floor_units smallint not null default 0 check (stage_floor_units >= 0),
  created_at timestamptz not null default now(),
  -- Removed by the facilitator: it can no longer sign in; its results stay.
  removed_at timestamptz
);
create unique index if not exists seats_handle on seats (lower(handle));
create index if not exists seats_team on seats (team_id);

-- The sign-in code: a public tag (its first group, which finds the seat) and a hash of the whole code.
create table if not exists seat_codes (
  seat_id uuid primary key references seats(id) on delete cascade,
  tag text not null unique check (tag ~ '^[A-Z2-9]{4}$'),
  code_hash text not null,
  set_at timestamptz not null default now()
);

-- A sign-in session is the facilitator's, the presenter's or one seat's.
alter table auth_sessions add column if not exists seat_id uuid references seats(id) on delete cascade;
alter table auth_sessions drop constraint if exists auth_sessions_role;
alter table auth_sessions add constraint auth_sessions_role check (role in ('facilitator', 'presenter', 'learner'));
alter table auth_sessions drop constraint if exists auth_sessions_seat;
alter table auth_sessions add constraint auth_sessions_seat check ((role = 'learner') = (seat_id is not null));

-- Wrong codes count toward a lockout of their own: 'seat:<tag>' for a known seat, 'seat' for a code that
-- matches no seat. The facilitator's sign-in keeps its own count ('staff').
alter table login_failures add column if not exists scope text not null default 'staff';
create index if not exists login_failures_scope on login_failures (scope, at);

-- ---------------------------------------------------------------------------
-- Solo runs and answers
-- ---------------------------------------------------------------------------
create table if not exists seat_runs (
  id uuid primary key,
  seat_id uuid not null references seats(id),
  course_id text not null,
  module smallint not null,
  kind text not null check (kind in ('original', 'practice')),
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'closed')),
  step text not null default 'intro' check (char_length(step) between 1 and 40),
  content_version text not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (course_id, module) references modules (course_id, position)
);
create unique index if not exists seat_runs_one_open on seat_runs (seat_id) where status = 'in_progress';
create unique index if not exists seat_runs_one_original on seat_runs (seat_id, course_id, module) where kind = 'original' and status = 'completed';
create index if not exists seat_runs_seat on seat_runs (seat_id, course_id);

create table if not exists seat_answers (
  id uuid primary key,
  run_id uuid not null references seat_runs(id),
  seat_id uuid not null references seats(id),
  item text not null check (item ~ '^[cr][1-5]$'),
  choice text not null check (choice in ('A', 'B', 'C', 'D')),
  answer text not null check (answer in ('A', 'B', 'C', 'D')),
  correct boolean not null,
  created_at timestamptz not null default now(),
  unique (run_id, item)
);

drop trigger if exists seat_answers_add_only on seat_answers;
create trigger seat_answers_add_only before update or delete on seat_answers
  for each row execute function forbid_history_change();

-- The seat this transaction acts for (set by the server for every learner request), or null.
create or replace function current_seat() returns uuid language sql stable as $$
  select nullif(current_setting('ssa.seat', true), '')::uuid
$$;

-- A solo run or answer is written only by its own seat. A restore (ssa.restore) puts back what a file holds.
create or replace function enforce_seat() returns trigger language plpgsql as $$
begin
  if current_setting('ssa.restore', true) = 'on' then
    return new;
  end if;
  if current_seat() is null or new.seat_id <> current_seat() then
    raise exception 'this seat cannot write that record' using errcode = 'P0004';
  end if;
  return new;
end $$;
drop trigger if exists seat_runs_own_seat on seat_runs;
create trigger seat_runs_own_seat before insert or update on seat_runs
  for each row execute function enforce_seat();
drop trigger if exists seat_answers_own_seat on seat_answers;
create trigger seat_answers_own_seat before insert on seat_answers
  for each row execute function enforce_seat();

-- A run's identity never changes, a finished run stays finished, and runs are deleted only by a reset.
create or replace function guard_seat_run() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('ssa.reset', true) = 'on' then
      return old;
    end if;
    raise exception 'solo runs cannot be deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.seat_id <> old.seat_id or new.course_id <> old.course_id or new.module <> old.module or new.kind <> old.kind then
    raise exception 'solo run identity cannot change' using errcode = 'P0001';
  end if;
  if old.status <> 'in_progress' and new.status <> old.status then
    raise exception 'a finished solo run cannot reopen' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists seat_runs_guard on seat_runs;
create trigger seat_runs_guard before update or delete on seat_runs
  for each row execute function guard_seat_run();

-- What a learner request reads: its own seat, runs and answers, and nothing else.
create or replace view my_seat as
  select s.id, s.team_id, s.handle, s.character_id, s.palette_key, s.courses, s.stage_floor, s.stage_floor_units, s.created_at, s.removed_at
    from seats s where s.id = current_seat();
create or replace view my_seat_runs as
  select * from seat_runs where seat_id = current_seat();
create or replace view my_seat_answers as
  select * from seat_answers where seat_id = current_seat();

delete from schema_migrations where name = '015_seats.sql';
