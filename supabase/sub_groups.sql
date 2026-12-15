-- Sub-groups inside a team (e.g. FRC Baseball -> Pitchers, Catchers)
alter table public.athlete_groups add column if not exists parent_id uuid references public.athlete_groups(id) on delete cascade;
create index if not exists athlete_groups_parent_idx on public.athlete_groups (parent_id);

-- A sub-group must sit under a team of the same coach, and only one level deep
create or replace function public.check_group_parent()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.parent_id is not null then
    if new.parent_id = new.id or not exists (
      select 1 from athlete_groups p where p.id = new.parent_id and p.coach_id = new.coach_id and p.parent_id is null) then
      raise exception 'A sub-group has to go under one of your teams';
    end if;
    if exists (select 1 from athlete_groups c where c.parent_id = new.id) then
      raise exception 'This group has its own sub-groups, so it can''t go under another team';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists check_group_parent on public.athlete_groups;
create trigger check_group_parent before insert or update of parent_id, coach_id on public.athlete_groups
  for each row execute function public.check_group_parent();

-- Someone added to "Pitchers" is also on the team
create or replace function public.sub_group_member_added()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_parent uuid;
begin
  select parent_id into v_parent from athlete_groups where id = new.group_id;
  if v_parent is not null then
    insert into athlete_group_members (group_id, athlete_id) values (v_parent, new.athlete_id) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists sub_group_member_added on public.athlete_group_members;
create trigger sub_group_member_added after insert on public.athlete_group_members
  for each row execute function public.sub_group_member_added();

-- Someone taken off the team comes off its sub-groups too
create or replace function public.team_member_removed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from athlete_group_members m
  using athlete_groups g
  where g.id = m.group_id and g.parent_id = old.group_id and m.athlete_id = old.athlete_id;
  return old;
end $$;
drop trigger if exists team_member_removed on public.athlete_group_members;
create trigger team_member_removed after delete on public.athlete_group_members
  for each row execute function public.team_member_removed();
