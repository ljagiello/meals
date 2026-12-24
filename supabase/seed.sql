-- LOCAL AND CI ONLY. The GitHub integration never runs seed files on production by default.
-- Sample households, each with two adults who have a Google identity, so the real login hooks and access rules stay in the
-- path. No passwords. `sample` lives in the one household that the migrations create; every other name gets its own, so
-- tests that run at the same time cannot disturb each other. People, targets, food and recipes: tests/support/fill.ts.
-- Safe to run again on a database in use: it adds only what is missing. `pnpm demo` does that, with `supabase db query`,
-- which takes a single statement.
do $$
declare v_name text; v_email text; v_user uuid; v_household uuid;
begin
  -- home: what `pnpm demo` opens. setup: nobody named yet. empty: named people, no food. The others are one per area.
  -- nobody: signed in, but in no household; sees "This account isn't set up yet".
  foreach v_name in array array['sample','home','setup','empty','phones','meals','recipes','cook','imports','shopping','kitchen','nutrition','household','functions','wide','review1','review2','nobody'] loop
    select m.household_id into v_household from public.household_members m join auth.users u on u.id = m.user_id
      where u.email = v_name || '.1@jagiello.org';
    if v_household is null and v_name = 'sample' then
      if (select count(*) from public.households) <> 1 then raise exception 'seed: expected the one household that the migrations create'; end if;
      select id into v_household from public.households;
    elsif v_household is null and v_name <> 'nobody' then
      insert into public.households (name) values (v_name) returning id into v_household;
    end if;
    for i in 1 .. case v_name when 'nobody' then 1 else 2 end loop
      v_email := v_name || '.' || i || '@jagiello.org';
      insert into private.allowed_accounts (email) values (v_email) on conflict do nothing;
      select id into v_user from auth.users where email = v_email;
      if v_user is null then
        v_user := gen_random_uuid();
        insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                confirmation_token, recovery_token, email_change, email_change_token_new)
        values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email, now(),
                '{"provider":"google","providers":["google"]}', '{}', now(), now(), '', '', '', '');
        insert into auth.identities (provider_id, user_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
        values (v_email, v_user, 'google', jsonb_build_object('sub', v_email, 'email', v_email, 'email_verified', true,
                'custom_claims', jsonb_build_object('hd', 'jagiello.org')), now(), now(), now());
      end if;
      insert into public.household_members (household_id, user_id) select v_household, v_user where v_household is not null on conflict do nothing;
    end loop;
  end loop;
end $$;
