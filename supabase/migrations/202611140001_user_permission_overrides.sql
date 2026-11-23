create table if not exists public.user_permission_overrides (
  user_id bigint primary key references public.users(user_id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object')
);

alter table public.user_permission_overrides enable row level security;
revoke all on public.user_permission_overrides from public, anon, authenticated;
grant select, insert, update on public.user_permission_overrides to service_role;
