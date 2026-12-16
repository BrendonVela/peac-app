-- Assistant coaches: message only their athletes, their head coach(es) and the admin;
-- can't edit or delete forms they didn't make; don't see public-link form answers.
-- (Run staff_view.sql first.)

create or replace function public.acting_is_admin()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select is_admin from coaches where id = public.acting_coach_row()), false)
$$;
grant execute on function public.acting_is_admin() to authenticated;

-- People you can message (the list in Messages). Coaches: acts as the "viewed as" coach for admins.
drop function if exists public.message_contacts();
create function public.message_contacts()
returns table (user_id uuid, name text, kind text, detail text)
language plpgsql security definer stable set search_path = public as $$
declare
  v_me uuid := public.acting_coach_row();
  v_uid uuid := coalesce((select c.user_id from coaches c where c.id = v_me), auth.uid());
  v_admin boolean := public.acting_is_admin();
  v_asst boolean := public.is_assistant();
begin
  if v_me is not null then
    -- every coach sees the admins
    return query select c.user_id, c.name, 'admin'::text, null::text from coaches c
      where c.is_admin and c.user_id is not null and c.user_id <> v_uid;
    if v_admin then
      return query select c.user_id, c.name, 'coach'::text, case when c.head_coach_id is null then 'Head coach' else 'Assistant coach' end
        from coaches c where not c.is_admin and c.user_id is not null and c.user_id <> v_uid;
      return query select a.user_id, a.name, 'athlete'::text, coalesce('Coach ' || c.name, 'No coach')
        from athletes a left join coaches c on c.id = a.coach_id where a.user_id is not null and a.user_id <> v_uid;
    elsif v_asst then
      -- the head coach(es) they work for
      return query select c.user_id, c.name, 'coach'::text, 'Head coach'::text from coaches c
        where c.user_id is not null and not c.is_admin
          and (c.id = (select head_coach_id from coaches where id = v_me)
               or exists (select 1 from coach_teams t where t.staff_coach_id = v_me and t.head_coach_id = c.id));
      -- only the athletes they were given
      return query select a.user_id, a.name, 'athlete'::text, coalesce(a.sport, 'Your athlete') from athletes a
        where a.user_id is not null and a.coach_id = public.get_my_coach_id() and public.staff_sees_athlete(a.id);
    else
      -- head coach: their assistants
      return query select c.user_id, c.name, 'coach'::text, 'Assistant coach'::text from coaches c
        where c.user_id is not null and c.id <> v_me
          and (c.head_coach_id = v_me or exists (select 1 from coach_teams t where t.head_coach_id = v_me and t.staff_coach_id = c.id));
    end if;
  else
    -- athletes see an admin once that admin has messaged them (so they can reply)
    return query select c.user_id, c.name, 'admin'::text, null::text from coaches c
      where c.is_admin and c.user_id is not null
        and exists (select 1 from athletes me where me.user_id = auth.uid())
        and exists (select 1 from messages m
                    where (m.sender_id = c.user_id and m.receiver_id = auth.uid())
                       or (m.sender_id = auth.uid() and m.receiver_id = c.user_id));
  end if;
end $$;
grant execute on function public.message_contacts() to authenticated;

-- Who you may send to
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
    -- assistant -> the head coach(es) they work for
    or exists (select 1 from coaches c where c.user_id = r and public.is_assistant()
               and (c.id = public.get_my_coach_id()
                    or exists (select 1 from coach_teams t where t.staff_coach_id = public.my_coach_row_id() and t.head_coach_id = c.id)))
    -- head coach -> their assistants
    or exists (select 1 from coaches c where c.user_id = r and not public.is_assistant()
               and (c.head_coach_id = public.my_coach_row_id()
                    or exists (select 1 from coach_teams t where t.head_coach_id = public.my_coach_row_id() and t.staff_coach_id = c.id)))
    -- athlete -> their coach or that coach's assistants
    or exists (select 1 from athletes me join coaches c on coalesce(c.head_coach_id, c.id) = me.coach_id
               where me.user_id = auth.uid() and c.user_id = r)
    -- replying to someone who messaged you
    or exists (select 1 from messages m where m.sender_id = r and m.receiver_id = auth.uid())
  )
$$;
grant execute on function public.can_message(uuid) to authenticated;

-- Forms: remember who made each one; assistants can only change or delete their own
alter table public.forms add column if not exists created_by uuid references public.coaches(id) on delete set null;
alter table public.forms alter column created_by set default public.my_coach_row_id();
update public.forms set created_by = coach_id where created_by is null;

drop policy if exists "staff scope: own forms" on public.forms;
create policy "staff scope: own forms" on public.forms as restrictive for update to authenticated
  using (not (select public.is_assistant()) or created_by = public.my_coach_row_id());
drop policy if exists "staff scope: delete own forms" on public.forms;
create policy "staff scope: delete own forms" on public.forms as restrictive for delete to authenticated
  using (not (select public.is_assistant()) or created_by = public.my_coach_row_id());

-- Answers sent through a public link aren't tied to an athlete: head coach and admin only
do $$ begin
  if to_regclass('public.form_leads') is not null then
    execute 'drop policy if exists "staff scope" on public.form_leads';
    execute 'create policy "staff scope" on public.form_leads as restrictive for all to authenticated using (not (select public.is_assistant()))';
  end if;
end $$;
