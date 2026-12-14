-- PEAC: more than one video per exercise (main video stays in video_url). Safe to run more than once.
alter table public.exercises add column if not exists extra_videos jsonb not null default '[]'::jsonb;
