-- Assistant coaches can work for more than one head coach.
-- coach_teams lists every head coach an assistant works for.
-- coaches.head_coach_id is the team they are working in right now (they switch in the menu).

create table if not exists public.coach_teams (
  staff_coach_id uuid not null references public.coaches(id) on delete cascade,
  head_coach_id  uuid not null references public.coaches(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (staff_coach_id, head_coach_id),
  check (staff_coach_id <> head_coach_id)
);
alter table public.coach_teams enable row level security;
grant select on public.coach_teams to authenticated;

-- Everyone who already is an assistant keeps their team
insert into public.coach_teams (staff_coach_id, head_coach_id)
select id, head_coach_id from public.coaches where head_coach_id is not null
on conflict do nothing;

-- New assistants (invite links, admin changes) are added to the list automatically
create or replace function public.sync_coach_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.head_coach_id is not null then
    insert into coach_teams (staff_coach_id, head_coach_id) values (new.id, new.head_coach_id) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists sync_coach_team on public.coaches;
create trigger sync_coach_team after insert or update of head_coach_id on public.coaches
  for each row execute function public.sync_coach_team();

-- Who can read the list: the assistant, any of their head coaches, the admin
drop policy if exists "coach_teams: read" on public.coach_teams;
create policy "coach_teams: read" on public.coach_teams for select using (
  staff_coach_id = (select public.my_coach_row_id())
  or head_coach_id = (select public.my_coach_row_id())
  or (select coalesce(public.is_admin(), false))
);

-- Head coaches see every assistant on their list (not only ones working in their team right now)
drop policy if exists "coaches: head reads staff" on public.coaches;
create policy "coaches: head reads staff" on public.coaches for select using (
  (head_coach_id is not null and head_coach_id = get_my_coach_id())
  or exists (select 1 from coach_teams t where t.staff_coach_id = coaches.id and t.head_coach_id = public.my_coach_row_id())
);
-- Assistants can read the names of all the head coaches they work for
drop policy if exists "coaches: staff reads their teams" on public.coaches;
create policy "coaches: staff reads their teams" on public.coaches for select using (
  exists (select 1 from coach_teams t where t.head_coach_id = coaches.id and t.staff_coach_id = public.my_coach_row_id())
);

-- Any of the assistant's head coaches can give access
drop policy if exists "staff_access: read" on public.staff_access;
create policy "staff_access: read" on public.staff_access for select using (
  staff_coach_id = (select public.my_coach_row_id())
  or exists (select 1 from coach_teams t where t.staff_coach_id = staff_access.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);
drop policy if exists "staff_access: head coach manages" on public.staff_access;
create policy "staff_access: head coach manages" on public.staff_access for all using (
  exists (select 1 from coach_teams t where t.staff_coach_id = staff_access.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
) with check (
  exists (select 1 from coach_teams t where t.staff_coach_id = staff_access.staff_coach_id and t.head_coach_id = (select public.my_coach_row_id()))
  or (select coalesce(public.is_admin(), false))
);

-- Assistant switches which team they are working in
create or replace function public.switch_team(p_head uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_coach_row_id();
begin
  if v_me is null or not exists (select 1 from coach_teams where staff_coach_id = v_me and head_coach_id = p_head) then
    raise exception 'You are not on that team';
  end if;
  update coaches set head_coach_id = p_head where id = v_me;
end $$;
revoke execute on function public.switch_team(uuid) from public, anon;
grant execute on function public.switch_team(uuid) to authenticated;

-- Admin sets every head coach an assistant works for (empty list = make them a head coach)
create or replace function public.admin_set_staff_teams(p_staff uuid, p_heads uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare v_cur uuid;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Admins only'; end if;
  p_heads := array(select x from unnest(coalesce(p_heads, '{}')) with ordinality u(x, n) where x is not null and x <> p_staff group by x order by min(n));
  if exists (select 1 from coaches where id = any(p_heads) and head_coach_id is not null) then
    raise exception 'Pick head coaches only, not other assistants';
  end if;
  if cardinality(p_heads) > 0 and exists (select 1 from coach_teams where head_coach_id = p_staff) then
    raise exception 'This coach has their own assistants. Move those first.';
  end if;
  delete from coach_teams where staff_coach_id = p_staff and not (head_coach_id = any(p_heads));
  insert into coach_teams (staff_coach_id, head_coach_id) select p_staff, h from unnest(p_heads) h on conflict do nothing;
  select head_coach_id into v_cur from coaches where id = p_staff;
  if cardinality(p_heads) = 0 then
    update coaches set head_coach_id = null where id = p_staff;
  elsif v_cur is null or not (v_cur = any(p_heads)) then
    update coaches set head_coach_id = p_heads[1] where id = p_staff;
  end if;
end $$;
revoke execute on function public.admin_set_staff_teams(uuid, uuid[]) from public, anon;
grant execute on function public.admin_set_staff_teams(uuid, uuid[]) to authenticated;

-- Head coach removes an assistant from their team (other teams they work for stay)
create or replace function public.remove_staff(staff_coach_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_head uuid := public.my_coach_row_id(); v_next uuid;
begin
  if v_head is null or v_head <> get_my_coach_id() then return; end if;  -- only head coaches
  delete from coach_teams t where t.staff_coach_id = remove_staff.staff_coach_id and t.head_coach_id = v_head;
  if (select head_coach_id from coaches where id = remove_staff.staff_coach_id) = v_head then
    select t.head_coach_id into v_next from coach_teams t where t.staff_coach_id = remove_staff.staff_coach_id order by t.created_at limit 1;
    update coaches set head_coach_id = v_next where id = remove_staff.staff_coach_id;
  end if;
end $$;
grant execute on function public.remove_staff(uuid) to authenticated;
