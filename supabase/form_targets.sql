-- Forms can go to several teams / sub-groups and individual athletes at once
alter table public.forms add column if not exists group_ids uuid[] not null default '{}';
alter table public.forms add column if not exists athlete_ids uuid[] not null default '{}';
update public.forms set group_ids = array[group_id] where group_id is not null and group_ids = '{}';

-- Nothing checked = all my athletes
drop function if exists public.my_forms();
create or replace function public.my_forms(p_athlete uuid default null)
returns setof public.forms
language sql security definer stable
set search_path = public
as $$
  select f.* from forms f
  join athletes a on true
  left join coaches ac on ac.id = a.coach_id
  where (
    case when p_athlete is null then a.user_id = auth.uid()
         else a.id = p_athlete and (a.user_id = auth.uid() or public.is_admin() or coalesce(ac.head_coach_id, ac.id) = public.get_my_coach_id())
    end)
    and f.active and f.show_athletes
    and f.coach_id in (a.coach_id, ac.head_coach_id)
    and (
      (cardinality(f.group_ids) = 0 and cardinality(f.athlete_ids) = 0 and f.group_id is null)
      or a.id = any(f.athlete_ids)
      or exists (select 1 from athlete_group_members m
                 where m.athlete_id = a.id and (m.group_id = any(f.group_ids) or m.group_id = f.group_id))
    )
  order by f.created_at;
$$;
revoke execute on function public.my_forms(uuid) from public, anon;
grant execute on function public.my_forms(uuid) to authenticated;
