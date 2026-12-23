-- Run by the owner in the Supabase SQL editor. Real addresses are typed there and never committed.

-- A. Before the first login: who may sign in
insert into private.allowed_accounts (email) values (lower('<adult-1>@jagiello.org')), (lower('<adult-2>@jagiello.org'));

-- B. After both adults have signed in once: make them household members (safe to run again).
-- Stops with an error, and adds nobody, if the household is missing or fewer than two allowed accounts have signed in.
do $$
declare v_households int; v_signed_in int; v_missing text;
begin
  select count(*) into v_households from public.households;
  if v_households <> 1 then
    raise exception 'STOPPED, nobody was added. Expected 1 household, found %. Has the first deployment run every migration?', v_households;
  end if;
  select count(u.id), string_agg(a.email, ', ') filter (where u.id is null) into v_signed_in, v_missing
  from private.allowed_accounts a left join auth.users u on lower(u.email) = a.email;
  if v_signed_in < 2 then
    raise exception 'STOPPED, nobody was added. % allowed account(s) signed in, 2 needed. Not signed in yet: %',
      v_signed_in, coalesce(v_missing, 'none; the list from snippet A is too short');
  end if;
  insert into public.household_members (household_id, user_id)
  select h.id, u.id from public.households h cross join auth.users u
  where lower(u.email) in (select email from private.allowed_accounts)
  on conflict do nothing;
end $$;
select h.name as household, u.email as member   -- expect exactly your two addresses
from public.household_members m join public.households h on h.id = m.household_id join auth.users u on u.id = m.user_id
order by u.email;

-- C. Look at what Google really sent. Expect two rows, each with provider = google, hd = jagiello.org, verified = true
select provider, identity_data ->> 'email' as email, identity_data -> 'custom_claims' ->> 'hd' as hd,
       identity_data ->> 'email_verified' as verified
from auth.identities;

-- D. Emergency removal of one account: data access ends at once, the session at its next refresh (within 1 hour)
delete from public.household_members where user_id in (select id from auth.users where lower(email) = lower('<account>@jagiello.org'));
delete from private.allowed_accounts where email = lower('<account>@jagiello.org');
