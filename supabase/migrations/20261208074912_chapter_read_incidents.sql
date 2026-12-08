create table public.chapter_read_incidents (
    code text not null check (code = 'GOOGLE_REAUTH_REQUIRED'),
    hour_utc timestamptz not null,
    detected_at timestamptz not null,
    primary key (hour_utc, code)
);

alter table public.chapter_read_incidents enable row level security;
revoke all on table public.chapter_read_incidents from public, anon, authenticated;
grant select, insert on table public.chapter_read_incidents to service_role;
