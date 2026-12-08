begin;

-- Runs at 04:17 Asia/Qyzylorda (23:17 UTC).
select cron.schedule(
    'novel-lair-runtime-incident-retention',
    '17 23 * * *',
    $retention$
      delete from public.site_runtime_incidents
      where detected_at < now() - interval '90 days';

      delete from public.chapter_read_incidents
      where detected_at < now() - interval '90 days';
    $retention$
);

commit;
