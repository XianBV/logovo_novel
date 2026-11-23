alter table public.authors
  add column if not exists pinyin text check (char_length(pinyin) <= 200),
  add column if not exists bio text,
  add column if not exists avatar_url text,
  add column if not exists official_url text check (char_length(official_url) <= 2048);

create table if not exists public.author_series (
  author_id bigint primary key references public.authors(author_id) on delete cascade,
  series jsonb not null default '[]'::jsonb check (jsonb_typeof(series) = 'array')
);

alter table public.author_series enable row level security;
revoke all on public.author_series from public, anon, authenticated;
grant select, insert, update on public.author_series to service_role;
