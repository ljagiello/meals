-- Rules every table must follow, checked on every pull request. The query is infra's 04_every_table.sql.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

select is_empty($query$
-- Structural checks that keep working as tables are added. Each query must return zero rows.
-- 1. A public table without RLS, or with RLS but no policy
select c.relname, 'rls off or no policy' as problem
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))
union all
-- 2. anon holds any privilege on a public table or view
select c.relname, 'anon has a grant'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
  and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
union all
-- 3. A view that would run with its owner's rights and skip RLS
select c.relname, 'view without security_invoker'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
  and not coalesce(c.reloptions::text[] && array['security_invoker=true', 'security_invoker=on'], false)
union all
-- 4. A function anon can call, or a security definer function in the exposed schema
select p.proname, case when p.prosecdef then 'security definer in public' else 'anon can execute' end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and (p.prosecdef or has_function_privilege('anon', p.oid, 'execute'))
union all
-- 5. A policy that applies to anon or to everybody
select c.relname, 'policy not limited to authenticated: ' || p.polname
from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and exists (select 1 from unnest(p.polroles) r where r = 0 or r = 'anon'::regrole)
$query$, 'every public table, view, function and policy is closed to anon');

select * from finish();
rollback;
