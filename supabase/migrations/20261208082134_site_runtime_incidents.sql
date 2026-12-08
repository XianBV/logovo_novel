create table public.site_runtime_incidents (
    id text primary key check (id ~ '^[0-9a-f]{16}$'),
    detected_at timestamptz not null,
    operation text not null check (char_length(operation) between 1 and 48),
    source text not null check (source in ('api', 'database', 'google', 'browser')),
    code text not null check (code ~ '^[A-Z0-9_]{1,40}$'),
    status integer not null check (status = 0 or status between 400 and 599),
    upstream_status integer check (upstream_status between 100 and 599),
    location text,
    subject text
);

create index site_runtime_incidents_recent_idx on public.site_runtime_incidents (detected_at desc);
alter table public.site_runtime_incidents enable row level security;
revoke all on table public.site_runtime_incidents from public, anon, authenticated, service_role;
grant select, insert on table public.site_runtime_incidents to service_role;

insert into public.site_runtime_incidents (id, detected_at, operation, source, code, status)
select substr(md5(hour_utc::text || code), 1, 16), detected_at, 'getChapter', 'google', code, 503
from public.chapter_read_incidents
on conflict do nothing;
