-- Login gate. Lives in an unexposed schema; no Data API access.
create schema if not exists private;
revoke all on schema private from public;

create table private.allowed_accounts (
  email      text primary key check (email = lower(email) and email like '%@jagiello.org'),
  created_at timestamptz not null default now()
);
alter table private.allowed_accounts enable row level security;

grant usage  on schema private to supabase_auth_admin;
grant select on private.allowed_accounts to supabase_auth_admin;
create policy "auth server reads allowlist" on private.allowed_accounts
  for select to supabase_auth_admin using (true);

-- One rule, used by both hooks. Any null input => false (fail closed).
create or replace function private.google_account_allowed(p_email text, p_hd text, p_verified boolean)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(
    p_verified
    and lower(p_hd) = 'jagiello.org'
    and split_part(lower(p_email), '@', 2) = 'jagiello.org'
    and exists (select 1 from private.allowed_accounts a where a.email = lower(p_email)),
    false);
$$;

create or replace function private.deny(p_message text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', p_message));
$$;

-- Layer B1: before a row is inserted in auth.users.
create or replace function private.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  u    jsonb := event -> 'user';
  meta jsonb := event -> 'user' -> 'user_metadata';   -- built by the auth server from Google's ID token here
begin
  if u -> 'app_metadata' ->> 'provider' is distinct from 'google'
     or not private.google_account_allowed(
          u ->> 'email',
          meta -> 'custom_claims' ->> 'hd',
          (meta ->> 'email_verified')::boolean)
  then
    return private.deny('This app is private.');
  end if;
  return '{}'::jsonb;
end $$;

-- Layer B2: every access token, including every refresh.
-- Reads auth.identities (written only by the auth server), never user_metadata (user-editable).
create or replace function private.hook_custom_access_token(event jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  uid uuid := (event ->> 'user_id')::uuid;
begin
  if not exists (
       select 1 from auth.identities i
       where i.user_id = uid and i.provider = 'google'
         and private.google_account_allowed(
               i.identity_data ->> 'email',
               i.identity_data -> 'custom_claims' ->> 'hd',
               (i.identity_data ->> 'email_verified')::boolean))
     or exists (select 1 from auth.identities i where i.user_id = uid and i.provider <> 'google')
     -- Session max age: forces a fresh Google login every 30 days. Do NOT use
     -- auth.identities.last_sign_in_at here: the auth server never advances it after signup.
     or not exists (
       select 1 from auth.sessions s
       where s.id = (event -> 'claims' ->> 'session_id')::uuid and s.user_id = uid
         and s.created_at > now() - interval '30 days')
  then
    return private.deny('This app is private.');
  end if;
  return jsonb_build_object('claims', event -> 'claims');
end $$;

revoke execute on all functions in schema private from public;
grant execute on function
  private.google_account_allowed(text, text, boolean), private.deny(text),
  private.hook_before_user_created(jsonb), private.hook_custom_access_token(jsonb)
  to supabase_auth_admin;
