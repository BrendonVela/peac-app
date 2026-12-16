-- Which logo/name an athlete sees at the top of the app:
-- their own > their sub-group's (Pitchers) > their team's (FRC Baseball) > the head coach's.
-- A team with a logo but no name shows the team's name.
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
    select case when g.parent_id is not null then 2 else 3 end, g.name,
           coalesce(nullif(trim(g.brand_name), ''), case when g.brand_logo_path is not null then g.name end),
           g.brand_color, g.brand_logo_path
    from a join athlete_group_members m on m.athlete_id = a.id join athlete_groups g on g.id = m.group_id
    union all
    select 4, null, c.brand_name, c.brand_color, c.brand_logo_path
    from a join coaches c on c.id = a.coach_id
  )
  select brand_name, brand_color, brand_logo_path from options
  where coalesce(brand_name, brand_color, brand_logo_path) is not null
  order by rank, sort
  limit 1
$$;
grant execute on function public.athlete_brand(uuid) to authenticated;
