# Stack report

Covers brief updates 1 to 8 and DECISIONS.md. Date: 2026-12-22, just after midnight, US West Coast (08:32 UTC). Database checks ran on data-model's final `schema.sql` of 12-22 00:15:20 local time (sha256 `bb0ee0dc5d6f…`).

Smoke project: `starter/app` (logs in `../logs`, probe scripts in `../scripts`).
Labels: **[ran]** = I executed it here. **[doc]** = current documentation, linked. **[issue]** = a public bug report or pull request, not official documentation. **[judgement]** = my recommendation. **UNVERIFIED** = none of these.
Next.js docs were read from the copy bundled with 16.5.3 (`node_modules/next/dist/docs`); links are the public equivalents.

## 1. Decisions

| Topic | Decision | Reason |
| --- | --- | --- |
| Core | Next 16.5.3, React 19.3.1, TypeScript 7.1.2, Tailwind 4.3.5 | Typecheck, lint, tests and production build pass together [ran] |
| Exceptions to `latest` | **None forced by compatibility** | Three packages are one release behind because of pnpm's 24-hour cooldown (section 2) |
| Node | **26.x** everywhere | [Vercel's default LTS](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions); makes `@types/node` latest (26) correct |
| Package manager | pnpm 12.30.1, pinned in `packageManager` | Pins Node too, through `devEngines.runtime` |
| Lint and format | **Biome only** | ESLint crashes on TypeScript 7 [ran] |
| Rendering | Cache Components + Partial Prefetching + React Compiler on | Scaffolder options; the first two become mandatory in the next major [doc] |
| Data access | **supabase-js + generated types**, no Drizzle | Queries run as the signed-in user, so RLS applies; Drizzle `latest` is still 0.45.4 (1.0 is at rc.6) |
| Live screens (Today, Shopping) | **TanStack Query**, one shared client, plus Supabase Realtime | One-tap updates, undo, retry, offline pause and two phones; 15 component tests pass [ran] |
| Nutrition page | An ordinary server-rendered page. Charts are **plain SVG, no chart library** | Nothing to load on the phone. Recharts would add about 128 KB gzipped (section 5) [ran] |
| All other screens | Server Components for reads, Server Actions for writes | No client cache needed |
| Forms | `useActionState` + zod; plain React state for the recipe/draft editor | No form library in v1 |
| Dates | ISO `YYYY-MM-DD` strings and one small `Intl` helper for server and browser; **no `Temporal`** | Changed from round 1: the build catches a misplaced `new Date()` but not `Temporal.Now` [ran], and iOS Safari has `Temporal` only since 27.3 (2026-12-14, [MDN data](https://github.com/mdn/browser-compat-data)) |
| CI | `pull_request` and `push` only, read-only token, no secrets | Safe for forks and Dependabot (section 6) |
| Updates | **Dependabot on everything**, weekly, 3-day cooldown, no ignore rules | Owner's requirement (section 7) |
| Production migrations | Supabase GitHub integration | GitHub Actions holds no secrets |
| Test login | infra's admin sign-in link, local stack only | No login code in the app, email login off everywhere (section 5) |

## 2. Smoke test results

Final run on a clean copy with no `.env.local`, only the two placeholder variables from the CI file, Node 26.15.1 [ran]:

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass |
| `biome check` | pass |
| `tsc --noEmit` (7.1.2) | pass, also with `--noUncheckedIndexedAccess` |
| `vitest run` | pass, 22 tests in 4 files |
| `next build` (Turbopack) | pass, runs `tsc` 7 itself |
| `playwright test --list` | config, test login and specs load in the right order; **no browser test was run** |
| `two-phones.spec.ts`, `signup-hook.spec.ts` (no browser needed) | pass on a stand-in for the local Supabase stack (section 6) |
| `next start` and `next dev` | both serve `/login` (200) and redirect signed-out `/today` and `/shopping` to it (307) |

**Not tested:** a live Supabase project, Realtime delivery, a real AI call, Google sign-in, a real iPhone or WebKit, a Vercel deployment, and any workflow or Dependabot run on GitHub.

### The three newest versions
Not rerun. At 08:32 UTC on 12-22 none was 24 hours old, so I left the cooldown on.

| Package | Tested | `latest` | Installable from (UTC) |
| --- | --- | --- | --- |
| @supabase/supabase-js | 2.120.1 | 2.121.0 | 12-22 13:10 |
| @ai-sdk/react | 4.0.212 | 4.0.213 | 12-22 20:18 |
| ai | 7.1.16 | 7.1.17 | 12-22 20:24 |

Earlier I type-checked the same code against all three in a separate copy with the guard lifted: pass [ran]. Build and tests on them were not run. `ai` ships almost daily, so expect to sit a release behind.

### Does it fail when it should? [ran]

| Planted mistake | Caught by |
| --- | --- |
| Type error, wrong `href`, one-argument `revalidateTag` | `tsc` and `next build` |
| `cookies()` outside `<Suspense>` | `next build` |
| `useState` in a Server Component | `next build` only (not `tsc`, not Biome) |
| `new Date()`, also inside `todayIn()`, in a prerendered page | `next build` |
| **`Temporal.Now` in a prerendered page** | **Nothing.** The page is frozen at build time |
| 15 mistakes in the date, Today, Shopping and Realtime code, and 3 in the tests' stand-ins for the database and layout (`scripts/mutate.sh`) | All 18 fail at least one test |
| 7 database mistakes, such as a table without RLS or a grant to `anon` | `every_table_test.sql` (section 6) |

### TypeScript 7
- **`next build` type-checks with it.** Next runs the project's own `tsc` by default (`experimental.useTypeScriptCli: true` in `config-shared.js`). [doc](https://nextjs.org/docs/app/api-reference/config/typescript)
- **Typed routes work** in `tsc`, the build and the TS 7 editor server [ran].
- **The Next editor plugin does not run under TS 7.** Hints such as "client hook in a Server Component" (71001) and "invalid route option" (71003) arrive at build time instead of while typing [ran]. Microsoft recommends TS 7 "in scenarios where language server plugins are not required" ([7.0 post](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)).
- **What still needs TS 6:** `typescript-eslint`, and so `eslint-config-next`. ESLint exits with "typescript-eslint does not support TS 7.0" [ran]. Nothing in the chosen stack needs it.

### Scaffolder clean-up
`create-next-app@16.5.3` wrote `typescript ^5`, `@types/node ^20`, Biome 2.4.2 and Tailwind 4.3.3. Right after scaffolding [ran]:
- Bump the versions and run `biome migrate --write`.
- Point `$schema` in `biome.json` at `./node_modules/@biomejs/biome/configuration_schema.json`, so no version is pinned there.
- Delete the demo SVGs in `public/`; they fail Biome's accessibility rule.
- Run `pnpm format` after every `shadcn add`; its files fail the format check.

### package.json
```json
{
  "name": "app",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "typegen": "next typegen",
    "typecheck": "next typegen && tsc --noEmit",
    "lint": "biome check",
    "format": "biome check --write",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test"
  },
  "dependencies": {
    "@ai-sdk/react": "4.0.212",
    "@base-ui/react": "1.10.0",
    "@supabase/ssr": "0.12.7",
    "@supabase/supabase-js": "2.120.1",
    "@tanstack/react-query": "5.108.9",
    "ai": "7.1.16",
    "class-variance-authority": "0.7.1",
    "cn": "0.5.2",
    "lucide-react": "1.94.0",
    "next": "16.5.3",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "server-only": "0.0.1",
    "shadcn": "4.24.1",
    "tw-animate-css": "1.5.0",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@biomejs/biome": "2.6.11",
    "@playwright/test": "1.66.1",
    "@tailwindcss/turbopack": "4.3.5",
    "@testing-library/dom": "10.4.2",
    "@testing-library/react": "16.3.3",
    "@testing-library/user-event": "14.6.15",
    "@types/node": "26.6.12",
    "@types/react": "19.3.4",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.3.1",
    "babel-plugin-react-compiler": "1.0.0",
    "jsdom": "31.3.0",
    "supabase": "3.7.0",
    "tailwindcss": "4.3.5",
    "typescript": "7.1.2",
    "vitest": "5.1.2"
  },
  "packageManager": "pnpm@12.30.1",
  "engines": { "node": "26.x" },
  "devEngines": {
    "runtime": { "name": "node", "version": "^26.0.0", "onFail": "download" }
  }
}
```

`pnpm-workspace.yaml`:
```yaml
minimumReleaseAge: 1440        # pnpm's default, explicit so it fails instead of falling back
minimumReleaseAgeStrict: true
savePrefix: ""                 # exact versions
allowBuilds: { sharp: false, unrs-resolver: false }
permissions: { ai: { skills: false } }  # `ai` ships an agent skill; pnpm asks before linking it
```
- pnpm refuses versions younger than 24 hours. Without the explicit setting it silently picks an older one. [doc](https://pnpm.io/settings/dependency-resolution)
- Do not add `frozenLockfile: true`: it makes every Dependabot update fail ([issue](https://github.com/dependabot/dependabot-core/issues/16744)).
- Leave `trustPolicy` at its default (off). `no-downgrade` rejected `@vercel/oidc`, `@vercel/cli-config` and `@vercel/cli-exec` (pulled in by `ai`) [ran]. It looks like a change in their publishing pipeline, not a takeover, but I cannot prove it.

## 3. Next 16 differences this app will touch

- **`proxy.ts`, not `middleware.ts`.** Lives in `src/`, exports `proxy`, Node runtime only. [doc](https://nextjs.org/docs/app/guides/upgrading/version-16)
- **Proxy is not the security boundary.** Server Actions are POSTs to the page they are used on, and a matcher change can drop coverage. Check the user in every action and route. [doc](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)
- **Cache Components:** nothing is cached unless marked `'use cache'`. Reading cookies, params or the database must sit inside `<Suspense>` or the build fails. [doc](https://nextjs.org/docs/app/getting-started/caching)
- **Session reads cannot use plain `'use cache'`.** For two users, start with no caching. [doc](https://nextjs.org/docs/app/guides/authentication-with-cache-components)
- **Async only:** `await cookies()`, `headers()`, `params`, `searchParams`. Generated `PageProps<'/recipes/[id]'>` types need no import.
- **After a write:** `refresh()` for uncached data, `updateTag()` for cached data. `revalidateTag` now needs a second argument. [doc](https://nextjs.org/docs/app/guides/server-actions)
- **Server Actions run one at a time per client**, and nothing retries a failed one, so they do not suit one-tap screens on a weak connection. [doc](https://nextjs.org/docs/app/guides/server-actions)
- **Upload limits:** Server Action body 1 MB; Vercel function body 4.5 MB; proxy buffers 10 MB. [Next](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions), [Vercel](https://vercel.com/docs/functions/limitations)
- **Turbopack is the default** for dev and build. Tailwind loads through `@tailwindcss/turbopack` in `next.config.ts`, with no PostCSS file. [doc](https://nextjs.org/docs/app/getting-started/css)
- **React Compiler** is stable but off by default; needs `babel-plugin-react-compiler`. Skip manual `useMemo`/`useCallback`.
- **Private photos:** show them through infra's `/photos/[id]/[size]` route with `unoptimized` or a plain `<img>`. No `remotePatterns` entry is needed; I removed it from the smoke app.
- **Linting:** `next lint` is gone and `next build` no longer lints. CI must run it.
- **`AGENTS.md`:** `next dev` maintains a block pointing agents to the bundled docs. Commit it.

## 4. What the framework requires of the other agents

**Auth (infra)**
- Use infra's `proxy.ts`, not the one in my smoke app. Mine sends a signed-out `POST /api/import` to `/login` (307); infra's answers 401.
- Verify with `supabase.auth.getClaims()`, never `getSession()`, on the server. [doc](https://supabase.com/docs/guides/auth/server-side/creating-a-client)

**Data (data-model)**
- Generated types live in `src/lib/supabase/database.types.ts`.
- One-tap writes go through functions that are safe to run twice (section 5). `replace_meal` already is.
- **Solved: a tap on an outdated screen can no longer record the wrong dish.** `confirm_meal`, `replace_meal`, `cancel_meal`, `cancel_for_eater` and `record_intake` now take `p_expected`: the meal as the phone showed it (`recipe_id`, `title`, `date`, `slot`). Date and slot matter because two dinners that trade places keep their ids. Seven cases checked with `smoke/pgcheck/stale-taps.mjs` [ran].
- Realtime publishes `shopping_items`, `shopping_lists`, `planned_meals`, `planned_meal_eaters` and `intake_meals` . The list in `live-query.tsx` matches it; change both together.
- `households.timezone` should default to `America/Los_Angeles`. Every record stores its own local `date`.

**AI (ai-pipeline)**
- AI SDK 7 is ESM-only and needs Node 22+. `streamText` + `Output.object` + `useObject` compile and build here.
- Keep every model ID in one file, `src/features/import/models.ts` (the smoke app now has ai-pipeline's version). `scripts/check-pins.mjs` checks ids and prices; it replaces ai-pipeline's `check-models.ts`.
- The route receives only the photo id; the phone uploads straight to Storage.

**UI (ux-layout)**
- `shadcn init` defaults to **Base UI**, not Radix, and uses shadcn's own `cn` package.
- Its `globals.css` contains `--font-sans: var(--font-sans)` while the scaffold defines `--font-geist-sans`. Rename the variable in `layout.tsx`, or the font probably will not apply (seen in the files, not checked in a browser).
- Live screens need two messages: "Not saved. Check the connection and try again." and "This meal was just changed on the other phone."
- The starter's Today screen follows DECISIONS 36: **Replace is the main action**, "Something was different" is a small closed section, and nothing asks whether a meal was eaten. After a change it offers Undo.

## 5. Recommendations in more detail

### Live screens: Today and Shopping
**Yes, TanStack Query covers the Today screen, with the same pattern as the shopping list.** Shared code: `src/lib/live-query.tsx` (93 lines). Per screen: `use-meals.ts`, `use-shopping-list.ts`.

**"Tested" means against a fake database in Vitest that already follows the rule below.** The database calls in both hooks are stand-ins. When the generated types arrive, replace them with data-model's functions:

| Tap | Stand-in | Real call |
| --- | --- | --- |
| Replace | `change_meal` | `replace_meal` |
| Eaten elsewhere | `change_meal` | `cancel_meal`, or `cancel_for_eater` for one person |
| **Undo either of them** | `change_meal` | **`save_plan`**, not `replace_meal` (see below) |
| Ate less, more or something else | none | `record_intake`; `confirm_meal` and `unconfirm_meal` set and take back "as planned" |
| Check off an item | a plain update of `checked` | `check_item`. A plain update would skip the stock. It does not turn a suggested shop into the usual one |
| Move an item to another shop | none | `move_item`. It also remembers the shop for next time; a plain update would not |
| Show the list | a plain read of `shopping_items` | the view `shopping_lines`: every line has a shop, and `is_suggested_store` marks a suggested one |
| Open the app | none | `settle_past_meals` (see below) |

- **Nobody has to tap anything for an ordinary meal.** `day_totals` counts it as eaten once the day is over (DECISIONS 36e) and says so in `assumed`; no record is written [ran, `smoke/pgcheck/past.mjs`].
- **Call `settle_past_meals()` when the app opens**, from a small client component in `(app)/layout.tsx`, and again when `useToday` moves to a new date, because the page may stay open overnight. It takes the ingredients of past meals from stock, once. It returns a number, not a word; above 0, refetch.
- **`home_check` also writes**, because it settles past meals first. Call it with a normal `rpc()`, never with `{ get: true }`.
- **Undo must send every linked meal.** Before the change, keep the full plan of that meal and of the meals tied to it through leftovers. Undo sends them all to `save_plan`, each with `expected` = what the screen shows now (for a cancelled meal, `status: "cancelled"`). Checked with `smoke/pgcheck/undo.mjs` [ran]:

  | Undo through | Dinner with leftovers replaced | Leftover meal replaced | Dinner cancelled |
  | --- | --- | --- | --- |
  | `replace_meal` | dish is back, **leftover link lost** | dish is back, **the dinner before stays at the smaller amount** | refused (`cancelled`) |
  | `save_plan` with the linked meals | restored | restored | restored |

  - If the other phone changed the meal in between, undo is refused and the newer dish stays.
  - It also works for a past meal nobody recorded: the stock returns to exactly what it was, after a replacement and after a cancellation [ran, `past.mjs`].
  - A "Not this for a while" note saved with the replacement survives undo. Delete it by its id as well.
- **Results.** These functions return a word:

  | Meaning | Words |
  | --- | --- |
  | Done | `saved`, `replaced`, `confirmed`, `recorded`, `created`, `planned` (after undo), `already`, and `cancelled` from the two cancel functions or from undo (the meal was a cancelled one) |
  | Nothing was written: show a message and refetch | `changed_by_someone_else`, `already_eaten`, `person_is_away`, `not_found`, `not_a_member`, and `cancelled` from any other function |
  | Undo kept a record someone typed in, so the meal still counts as eaten: refetch | `still_eaten` |
  | The setup was saved before, for example by a retry: refetch and carry on | `already_set_up` |

- **`p_expected`:** build it with `seenJson()` from the meal on screen. In `save_plan`, a meal that already exists needs its own `expected` when it moves or changes its dish. My stand-in sends only the recipe id.
- **Errors:** a write Postgres refuses (for example `P0002` not found or `23505` slot taken) is not retried, because repeating it cannot help. Network failures are retried [ran].
- **Zod shapes:** `schema/plan.ts` has them for plans, records and setup, and `schema/rpc.ts` turns all shapes into the JSON the functions read. Use both instead of writing JSON by hand.

| Need | How | Tested [ran] |
| --- | --- | --- |
| Tap shows at once | Optimistic cache update | yes |
| Weak connection | 3 retries; writes wait while offline | yes, also after leaving the screen |
| Taps stay in order | One write queue per screen (`scope`) | yes. Round 1 lacked this: a retried "check" could land after the "uncheck" |
| Write succeeded but the reply was lost | The repeated write is accepted as already done | yes |
| Undo | The same kind of write in reverse, offered after a saved change, once | yes, also when the other phone was faster |
| Other phone changed something | A Realtime event triggers a refetch. `save_plan` sends several events, so they are collected for 250 ms and cause one refetch | yes, with simulated events |
| No food data in Realtime events | Each subscription asks for the row id only | yes, the request; what the server sends is UNVERIFIED |
| Phone was asleep | Refetch on return to the tab and on each Realtime connect | no |
| Final failure | Screen returns to the real state and shows a message | yes for the state, message not asserted |

**Two people editing the same meal.** Each write sends the meal the person was looking at.
- Same dish: the last tap wins, and both phones show it.
- The other phone already replaced the dish: nothing changes, and the screen says so. Otherwise one person's choice would silently overwrite the other's.
- The database function must check in this order: already in the target state, return success; expected dish matches, apply; otherwise return "changed". No version column is needed.

**Rules**
- One query client in the signed-in layout. A client per screen loses offline taps when the person switches screens [ran].
- A live screen uses TanStack Query for all its reads and writes. Do not mix in Server Actions: `refresh()` does not update the client cache. The smoke app's "add item" form still breaks this rule, because it is there to exercise Server Actions; build the real one as a mutation.
- Pending taps are lost if the tab is closed. That fits the "website only" answer.
- **Subscribe with `select: ["id"]`.** All five published tables have an `id`, so events carry nothing else. `live-query.tsx` lists the published tables; a table that is not on the list fails the typecheck. ([doc on `select`](https://supabase.com/docs/guides/realtime/postgres-changes))
- Use `postgres_changes`. Supabase recommends Broadcast for scale ([doc](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes)); two phones do not need the extra triggers and policies.

Sources: [mutation scopes, retry, offline order](https://tanstack.com/query/latest/docs/framework/react/guides/mutations).

### "Today"
```ts
// src/lib/dates.ts, used on the server and in the browser
export function todayIn(timeZone: string, now = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
```
1. **Server:** `await connection()`, then `todayIn(household.timezone)`, inside `<Suspense>`. If `connection()` is missing, the build fails [ran].
2. **Browser:** `useToday(serverToday, timeZone)` starts from the server's date, so hydration matches. It then updates after mount, on return to the tab, and every minute, so an open page moves on at midnight.
3. **Always pass the household zone**, never the phone's.
4. **Plan ranges** use `addDays()` on calendar dates, never 24-hour steps.

Tests in `src/lib/dates.test.ts` and `today.test.tsx`, passing with the machine set to UTC, Los Angeles and Tokyo [ran]:

| Case | Instant (UTC) | Household date |
| --- | --- | --- |
| 21:30 on a winter evening | 2026-12-22 05:30 | 2026-12-21 |
| 23:30, evening before clocks go forward | 2027-03-14 07:30 | 2027-03-13 |
| 00:30, night after clocks went forward | 2027-03-15 07:30 | 2027-03-15 |
| 00:30, the day clocks go back | 2027-11-07 07:30 | 2027-11-07 |
| 23:30, the day clocks went back | 2027-11-08 07:30 | 2027-11-07 |
| Plan ranges across both changes and New Year | | every date exactly once |
| Page rendered before midnight, hydrated after | | no mismatch, then the new date |

A fixed UTC-8 or UTC-7 offset fails two of these each.

**Travel:** changing the household zone changes only what "today" means from then on. Records keep the `date` they were saved with, because it is stored and never derived from a timestamp.

### Nutrition page
DECISIONS 36 puts all numbers on one page that people open when they want to.
- **An ordinary Server Component**, reading `day_totals`. Person, week and month are links that change the address, so the page needs no TanStack Query, no Realtime and no client state.
- **Plain SVG is enough** [judgement]: the page needs bars per day and one target line. An SVG drawn on the server is part of the HTML.

| | Added to the page (gzipped) | New dependency |
| --- | --- | --- |
| SVG, one month of bars with a target line | 0.8 KB of HTML plus Next's own copy of it in the page data, no JavaScript | none, so nothing extra for Dependabot |
| Recharts 3.11.3, a bar chart with axes and tooltip | about 128 KB of JavaScript on top of React | 1 direct; the `npm` entry would cover it |

  Measured with esbuild, minified, against a React-only page (`smoke/chartsize`) [ran]. shadcn's chart component is built on Recharts ([doc](https://ui.shadcn.com/docs/components/chart)), so do not add it either.
- Hover text does not work on a phone. List the days with their numbers under the chart; that also serves screen readers.
- Show estimated and assumed days with a different fill and say so in words, not by colour alone.
- Reconsider a library only if someone wants zooming or dragging in a chart.

### Other choices
- **Biome over ESLint.** ESLint would mean aliasing `typescript` to version 6. Cost: no typescript-eslint rules.
- **supabase-js over Drizzle** [judgement]. Drizzle connects straight to Postgres, so RLS needs extra per-request setup, and it adds a second schema definition. Writes that touch several tables go through `security invoker` Postgres functions called with `rpc()`, because supabase-js has no client-side transactions.
- **Forms.** The recipe editor recalculates its closed Nutrition section from every field, and an import draft arrives field by field, so plain state is the natural fit. React Hook Form's `watch` is on React's list of [APIs incompatible with the compiler](https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library).

**Test layers**

| Layer | Tool | Covers |
| --- | --- | --- |
| Pure logic (largest) | Vitest | Portioning, macro sums, unit conversion, aisle grouping, dates |
| Client components | Vitest + Testing Library | Today (replace, eaten elsewhere, undo), shopping list, draft review |
| Database | pgTAP through `supabase test db` | RLS, SQL functions (also: an unchanged past meal counts as eaten, a later correction wins), and `every_table_test.sql` (infra's `04_every_table.sql`) |
| End to end (few) | Playwright, WebKit, iPhone profile | Sign-in gate, signup hook refuses outsiders, two phones acting at once, plan the next days, replace a meal and undo it, check off items |

- Async Server Components are not supported in Vitest; cover them end to end. [doc](https://nextjs.org/docs/app/guides/testing/vitest)
- **End-to-end login** is infra's design: `e2e/auth.setup.ts` asks the local Supabase for an admin sign-in link for the sample adult in `supabase/seed.sql`, then saves the cookies for the other tests. The app contains no test login, and email login stays off everywhere.
  - It refuses any Supabase address except `http://127.0.0.1:54321`.
  - `playwright.config.ts` runs it first; `login.spec.ts` and infra's `signup-hook.spec.ts` run without the saved login.
  - Check page content, not only the URL: Next can stream a page before it redirects (infra's finding).
  - **Locally, open `http://127.0.0.1:3000`, not `localhost`** (infra: the login cookie belongs to one of the two). `next dev` blocks its live reload at that address unless `next.config.ts` has `allowedDevOrigins: ["127.0.0.1"]`. Reproduced, and fixed with that line [ran].
  - infra ran the same calls against a real auth server. The Playwright files are type-checked and listed only.
- **Seeds and fixtures use sample people and round, made-up targets.** The repo is public.

## 6. CI (GitHub Actions)

Passes `actionlint` and the published workflow schema; the `check` job's commands pass locally [ran]. **None of it has run on GitHub**, and `database` and `e2e` were not run as jobs (they need Docker).
```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]

# Safe for pull requests from forks and from Dependabot: a read-only token and no secrets.
# Never switch this to pull_request_target.
permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    runs-on: ubuntu-latest
    env: # placeholders, not secrets
      NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:54321
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ci-placeholder
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1 # v3.2.0
        with:
          cache: true
          require-lockfile: true
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build

  database:
    runs-on: ubuntu-latest
    env: # any text; the local Supabase config only checks that they are set
      LOCAL_GOOGLE_CLIENT_ID: ci-placeholder
      LOCAL_GOOGLE_SECRET: ci-placeholder
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1 # v3.2.0
        with:
          cache: true
          require-lockfile: true
      - run: pnpm supabase config validate --resolve-env
      - run: pnpm supabase db start # replays every migration on an empty database
      - run: pnpm supabase test db # includes the check that anon can reach nothing
      - run: pnpm supabase gen types > src/lib/supabase/database.types.ts
      - run: git diff --exit-code src/lib/supabase/database.types.ts

  e2e:
    runs-on: ubuntu-latest
    env: # any text; the local Supabase config only checks that they are set
      LOCAL_GOOGLE_CLIENT_ID: ci-placeholder
      LOCAL_GOOGLE_SECRET: ci-placeholder
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1 # v3.2.0
        with:
          cache: true
          require-lockfile: true
      - run: pnpm supabase start # local stack with the sample adult from supabase/seed.sql
      - run: scripts/local-env.sh # points the app and the test login at the local stack
      - run: pnpm build
      - run: pnpm playwright install --with-deps webkit
      - run: pnpm test:e2e
```
**Why it is safe for pull requests from forks**
- `pull_request` only, never `pull_request_target`. Read-only token, no secrets; the two variables are placeholders.
- The `e2e` job uses a secret key, but not a stored one: the local Supabase prints it, and it opens only the throwaway database on the CI machine.
- `LOCAL_GOOGLE_CLIENT_ID` and `LOCAL_GOOGLE_SECRET` are dummy text. infra's local config refers to them, and the strict check fails when they are missing.
- Dependabot's pull requests also get a read-only token and no Actions secrets ([doc](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-on-actions)). CI passes without any, so they are tested like every other change.
- Actions are pinned to a full commit. I read each commit from the action's own repository with `git ls-remote`.
- The Supabase CLI comes from `package.json`, so `supabase/setup-cli` is not needed.

**Database check on every pull request.** infra's `04_every_table.sql` is wrapped as `supabase/tests/database/every_table_test.sql`, so `supabase test db` runs it with no extra CI step. It fails and names the table when the query returns any row.
- It passes on data-model's current schema and fails on all 7 mistakes I planted: no RLS, RLS without a policy, a grant to `anon`, a view that skips RLS, a function `anon` can call, `security definer` in `public`, a policy for everybody [ran].
- Those runs used an in-process Postgres (PGlite) with pgTAP and data-model's schema alone. The bare query also returns zero rows on a real Postgres 17 with all migrations below [ran]. Not run through the Supabase CLI.

**Migration order** (infra's): `01_auth_gate`, `schema.sql`, `03_storage`, `08_photo_cleanup`, `09_person_data`, `10_household`, then `07_test_user` as `seed.sql`. They apply cleanly in this order [ran]. Any later file that adds public functions must come after `schema.sql`, because that file resets function access.

**Two phones at the same moment** (`e2e/two-phones.spec.ts`, 25 rounds each). Two sessions of the sample adult act together:
- **Both confirm the same meal:** one gets `confirmed`, the other `already`. Stock goes down once, with one history record.
- **One confirms, the other replaces the dish:** only one wins, and the other is told. Both orders occurred (16 and 9 of 25).
- Both tests pass, and both fail when the database locks are taken out [ran]. Without only the household lock they still pass, because the row locks also protect the meal.
- They ran with the real supabase-js 2.120.1, PostgREST 14.18, Postgres 17.12 and infra's auth server, started by `smoke/pg17/stack.mjs` without Docker. The gateway in front of them was a small stand-in, and so were the storage tables.
- The test plans its meals in the year 2101. In the final schema a meal takes nothing from food that was counted after it, so with the earlier dates in 2001 the stock did not move and the test failed.
- **Both phones open the app the morning after**, and **one opens it while the other records the meal:** the ingredients leave the stock once, in 25 rounds each; both fail without the locks [ran]. This is a separate probe, `smoke/probe/e2e/app-opens.spec.ts`, not part of the starter.
- In CI they run in the `e2e` job, after the test login, because a second sign-in link for the same person cancels the first.

**Config check.** `supabase config validate --resolve-env` needs no Docker. With infra's login settings it passes, and it fails on a misspelled hook name or a missing variable [ran].

**`scripts/local-env.sh`** writes the local address and keys to two gitignored files: `.env.local` for the app, without the secret key, and `e2e/.env` for the test login. Same script in CI and on a laptop. It replaces only its own two lines in `.env.local`, so other values there survive. Tested with stand-in CLI output [ran].

**Order of adding jobs:** `check` in the first commit, `database` with the first migration, `e2e` with the test login. Make each one required only once it exists.
- `e2e`, and probably `database`, need the migration that creates the one household. infra wrote it (`10_household.sql`); data-model still has to confirm it. Without it the seed stops with an error on purpose.

**Production migrations:** no CI step. The Supabase GitHub integration applies new files from `supabase/migrations` when `main` changes ([doc](https://supabase.com/docs/guides/deployment/branching/github-integration)).
- It starts together with the Vercel deploy, so **every migration must also work with the previous app version**: add first, remove in a later merge.
- Each file runs in one transaction, so `create index concurrently` is not possible there (same doc).
- Exclude `database.types.ts` from Biome formatting, or the diff check in `database` will always fail.

## 7. Dependency updates: Dependabot

### `.github/dependabot.yml`, for the first scaffold commit
Valid against the published schema [ran]; Dependabot itself has not run it. Options checked against GitHub's [reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference).
```yaml
# Dependabot keeps every dependency current. No `ignore` rules, on purpose.
# When a new kind of manifest is added (Dockerfile, devcontainer.json, ...), add its ecosystem here
# in the same pull request. What Dependabot cannot update is listed in scripts/check-pins.mjs.
version: 2

updates:
  # All npm packages, production and development. "npm" is also the value for pnpm.
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "06:00"
      timezone: America/Los_Angeles
    # The default of 5 would hide pending updates. This is far above the number of direct dependencies.
    open-pull-requests-limit: 100
    # Version updates wait 3 days; security updates never wait. Longer than pnpm's own 1-day rule, so
    # the two do not conflict.
    cooldown:
      default-days: 3
    # A package joins the first group that matches. Each pull request lists everything it contains.
    groups:
      # Released together: these take major versions in the same pull request too.
      next-react:
        patterns:
          - next
          - "@next/*"
          - react
          - react-dom
          - "@types/react"
          - "@types/react-dom"
          - babel-plugin-react-compiler
      ai-sdk:
        patterns:
          - ai
          - "@ai-sdk/*"
      supabase:
        patterns:
          - supabase
          - "@supabase/*"
      tailwind:
        patterns:
          - tailwindcss
          - "@tailwindcss/*"
      # Everything else. Major versions are left out here, so each one gets its own pull request.
      minor-and-patch:
        patterns: ["*"]
        update-types: [minor, patch]
      # Security updates have a fixed limit of 10 open pull requests. One group keeps us below it.
      security:
        applies-to: security-updates
        patterns: ["*"]

  # Actions used in .github/workflows.
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "06:00"
      timezone: America/Los_Angeles
    open-pull-requests-limit: 100
    cooldown:
      default-days: 3
    groups:
      actions:
        patterns: ["*"]
        update-types: [minor, patch]
```

### What it covers

| Dependencies | Version updates | Security updates |
| --- | --- | --- |
| Direct npm packages, production and development | yes | yes |
| Transitive npm packages | **no.** GitHub offers this for bundler, pip, composer, cargo, gomod and uv, not for npm or pnpm; `dependency-type: all` adds nothing here ([reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)) | yes, from the lockfile |
| GitHub Actions | yes | **no while pinned to a commit** ([doc](https://docs.github.com/en/actions/reference/security/secure-use)); the weekly version update brings the fix |

- **Other ecosystems:** none. Rule for `AGENTS.md`: whoever adds a new kind of manifest, such as a Dockerfile or dev container, adds its ecosystem in the same pull request.
- **Transitive packages, second path:** once a month run `pnpm update --depth Infinity --lockfile-only`. On a lockfile resolved as of 90 days ago it moved 98 packages and passed the frozen install [ran]. It also raises the Node version in `devEngines` to the newest 26.x.
- **Actions, possible upgrade:** GitHub's new `actions.lock` file keeps readable version tags, so alerts work, and locks the commits; Dependabot updates it in the same pull request ([doc](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles)). The how-to page is labelled "GitHub Enterprise Cloud". UNVERIFIED for a free public repo. Try `gh actions-lock` once the repo exists; if it works, prefer it.

### Nothing hidden
- **Limit:** the default stops at 5 open pull requests. 100 is above the number of direct dependencies (32 npm packages).
- **Security limit:** fixed at 10 and not configurable. One security group keeps us at one pull request.
- **Groups** list every package they contain. Major versions outside the four "released together" groups come one by one.
- **Pausing:** Dependabot stops if its pull requests are ignored for 90 days and shows a banner ([doc](https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-updates-stopped)).
- **`@types/node` 27 or 28** will arrive as a major update before Node itself moves. Leave that pull request open until Node changes; do not add an ignore rule.

### Cooldown: 3 days in Dependabot, 1 day in pnpm
- Version updates are at least 3 days old, so they clear pnpm's rule. I replayed Dependabot's own update commands (taken from its source) on this lockfile for next and react: the frozen install passed under the strict rule [ran].
- Dependabot proposes the newest version older than 3 days, so daily releases of `ai` do not block it (its source, `filter_by_cooldown`).
- **Security updates skip the cooldown but not pnpm's 1-day rule.** CI then fails with "minimum release age" until the version is a day old. Rerun it the next day, or for an urgent fix add the exact version to `minimumReleaseAgeExclude`.

### A bug to watch: pinned pnpm 12
**Every npm job fails** if Dependabot cannot download the pinned pnpm version ([issue](https://github.com/dependabot/dependabot-core/issues/17187), open). Its image contains 12.22.0; we pin 12.30.1.
- Cause, according to a Microsoft fix: older Node ignores Dependabot's proxy, and pnpm 12 needs it for the download. Node 22.21 works ([pull request](https://github.com/microsoft/vscode-containers/pull/676)); Dependabot's own fix says the same of Node 24 ([pull request](https://github.com/dependabot/dependabot-core/pull/16170)).
- Dependabot uses the Node version our `package.json` asks for, so **Node 26 should avoid the bug.** It is an inference from their cases, not a test of ours. Evidence: [vscode-azure](https://github.com/microsoft/vscode-azure/pulls) pins pnpm 12.23.0 with Node 24.15 and still received Dependabot pull requests on 12-07 and 12-10.
- **Check the first run** (Insights > Dependency graph > Dependabot). If it fails, pin the version named in Dependabot's [Dockerfile](https://github.com/dependabot/dependabot-core/blob/main/npm_and_yarn/Dockerfile) at that time (12.22.0 today) until the bug is closed.
- A second open bug: a security update for a transitive package can end green with "No update possible" ([issue](https://github.com/dependabot/dependabot-core/issues/17369)). On pnpm 12.30.1 the same commands did move one test package [ran]. If an alert stays open, run the monthly command above.

### Repository settings
1. Settings > Advanced Security: dependency graph, Dependabot alerts, security updates and grouped security updates **on**. Also malware alerts for npm, if the page offers a switch (I found the [feature](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-malware-alerts), not where it is turned on).
2. Same page: secret scanning and **push protection on**. Push protection for a repository is off by default ([doc](https://docs.github.com/en/code-security/concepts/secret-security/about-push-protection)).
3. Settings > Actions ([doc](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)): default token read-only; approval required for **all external contributors**; require actions pinned to a full commit.
4. Ruleset for `main`: pull request required with **0 approvals** (otherwise auto-merge waits forever), force pushes blocked, required checks `check`, `database`, `e2e` (each once it exists).
5. Settings > General: "Allow auto-merge" on, when the next step is adopted.

### Auto-merge
**Recommendation: yes for minor and patch updates, but only once `e2e` is a required check.** Until then a person merges. A merge to `main` is a production deploy.
- **Do not commit this workflow before the ruleset exists.** Auto-merge waits only for *required* checks; without any, there is nothing to hold an untested update back.
- Excluded, left for a person: major versions, and anything below 1.0, where a minor version may break. That includes `@supabase/ssr`, and so any Supabase group that contains it.
- It needs its own workflow with write permission; CI stays read-only. GitHub documents this pattern for Dependabot on `pull_request` ([doc](https://docs.github.com/en/code-security/tutorials/secure-your-dependencies/automate-dependabot-with-actions)). A fork's pull request cannot use it: the job runs only for Dependabot, and forks get a read-only token.
- Merges made this way do not start the CI run on `main` ([doc](https://docs.github.com/en/actions/concepts/security/github_token)). Two updates merged the same day are first tested together on the next pull request.

`.github/workflows/dependabot-auto-merge.yml` (valid syntax; I tested the rule on 9 sample inputs, not on GitHub):
```yaml
name: Dependabot auto-merge
on: pull_request

permissions: {}

jobs:
  auto-merge:
    if: github.event.pull_request.user.login == 'dependabot[bot]'
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write
    steps:
      - id: meta
        uses: dependabot/fetch-metadata@25dd0e34f4fe68f24cc83900b1fe3fe149efef98 # v3.1.0
      # Minor and patch updates only, and nothing below 1.0, where a minor version may break.
      - name: Merge when the required checks pass
        env:
          DEPS: ${{ steps.meta.outputs.updated-dependencies-json }}
          PR_URL: ${{ github.event.pull_request.html_url }}
          GH_TOKEN: ${{ github.token }}
        run: |
          if jq -e 'length > 0 and all(.[];
              (.updateType | IN("version-update:semver-minor", "version-update:semver-patch"))
              and (.newVersion | test("^v?[1-9]")))' <<< "$DEPS"; then
            gh pr merge --auto --squash "$PR_URL"
          else
            echo "Left for a person to review."
          fi
```

### Pinned things Dependabot cannot update

| Pinned | Where | Other update path |
| --- | --- | --- |
| pnpm | `packageManager` ([request open since 2022](https://github.com/dependabot/dependabot-core/issues/4830)) | `pnpm self-update` [ran]. Reminder: monthly pin check |
| Node 26.x | `engines`, `devEngines`, exact version in the lockfile | `pnpm update node` [ran]. A new major: change both fields and Vercel's setting together. Reminder: monthly pin check |
| AI model IDs | `src/features/import/models.ts` | The pin check fails when a model leaves the AI Gateway or its price changes. Newer models go through ai-pipeline's evaluation first |
| Postgres major | `major_version` in `supabase/config.jsonc`, and production | Upgrade in the Supabase dashboard, then change the number. Look twice a year |
| Copied shadcn components | `src/components/ui/` | `pnpm shadcn add <name> --diff` shows upstream changes [ran]. Look when Dependabot updates `shadcn` or `@base-ui/react` |
| Transitive npm packages | `pnpm-lock.yaml` | Monthly refresh, above |
| Food reference data, if committed | data-model's seed | Import a newer release by hand |

**Not pinned separately, so already covered:** the Supabase CLI (a dev dependency), Playwright's browsers (follow `@playwright/test`), the Biome schema (points to the installed package), the CI machine (`ubuntu-latest`).

**Monthly pin check:** `scripts/check-pins.mjs` (61 lines, read-only) compares pnpm, Node, and the model IDs and prices with their public sources, ignoring releases younger than 3 days. It passes now and reports each of the four when I plant a wrong value [ran]. `.github/workflows/pins.yml` runs it on the first of each month, or by hand. It never runs on a pull request, so a price change cannot block one; do not make it a required check.
- **Expect it to be red most months**, because pnpm and Node release often. It is the reminder to run `pnpm self-update`, `pnpm update node` and the transitive refresh in one pull request.
- If pnpm is held back for the Dependabot bug, it stays red until that ends.
- GitHub turns off scheduled workflows after 60 days without activity in the repo ([doc](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)).

## 8. Folder structure
```
.github/                   dependabot.yml, workflows/{ci,pins}.yml; dependabot-auto-merge.yml later (section 7)
scripts/                   check-pins.mjs, local-env.sh
vercel.json                previews off, region sfo1
.env.example               variable names with empty values
src/
  proxy.ts                 session refresh and redirect only (infra)
  app/                     routes; thin files that compose features
    (app)/  today/ plan/ recipes/ products/ shopping/ stock/ nutrition/ people/ setup/
            layout.tsx     the one query client for live screens, <PhotoCleanup />, and the call to settle_past_meals
    login/  not-set-up/  auth/callback/  api/import/  photos/[id]/[size]/
  features/                one folder per area: UI, actions, queries, schema, tests together
    today/ planning/ intake/ nutrition/ recipes/ products/ shopping/ stock/ import/ eaters/
  domain/                  pure functions: macros, portioning, units (no React, no Supabase)
  components/              photo-cleanup.tsx; ui/ is shadcn output
  lib/                     supabase/{client,server,job}.ts, auth.ts, env.ts,
                           dates.ts, use-today.ts, live-query.tsx, upload-photo.ts, photo-cleanup.ts
supabase/                  config.jsonc, migrations/, seed.sql (sample adult), tests/database/
e2e/                       auth.setup.ts, local.ts, specs
```
Rules: `app` imports `features`; `features` import `domain` and `lib`; features do not import each other's internals. A normal feature has `queries.ts` (server-only reads) and `actions.ts` (writes that check the user first). `today` and `shopping` have one hook each instead.

### Scaffold: start from the smoke app, then add infra's files
Copy from `infra/`. infra's version wins over my stand-ins.

| infra file | Note |
| --- | --- |
| `ts/src/proxy.ts`, `lib/env.ts`, `lib/auth.ts`, `lib/supabase/{client,server,job}.ts` | Delete my `lib/supabase/proxy.ts`. Add the `<Database>` type to the three clients |
| `ts/src/app/login/`, `auth/callback/`, `not-set-up/`, `photos/` | With typed routes, `actions.ts` needs `redirect(data.url as Route)`; without it the typecheck fails [ran] |
| `ts/src/lib/photo-cleanup.ts`, `lib/upload-photo.ts`, `components/photo-cleanup.tsx` | **Mount `<PhotoCleanup />` in `(app)/layout.tsx`.** Without it, old import photos are never deleted, and nothing looks broken |
| `config/config.auth.jsonc` | The login part of `supabase/config.jsonc` |
| `sql/` and data-model's `schema.sql` | `supabase/migrations/`, in the order given in section 6 |

- **`OPEN_FOOD_FACTS_CONTACT`** is the one extra variable: server only, optional, set in Vercel Production and `.env.local`, not in CI. `.env.example` lists it empty. Do not add it to the required values in `lib/env.ts`; the app must build and run without it. The scaffold's `.gitignore` hides every `.env*` file, so I added `!.env.example`.
- Every signed-in page starts with `requireMember()`, inside `<Suspense>`. Actions and routes start with `getMember()`.
- **Tried in a copy** (`smoke/merge-check`): lint, typecheck, the tests of that time (18) and the build pass. Signed out, pages go to `/login`, and `/photos` and `/api` answer 401 [ran]. Signed-in use was not tested; it needs a database.
- **`vercel.json` is in the smoke app and belongs in the first commit**, together with `dependabot.yml`: `"git": { "deploymentEnabled": { "**": false, "main": true } }`. `**` matches Dependabot's branch names, `*` does not [ran, with minimatch]. If two rules match a branch, `true` wins, so `main` still deploys ([doc](https://vercel.com/docs/project-configuration/git-configuration)).
- Vercel's published schema does not catch a misspelled key in there [ran]. Check that the first Dependabot pull request gets no deployment.

## 9. Local workflow (Supabase CLI 3)

CLI 3 breaks older habits. [migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)
- **Every command targets the local database by default.** Nobody runs a command against production; migrations reach it only through the GitHub integration.
- `supabase init` writes **`config.jsonc`**, not `config.toml` [ran].
- Plain `gen types` is enough; `--local` is now ignored with a warning.

Daily loop:
0. Once: put `LOCAL_GOOGLE_CLIENT_ID` and `LOCAL_GOOGLE_SECRET` in `supabase/.env` (gitignored). Dummy text is enough unless you test real Google sign-in. The strict config check fails without them [ran]; whether `supabase start` does too is UNVERIFIED.
1. `pnpm supabase start`, `scripts/local-env.sh` (first time only), then `pnpm dev`. Open `http://127.0.0.1:3000`.
2. `pnpm supabase migration new <name>`, write SQL, `pnpm supabase db reset` to replay migrations and seed.
3. `pnpm supabase gen types > src/lib/supabase/database.types.ts`.
4. `pnpm supabase test db`, `pnpm test`, commit the migration and types together.

Use `pnpm`, not `npm` or `npx`, inside the repo: on the owner's Node 24, npm refuses to run there because of `devEngines` [ran]. pnpm downloads Node 26 by itself.

## 10. Risks and open questions

1. **First Dependabot run.** The pinned pnpm 12 bug (section 7) could stop all npm updates. Check it right after the scaffold commit; the fallback is ready.
2. **pnpm 12 on Vercel.** Vercel's docs map this lockfile to pnpm 9 or 10 ([doc](https://vercel.com/docs/package-managers)).
   - pnpm 10.34 switched itself to 12.30.1 and installed fine; pnpm 9.15 failed [ran].
   - infra's checklist reads the first build log. If it shows pnpm 9, set `ENABLE_EXPERIMENTAL_COREPACK=1`, which makes Vercel follow `packageManager` (same doc). UNVERIFIED with pnpm 12.
   - Also UNVERIFIED: pnpm downloading Node 26 inside a Vercel build because of `devEngines`.
3. **`experimental.useTypeScriptCli`** is on by default but still labelled experimental. `pnpm typecheck` in CI covers us if it changes.
4. **`@supabase/ssr` is still 0.x** and was last published 2026-09-08. It is excluded from auto-merge.
5. **Stale tabs.** A phone tab left open across a deployment can call a Server Action that no longer exists. Show a "reload" prompt on that error.
6. **Owner decisions:** accept `latest` meaning "at least a day old" at install and three days old in Dependabot; auto-merge yes or no.

## BLOCKED URLS
None. Every page cited here loaded without a block.
