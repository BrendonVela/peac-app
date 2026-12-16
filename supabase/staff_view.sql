-- 1) "View as" an assistant shows exactly what that assistant sees (same database rules).
-- 2) Head coach can limit how many weeks of a program an assistant sees.

create table if not exists public.admin_view_as (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '8 hours'
);
alter table public.admin_view_as enable row level security;   -- only the functions below touch it

-- The coach row the signed-in user is acting as (an admin "viewing as" a coach acts as that coach)
create or replace function public.acting_coach_row()
returns uuid language sql security definer stable set search_path = public as $$
  select coalesce(
    (select v.coach_id from admin_view_as v
       join coaches me on me.user_id = v.user_id and me.is_admin
      where v.user_id = auth.uid() and v.expires_at > now()),
    (select id from coaches where user_id = auth.uid())
  )
$$;

create or replace function public.my_coach_row_id()
returns uuid language sql security definer stable set search_path = public as $$
  select public.acting_coach_row()
$$;

create or replace function public.get_my_coach_id()
returns uuid language sql security definer stable set search_path = public as $$
  select coalesce(head_coach_id, id) from coaches where id = public.acting_coach_row()
$$;

create or replace function public.is_assistant()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from coaches where id = public.acting_coach_row()
                 and head_coach_id is not null and not coalesce(is_admin, false))
$$;

create or replace function public.set_view_as(p_coach uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Admins only'; end if;
  if p_coach is null then
    delete from admin_view_as where user_id = auth.uid();
  else
    insert into admin_view_as (user_id, coach_id, expires_at) values (auth.uid(), p_coach, now() + interval '8 hours')
    on conflict (user_id) do update set coach_id = excluded.coach_id, expires_at = excluded.expires_at;
  end if;
end $$;
revoke execute on function public.set_view_as(uuid) from public, anon;
grant execute on function public.set_view_as(uuid) to authenticated;
grant execute on function public.acting_coach_row() to authenticated;

-- Weeks limit per program for an assistant (empty = every week)
alter table public.staff_access add column if not exists visible_weeks int check (visible_weeks is null or visible_weeks > 0);

create or replace function public.staff_week_ok(pid uuid, wk int)
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce(wk <= (select min(s.visible_weeks) from staff_access s
                         where s.staff_coach_id = public.my_coach_row_id() and s.program_id = pid and s.visible_weeks is not null), true)
$$;
grant execute on function public.staff_week_ok(uuid, int) to authenticated;

drop policy if exists "staff weeks" on public.training_blocks;
create policy "staff weeks" on public.training_blocks as restrictive for select to authenticated
  using (not (select public.is_assistant()) or public.staff_week_ok(program_id, week_number));
drop policy if exists "staff weeks" on public.workouts;
create policy "staff weeks" on public.workouts as restrictive for select to authenticated
  using (not (select public.is_assistant()) or block_id is null
         or exists (select 1 from training_blocks b where b.id = block_id));
