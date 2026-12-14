-- PEAC: one "DB Rear-Foot Elev. Split Squat" (the one with the video).
-- Merges every wording of it: "Rear-Foot Elev. Split Squat", "(total)", "(weighted…)", RFESS (DB or plain).
-- Bulgarian split squats and barbell / landmine / other versions are left alone. Anything in brackets moves into the coaching note. Safe to run more than once.
do $$
declare
  pat text := '^(db |dumbbell )?(rear[- ]?foot[- ]?elev(ated|\.)?[- ]split[- ]squats?|rfe split squats?|rfess?)( ?\((.*)\))?$';
  tid uuid; r record; cue text;
begin
  select id into tid from exercises
  where video_url is not null and lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2212\00A0', '------ '), '\s+', ' ', 'g')) ~ pat
  order by (lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2212\00A0', '------ '), '\s+', ' ', 'g')) = 'db rear-foot elev. split squat') desc, created_at
  limit 1;
  if tid is null then raise notice 'No video version found, nothing changed'; return; end if;
  update exercises set title = 'DB Rear-Foot Elev. Split Squat' where id = tid;

  for r in select id, (regexp_match(lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2212\00A0', '------ '), '\s+', ' ', 'g')), pat))[5] as inside,
                  (regexp_match(title, '\((.*)\)\s*$'))[1] as inside_raw
           from exercises
           where id <> tid and lower(regexp_replace(translate(trim(title), U&'\2010\2011\2012\2013\2014\2212\00A0', '------ '), '\s+', ' ', 'g')) ~ pat loop
    cue := nullif(trim(r.inside_raw), '');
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
    raise notice 'Merged one';
  end loop;
end $$;

-- Should show one DB Rear-Foot Elev. Split Squat (barbell or landmine versions, if any, stay separate)
select title, video_url is not null as has_video from exercises
where title ilike '%rear%foot%split%' or title ilike '%rfess%' order by title;
