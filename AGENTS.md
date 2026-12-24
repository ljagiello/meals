<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Meals: rules for this repo

A private website where Lukasz and Ewa plan meals for themselves and Filip. What it does: `docs/PLAN.md`. Screens and wording: `docs/plan/reports/ux.md`. Clickable layout, as it was before Lukasz tried the app: `docs/plan/layout/index.html`. Decisions: `docs/plan/DECISIONS.md` (the newest wins).

## Look

- Six colors, three text sizes, one font. They are in `src/app/globals.css`; every other color and size is switched off. Don't add any, and don't write hex values, `text-[..]` or arbitrary colors.
- Build screens from `src/ui`: `Page`, `Columns`, `Beside`, `BackBar`, `Heading`, `End`, `Row`, `CheckRow`, `CheckName`, `Choices`, `Sheet`, `AddField`, `PhotoButton`, `ClosedSection`, `useToast`. Port the markup of the layout; don't design something new.
- Every row hangs on one line: left when or how much, right what. Things of the same kind have the same size. No cards, badges, icons, shadows or extra boxes.
- Few words, but no open questions: always how much, what for, who, what is in it. No explanations of buttons, no "are you sure?". A change applies at once and offers Undo.
- Everything that can be tapped is at least 44 px high.
- One layout for the phone, one for a laptop, from 960 px on. The laptop puts the same rows into columns side by side: `<Page wide>` with `Columns` or `Beside`; forms stay one narrow column. A row never gets much wider than on the phone. Only CSS decides (`wide:`, `not-wide:`), never the window's width in JavaScript. Below 960 px nothing may change because of it.

## Words

- "Protein", "kcal", "calories", "carbs", "fat", "target", "short" and "enough" appear only on the Nutrition page, in a label review, in "What each of you gets" at the end of a dish, and in a closed Nutrition section. No warnings, scores or badges about food anywhere.
- US spelling. People are called by name, never by family role. Never write a town, an address or a location: this repo is public.
- Seeds, tests and samples use "Adult 1", "Adult 2", "Teen" and round, made-up numbers.

## Code

- Never `as any`, and no other way around the types. Biome only, no ESLint.
- `src/domain` is pure: no React, no Supabase. `src/features/<area>` holds the screens, reads and writes of one area with their tests next to them. Routes in `src/app` stay thin.
- **Live screens** read and write with TanStack Query and the browser client (`@/lib/supabase/client`): query keys start with a `LiveKey`, mutations have a `mutationKey` that starts with the key and `scope: { id: key }`, `onSettled: useSettle(key)` (where people tap quickly `() => void settle()`, so that the next tap does not wait for the reload), an optimistic update, and `failureText()` for a failed write. No Server Actions there.
- **Writes go through the database functions** with the JSON helpers in `src/domain/rpc.ts`. Table: `docs/plan/reports/data-model.md`, section 3. Pass the answer through `checkOutcome()`.
- **One tap is one request.** Meals are changed only through `change_meal()` (`src/features/meals/changes.ts`): all steps are saved or none, and only if the meals it touches, those linked as leftovers included, are the ones the phone showed (`last_change`). Undo is such a change too. Only a typed meal sends a second one: the ordinary guess is saved at once, the closer one follows.
- What a dish needs, what is at home and what an item is for: only `src/domain/needs.ts` and `useNeeds()`. Never work it out again.
- Amounts of recipes and plates are shown through `src/domain/recipe-units.ts`, in the units of `useHousehold().recipeUnits`; `null` means as written, where a recipe is edited or compared with its photo. Saved amounts are never converted.
- `today` comes from `useHousehold()`, never from `new Date()`. Dates are `YYYY-MM-DD` strings (`@/lib/dates`).
- On the server, the first line of every page is `requireMember()` (the signed-in layout does it), of every route handler `getMember()`.

## Database

- A change is a new file in `supabase/migrations`. Every table has row level security, functions are `security invoker` with `set search_path = ''`, and `execute` is revoked from `public` and `anon`.
- After a change: `pnpm db:types`, `pnpm test:db`.

## Run it

- `pnpm db:start`, `scripts/local-env.sh`, `node tests/support/fill.ts home`, `pnpm dev`, `node scripts/sign-in.ts`, then open http://127.0.0.1:3999/?as=home.1. No Google account is needed on the local stack.
- Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, `pnpm test:e2e`.
- Dependabot must cover every dependency. Whoever adds a new kind of manifest adds its ecosystem to `.github/dependabot.yml` in the same change.
