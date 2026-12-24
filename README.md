# Meals

A private website where Lukasz and Ewa plan meals for themselves and Filip: what's for dinner, what comes next, what to buy and what is at home. It is made for two phones that see each other's changes at once, and works on a laptop too. Nutrition is collected quietly in the background and has its own page.

Only the people of one household can sign in. The code is public; the data, the addresses and all keys are not in here.

## Try it

You need [pnpm](https://pnpm.io/installation) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), opened.

```bash
pnpm install
pnpm demo
```

Then open the address it prints. You are signed in as "Adult 1" of a sample household, on this computer only: no Google account, no keys, nothing leaves it. Photos and links get fixed sample answers instead of AI.

To let Claude read them for real, keep an Anthropic key in 1Password and write its address, not the key, to `.env.1password` (git ignores it). `pnpm demo` then asks 1Password for it. What you photograph and type goes to Anthropic, and each request costs a little. Don't run the browser tests while such a demo is on: they would use it.

```bash
ANTHROPIC_API_KEY="op://Private/My key/credential"
```

To see your own names, write `DEMO_NAMES="Ann, Ben, Cleo"` (two adults and a teen) into a file called `.env.demo`, which git ignores, and run `pnpm demo` again.

## Work on it

What `pnpm demo` does, one step at a time:

```bash
pnpm db:start                                 # the local Supabase, in Docker
scripts/local-env.sh                          # writes its address and keys to files that git ignores
pnpm exec node tests/support/fill.ts home     # sample people, food and meals
pnpm dev                                      # the app, http://127.0.0.1:3000
pnpm exec node scripts/sign-in.ts             # in a second terminal, then open http://127.0.0.1:3999/?as=home.1
```

Use `127.0.0.1`, not `localhost`: the session belongs to that address. `?as=home.2` is the other adult; open it in a private window to see two phones. `?as=setup.1` is a household where nobody has a name yet.

| Check                         | What it covers                                                                           | Needs                            |
| ----------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| `pnpm lint`                   | Style and common mistakes                                                                |                                  |
| `pnpm typecheck`              | Types                                                                                    |                                  |
| `pnpm test`                   | Logic and components                                                                     |                                  |
| `pnpm test:db`                | Every migration, database function and access rule, on Postgres 17 and 19 inside Node    |                                  |
| `scripts/supabase.sh test db` | No table, view or function is open to a visitor                                          | `pnpm db:start`                  |
| `pnpm test:e2e`               | The screens on a phone-sized browser and at laptop size, two phones at once, who gets in | the five steps above, and Chrome |

GitHub runs all of them on every pull request, without any secret (`.github/workflows/ci.yml`).

## Limits of this version

- **Without a signal**, an open shopping list keeps working: ticks wait on the phone until they can be sent, and a tapped link opens when the signal is back. Opening the app anew or reloading a page needs a signal; without one the browser shows its own error page.
- **One household.** Every signed-in member may open every photo, and links between tables (a food in a recipe, a person at a meal) don't check that both belong to the same household. A second household needs new rules for both first (photos: `supabase/migrations/20261222000300_storage.sql`).
- People and shops can be added and renamed. Removing one is only possible with Undo, right after adding.
- **Two phones:** if somebody changed the same meal or recipe meanwhile, the later change is refused and the screen shows the new state. Two versions of a recipe are not merged.
- **Undo** is offered right after a change and is gone after a reload. Reloading the page also loses edits of a recipe that are not saved yet.
- **Timers** cannot ring while the iPhone is locked: a website is not allowed to.
- **Meals typed in words** are rough estimates. A dish that is not in the table counts as a normal meal.
- **AI spending** is limited only by the monthly limit set in the Claude Console, not per day or per person.

## Change the database

A change is a new file in `supabase/migrations`; files that are on `main` never change. Then:

```bash
pnpm db:reset        # builds the local database again; run `fill.ts home` afterwards
pnpm db:types        # the types that the app uses
pnpm test:db
```

## Where things are

|                                      |                                                                 |
| ------------------------------------ | --------------------------------------------------------------- |
| `src/app`                            | Addresses of the pages; thin                                    |
| `src/features`                       | One folder per area: screens, reads and writes, and their tests |
| `src/domain`                         | Portions, amounts, shapes; no React, no database                |
| `src/ui`                             | The few parts that every screen is made of                      |
| `supabase`                           | Migrations, local settings, sample accounts                     |
| `tests`, `e2e`                       | Database tests and browser tests                                |
| [`docs/PLAN.md`](docs/PLAN.md)       | What the app does and why it is built this way                  |
| [`docs/setup`](docs/setup/README.md) | Putting it online, step by step                                 |
| [`AGENTS.md`](AGENTS.md)             | Rules for everyone who changes the code                         |
