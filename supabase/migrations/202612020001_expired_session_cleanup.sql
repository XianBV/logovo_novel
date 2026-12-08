begin;

create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'novel-lair-expired-session-cleanup',
  '50 22 * * *',
  $cleanup$
    delete from public.sessions
    where expires_at <= now();
  $cleanup$
);

commit;
