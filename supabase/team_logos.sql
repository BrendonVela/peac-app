-- PEAC: logos for teams (groups) and single athletes, on top of your main team branding.
-- Athletes see: their own logo -> else their team's logo -> else your main team logo -> else plain PEAC.
-- The PEAC logo always stays. Safe to run more than once.

alter table public.athlete_groups add column if not exists brand_name text;
alter table public.athlete_groups add column if not exists brand_color text;
alter table public.athlete_groups add column if not exists brand_logo_path text;
alter table public.athletes add column if not exists brand_name text;
alter table public.athletes add column if not exists brand_color text;
alter table public.athletes add column if not exists brand_logo_path text;

-- Only the head coach (or the admin) can change these logos
create or replace function public.guard_brand_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not coalesce(public.is_admin(), false)
     and (new.brand_name is distinct from old.brand_name
          or new.brand_color is distinct from old.brand_color
          or new.brand_logo_path is distinct from old.brand_logo_path)
     and (public.is_assistant()
          or not exists (select 1 from coaches c where c.user_id = auth.uid() and c.head_coach_id is null)) then
    raise exception 'Only the head coach can change logos';
  end if;
  return new;
end $$;
drop trigger if exists guard_brand_fields on public.athlete_groups;
create trigger guard_brand_fields before update on public.athlete_groups
  for each row execute function public.guard_brand_fields();
drop trigger if exists guard_brand_fields on public.athletes;
create trigger guard_brand_fields before update on public.athletes
  for each row execute function public.guard_brand_fields();

-- The branding one athlete sees
create or replace function public.athlete_brand(aid uuid)
returns table (brand_name text, brand_color text, brand_logo_path text)
language sql security definer stable set search_path = public as $$
  with a as (
    select * from athletes
    where id = aid
      and (user_id = auth.uid()
           or coach_id = public.get_my_coach_id()
           or coalesce(public.is_admin(), false))
  ),
  options as (
    select 1 as rank, null::text as sort, a.brand_name, a.brand_color, a.brand_logo_path from a
    union all
    select 2, g.name, g.brand_name, g.brand_color, g.brand_logo_path
    from a join athlete_group_members m on m.athlete_id = a.id join athlete_groups g on g.id = m.group_id
    union all
    select 3, null, c.brand_name, c.brand_color, c.brand_logo_path
    from a join coaches c on c.id = a.coach_id
  )
  select brand_name, brand_color, brand_logo_path from options
  where coalesce(brand_name, brand_color, brand_logo_path) is not null
  order by rank, sort
  limit 1
$$;
grant execute on function public.athlete_brand(uuid) to authenticated;
