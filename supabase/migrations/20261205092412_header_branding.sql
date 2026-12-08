-- The service API checks per-user site permissions. The anonymous browser
-- must never be able to read saved drafts or write a logo through Supabase.
create table if not exists public.site_header_branding (
  slot text primary key check (slot in ('lair', 'novels')),
  value text not null check (octet_length(value) <= 640000)
);
alter table public.site_header_branding enable row level security;
revoke all on table public.site_header_branding from public, anon, authenticated;
grant select, insert, update on table public.site_header_branding to service_role;
