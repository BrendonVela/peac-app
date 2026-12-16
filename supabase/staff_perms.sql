-- Editing rights for assistant coaches (run staff_view.sql and staff_limits.sql first).
-- Assistants can always ADD their own exercises, forms and programs and change those.
-- Changing anything made by someone else needs the head coach to turn on that right:
--   'exercises' = exercise library, 'forms' = existing forms, 'programs' = programs they can see

create table if not exists public.staff_perms (
  staff_coach_id uuid not null references public.coaches(id) on delete cascade,
  perm           text not null check (perm in ('exercises', 'forms', 'programs')),
  created_at     timestamptz not null default now(),
  primary key (staff_coach_id, perm)
);
alter table public.staff_perms enable row level security;
grant select, insert, delete on public.staff_perms to authenticated;

drop policy if exists "staff_perms: read" on public.staff_perms;
create policy "staff_perms: read" on public.staff_perms for select using (
  staff_coach_id = (select public.my_coach_row_id())
  or exists (select 1 from coach_teams t where t.staff_coach_id = staff_perms.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);
drop policy if exists "staff_perms: head coach manages" on public.staff_perms;
create policy "staff_perms: head coach manages" on public.staff_perms for all using (
  exists (select 1 from coach_teams t where t.staff_coach_id = staff_perms.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
) with check (
  exists (select 1 from coach_teams t where t.staff_coach_id = staff_perms.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);

create or replace function public.staff_can(p text)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from staff_perms where staff_coach_id = public.my_coach_row_id() and perm = p)
$$;
grant execute on function public.staff_can(text) to authenticated;

-- The login of the coach you're acting as
create or replace function public.acting_user_id()
returns uuid language sql security definer stable set search_path = public as $$
  select coalesce((select user_id from coaches where id = public.acting_coach_row()), auth.uid())
$$;
grant execute on function public.acting_user_id() to authenticated;

-- Exercise library: assistants change only exercises they added, unless given the right
drop policy if exists "staff edits exercises" on public.exercises;
create policy "staff edits exercises" on public.exercises as restrictive for update to authenticated
  using (not (select public.is_assistant()) or created_by = (select public.acting_user_id()) or (select public.staff_can('exercises')));
drop policy if exists "staff deletes exercises" on public.exercises;
create policy "staff deletes exercises" on public.exercises as restrictive for delete to authenticated
  using (not (select public.is_assistant()) or created_by = (select public.acting_user_id()) or (select public.staff_can('exercises')));

-- Forms: own forms, or the 'forms' right
drop policy if exists "staff scope: own forms" on public.forms;
create policy "staff scope: own forms" on public.forms as restrictive for update to authenticated
  using (not (select public.is_assistant()) or created_by = public.my_coach_row_id() or (select public.staff_can('forms')));
drop policy if exists "staff scope: delete own forms" on public.forms;
create policy "staff scope: delete own forms" on public.forms as restrictive for delete to authenticated
  using (not (select public.is_assistant()) or created_by = public.my_coach_row_id() or (select public.staff_can('forms')));

-- Programs: change only programs they made, unless given the 'programs' right
create or replace function public.staff_edits_program(pid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select not public.is_assistant()
      or public.staff_can('programs')
      or exists (select 1 from programs p where p.id = pid and p.created_by = public.my_coach_row_id())
$$;
grant execute on function public.staff_edits_program(uuid) to authenticated;

do $$
declare t text; cond text;
  rules text[][] := array[
    ['programs',          'public.staff_edits_program(id)'],
    ['training_blocks',   'public.staff_edits_program(program_id)'],
    ['workouts',          'public.staff_edits_program(program_id)'],
    ['workout_exercises', 'exists (select 1 from workouts w where w.id = workout_id and public.staff_edits_program(w.program_id))']
  ];
begin
  for i in 1 .. array_length(rules, 1) loop
    t := rules[i][1]; cond := rules[i][2];
    execute format('drop policy if exists "staff edits: update" on public.%I', t);
    execute format('create policy "staff edits: update" on public.%I as restrictive for update to authenticated using (%s)', t, cond);
    execute format('drop policy if exists "staff edits: delete" on public.%I', t);
    execute format('create policy "staff edits: delete" on public.%I as restrictive for delete to authenticated using (%s)', t, cond);
    if t <> 'programs' then
      execute format('drop policy if exists "staff edits: insert" on public.%I', t);
      execute format('create policy "staff edits: insert" on public.%I as restrictive for insert to authenticated with check (%s)', t, cond);
    end if;
  end loop;
end $$;
