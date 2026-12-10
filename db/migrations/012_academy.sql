-- Academy shell (Stage 1 of the Academy plan, 2026-12-10; docs/planning/academy-handoff.md).
--
-- The app becomes an Academy for one organization: Academy → School → Course → Track → Module, all
-- stored as data. Each department is a school, plus one Organization-wide school every team gets. Soft
-- Skills is a course of the Organization-wide school with one track; its eight modules are the eight
-- weekly lessons. Every existing history row is tagged with the Soft Skills course, so scores, lessons
-- and history stay exactly as they were. Teams get a home department.
--
-- No company-specific wording lives in the code: the organization's name, industry and departments are
-- one settings record (organization) and the departments table, edited in Admin.

-- ---------------------------------------------------------------------------
-- Organization settings: one record
-- ---------------------------------------------------------------------------
create table organization (
  id smallint primary key default 1 check (id = 1),
  name text not null check (char_length(name) between 1 and 80),
  industry text not null default '' check (char_length(industry) <= 80),
  updated_at timestamptz not null default now()
);
insert into organization (name, industry) values ('Our organization', 'Event planning');

-- Slugs: lower-case words joined by hyphens (ids that read well in exports).
create function is_slug(v text) returns boolean language sql immutable as $$
  select v ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(v) <= 40
$$;

create table departments (
  id text primary key check (is_slug(id)),
  name text not null check (char_length(name) between 1 and 40),
  position smallint not null default 0,
  created_at timestamptz not null default now()
);
create unique index departments_name on departments (lower(name));
insert into departments (id, name, position) values ('web-services', 'Event Services', 1);

-- ---------------------------------------------------------------------------
-- The catalog: schools, courses, tracks, modules
-- ---------------------------------------------------------------------------
-- A department's school goes with it (a department with courses can't be deleted: courses keep it).
create table schools (
  id text primary key check (is_slug(id)),
  title text not null check (char_length(title) between 1 and 60),
  summary text not null default '' check (char_length(summary) <= 200),
  department_id text unique references departments(id) on delete cascade,
  position smallint not null default 0
);
-- Exactly one school belongs to no department: the Organization-wide school.
create unique index schools_one_organization_wide on schools ((true)) where department_id is null;
insert into schools (id, title, summary, department_id, position) values
  ('organization-wide', 'Organization-wide', 'Courses every team takes, whatever its department.', null, 0),
  ('web-services', 'Event Services', 'Courses for the Event Services department.', 'web-services', 1);

-- player: how the course is played. 'office' opens the Soft Skills office (weekly lessons, the team's
-- character); 'modules' is the module list of a course built from modules (from Stage 2 on).
create table courses (
  id text primary key check (is_slug(id)),
  school_id text not null references schools(id),
  title text not null check (char_length(title) between 1 and 60),
  summary text not null default '' check (char_length(summary) <= 300),
  status text not null default 'coming_soon' check (status in ('open', 'coming_soon')),
  player text not null check (player in ('office', 'modules')),
  position smallint not null default 0
);
insert into courses (id, school_id, title, summary, status, player, position) values
  ('soft-skills', 'organization-wide', 'Soft Skills',
   'Eight weeks of client-facing practice: real support situations, the strongest move, and a character that grows with the team.',
   'open', 'office', 1),
  ('web-terminology', 'web-services', 'Event Services terminology',
   'The words callers use about domains, DNS, email, hosting and SSL: what they mean, what the caller is asking, and who handles it.',
   'coming_soon', 'modules', 1);

-- Familiarity: understand, recognize, hand off. Job training: familiarity plus procedures and doing.
-- A Familiarity track holds the course's familiarity modules; a Job training track holds all of them.
create table tracks (
  course_id text not null references courses(id),
  kind text not null check (kind in ('familiarity', 'job')),
  title text not null check (char_length(title) between 1 and 60),
  summary text not null default '' check (char_length(summary) <= 200),
  primary key (course_id, kind)
);
insert into tracks (course_id, kind, title, summary) values
  ('soft-skills', 'job', 'Eight weeks of practice', 'Play each week''s situations together, choose the strongest move, and practise it between sessions.'),
  ('web-terminology', 'familiarity', 'Familiarity', 'Understand the terms, recognize what a caller is asking, and hand it to the right people.');

-- week: the Soft Skills lesson a module plays (its title and status come from the lesson content).
create table modules (
  course_id text not null references courses(id),
  position smallint not null check (position between 1 and 50),
  title text not null check (char_length(title) between 1 and 60),
  tag text not null check (tag in ('familiarity', 'job')),
  week smallint check (week between 1 and 8),
  primary key (course_id, position),
  unique (course_id, week)
);
insert into modules (course_id, position, title, tag, week) values
  ('soft-skills', 1, 'Time Management', 'job', 1),
  ('soft-skills', 2, 'Interpersonal Skills', 'job', 2),
  ('soft-skills', 3, 'Decision-Making', 'job', 3),
  ('soft-skills', 4, 'Communication Skills', 'job', 4),
  ('soft-skills', 5, 'Stress Management', 'job', 5),
  ('soft-skills', 6, 'Conflict Management', 'job', 6),
  ('soft-skills', 7, 'What Is Leadership?', 'job', 7),
  ('soft-skills', 8, 'Client Relations in Practice', 'job', 8);
insert into modules (course_id, position, title, tag) values
  ('web-terminology', 1, 'The big picture', 'familiarity'),
  ('web-terminology', 2, 'Domains', 'familiarity'),
  ('web-terminology', 3, 'DNS basics', 'familiarity'),
  ('web-terminology', 4, 'DNS records', 'familiarity'),
  ('web-terminology', 5, 'Email', 'familiarity'),
  ('web-terminology', 6, 'Hosting', 'familiarity'),
  ('web-terminology', 7, 'SSL', 'familiarity'),
  ('web-terminology', 8, 'Accounts, logins and billing basics', 'familiarity'),
  ('web-terminology', 9, 'Putting it together', 'familiarity');

-- ---------------------------------------------------------------------------
-- Teams have a home department
-- ---------------------------------------------------------------------------
alter table teams add column department_id text references departments(id);
update teams set department_id = 'web-services';

-- ---------------------------------------------------------------------------
-- Existing history is tagged Organization-wide → Soft Skills
-- ---------------------------------------------------------------------------
-- A constant default fills every existing row without rewriting it (no row trigger fires), so the
-- add-only history is tagged, not changed. Rows written by today's code keep getting Soft Skills.
alter table attempts add column course_id text not null default 'soft-skills' references courses(id);
alter table lesson_unlocks add column course_id text not null default 'soft-skills' references courses(id);
alter table progression_events add column course_id text not null default 'soft-skills' references courses(id);
alter table notes add column course_id text not null default 'soft-skills' references courses(id);

-- A lesson's course is part of its identity.
create or replace function guard_attempt_identity() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('ssa.reset', true) = 'on' then
      return old;
    end if;
    raise exception 'attempts cannot be deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.team_id <> old.team_id or new.week <> old.week or new.kind <> old.kind or new.course_id <> old.course_id then
    raise exception 'attempt identity cannot change' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- The scoped views list the columns they were created with: create them again to include course_id.
create or replace view scoped_attempts as
  select * from attempts where active_session_team() is null or team_id = active_session_team();
create or replace view scoped_lesson_unlocks as
  select * from lesson_unlocks where active_session_team() is null or team_id = active_session_team();
create or replace view scoped_progression_events as
  select * from progression_events where active_session_team() is null or team_id = active_session_team();
create or replace view scoped_notes as
  select * from notes where active_session_team() is null or team_id = active_session_team();
