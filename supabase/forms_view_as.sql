-- Forms show up when you "View as" an athlete, and a coach can fill a form in for their athlete.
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
    and (f.group_id is null or exists (
      select 1 from athlete_group_members m where m.group_id = f.group_id and m.athlete_id = a.id))
  order by f.created_at;
$$;
revoke execute on function public.my_forms(uuid) from public, anon;
grant execute on function public.my_forms(uuid) to authenticated;

drop policy if exists "form responses: coach writes" on public.form_responses;
create policy "form responses: coach writes" on public.form_responses
  for all using (athlete_id in (select a.id from public.athletes a join public.coaches c on c.id = a.coach_id where coalesce(c.head_coach_id, c.id) = get_my_coach_id()) or is_admin())
  with check (athlete_id in (select a.id from public.athletes a join public.coaches c on c.id = a.coach_id where coalesce(c.head_coach_id, c.id) = get_my_coach_id()) or is_admin());
