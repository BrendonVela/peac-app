-- Admin "View as" a coach: send and read messages as that coach.
-- Every message an admin sends this way records the admin in sent_by.
-- (Run staff_view.sql and staff_perms.sql first.)

alter table public.messages add column if not exists sent_by uuid references auth.users(id) on delete set null;
alter table public.messages alter column sent_by set default auth.uid();

drop policy if exists "messages: admin sends as viewed coach" on public.messages;
create policy "messages: admin sends as viewed coach" on public.messages
  for insert to authenticated with check (
    (select coalesce(public.is_admin(), false))
    and sender_id = (select public.acting_user_id())
    and sent_by = auth.uid()
  );

drop policy if exists "messages: admin marks read as viewed coach" on public.messages;
create policy "messages: admin marks read as viewed coach" on public.messages
  for update to authenticated using (
    (select coalesce(public.is_admin(), false)) and receiver_id = (select public.acting_user_id())
  );
