-- LOCAL AND CI ONLY. The GitHub integration never runs seed files on production by default.
-- Sample households, each with two adults who have a Google identity, so the real login hooks and access rules stay in the
-- path. No passwords. `sample` lives in the one household that the migrations create; every other name gets its own, so
-- tests that run at the same time cannot disturb each other. People, targets, food and recipes: tests/support/fill.ts.
do $$ begin
  if (select count(*) from public.households) <> 1 then raise exception 'seed: expected the one household that the migrations create'; end if;
end $$;

create function private.sample_adult(p_email text) returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into private.allowed_accounts (email) values (p_email) on conflict do nothing;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email, now(),
          '{"provider":"google","providers":["google"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (p_email, v_id, 'google', jsonb_build_object('sub', p_email, 'email', p_email, 'email_verified', true,
          'custom_claims', jsonb_build_object('hd', 'jagiello.org')), now(), now(), now());
  return v_id;
end $$;

do $$
declare n text; v_household uuid; i int;
begin
  -- setup: nobody named yet. empty: named people, no food. The others are one per area.
  foreach n in array array['sample','setup','empty','phones','meals','recipes','cook','imports','shopping','kitchen','nutrition','household','functions','review1','review2'] loop
    if n = 'sample' then select id into v_household from public.households;
    else insert into public.households (name) values (n) returning id into v_household; end if;
    for i in 1..2 loop
      insert into public.household_members (household_id, user_id) values (v_household, private.sample_adult(n || '.' || i || '@jagiello.org'));
    end loop;
  end loop;
end $$;
-- Signed in, but in no household: sees "This account isn't set up yet".
select private.sample_adult('nobody.1@jagiello.org');
