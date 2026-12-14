-- PEAC: every Copenhagen plank becomes one of the two with videos:
--   "Copenhagen Plank (short lever)"  or  "Copenhagen Plank (long lever)".
-- Plain "Copenhagen" / "Copenhagen Plank" -> long lever. "Progression" and "short -> long" -> short lever,
-- with "Progress to long lever" in the coaching note. Safe to run more than once.
do $$
declare
  n_expr text;
  short_id uuid; long_id uuid; r record; tid uuid; cue text; n text;
begin
  select id into short_id from exercises where video_url is not null and lower(trim(title)) = 'copenhagen plank (short lever)' order by created_at limit 1;
  select id into long_id  from exercises where video_url is not null and lower(trim(title)) = 'copenhagen plank (long lever)'  order by created_at limit 1;
  if short_id is null or long_id is null then
    raise notice 'Could not find both Copenhagen videos (short lever / long lever). Nothing changed.';
    return;
  end if;

  for r in select id, title from exercises where id not in (short_id, long_id) loop
    n := lower(regexp_replace(translate(trim(r.title), U&'\2010\2011\2012\2013\2014\2015\2212\00A0', '------- '), '\s+', ' ', 'g'));
    if n !~ '^copenhagen( side)?( plank)?( adductor hold)?( progression)?(\s*[-(:].*)?$' then continue; end if;

    if (n ~ '\mshort\M' and n ~ '\mlong\M') or n ~ 'progression' then
      tid := short_id; cue := 'Progress to long lever';
    elsif n ~ '\mshort\M' then
      tid := short_id; cue := case when n ~ 'knee' then 'Knee on bench' end;
    else
      tid := long_id; cue := case when n ~ 'as able' then 'As able' end;
    end if;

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

-- Should show just the two: Copenhagen Plank (long lever) and Copenhagen Plank (short lever)
select title, video_url is not null as has_video from exercises where title ilike '%copenhagen%' order by title;
