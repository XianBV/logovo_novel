create function public.admin_database_size()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.pg_database_size(pg_catalog.current_database());
$$;

revoke all on function public.admin_database_size() from public, anon, authenticated, service_role;
grant execute on function public.admin_database_size() to service_role;
