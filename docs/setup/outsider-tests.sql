-- Layer proofs for the Supabase SQL editor. Run block 1 and block 2 separately. Neither changes any data.

-- BLOCK 1: both login hooks. Every row must say DENIED.
select label, case when result -> 'error' ->> 'http_code' = '403' then 'DENIED' else 'ALLOWED: PROBLEM' end as outcome
from (
  select t.label, private.hook_before_user_created(jsonb_build_object('user', jsonb_build_object(
           'email', t.email,
           'app_metadata', jsonb_build_object('provider', t.provider),
           'user_metadata', jsonb_strip_nulls(jsonb_build_object('email_verified', true,
              'custom_claims', case when t.hd is null then null else jsonb_build_object('hd', t.hd) end))))) as result
  from (values
    ('1 signup: personal Gmail',              'someone@gmail.com',    'google', null::text),
    ('2 signup: our address without hd',      'someone@jagiello.org', 'google', null),
    ('3 signup: other Workspace',             'someone@example.com',  'google', 'example.com'),
    ('4 signup: our domain, not on the list', 'someone@jagiello.org', 'google', 'jagiello.org'),
    ('5 signup: email and password',          'someone@jagiello.org', 'email',  'jagiello.org')
  ) as t(label, email, provider, hd)
  union all
  select '6 token: user without a Google identity', private.hook_custom_access_token(jsonb_build_object(
           'user_id', gen_random_uuid(), 'claims', jsonb_build_object('session_id', gen_random_uuid())))
) x order by label;

-- BLOCK 2: a signed-in stranger reads every public table and view, plus the photo list.
-- It always ends in a red error message on purpose: that shows the result and undoes the role change.
do $$
declare
  t record; n bigint; tables int := 0; seen text := '';
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  for t in
    select s.nspname, c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace
    where (s.nspname = 'public' and c.relkind in ('r', 'p', 'v')) or (s.nspname = 'storage' and c.relname = 'objects')
  loop
    begin
      execute format('select count(*) from %I.%I', t.nspname, t.relname) into n;
    exception when insufficient_privilege then n := 0;   -- no grant at all is also a pass
    end;
    tables := tables + 1;
    if n > 0 then seen := seen || format(' %s.%s=%s', t.nspname, t.relname, n); end if;
  end loop;
  if seen = '' then
    raise exception 'PASS: a signed-in stranger sees 0 rows in % tables and views', tables;
  else
    raise exception 'PROBLEM: a signed-in stranger sees rows in:%', seen;
  end if;
end $$;
