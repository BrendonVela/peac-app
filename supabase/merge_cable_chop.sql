-- PEAC: one "Cable Chop". Merges "Cable Chop (Half-Kneeling)", "Cable Chop (High-to-Low)",
-- "Half-Kneeling Cable Chop (high -> low)" and other wordings. The extra wording (half-kneeling, high to low...)
-- goes into each program row's coaching note. The other videos are kept as extra videos on Cable Chop.
-- Band chops stay separate. Safe to run more than once.

alter table public.exercises add column if not exists extra_videos jsonb not null default '[]'::jsonb;

-- Reusable: move everything from one exercise to another, then delete the old one
create or replace function public.merge_exercise(src uuid, tgt uuid, cue text)
returns void language plpgsql set search_path = public as $$
declare v text; t text;
begin
  if src = tgt then return; end if;
  -- keep the old video as an extra video
  select video_url, title into v, t from exercises where id = src;
  if v is not null and not exists (select 1 from exercises where id = tgt and (video_url = v or extra_videos @> jsonb_build_array(jsonb_build_object('url', v)))) then
    update exercises set extra_videos = coalesce(extra_videos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('url', v, 'label', left(t, 30)))
    where id = tgt;
  end if;
  update workout_exercises set
    exercise_id = tgt,
    notes = case when cue is null or coalesce(notes, '') ilike cue || '%' then notes
                 else cue || coalesce('. ' || nullif(trim(notes), ''), '') end
    where exercise_id = src;
  update workout_results set swapped_exercise_id = tgt where swapped_exercise_id = src;
  insert into exercise_alternatives (exercise_id, alternative_id)
    select tgt, alternative_id from exercise_alternatives where exercise_id = src and alternative_id <> tgt on conflict do nothing;
  insert into exercise_alternatives (exercise_id, alternative_id)
    select exercise_id, tgt from exercise_alternatives where alternative_id = src and exercise_id <> tgt on conflict do nothing;
  delete from exercises where id = src;
end $$;
revoke all on function public.merge_exercise(uuid, uuid, text) from public, anon, authenticated;

do $$
declare
  pat text := '^(half-kneeling |tall-kneeling |kneeling |standing |split-stance )?cable (wood ?)?chops?(\s*\((.*)\)|\s+-\s+(.*))?$';
  tid uuid; r record; n text; m text[]; cue text;
begin
  -- keep the oldest one with a video
  select id into tid from exercises
  where video_url is not null
    and lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2015\2212\00A0', '------- '), '\s+', ' ', 'g')) ~ pat
  order by created_at limit 1;
  if tid is null then raise notice 'No cable chop with a video found. Nothing changed.'; return; end if;

  for r in select id, title from exercises loop
    n := lower(regexp_replace(translate(trim(r.title), U&'\2010\2011\2012\2013\2014\2015\2212\00A0', '------- '), '\s+', ' ', 'g'));
    m := regexp_match(n, pat);
    if m is null then continue; end if;
    -- extra wording -> coaching note, e.g. "Half-kneeling, high-to-low"
    cue := nullif(concat_ws(', ', nullif(trim(m[1]), ''), nullif(trim(coalesce(m[4], m[5])), '')), '');
    if cue is not null then cue := upper(left(cue, 1)) || substr(cue, 2); end if;
    if r.id = tid then
      update workout_exercises set notes = cue || coalesce('. ' || nullif(trim(notes), ''), '')
      where exercise_id = tid and cue is not null and coalesce(notes, '') not ilike cue || '%';
    else
      perform public.merge_exercise(r.id, tid, cue);
      raise notice 'Merged: %', r.title;
    end if;
  end loop;
  update exercises set title = 'Cable Chop' where id = tid;
end $$;

-- Should show one "Cable Chop"
select title, video_url is not null as has_video, jsonb_array_length(extra_videos) as extra_videos
from exercises where title ilike '%chop%' order by title;
