-- Academy Stage 3 (2026-12-10; docs/planning/academy-handoff.md): growth across schools.
--
-- * One team XP pool: module courses now add XP (worked out from the module runs, like the meters, in
--   shared/academy.ts; nothing is written to the ledger), and each school shows what the team earned there.
-- * The character's outfit stage follows overall progress on the team's courses (the open courses of the
--   Organization-wide school and of its home department's school): the same thresholds as before, out of
--   all of that work instead of the eight lessons alone. Full transformation needs every course.
-- * A new course never lowers a stage already reached: each team keeps the stage it had reached
--   (stage_floor) and how much work it had completed then (stage_floor_units). The floor holds while the
--   team still has that much work completed (a retaken lesson can lower it, as before), and it is raised
--   every time the team completes a lesson or a module.
-- * Each completed school adds a signature item to the character: a patch on the sleeve, named and drawn
--   per school (Admin → Organization & Academy).

alter table teams
  add column stage_floor smallint not null default 1 check (stage_floor between 1 and 4),
  add column stage_floor_units smallint not null default 0 check (stage_floor_units >= 0);

alter table schools
  add column signature_name text not null default 'School badge' check (char_length(signature_name) between 1 and 40),
  add column signature_icon text not null default 'star'
    check (signature_icon in ('laurel', 'compass', 'book', 'shield', 'star', 'key'));

-- The stage every team showed before this migration: Soft Skills lessons completed (2 Developing,
-- 5 Capable, 8 Leader). A restore of an export from before 014 calls this again.
create function seed_stage_floors() returns void language sql as $$
  update teams t
     set stage_floor = case when s.lessons >= 8 then 4 when s.lessons >= 5 then 3 when s.lessons >= 2 then 2 else 1 end,
         stage_floor_units = s.lessons + s.modules
    from (
      select tm.id,
             (select count(*) from attempts a
               where a.team_id = tm.id and a.kind = 'original' and a.status = 'completed' and a.approved_at is not null) as lessons,
             (select count(distinct (r.course_id, r.module)) from module_runs r
               where r.team_id = tm.id and r.kind = 'original' and r.status = 'completed') as modules
        from teams tm
    ) s
   where s.id = t.id
$$;

-- The seeded schools' signature items. A restore of an export from before 014 calls this again.
create function seed_school_signatures() returns void language sql as $$
  update schools set signature_name = 'Academy laurel', signature_icon = 'laurel' where department_id is null;
  update schools set signature_name = 'Field guide badge', signature_icon = 'compass' where id = 'web-services';
  update schools set signature_name = left(title || ' badge', 40)
   where department_id is not null and id <> 'web-services' and signature_name = 'School badge';
$$;

select seed_stage_floors();
select seed_school_signatures();
