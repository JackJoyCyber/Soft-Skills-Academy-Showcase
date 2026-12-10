-- Academy Stage 2 (2026-12-10; docs/planning/academy-handoff.md): module courses, played live by the
-- facilitator with one team. The first is the department terminology course: nine modules of term cards, caller
-- decisions and a recall check (content/courses/web-terminology/). A module run belongs to one team and
-- one session, exactly like a lesson: the session-team triggers and scoped views apply, answers are
-- add-only, and only a reset may delete them. Points don't join the team's XP yet (that is Stage 3);
-- each school shows its own meter.

-- Falling-behind look: a per-school setting. On for the Organization-wide school (the Soft Skills
-- character looks behind after a miss, as before), off for every other school.
alter table schools add column behind_look boolean not null default false;
update schools set behind_look = true where department_id is null;

-- The terminology course opens (its modules are in the content build).
update courses set status = 'open' where id = 'web-terminology';

-- ---------------------------------------------------------------------------
-- Module runs and answers
-- ---------------------------------------------------------------------------
-- kind: 'original' counts for the school's meter; 'practice' replays a completed module and counts
-- for nothing. status: in_progress → completed, or closed (set aside unfinished; its answers stay).
create table module_runs (
  id uuid primary key,
  team_id smallint not null references teams(id),
  session_id uuid not null references training_sessions(id),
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
-- One module at a time per team, and each module completed once (practice aside).
create unique index module_runs_one_open on module_runs (team_id) where status = 'in_progress';
create unique index module_runs_one_original on module_runs (team_id, course_id, module) where kind = 'original' and status = 'completed';
create index module_runs_team on module_runs (team_id, course_id);

-- One answer per question per run, kept as given: the right letter at the time and whether it matched.
create table module_answers (
  id uuid primary key,
  run_id uuid not null references module_runs(id),
  team_id smallint not null references teams(id),
  item text not null check (item ~ '^[cr][1-5]$'),
  choice text not null check (choice in ('A', 'B', 'C', 'D')),
  answer text not null check (answer in ('A', 'B', 'C', 'D')),
  correct boolean not null,
  created_at timestamptz not null default now(),
  unique (run_id, item)
);

create trigger module_answers_add_only before update or delete on module_answers
  for each row execute function forbid_history_change();

-- A run's identity never changes, a finished run stays finished, and runs are deleted only by a reset.
create function guard_module_run() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('ssa.reset', true) = 'on' then
      return old;
    end if;
    raise exception 'module runs cannot be deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.team_id <> old.team_id or new.session_id <> old.session_id or new.course_id <> old.course_id
     or new.module <> old.module or new.kind <> old.kind then
    raise exception 'module run identity cannot change' using errcode = 'P0001';
  end if;
  if old.status <> 'in_progress' and new.status <> old.status then
    raise exception 'a finished module run cannot reopen' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger module_runs_guard before update or delete on module_runs
  for each row execute function guard_module_run();

-- Session-team separation, as for lessons.
create trigger module_runs_session_team before insert or update on module_runs
  for each row execute function enforce_session_team();
create trigger module_answers_session_team before insert on module_answers
  for each row execute function enforce_session_team();

create view scoped_module_runs as
  select * from module_runs where active_session_team() is null or team_id = active_session_team();
create view scoped_module_answers as
  select * from module_answers where active_session_team() is null or team_id = active_session_team();
