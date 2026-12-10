begin;

create table public.hosted_drive_oauth_attempt (
    singleton boolean primary key default true check (singleton),
    state_hash text not null check (state_hash ~ '^[0-9a-f]{64}$'),
    verifier text not null check (verifier ~ '^[A-Za-z0-9_-]{43}$'),
    expires_at timestamptz not null,
    claimed boolean not null default false
);

alter table public.hosted_drive_oauth_attempt enable row level security;
revoke all on public.hosted_drive_oauth_attempt from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hosted_drive_oauth_attempt to service_role;

create function public.read_hosted_drive_grant()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
    select decrypted_secret::jsonb
    from vault.decrypted_secrets
    where name = 'novel_lair_google_drive_grant';
$$;

create function public.save_hosted_drive_grant(p_state_hash text, p_grant jsonb)
returns boolean
language plpgsql security invoker
set search_path = ''
as $$
declare
    secret_id uuid;
begin
    perform 1 from public.hosted_drive_oauth_attempt
    where singleton and state_hash = p_state_hash and claimed and expires_at > clock_timestamp()
    for update;
    if not found or nullif(p_grant->>'GOOGLE_REFRESH_TOKEN', '') is null then
        return false;
    end if;

    select id into secret_id from vault.decrypted_secrets where name = 'novel_lair_google_drive_grant';
    if secret_id is null then
        perform vault.create_secret(p_grant::text, 'novel_lair_google_drive_grant');
    else
        perform vault.update_secret(secret_id, p_grant::text);
    end if;

    delete from public.hosted_drive_oauth_attempt where singleton;
    return true;
end;
$$;

revoke all on function public.read_hosted_drive_grant() from public, anon, authenticated, service_role;
revoke all on function public.save_hosted_drive_grant(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.read_hosted_drive_grant() to service_role;
grant execute on function public.save_hosted_drive_grant(text, jsonb) to service_role;

commit;
