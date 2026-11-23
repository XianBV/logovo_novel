create table if not exists public.translation_plans (
  novel_id bigint primary key references public.novels(novel_id) on delete cascade,
  rule jsonb not null check (
    jsonb_typeof(rule) = 'object'
    and rule->>'mode' in ('off', 'interval', 'weekday')
    and char_length(coalesce(rule->>'note', '')) <= 300
  ),
  revision bigint not null default 1 check (revision >= 1),
  updated_by bigint references public.users(user_id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.translation_plans enable row level security;
revoke all on public.translation_plans from public, anon, authenticated;
grant select, insert, update on public.translation_plans to service_role;
