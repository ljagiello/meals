# Auth, hosting and operations design

Date 2026-12-21. Covers BRIEF.md, updates 1-8 and DECISIONS.md. Nothing was created in any cloud account, and the repo was not touched.

**What was tested**

| Part | How | Result |
|---|---|---|
| Whole login, and snippet B | The **real** Supabase auth server (v2.200.0, built from source), my hooks, data-model's schema and the built Next 16.5.3 app, with a fake Google | 40 of 40, plus 8 of 8 in checklist order |
| Hook, RLS and storage rules | SQL in PGlite 0.6.4 (Postgres 19) | 38 of 38 |
| data-model's `schema.sql` (22 December, 00:15) | Every table read as a stranger and without login | 19 of 19 |
| Food record of one person: access, export, deletion | On data-model's real tables, with a row in every table that refers to a person | 14 of 14 |
| Deleting history before a date | Compares every meal slot of 51 days before and after, on data-model's real tables | 11 of 11 |
| Meals that count without a record (DECISIONS.md items 36 and 37) | Deletion empties them for that person only, and the export lists them | 15 of 15 |
| Stock after deleting history | One person alone at the table, deleted before the app took the food from stock | 6 of 6 |
| Photo clean-up | The app's real code and supabase-js, with a stub API that runs everything as the signed-in adult under RLS | 16 of 16 |
| Photo resize and GPS removal | WebKit on macOS 27.3, JPEG and HEIC | Passed |

Limits of the login test: the database was PGlite, not Supabase's Postgres 17. I changed one line of the auth server so that the fake Google address takes the same code path as the real one.

**Not tested:** a hosted Supabase project, the local Docker stack, real Google accounts, Vercel, Realtime, or an iPhone. My own database checks ran on PGlite only. `stack` reports that all migrations, `04_every_table.sql`, the signup hook test and a two-phone test also pass on a real Postgres 17; I did not repeat that.

All database checks except the 38 rule checks use data-model's schema as saved on 22 December at 00:15 (sha256 starts `bb0ee0dc5d6f`, copy in `infra/dm/now.sql`). If that file changes, run these checks again. The rule checks use my own pattern tables.

Files are under `infra/`: `sql/01` to `10`, `config/config.auth.jsonc`, and the app code in `ts/src/` and `ts/e2e/`. `sql/02_rls_pattern.sql` is only a pattern; data-model owns the real tables.

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Google "Internal" app, plus two database hooks, plus RLS by membership row | Each one stops an outsider without the others |
| 2 | **Yes to an allowlist of the two adult accounts**, on top of the domain rule | A new, reused or alias Workspace account gets nothing by default |
| 3 | Only Google is enabled. Signups are switched off after both adults have signed in once | Removes every other way in |
| 4 | Sign in again with Google every 30 days, enforced in the token hook | Supabase never rechecks Google, so this limits how long a suspended account keeps a session |
| 5 | **No secrets in Vercel or GitHub.** Vercel holds public values and one contact address (section 5). The Google secret stays inside Supabase. AI uses Vercel's OIDC token | Nothing to leak from a public repo or a fork |
| 6 | Production migrations go through the Supabase GitHub integration, not a CI job | GitHub holds no database password |
| 7 | **Supabase Pro for production ($25/month)**, Vercel Hobby ($0) | The intake history cannot be recreated, and Free has no automatic backups |
| 8 | Vercel `sfo1` with Supabase `us-west-1` (North California) | Closest pair to the household. **The Supabase region cannot be changed later** |
| 9 | Photos: resize on the phone, upload straight to a private bucket, show through an app route | Avoids the 4.5 MB limit, HEIC, GPS data and leaked links |
| 10 | Temporary photos are deleted by the app, as the signed-in adult, at most once a day | No secret key and no scheduled job |
| 11 | Start with **local and production only**. No Vercel previews yet | Less to set up; the local stack covers every login test |
| 12 | `meals` is a Cloudflare CNAME set to **DNS only** | Vercel advises against a proxy in front |

## 1. Login: what each layer stops

