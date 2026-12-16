-- Group chats: everyone in the chat sees every message and reply.
-- Coaches (and assistants, only with athletes they can message) start them. (Run staff_view.sql first.)

create table if not exists public.chat_groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists public.chat_members (
  chat_id      uuid not null references public.chat_groups(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index if not exists chat_members_user_idx on public.chat_members (user_id);
create table if not exists public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chat_groups(id) on delete cascade,
  sender_id  uuid not null references auth.users(id) on delete cascade,
  content    text not null check (length(content) between 1 and 4000),
  sent_by    uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_chat_idx on public.chat_messages (chat_id, created_at);

alter table public.chat_groups enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
grant select, delete on public.chat_groups to authenticated;
grant select, update on public.chat_members to authenticated;
grant select, insert on public.chat_messages to authenticated;

-- You (or the coach an admin is viewing as)
create or replace function public.in_chat(cid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = cid and user_id = public.acting_user_id())
$$;
grant execute on function public.in_chat(uuid) to authenticated;

drop policy if exists "chats: members read" on public.chat_groups;
create policy "chats: members read" on public.chat_groups for select using (public.in_chat(id));
drop policy if exists "chats: creator deletes" on public.chat_groups;
create policy "chats: creator deletes" on public.chat_groups for delete
  using (created_by = (select public.acting_user_id()) or (select coalesce(public.is_admin(), false)));

drop policy if exists "chat members: members read" on public.chat_members;
create policy "chat members: members read" on public.chat_members for select using (public.in_chat(chat_id));
drop policy if exists "chat members: mark read" on public.chat_members;
create policy "chat members: mark read" on public.chat_members for update
  using (user_id = (select public.acting_user_id())) with check (user_id = (select public.acting_user_id()));

drop policy if exists "chat messages: members read" on public.chat_messages;
create policy "chat messages: members read" on public.chat_messages for select using (public.in_chat(chat_id));
drop policy if exists "chat messages: members post" on public.chat_messages;
create policy "chat messages: members post" on public.chat_messages for insert with check (
  public.in_chat(chat_id)
  and sender_id = (select public.acting_user_id())
  and (sender_id = auth.uid() or (select coalesce(public.is_admin(), false)))
  and sent_by = auth.uid()
);

-- Start a chat. Only people you're allowed to message get added (assistants: only their athletes).
create or replace function public.create_group_chat(p_name text, p_members uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.acting_user_id(); v_id uuid;
begin
  if public.acting_coach_row() is null then raise exception 'Only coaches can start group chats'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the chat a name'; end if;
  insert into chat_groups (name, created_by) values (left(trim(p_name), 80), v_me) returning id into v_id;
  insert into chat_members (chat_id, user_id) values (v_id, v_me) on conflict do nothing;
  insert into chat_members (chat_id, user_id)
    select v_id, m from unnest(p_members) m
    where m is not null and m <> v_me
      and (coalesce(public.is_admin(), false) or public.can_message(m))
  on conflict do nothing;
  return v_id;
end $$;
revoke execute on function public.create_group_chat(text, uuid[]) from public, anon;
grant execute on function public.create_group_chat(text, uuid[]) to authenticated;

-- Names of the people in a chat (members only)
create or replace function public.chat_people(cid uuid)
returns table (user_id uuid, name text, kind text)
language sql security definer stable set search_path = public as $$
  select m.user_id,
         coalesce(c.name, a.name, 'Someone'),
         case when c.is_admin then 'admin' when c.id is not null then 'coach' else 'athlete' end
  from chat_members m
  left join coaches c on c.user_id = m.user_id
  left join athletes a on a.user_id = m.user_id
  where m.chat_id = cid and public.in_chat(cid)
$$;
grant execute on function public.chat_people(uuid) to authenticated;
