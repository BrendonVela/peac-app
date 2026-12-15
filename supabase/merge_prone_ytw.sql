-- PEAC: one "Prone Y-T-W" (the one with the video). Merges "Prone Y-T-W Complex", "Prone YTW", "Prone Y-T-W Raises",
-- "Prone Y-T-W (2-3 lb plates)" etc. Anything in brackets moves into the coaching note.
-- DB / weighted / incline versions are left alone. Safe to run more than once.
do $$
declare
  pat text := '^prone (y-?t-?w|ytw|y, ?t,? ?(and |& )?w)( complex| raises?| series)?( ?\((.*)\))?$';
  tid uuid; r record; cue text; n text;
begin
  select id into tid from exercises
  where video_url is not null
    and lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2015\2212\00A0', '------- '), '\s+', ' ', 'g')) ~ pat
  order by created_at limit 1;
  if tid is null then raise notice 'No Prone Y-T-W with a video found. Nothing changed.'; return; end if;
  update exercises set title = 'Prone Y-T-W' where id = tid;

  for r in select id, title from exercises where id <> tid loop
    n := lower(regexp_replace(translate(trim(r.title), U&'\2010\2011\2012\2013\2014\2015\2212\00A0', '------- '), '\s+', ' ', 'g'));
    if n !~ pat then continue; end if;
    cue := nullif(trim((regexp_match(r.title, '\((.*)\)\s*$'))[1]), '');
    if cue is not null then cue := upper(left(cue, 1)) || substr(cue, 2); end if;

    update workout_exercises set
      exercise_id = tid,
      notes = case when cue is null or coalesce(notes, '') ilike cue || '%' then notes
                   else cue || coalesce('. ' || nullif(trim(notes), ''), '') end
      where exercise_id = r.id;
    update workout_results set swapped_exercise_id = tid where swapped_exercise_id = r.id;
    insert into exercise_alternatives (exercise_id, alternative_id)
      select tid, alternative_id from exercise_alternatives where exercise_id = r.id and alternative_id <> tid
      on conflict do nothing;
    insert into exercise_alternatives (exercise_id, alternative_id)
      select exercise_id, tid from exercise_alternatives where alternative_id = r.id and exercise_id <> tid
      on conflict do nothing;
    delete from exercises where id = r.id;
    raise notice 'Merged: %', r.title;
  end loop;
end $$;

-- Should show one "Prone Y-T-W" with a video (DB / weighted / incline versions may also show)
select title, video_url is not null as has_video from exercises where title ilike '%prone%y%t%w%' order by title;
