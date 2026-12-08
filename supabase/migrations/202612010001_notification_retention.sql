begin;

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.keep_first_notification_read_time()
returns trigger
language plpgsql
set search_path = ''
as $trigger$
begin
  new.read_at := old.read_at;
  return new;
end;
$trigger$;

revoke execute on function public.keep_first_notification_read_time() from public;

drop trigger if exists notification_keep_first_read_time on public.notifications;
create trigger notification_keep_first_read_time
  before update of read_at on public.notifications
  for each row
  when (old.is_read is true and new.is_read is true and old.read_at is not null)
  execute function public.keep_first_notification_read_time();

select cron.schedule(
  'novel-lair-notification-retention',
  '40 22 * * *',
  $cleanup$
    delete from public.notifications
    where available_at <= now()
      and (
        (
          is_read is true
          and read_at <= now() - case
            when type in ('submission_decision', 'submission_message', 'glossary_request')
              then interval '10 days'
            else interval '7 days'
          end
        )
        or (
          is_read is not true
          and type = 'new_chapter'
          and available_at <= now() - interval '60 days'
        )
      );
  $cleanup$
);

commit;
