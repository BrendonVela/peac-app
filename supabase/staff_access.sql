-- PEAC: assistant coaches only see the athletes, teams and programs the head coach (or admin) gives them.
-- Head coaches and the admin see everything like before. Safe to run more than once.

-- 1. Who an assistant can see
create table if not exists public.staff_access (
  id             uuid primary key default gen_random_uuid(),
  staff_coach_id uuid not null references public.coaches(id) on delete cascade,
  athlete_id     uuid references public.athletes(id) on delete cascade,
  group_id       uuid references public.athlete_groups(id) on delete cascade,
  program_id     uuid references public.programs(id) on delete cascade,
  created_at     timestamptz not null default now(),
  check (num_nonnulls(athlete_id, group_id, program_id) = 1)
);
create unique index if not exists staff_access_athlete on public.staff_access (staff_coach_id, athlete_id) where athlete_id is not null;
create unique index if not exists staff_access_group   on public.staff_access (staff_coach_id, group_id)   where group_id is not null;
create unique index if not exists staff_access_program on public.staff_access (staff_coach_id, program_id) where program_id is not null;

-- Programs and teams an assistant makes stay visible to them
create or replace function public.my_coach_row_id()
returns uuid language sql security definer stable set search_path = public as $$
  select id from coaches where user_id = auth.uid()
$$;
alter table public.programs add column if not exists created_by uuid references public.coaches(id) on delete set null;
alter table public.programs alter column created_by set default public.my_coach_row_id();
alter table public.athlete_groups add column if not exists created_by uuid references public.coaches(id) on delete set null;
alter table public.athlete_groups alter column created_by set default public.my_coach_row_id();

-- 2. Helpers
create or replace function public.is_assistant()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from coaches where user_id = auth.uid()
                 and head_coach_id is not null and not coalesce(is_admin, false))
$$;

create or replace function public.staff_sees_athlete(aid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from staff_access s
    where s.staff_coach_id = public.my_coach_row_id()
      and (s.athlete_id = aid
           or s.group_id in (select m.group_id from athlete_group_members m where m.athlete_id = aid))
  )
$$;

create or replace function public.staff_sees_group(gid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from staff_access s where s.staff_coach_id = public.my_coach_row_id() and s.group_id = gid)
      or exists (select 1 from athlete_groups g where g.id = gid and g.created_by = public.my_coach_row_id())
$$;

create or replace function public.staff_sees_program(pid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from programs p where p.id = pid
                 and (p.created_by = public.my_coach_row_id() or p.is_public_template))
      or exists (select 1 from staff_access s where s.staff_coach_id = public.my_coach_row_id() and s.program_id = pid)
      or exists (select 1 from program_assignments pa where pa.program_id = pid and public.staff_sees_athlete(pa.athlete_id))
$$;

grant execute on function public.my_coach_row_id(), public.is_assistant(), public.staff_sees_athlete(uuid),
  public.staff_sees_group(uuid), public.staff_sees_program(uuid) to authenticated;

