create index if not exists submissions_created_by_recent_idx
  on public.submissions (created_by, created_at desc)
  where submission_type in ('author', 'tag', 'other');

create or replace function public.guard_new_reader_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  submission_name text;
begin
  if new.created_by is null or new.status is distinct from 'pending'
    or not (new.submission_type in ('author', 'tag')
      or (new.submission_type = 'other' and coalesce(new.payload->>'kind', '') = 'glossary')) then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'reader-submission:' || new.created_by::text, 0));

  -- The glossary RPC resolves a retry using its existing request ID.
  if new.submission_type = 'other' and new.payload->>'request_id' is not null and exists (
    select 1 from public.submissions s
    where s.created_by = new.created_by and s.submission_type = 'other'
      and s.payload->>'kind' = 'glossary' and s.payload->>'request_id' = new.payload->>'request_id'
  ) then
    return new;
  end if;

  submission_name := pg_catalog.replace(pg_catalog.lower(pg_catalog.regexp_replace(
    pg_catalog.btrim(new.title), '[[:space:]]+', ' ', 'g')), 'ё', 'е');

  if exists (
    select 1 from public.submissions s
    where s.created_by = new.created_by and s.status = 'pending'
      and s.submission_type = new.submission_type
      and s.payload->>'kind' is not distinct from new.payload->>'kind'
      and pg_catalog.replace(pg_catalog.lower(pg_catalog.regexp_replace(
        pg_catalog.btrim(s.title), '[[:space:]]+', ' ', 'g')), 'ё', 'е') = submission_name
  ) then
    raise exception 'SUBMISSION_DUPLICATE';
  end if;

  if (select count(*) from (
    select 1 from public.submissions s
    where s.created_by = new.created_by and s.submission_type in ('author', 'tag', 'other')
      and (s.submission_type in ('author', 'tag') or s.payload->>'kind' = 'glossary')
      and s.created_at >= pg_catalog.now() - interval '1 hour'
    limit 5
  ) recent) >= 5 then
    raise exception 'SUBMISSION_HOURLY_LIMIT';
  end if;

  if (select count(*) from (
    select 1 from public.submissions s
    where s.created_by = new.created_by and s.submission_type in ('author', 'tag', 'other')
      and (s.submission_type in ('author', 'tag') or s.payload->>'kind' = 'glossary')
      and s.status = 'pending'
    limit 10
  ) pending) >= 10 then
    raise exception 'SUBMISSION_PENDING_LIMIT';
  end if;

  return new;
end;
$$;

drop trigger if exists submissions_guard_new_reader_submission on public.submissions;
create trigger submissions_guard_new_reader_submission
  before insert on public.submissions for each row
  execute function public.guard_new_reader_submission();