| Layer | Stops | Does not stop |
|---|---|---|
| `hd=jagiello.org` in the login link | Nothing. It only preselects the account; the user can edit the request ([Google](https://developers.google.com/identity/openid-connect/openid-connect)) | Everyone |
| A. Google **Internal** audience | Every Google account outside the Workspace organization, with an `org_internal` error ([Google](https://support.google.com/cloud/answer/15549945)) | Any other account in the Workspace; a later switch to "External" |
| B1. `before_user_created` hook | Creating a user unless provider, `hd`, verified email and allowlist all match | Users added in the Supabase dashboard; users who already exist |
| B2. `custom_access_token` hook | Every token, **including every refresh**, for anyone who fails the same rule, has a second login method, or has a session older than 30 days | A token already issued, for up to 1 hour |
| C. RLS by membership row | All data and photo access, at once, even with a valid token | People with dashboard access to Supabase |

**Hooks available now.** Both hooks work on Free and Pro according to the [hooks page](https://supabase.com/docs/guides/auth/auth-hooks). The [pricing page](https://supabase.com/pricing) does not list `before_user_created` for Free, and the dashboard labels hooks BETA. If B1 is missing, B2 still refuses every token.

**Does `hd` reach the hook?** Yes. The docs do not say so, but I confirmed it by running the auth server.
- Signup hook: `user.user_metadata.custom_claims.hd`. ([payload](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook), `internal/api/provider/oidc.go`)
- Afterwards: `auth.identities.identity_data -> 'custom_claims' ->> 'hd'`, rewritten at every Google sign-in.
- One older code path drops `hd`. The hooks therefore refuse when it is missing.
- The token hook runs inside the login's own database transaction (`internal/hooks/hookspgfunc`), so it can see the session and identity rows of a first login.

**Traps**
- The token hook must **not** read `user_metadata`: users can edit their own. It reads `auth.identities`, which only the auth server writes.
- Supabase's own domain example lets unknown domains through. Do not copy it.
- Match the `hd` claim, not only the email ending. Google says so, and an outsider can register a personal Google account with a non-Gmail address ([Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)).
- Compare in lower case and require an exact match, so `x@sub.jagiello.org` and `x@jagiello.org.evil.example` fail. Both are tested.
- **UNVERIFIED:** which `hd` value Google sends if jagiello.org is a secondary or alias domain. If it differs, login fails closed. Step 12 of the checklist shows the real value. The optional local test in section 8 shows it earlier.

**When a Workspace account is suspended,** Google resets its sign-in cookies and OAuth tokens ([Google](https://knowledge.workspace.google.com/admin/support/troubleshooting/identify-and-secure-compromised-accounts)), so it cannot sign in again. An existing app session keeps working until the 30-day limit, because Supabase does not ask Google again. To cut access immediately, run snippet D: data access ends at once and the session ends at its next refresh.

**Does it matter that everyone can read this code?** No. The rules compare what Google signed with a list in the database, and none of that depends on secrecy. A reader learns the domain, the table names and the policies. The two addresses are not in the repo, and knowing them would not help: an attacker would still need to sign in as that Google account.

**Settings to turn off:** email, phone, anonymous sign-ins, manual linking, passkeys, and later new signups. `enable_signup = false` still lets existing users in ([config](https://supabase.com/docs/guides/local-development/cli/config)).

```sql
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
```

## 2. Sessions in Next 16.5

- The file is **`src/proxy.ts`**, exporting `proxy`. `middleware` is deprecated ([Next](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)). It refreshes the session and redirects; it is **not** the security boundary.
- Every page calls `requireMember()` first; every Server Action and route calls `getMember()`.
- A signed-in account without membership sees "This account isn't set up yet" (`/not-set-up`), never an empty app.

| Call | What it does | Use |
|---|---|---|
| `getClaims()` | Verifies the token signature, locally with the new asymmetric keys | Default on the server |
| `getUser()` | Asks the auth server, so it also notices a revoked session | Not needed: B2 and RLS cover it |
| `getSession()` | Reads the cookie without checking it | Never to decide access ([doc](https://supabase.com/docs/guides/auth/server-side/advanced-guide)) |

- **Keys:** use the publishable key (`sb_publishable_...`). The old `anon` and `service_role` keys are being retired in early 2027 ([doc](https://supabase.com/docs/guides/api/api-keys)). The app needs no secret key, so do not create one.
- **Node 26.x everywhere,** also in the Vercel project settings. supabase-js 2.121.0 needs 22 or newer, stricter than the 20.9 in the brief.

**Ways a session could leak through a cache**
1. `setAll` now receives no-store headers as a second argument. Copy them to the response whenever a session cookie is set, including on redirects ([doc](https://supabase.com/docs/guides/auth/server-side/creating-a-client)).
2. Create a Supabase client per request, never at module level.
3. Never read user data inside plain `'use cache'`.
4. Supabase suggests `export const dynamic = 'force-dynamic'`. That option **does not exist with Cache Components** ([Next](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config)). Read the session inside `<Suspense>` instead.

**Found by running it**
- `getMember()` first asked for "the one visible member row". The household policy shows **both** adults, so with two members it refused everyone with 401. It now filters by the caller's id. Any code that reads `household_members` needs the same filter.
- In the callback, `NextResponse.redirect(new URL(path, request.nextUrl.origin))` sent the browser from `127.0.0.1` to `localhost`, where the cookie does not exist. Use the relative `redirect()` from `next/navigation`.
- A page that has started streaming cannot answer with a 307 any more. Next puts the redirect in the HTML instead. A test that only checks the URL can pass too early, so check for signed-in content.
- An AI job in `after()` can outlive a one-hour token, and cookies cannot be written by then. `tokenForJob()` refreshes early, and `createJobClient()` uses that fixed token.

| Request against the built app | Page | Photo route |
|---|---|---|
| No cookie | 307 to /login | 401 |
| Valid member | 200 | 200, `private, immutable` |
| Token with a forged signature | 307 to /login | 401 |
| Signed in, not a member | Sent to `/not-set-up` | 401 |
| Expired token | 200 with a new cookie, no-store | Same |
| Refresh refused by the hook | Cookie cleared, 307 to /login | Cookie cleared, 401 |

`src/proxy.ts`:
```ts
import { createServerClient } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'
import { supabaseKey, supabaseUrl } from '@/lib/env'

const PUBLIC_PATHS = new Set(['/login', '/auth/callback'])

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        for (const { name, value } of toSet) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options)
        // no-store headers, sent whenever a Set-Cookie carries a session
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value)
      },
    },
  })

  // Refreshes if needed and verifies the signature. Nothing may run between the two calls.
  const { data } = await supabase.auth.getClaims()
  if (data || PUBLIC_PATHS.has(request.nextUrl.pathname)) return response

  // Pages go to the login screen; API and photo requests get a plain 401.
  const denied = /^\/(api|photos)\//.test(request.nextUrl.pathname)
    ? new NextResponse(null, { status: 401 })
    : NextResponse.redirect(new URL('/login', request.url))
  for (const cookie of response.cookies.getAll()) denied.cookies.set(cookie)
  denied.headers.set('Cache-Control', 'private, no-store')
  return denied
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:svg|png|webmanifest)$).*)'],
}
```
`src/lib/auth.ts`:
```ts
import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

const getAccess = cache(async () => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data) return null
  const userId = data.claims.sub
  // The policy shows members the whole household, so ask for the caller's own row.
  const { data: member, error } = await supabase
    .from('household_members').select('user_id').eq('user_id', userId).maybeSingle()
  if (error) throw error // a database problem is not the same as "not a member"
  return { supabase, userId, isMember: member !== null }
})

/** First line of every Server Action and Route Handler. Returns null when not allowed. */
export async function getMember() {
  const access = await getAccess()
  return access?.isMember ? access : null
}

/** First line of every page. A signed-in outsider sees "This account isn't set up yet", never an empty app. */
export async function requireMember() {
  const access = await getAccess()
  if (!access) redirect('/login')
  if (!access.isMember) redirect('/not-set-up')
  return access
}

/** Access token that outlives a background job. Call in the Route Handler, before responding. */
export async function tokenForJob(minSeconds = 600): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getSession() // read only after getMember() has verified the user
  const session = data.session
  if (!session) return null
  const left = (session.expires_at ?? 0) - Date.now() / 1000
  if (left > minSeconds) return session.access_token
  const { data: fresh } = await supabase.auth.refreshSession() // cookies are still writable here
  return fresh.session?.access_token ?? null
}
```
`src/app/auth/callback/route.ts`:
```ts
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code')
  // A rejection by the signup hook arrives here as ?error=... with no code.
  // Show a fixed message; never render error_description from the URL.
  if (!code) redirect('/login?error=denied')
  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code) // the token hook can reject here
  redirect(error ? '/login?error=denied' : '/') // relative, so the browser stays on the host that owns the cookie
}
```
The remaining files are ready to copy from `ts/src/`: `lib/supabase/{client,server,job}.ts`, `app/login/actions.ts`, `app/not-set-up/page.tsx`, `app/photos/[id]/[size]/route.ts`, `lib/upload-photo.ts`, `lib/photo-cleanup.ts`, `components/photo-cleanup.tsx`.

**Safari:** it deletes cookies written by JavaScript after 7 days without a visit ([WebKit](https://webkit.org/tracking-prevention/)). The browser client writes its cookies that way when it refreshes, so after a week away someone may have to sign in again.

## 3. RLS and Storage

data-model's `schema.sql` already follows the right pattern:
- `private.my_household_ids()` is `security definer` with an empty `search_path`, in a schema the API does not expose.
- Every policy is `to authenticated using (household_id in (select private.my_household_ids()))`, with the same `with check`.
- The `(select ...)` wrapper matters. In my test on 2,000 rows, it cut buffer reads from 4,011 to 13.
- New Supabase projects no longer expose new tables automatically, so each table needs explicit grants ([changelog](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)).

**Keep it safe as tables are added:** `sql/04_every_table.sql` must return zero rows in CI. It finds tables without RLS, `anon` grants, views that skip RLS, `security definer` functions in `public`, and policies open to `anon`. I planted three of these mistakes and it caught them.

**Photos:** two private buckets, `imports` (temporary) and `recipe-photos` (kept). JPEG only, 3 MB, path `<uuid>/full.jpg` or `<uuid>/thumb.jpg`, no overwriting.
- Show them through `/photos/[id]/[size]`, which reads as the signed-in user and lets the phone cache the file.
- **Do not use the `next/image` optimizer for private photos.** Its cache is keyed by URL and has no login check, and each new signed URL counts as a new transformation. Next says to use `unoptimized` when the source needs login ([doc](https://nextjs.org/docs/app/api-reference/components/image)).
- A signed URL works for anyone until it expires, so the design uses none.

### Photo clean-up

**The app deletes the photos itself, as the signed-in adult.** There is no secret key and no scheduled job.

| Photo | Deleted |
|---|---|
| Discarded import | At once |
| Fridge and ingredient scan | At once when the review is saved |
| Saved label or recipe import | 30 days after saving |
| Import nobody finished | 30 days after upload |
| Upload that never became an import | After 24 hours |
| Photo kept on a recipe or product | **Never by this code** |

**How it runs**
1. `<PhotoCleanup />` sits in the signed-in layout. It runs when the app opens, and when a phone returns to a tab that stayed open. The import screen calls `dailyPhotoCleanup()` as well.
2. The database answers "yes" to the first caller each day, in the household's time zone. Every other call that day stops there.
3. The app asks `photos_to_delete()` for everything due, removes the files through the Storage API, then marks the imports whose files are really gone.
4. After a discard or a saved fridge review, the app calls `removeDuePhotos()` directly, whether or not the daily run has happened.

**What to know**
- **Nothing is deleted while nobody opens the app.** The next visit catches up on everything overdue, so 30 days is a minimum.
- If a run fails, the files stay due. The next discard, fridge review or day tries again.
- **Rule for the app:** `imports.photo_ids` must hold the id of every uploaded photo, stored as `<id>/full.jpg` and `<id>/thumb.jpg`. **If ids are stored any other way, photos look abandoned and disappear after 24 hours.**
- Keeping a photo copies it to `recipe-photos` first. The clean-up reads and deletes only in `imports`.
- One call removes at most 1,000 files, the Storage API's limit ([doc](https://supabase.com/docs/guides/storage/management/delete-objects)). The rest go next time.
- **Later option, not part of v1:** Supabase Cron with an Edge Function would delete photos even when nobody opens the app. It costs a Vault token, a public function address and a `deno` entry for Dependabot. A version tested against a stub is in `later/photo-cron/`; its SQL replaces `08`, it does not add to it.
- The v1 SQL adds one column, `households.photos_checked_on`. It is in `sql/08_photo_cleanup.sql`, with a health check at the end.

### Intake record: a minor's daily food data

**Access.** Both adults read and write all three people's entries. Nobody else can. Filip has no login, and there are no share links.
- `intake_meals` and `intake_items` use the same household policy as every other table.
- `recorded_by` shows who entered it. It is a convenience, not proof: an adult could change it.

**Collect the minimum.** A nickname, targets, and what was eaten. No birth date, age, weight or height.

**Retention, export and deletion**
- Keep history until a parent deletes it. **Owner to confirm.**
- "Export this person": `export_eater()` returns the person, targets, usual meals, ratings, reactions, planned portions and eaten meals as JSON. Meals that count without a record are in a separate list, `assumed`, with the same numbers the app shows. Send it with `Cache-Control: no-store`.
- "Delete history before a date": `delete_eater_history()` removes past planned portions and eaten meals. Usual meals no longer apply before that date, because a past day without a record shows the usual guess and would fill up again. Targets stay. Today and the future stay, whatever date is passed. A missing date is refused. The function first takes past meals from the stock, because afterwards nobody seems to have eaten them.
- "Delete this person": deleting the row in `eaters` removes all of the above. I checked every table that refers to a person; the other two people's data did not change. Call `settle_past_meals()` first. Otherwise a past meal that only this person ate may stay in the stock.
- Both functions are in `sql/09_person_data.sql`. **A new table about a person must be added to the export.** Free text, such as a recipe note with a name in it, is not covered.
- **Backups keep deleted data for a while:** 7 days on Supabase Pro. Restoring an older backup brings the person's data back, so the deletion must be repeated afterwards.

**Keeping it out of logs and AI**

| Place | What it records | Rule |
|---|---|---|
| Supabase API log | Full request address, including filters ([fields](https://supabase.com/docs/guides/observability/log-field-reference)); no request body listed | Filter by ids and dates only. Send names and search text through `rpc()` |
| Postgres log | Error details. **A failed check prints the whole row**, food and amounts included (seen in my test) | Check input in the app before it reaches the database. Leave statement logging off |
| Vercel log | Everything the code prints, plus request addresses | Never print request bodies, rows or drafts; log ids, counts and error codes |
| Error tracking | Depends on the tool | None in v1. If added later: no request bodies, no session replay |
| AI Gateway | Only metadata; prompts and answers are not kept ([doc](https://vercel.com/docs/ai-gateway/faq)) | Zero data retention on every photo and text call. **One exception:** online recipe search, approved in DECISIONS.md item 24, because Gateway search tools can fail with it ([doc](https://vercel.com/docs/ai-gateway/capabilities/zdr)). It sends only the search words |
| AI SDK telemetry | Inputs **and** outputs by default, once registered ([doc](https://ai-sdk.dev/docs/ai-sdk-core/telemetry)) | Do not register it |
| AI prompts | | An eaten-out estimate sends only the typed text: no photo, name, person or date |
| Search words | Kept by the search provider, possibly | Dish words only: no names, no location, nothing about a person |

### Realtime: five tables

| Table | Why |
|---|---|
| `shopping_items`, `shopping_lists` | Two people shop at the same time |
| `intake_meals` | Either phone confirms today's meals |
| `planned_meals`, `planned_meal_eaters` | Replace, cancel and "not eating" change today's view and the shopping list |

data-model's schema already publishes these five.

Everything else refetches when the page becomes visible again. That also covers events missed while an iPhone was asleep.

- **RLS applies to inserts and updates.** Realtime checks every event for each subscriber against the table's read policy ([doc](https://supabase.com/docs/guides/realtime/postgres-changes)).
- **RLS does not apply to deletes.** They send only the primary key, so keep keys random and use a "cancelled" status instead of deleting.
- Every one of the five has an `id` primary key. Subscribe with `select: ['id']` ([doc](https://supabase.com/docs/guides/realtime/postgres-changes)) and refetch on each event. Food data then never travels in the event itself.
- Free allows 200 connections at once ([doc](https://supabase.com/docs/guides/realtime/limits)); two phones need two.
- **Not tested.** Check it with two browser windows on the local stack, then with two phones in production.

## 4. Photo upload

| Limit | Value | Source |
|---|---|---|
| Vercel function request body | 4.5 MB (20 MiB is a beta for Pro and Enterprise) | [doc](https://vercel.com/docs/functions/limitations) |
| Supabase file size | Free 50 MB, Pro 500 GB | [doc](https://supabase.com/docs/guides/storage/uploads/file-limits) |
| Supabase image resizing | Pro only. Not needed here | [doc](https://supabase.com/docs/guides/storage/serving/image-transformations) |

1. `<input type="file" accept="image/jpeg,image/png,image/webp" multiple>`, **without** `capture`, so iOS offers both camera and library.
2. The phone redraws each photo to a 2,000 px JPEG (ai-pipeline's number) and a 480 px thumbnail. This also drops EXIF and GPS.
3. The browser uploads straight to Storage under RLS. The server receives only the photo id.
4. The server downloads as the signed-in user, checks that it is a JPEG, and sends **bytes** to the model, never a link.

**HEIC, rotation and GPS:** I ran the resize code in WebKit on macOS 27.3 with test photos carrying GPS data and a rotated orientation. For both JPEG and HEIC, GPS was gone and the picture was upright. WebKit adds its own small Exif block with size and colour space, so do **not** treat "contains Exif" as an error.

What the phone hands over depends on the `accept` list. According to the WebKit source, `image/*` can give the original HEIC, and a list of exact types gives JPEG (bugs [267277](https://bugs.webkit.org/show_bug.cgi?id=267277), [292350](https://bugs.webkit.org/show_bug.cgi?id=292350)). Step 2 handles both. **Still to check on a real iPhone:** 10 photos at once, and memory use.

**This resize is the only layer that removes GPS.** If it fails, the upload stops; the original file is never sent. The server does not check again, so every upload must go through `lib/upload-photo.ts`.

Photos committed to the public repo do not pass through this code. Remove their metadata by hand, or do not commit real photos.

## 5. Hosting

**Vercel Hobby fits.** It is for "personal or non-commercial use" ([terms](https://vercel.com/legal/terms), section 4).
- Functions run up to 300 s, the same as `ai.md` plans. Pro allows 800 s ([doc](https://vercel.com/docs/functions/configuring-functions/duration)).
- Weak points: logs are kept for 1 hour, and going over a limit can pause the site for up to 30 days ([doc](https://vercel.com/docs/plans/hobby)).
- **Before the first deploy,** opt out of AI training. On Hobby, section 3 of the terms lets Vercel train on your content and share it unless you turn that off in team settings, under Data Preferences.

**Regions: Supabase `us-west-1` (West US, North California) with Vercel `sfo1` (San Francisco)**
- Vercel lists the two as the same location ([doc](https://vercel.com/docs/regions)).
- **Vercel Hobby** allows one function region, and you can choose which ([doc](https://vercel.com/docs/functions/limitations)). Set `"regions": ["sfo1"]` in `vercel.json`; the default is `iad1` on the East Coast.
- **Supabase** lists `us-west-1` without a plan restriction ([doc](https://supabase.com/docs/guides/platform/regions)). Choose the exact region, not "Americas", which is North Virginia.
- If `us-west-1` is not offered when you create the project, use Oregon for both: `us-west-2` and `pdx1`.

**Changing the Supabase region later means moving to a new project.** The one-click copy to a new project stays in the same region ([doc](https://supabase.com/docs/guides/platform/clone-project)). You would have to:
1. Dump the database and load it into the new project, and copy the photos separately.
2. Redo auth settings, hooks, keys, the function, its token and the GitHub connection.
3. Change the Google redirect URI and the Vercel variables.

Both adults sign in again, and the app is offline during the move. Changing the Vercel region is one line and a new deploy.

**Domain**
- Add `meals.jagiello.dev` in Vercel, then create the CNAME it shows, set to DNS only. The target is specific to the project ([doc](https://vercel.com/docs/domains/working-with-domains/add-a-domain)). Cloudflare turns its proxy **on** by default.
- Vercel issues the certificate. A CAA record on the domain can block that ([doc](https://vercel.com/docs/domains/working-with-ssl)).
- Browsers always use HTTPS for `.dev` ([get.dev](https://get.dev)), so the site shows an error until the certificate exists. That is expected.
- Redirect the project's `*.vercel.app` production address to the real domain. Login works only on the real one.

**Environments: local and production only**
- Turn Vercel previews off in `vercel.json`: `"git": { "deploymentEnabled": { "**": false, "main": true } }` ([doc](https://vercel.com/docs/project-configuration/git-configuration)). Use `**`, not `*`: a single star does not match branch names with a slash, such as Dependabot's. I checked this with the matching library Vercel names, not on Vercel. Vercel's published schema does not catch a misspelled `deploymentEnabled` (found by `stack`), so check that the first Dependabot pull request is not deployed.
- Without that line, each pull request would build a preview with no database behind it. **Never give previews the production values.**
- CI and the local stack test every pull request before merge.

| Setting | Production | Local |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | production project | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | production project | from `supabase start` |
| `OPEN_FOOD_FACTS_CONTACT` | the owner's chosen address | `.env.local`; not set in CI |
| AI Gateway | OIDC, nothing stored | `vercel env pull` |
| Allowed redirect URLs, in Supabase | `https://meals.jagiello.dev/auth/callback` only | `http://127.0.0.1:3000/**` and `http://localhost:3000/**` |
| Redirect URI, in Google | `https://<ref>.supabase.co/auth/v1/callback` | `http://127.0.0.1:54321/auth/v1/callback`, in a separate test client |

**The contact address:** Open Food Facts asks every app to name one in its User-Agent, as `AppName/Version (ContactEmail)` ([doc](https://openfoodfacts.github.io/openfoodfacts-server/api/)).
- It is not a secret, but it is personal, so it stays out of the repo and has no `NEXT_PUBLIC_` prefix. A separate alias is better than a personal address, because every lookup sends it.
- If it is missing, skip the lookup and ask for a label photo. CI never calls Open Food Facts.

**Calls from our server to other services**

| To | Sends | Limits |
|---|---|---|
| AI Gateway | Photos, typed text or search words | Budget cap |
| `world.openfoodfacts.org` | A barcode and the contact address | 3 s each, at most 10 per scan. Their limit is 15 a minute per IP address, and Vercel's addresses are shared, so expect some refusals |
| Recipe sites the user picks | The page request, from Vercel's address | HTTPS only, private addresses refused (`guarded-fetch` in `ai.md`) |

**Optional later: previews with their own database.** This needs a second Supabase project in a separate Free organization, because paid and free projects cannot share one ([doc](https://supabase.com/docs/guides/platform/billing-on-supabase)). It also needs its own Google client, both hooks and snippets A and B. Set its values for Preview only, allow `https://*-<account-slug>.vercel.app/**` as a redirect URL, and remove the `"**": false` line. On Hobby, only the Vercel account owner can open previews ([doc](https://vercel.com/docs/deployment-protection)).

### Public repository
- CI runs on `pull_request` and `push` only, never `pull_request_target`, with `permissions: contents: read` and **no secrets**. Dependabot pull requests get no Actions secrets anyway ([doc](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-on-actions)).
- Vercel asks for your approval before it deploys a pull request from a fork ([doc](https://vercel.com/docs/git#deploying-forks-of-public-git-repositories)). Leave Git Fork Protection on, even with previews off: a fork can name its branch `main`.
- Secret scanning is automatic and free on public repos ([doc](https://docs.github.com/en/code-security/concepts/secret-security/about-secret-scanning)). Push protection for the repository is **off** by default ([doc](https://docs.github.com/en/code-security/concepts/secret-security/about-push-protection)): turn it on.
- Never commit real emails, targets, household photos or database dumps. The two addresses are typed into the SQL editor.
- **No backups through this repo's Actions:** anyone signed in to GitHub can download a public repo's artifacts ([doc](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)).
- Dependabot: set a high `open-pull-requests-limit`, because the default stops at 5. Security updates have a separate fixed limit of 10 ([doc](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)). It cannot update the Postgres version; that is a dashboard upgrade plus `major_version` in `config.jsonc`.

## 6. Supabase operations

| | Free | Pro, $25/month |
|---|---|---|
| Pausing | After about 7 days of low activity; restorable for 1 year ([doc](https://supabase.com/docs/guides/platform/free-project-pausing)) | None |
| Automatic backups | **None** | Daily, kept 7 days ([doc](https://supabase.com/docs/guides/platform/backups)) |
| Database / files / traffic | 500 MB / 1 GB / 5 GB | 8 GB / 100 GB / 250 GB |

Backups cover the database, **not photos**. Losing the recipe photos would be annoying but not serious.

**Is Free still acceptable now that the history cannot be recreated?** Only with a backup of your own. I recommend Pro.

| | Pro, $25/month | Free plus own backup, $0 |
|---|---|---|
| Work | None | Set up and watch a daily job |
| How | Built in | A **separate private** GitHub repo runs `supabase db dump` daily, encrypts the files with `age`, and keeps them 14 days. The decryption key stays with you |
| Most you can lose | 1 day | 1 day |
| Restore | Button in the dashboard | By hand |
| Weak points | Deleting the project deletes its backups | The database password is stored in GitHub; the project still pauses after a quiet week |

- Supabase says never to back up to a public repository ([doc](https://supabase.com/docs/guides/deployment/ci/backups)). I did not build or test the Free variant.
- On Pro, also make one encrypted dump by hand before risky changes. Delete it when you delete a person's data.

**Migrations**

Order of the first ones: `01_auth_gate.sql`, data-model's `schema.sql`, `03_storage.sql`, `08_photo_cleanup.sql`, `09_person_data.sql`, `10_household.sql`. Files that add public functions must come after `schema.sql`, because it resets the access rights of all functions.

1. Write the SQL locally. CI replays all migrations on a fresh local database and runs the RLS tests.
2. Merge to `main`. The Supabase GitHub integration ("Deploy to production") applies them. It works on any plan ([doc](https://supabase.com/docs/guides/deployment/branching/github-integration)).
3. The integration ignores auth settings by default, so those stay in the dashboard and the checks in section 8 guard them.
4. Each migration file runs in one transaction, so `create index concurrently` cannot be used ([doc](https://supabase.com/docs/guides/deployment/branching/github-integration)).
5. Vercel deploys at the same moment. Each migration must therefore also work with the previous version of the app: add first, remove in a later merge.

**Monthly cost for this household**

| Item | Recommended | Cheapest |
|---|---|---|
| Vercel ([pricing](https://vercel.com/pricing)) | Hobby $0 | Hobby $0 |
| Supabase production ([pricing](https://supabase.com/pricing)) | Pro $25 | Free $0, with own backup job |
| AI imports, estimate from `ai.md` | about $4 with Sonnet 5.6, capped at $20 | same |
| Cloudflare DNS, Google sign-in, GitHub | $0 extra | $0 extra |
| **Total** | **about $29; about $45 if the AI cap is reached** | **about $4; about $20 at the cap** |

- `ai.md` calls the gateway budget a soft cap, so spending can go slightly over it.
- The $3 covers 40 labels and 15 recipes. Fridge scans, meal estimates, search and Ask AI (updates 1-4) come on top and are not estimated here.
- Gateway credits are bought in advance. On Hobby, zero data retention also requires bought credits ([doc](https://vercel.com/docs/ai-gateway/pricing)).
- Vercel Pro adds $20 and is not needed at the start.
- Leave Supabase's spend cap on.

## 7. Owner checklist

Do the steps in order. The snippets are in `sql/05_owner_snippets.sql`; run one at a time in the Supabase SQL editor. `<ref>` is the project id in the Supabase address.

**Accounts**
1. Turn on two-factor login for Google, GitHub, Supabase, Vercel and Cloudflare.
2. GitHub repo settings: turn on push protection, require approval for outside contributors' workflows, and protect `main` (pull request and passing CI required, 0 approvals).

**Supabase**

3. Create a Pro organization and a project in **West US (North California)**, the exact region, not "Americas". **The region cannot be changed later.** Then turn the **Email** provider off and leave the other login switches as they are.
4. Connect the GitHub repo and turn on "Deploy to production". Leave "Automatic branching" off. Merge the first database pull request.
5. Run **snippet A** with your two addresses. Then, under Authentication > Hooks, enable the access token hook: `private.hook_custom_access_token`.

**Google Cloud**, signed in as Workspace admin

6. Create a project inside the jagiello.org organization. Set the audience to **Internal**. Create a "Web application" client with the redirect URI `https://<ref>.supabase.co/auth/v1/callback`.
7. In Supabase, enable Google with that client ID and secret. Set the Site URL to `https://meals.jagiello.dev` and the redirect URL to `https://meals.jagiello.dev/auth/callback`.

**Vercel and Cloudflare**

8. In Vercel's team settings, opt out of AI training under Data Preferences. Then import the repo, set Node to 26.x, and add these for **Production only**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and, if you want barcode lookup, `OPEN_FOOD_FACTS_CONTACT` (an email alias you choose).
9. Buy AI Gateway credits and set a budget.
10. Add the domain `meals.jagiello.dev`, then create the CNAME it shows in Cloudflare with the proxy **off**.

**First login**

11. Both adults sign in once. Both see "This account isn't set up yet".
12. Run **snippet C**: both rows must show `jagiello.org` and `true`. Then run **snippet B**: it must list **exactly your two addresses**.
13. **Lock it:** enable the signup hook, `private.hook_before_user_created`, and turn new signups off.
14. Do the three owner checks in section 8.
15. Open the app and complete the short setup.

I ran the login part (steps 5 and 11 to 13) in this order against the real auth server with a fake Google (8 of 8 checks). Outsiders got nothing before or after the lock.

**If something looks wrong**

| What you see | What to do |
|---|---|
| Snippet B stops with a red error | Nobody was added. The message says whether the household or an address is missing |
| Login is refused in step 11, or snippet C shows another `hd` | Stop. The rule in `private.google_account_allowed` needs a migration. The signup hook comes last for this reason: with it on, a refused login leaves no row to look at |
| The Vercel build fails and its log shows pnpm 9 | Set `ENABLE_EXPERIMENTAL_COREPACK=1` and deploy again ([doc](https://vercel.com/docs/package-managers)) |
| The site has no certificate after the CNAME exists | Run `dig CAA jagiello.dev`. If records exist, allow `letsencrypt.org` and `pki.goog` |
| Vercel deploys a Dependabot pull request | The `vercel.json` line from section 5 is missing or not working |

## 8. Proof that an outsider cannot get in

**Owner, once, after step 13**

| Check | Expected |
|---|---|
| Sign in on the live site with a personal Gmail | Google refuses with `org_internal` |
| Run block 1, then block 2, of `sql/06_layer_tests.sql` | 6 rows, all `DENIED`; then a message that starts with `PASS` (it is red on purpose) |
| Look at Authentication in Supabase | Only Google is on, new signups are off, both hooks are on |

The Gmail attempt proves only Google's own refusal. The two blocks prove the layers behind it.

**Maintainer, after the first deployment and after changes to login or the database**

| Layer | Test | Expected |
|---|---|---|
| Signup hook, end to end | On the local stack; see below | Refused, no new user |
| Token hook, in production | Delete the second adult's address from `private.allowed_accounts`. That adult signs out and in again. Then insert the address again | Refused with `/login?error=denied`, then works again |
| No login | `curl "$URL/rest/v1/eaters?select=id" -H "apikey: $KEY"` | Error code 42501 |
| Photos | `curl -i "$URL/storage/v1/object/public/recipe-photos/<uuid>/full.jpg"` | An error, no image |
| App | `curl -i https://meals.jagiello.dev/photos/<uuid>/full` | 401 |
| Photo clean-up, at once | Import one photo, discard it, then open Storage > `imports` | The photo's folder is gone |
| Photo clean-up, daily | Open the app, then run `select photos_checked_on from public.households` | Today's date. Empty means that `<PhotoCleanup />` is missing from the layout, so nothing is deleted after 30 days |
| Settings | `curl "$URL/auth/v1/settings" -H "apikey: $KEY"` | Only `google` is true under `external`; `disable_signup` is true; `passkeys_enabled` is false |

The settings check needs only public values, so it could also run on a schedule. GitHub stops scheduled workflows in public repos after 60 days without activity ([doc](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)).

### Testing the signup hook on the local stack

Production cannot run this test: its Internal audience stops outsiders at Google, before the hook. The local stack uses the same migrations and hook functions. The login settings for `supabase/config.jsonc` are in `config/config.auth.jsonc`; `supabase config validate` accepts them.

**1. Automatic, in CI, without Google**
- `e2e/signup-hook.spec.ts` creates an account with the local secret key. The auth server runs the signup hook for that too, and must answer `403`.
- I ran the same calls against the real auth server. With the hook on, it refused. With the hook off, the account was created, so the test does notice a missing hook.
- This proves the hook is connected. The rules themselves are covered by block 1 of `06_layer_tests.sql`: a Gmail, another Workspace, a missing `hd`, and an address not on the list.
- The CLI's strict check (`supabase config validate --resolve-env`) rejects unset `env()` values. So give `LOCAL_GOOGLE_CLIENT_ID` and `LOCAL_GOOGLE_SECRET` any dummy text before every `supabase start`, in CI and on a fresh clone. I have not seen how `supabase start` itself reacts when they are missing.

**2. By hand, with real Google: optional.** It is the strongest proof of the signup hook, and it shows the real `hd` value before production. The checklist does not depend on it.
1. In a separate Google Cloud project, set the audience to **External** and leave it in **Testing**. Add your personal Gmail and one Workspace account as test users ([Google](https://support.google.com/cloud/answer/15549945)).
2. Create a "Web application" client with the redirect URI `http://127.0.0.1:54321/auth/v1/callback`. Google allows plain HTTP for local addresses ([Google](https://developers.google.com/identity/protocols/oauth2/web-server)).
3. Put its ID and secret in `supabase/.env` as `LOCAL_GOOGLE_CLIENT_ID` and `LOCAL_GOOGLE_SECRET`. **Check that git ignores this file.**
4. Run `pnpm supabase start` and `pnpm dev`. Open `http://127.0.0.1:3000`, not `localhost`: the login cookie belongs to that address. `next.config.ts` needs `allowedDevOrigins: ['127.0.0.1']`, or Next blocks live reload there ([doc](https://nextjs.org/docs/app/api-reference/config/next-config-js/allowedDevOrigins); reproduced by `stack`).
5. Sign in with the Gmail. Expect `/login?error=denied`, and no Gmail address in `auth.users`.
6. **Control:** set `before_user_created` to `"enabled": false`, restart Supabase and sign in with the Gmail again. It is still refused, now by the token hook, but the Gmail **does** appear in `auth.users`. That proves the signup hook did the work in step 5. Turn it back on.
7. In local Studio, add the Workspace address with snippet A and sign in with it. Expect "This account isn't set up yet". Run snippet C: this is the `hd` value production will see.
8. Run `pnpm supabase db reset` to remove both accounts, and delete the test client in Google.

Part 2 has not been run. It needs Docker and real accounts.

### Test login that cannot exist in production

The app contains **no test login code**. A Playwright file, `e2e/auth.setup.ts`, asks the local Supabase for an admin sign-in link for a sample adult and saves the cookies. I ran the same calls in a script against the real auth server with email login switched off, and the sample adult reached the member page. The Playwright file itself is typechecked but has not run. It waits for a navigation bar, so it needs the real signed-in layout.

Five things keep it out of production:
1. There is no route, button or setting for it in the app.
2. It needs the secret key of the project it signs in to. CI has only the key of the throwaway local stack.
3. The file refuses any address except `http://127.0.0.1:54321`.
4. The sample adult exists only in `supabase/seed.sql`. The GitHub integration does not run seed files on production by default.
5. The token hook still applies. The sample address is not on the production allowlist, so even a valid link gets no session (tested).

Email login stays off in the local configuration too, so nothing in the repo could switch it on by mistake.

## 9. Threats

| Threat | Mitigation |
|---|---|
| Someone takes over an adult's Google account | 2-step verification in Workspace; snippet D |
| Someone takes over a Supabase, Vercel or GitHub login | Two-factor on all; this is the largest remaining risk |
| Lost iPhone | Passcode; sign out everywhere; snippet D |
| Script injection reads the session cookie, which JavaScript can see by design | React escapes text; never render imported or AI text as HTML; allow only `http(s)` in recipe source links; send a Content Security Policy. A strict nonce policy does not work with prerendered pages ([Next](https://nextjs.org/docs/app/guides/content-security-policy)) |
| A pasted recipe link makes our server call something internal (SSRF) | Members only; `ai.md` uses `guarded-fetch` and tested the refusals |
| Hidden instructions in a photo or web page | The model has no tools or household data; a person reviews every draft |
| A malicious package arrives in an update | 3-day cooldown, no secrets in CI, no previews; a budget cap limits AI spending |
| A photo reveals the home location | The resize removes GPS before upload (single layer); no real photos in the repo |
| A forgotten RLS policy | `04_every_table.sql` in CI |
| A settings change in the dashboard | The settings check in section 8 |
| Data loss | Pro backups. Test a restore once: dump production and load it into a throwaway local database ([doc](https://supabase.com/docs/guides/deployment/ci/backups)), then delete both, because they hold the real food records |

## 10. Conflicts and open work

This report follows DECISIONS.md. Still open with other agents:

| Needs | Owner | State |
|---|---|---|
| The first-run setup screens | stack | Drawn in `ux.md` (`#setup`, `#setup-usual`); the `usual_meals` table now exists. Both screens can be skipped |
| The updated `09_person_data.sql` | data-model | Final version, saved on 22 December at 00:09. `data-model` runs its own tests on it with Postgres 17 |

Settled: `10_household.sql` is adopted (DECISIONS.md item 30). `stack` wrote the test in which two phones confirm the same meal at once. It reports 25 passing rounds on Postgres 17, and failures when the locks are removed.

`stack.md` now includes `/not-set-up`, `<PhotoCleanup />` in the signed-in layout, and the `vercel.json` line that turns previews off.

Differences from the brief: supabase-js needs Node 22 or newer, not 20.9. The daily history makes the Free plan a poor fit without a backup job.

`stack` owns the full list of things Dependabot cannot update. From my area it includes the Postgres version, the project's Node version setting in Vercel, and all dashboard settings. AI model ids and prices are covered by `stack`'s `check-pins.mjs`, monthly or by hand. It is never a required check, because a provider's price change would then block every pull request.

## 11. Still unverified
- `before_user_created` on the Free plan: two Supabase pages disagree.
- The `hd` value if jagiello.org is not the primary Workspace domain.
- A real iPhone: large photo batches and memory use.
- Realtime delivery with two phones.
- Photo clean-up against the real Storage API.
- The local stack in Docker, with these login settings and real Google.
- Which pnpm version Vercel picks, and whether Corepack fixes it.
- The complete flow on real Supabase, Google and Vercel.

**Blocked URLs:** none.

## 12. Questions for the owner
1. Is $25/month for Supabase Pro acceptable, or do you prefer Free with your own backup job?
2. Is `jagiello.org` the primary domain of the Workspace, and are there other accounts in it?
3. Keep the food history until you delete it, or delete it automatically after some time?
4. Is a Google sign-in every 30 days acceptable?
5. Which email alias may the app send to Open Food Facts? Without one, barcode lookup stays off and the app asks for a label photo.