-- 3. Who can manage access: the assistant's head coach, or the admin. Assistants can read their own.
alter table public.staff_access enable row level security;
drop policy if exists "staff_access: read" on public.staff_access;
create policy "staff_access: read" on public.staff_access for select using (
  staff_coach_id = (select public.my_coach_row_id())
  or exists (select 1 from coaches c where c.id = staff_coach_id and c.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);
drop policy if exists "staff_access: head coach manages" on public.staff_access;
create policy "staff_access: head coach manages" on public.staff_access for all using (
  exists (select 1 from coaches c where c.id = staff_coach_id and c.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
) with check (
  exists (select 1 from coaches c where c.id = staff_coach_id and c.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);
grant all on public.staff_access to authenticated;

-- 4. Limit assistants everywhere (these only add a rule for assistants; nobody else is affected)
do $$
declare
  t text; cond text;
  rules text[][] := array[
    ['athletes',              'user_id = auth.uid() or public.staff_sees_athlete(id)'],
    ['programs',              'created_by = public.my_coach_row_id() or public.staff_sees_program(id)'],
    ['training_blocks',       'public.staff_sees_program(program_id)'],
    ['workouts',              'public.staff_sees_program(program_id)'],
    ['workout_exercises',     'exists (select 1 from workouts w where w.id = workout_id and public.staff_sees_program(w.program_id))'],
    ['program_assignments',   'public.staff_sees_athlete(athlete_id)'],
    ['athlete_groups',        'created_by = public.my_coach_row_id() or public.staff_sees_group(id)'],
    ['athlete_group_members', 'public.staff_sees_athlete(athlete_id) or public.staff_sees_group(group_id)'],
    ['workout_results',       'public.staff_sees_athlete(athlete_id)'],
    ['workout_sessions',      'public.staff_sees_athlete(athlete_id)'],
    ['warmup_logs',           'public.staff_sees_athlete(athlete_id)'],
    ['athlete_maxes',         'public.staff_sees_athlete(athlete_id)'],
    ['workout_schedule',      'public.staff_sees_athlete(athlete_id)'],
    ['performance_tests',     'public.staff_sees_athlete(athlete_id)'],
    ['check_ins',             'public.staff_sees_athlete(athlete_id)'],
    ['form_responses',        'public.staff_sees_athlete(athlete_id)']
  ];
begin
  for i in 1 .. array_length(rules, 1) loop
    t := rules[i][1]; cond := rules[i][2];
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists "staff scope" on public.%I', t);
    execute format('create policy "staff scope" on public.%I as restrictive for all to authenticated
                    using (not (select public.is_assistant()) or (%s))
                    with check (not (select public.is_assistant()) or (%s))', t, cond, cond);
  end loop;
end $$;

-- 5. Messaging: assistants can only start chats with their athletes
create or replace function public.can_message(r uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select r is not null and r <> auth.uid() and (
       coalesce(public.is_admin(), false)
    -- coaches can message the admin
    or (exists (select 1 from coaches me where me.user_id = auth.uid())
        and exists (select 1 from coaches c where c.user_id = r and c.is_admin))
    -- coach/staff -> their athletes (assistants: only the ones they were given)
    or exists (select 1 from athletes a where a.user_id = r and a.coach_id = public.get_my_coach_id()
               and (not public.is_assistant() or public.staff_sees_athlete(a.id)))
    -- coach <-> coaches on the same team
    or exists (select 1 from coaches c where c.user_id = r and public.get_my_coach_id() is not null
               and coalesce(c.head_coach_id, c.id) = public.get_my_coach_id())
    -- athlete -> their coach or that coach's assistants
    or exists (select 1 from athletes me join coaches c on coalesce(c.head_coach_id, c.id) = me.coach_id
               where me.user_id = auth.uid() and c.user_id = r)
    -- replying to someone who messaged you
    or exists (select 1 from messages m where m.sender_id = r and m.receiver_id = auth.uid())
  )
$$;
grant execute on function public.can_message(uuid) to authenticated;

-- 6. Calendars/dashboards: same rule inside the fast schedule loader
create or replace function public.get_schedule_data(p_athlete_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_coach uuid;
  v_admin boolean := false;
  v_service boolean := coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role';
  v_ids uuid[];
  v_staff_ids uuid[];
begin
  if v_uid is not null then
    select coalesce(head_coach_id, id), coalesce(is_admin, false) into v_coach, v_admin from coaches where user_id = v_uid;
  end if;

  -- Only athletes this person may see
  select coalesce(array_agg(a.id), '{}') into v_ids
  from athletes a
  where a.id = any(p_athlete_ids)
    and (v_service or v_admin
         or (v_coach is not null and a.coach_id = v_coach and (not public.is_assistant() or public.staff_sees_athlete(a.id)))
         or (v_uid is not null and a.user_id = v_uid));

  -- Athletes seen by their coach/admin (see every week); the rest only see weeks the coach has opened
  select coalesce(array_agg(a.id), '{}') into v_staff_ids
  from athletes a
  where a.id = any(v_ids)
    and (v_service or v_admin or (v_coach is not null and a.coach_id = v_coach and (not public.is_assistant() or public.staff_sees_athlete(a.id))));

  return (
    with pa as (
      select * from program_assignments where athlete_id = any(v_ids)
    ),
    vis as (  -- the highest week each program shows (null = all)
      select program_id,
             case when bool_or(athlete_id = any(v_staff_ids) or coalesce(visibility, 'all') = 'all') then null
                  else max(assignment_visible_through(id)) end as through
      from pa group by program_id
    ),
    blocks as (
      select tb.* from training_blocks tb join vis on vis.program_id = tb.program_id
      where vis.through is null or coalesce(tb.week_number, 1) <= vis.through
    ),
    wk as (
      select w.id, w.program_id, w.block_id, w.title, w.day_of_week,
             (select count(*) from workout_exercises x where x.workout_id = w.id) as n
      from workouts w join blocks b on b.id = w.block_id
    ),
    st as (
      select r.athlete_id, r.workout_id,
             count(distinct r.workout_exercise_id) as d,
             max(r.logged_at) as t
      from workout_results r
      join workout_exercises x on x.id = r.workout_exercise_id and x.workout_id = r.workout_id
      where r.athlete_id = any(v_ids) and r.completed and r.workout_id in (select id from wk)
      group by r.athlete_id, r.workout_id
    )
    select jsonb_build_object(
      'assignments', coalesce((select jsonb_agg(to_jsonb(pa)) from pa), '[]'),
      'programs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'title', p.title,
          'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'week_number', b.week_number, 'order', b."order"))
                              from blocks b where b.program_id = p.id), '[]'),
          'workouts', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'block_id', w.block_id, 'title', w.title, 'day_of_week', w.day_of_week, 'n', w.n))
                                from wk w where w.program_id = p.id), '[]')))
        from programs p where p.id in (select program_id from pa)), '[]'),
      'stats', coalesce((select jsonb_agg(jsonb_build_object('a', athlete_id, 'w', workout_id, 'd', d, 't', t)) from st), '[]'),
      'last', coalesce((select jsonb_agg(jsonb_build_object('a', athlete_id, 't', t))
                        from (select athlete_id, max(logged_at) t from workout_results where athlete_id = any(v_ids) group by athlete_id) l), '[]'),
      'overrides', coalesce((select jsonb_agg(jsonb_build_object('athlete_id', athlete_id, 'workout_id', workout_id, 'scheduled_date', scheduled_date))
                             from workout_schedule where athlete_id = any(v_ids)), '[]')
    )
  );
end;
$$;

revoke all on function public.get_schedule_data(uuid[]) from public, anon;
grant execute on function public.get_schedule_data(uuid[]) to authenticated, service_role;

-- 7. Assistants can only hand out programs they can see
drop policy if exists "staff scope: assign" on public.program_assignments;
create policy "staff scope: assign" on public.program_assignments as restrictive for insert to authenticated
  with check (not (select public.is_assistant()) or public.staff_sees_program(program_id));
