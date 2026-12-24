# Putting Meals online

For the owner. Do the steps in order; plan about two hours. Nothing in here goes into the repo: addresses and keys are typed into Supabase, Vercel and Google only.

Two files help: [`owner-snippets.sql`](owner-snippets.sql) (snippets A to D) and [`outsider-tests.sql`](outsider-tests.sql). Run one piece at a time in the Supabase SQL editor. Step 6 also needs this repo on your computer, after `pnpm install`. `<ref>` is the project id in the Supabase address. Why each step is there: [`infra.md`](../plan/reports/infra.md).

## Accounts

1. Turn on two-factor login for Google, GitHub, Supabase, Vercel and Cloudflare.
2. In the GitHub repo:
   - **Settings > Advanced Security:** dependency graph, Dependabot alerts, security updates, grouped security updates, secret scanning and **push protection** on.
   - **Settings > Actions > General:** approval for **all external contributors**, read-only token, and only actions pinned to a full commit.
   - **Settings > Rules:** a ruleset for `main`: a pull request is required, with 0 approvals; force pushes are blocked; the checks `check`, `database` and `e2e` must pass. GitHub offers a check in that list after it has run once.

## Supabase

3. Create a Pro organization and a project in **West US (North California)**: that exact region, not "Americas". **It cannot be changed later.** Turn the **Email** provider off and leave the other login switches as they are.
4. Connect the GitHub repo and turn on "Deploy to production". Leave "Automatic branching" off. The next merge to `main` creates the tables; look under Database > Migrations that all of them are there.
5. Run **snippet A** with your two addresses. Then, under Authentication > Hooks, turn on the access token hook: `private.hook_custom_access_token`.
6. **Close live updates to strangers.** Under Realtime > Settings, turn **"Allow public access" off**. The two phones tell each other about changes through private channels, so the app doesn't need it. Check it in the folder of this repo, with the **publishable** key from Settings > API keys:

   ```sh
   node docs/setup/live-updates.mjs https://<ref>.supabase.co <publishable key>
   ```

   It must say `PASS`. No data depends on this switch, because the database sends nothing to public channels. It keeps strangers from opening channels at your cost.

## Google Cloud, as Workspace admin

7. Create a project inside your organization. Set the audience to **Internal**. Create a "Web application" client with the redirect address `https://<ref>.supabase.co/auth/v1/callback`.
8. In Supabase, turn Google on with that client id and secret. Site URL: `https://meals.jagiello.dev`. Redirect URL: `https://meals.jagiello.dev/auth/callback`.

## Vercel and Cloudflare

9. In Vercel's team settings, opt out of AI training under Data Preferences. Import the repo, set Node to 26.x, and add these for **Production only**:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase > Settings > API keys, the **publishable** one. Never the secret one |
   | `ANTHROPIC_API_KEY` | The key for Claude from 1Password. Mark it as **Sensitive**. Without it, photos, the web search and typed meals don't work; everything can still be typed in |
   | `OPEN_FOOD_FACTS_CONTACT` | Optional, for barcodes: an email alias of your choice |

10. **Required: a monthly limit for AI.** In the Claude Console, open [Spend limits](https://platform.claude.com/spending/spend-limits). Under **Workspace limits**, choose the workspace of the key and set a **Monthly spend limit** ($20 is the suggestion).
    - **Why it is required:** the app has no limit per day. This is the only limit on what photos, recipes and searches can cost.
    - **Better with a workspace of its own:** the limit then counts only this app, and the key can do nothing else. On the default workspace it might not count everything ([Anthropic](https://platform.claude.com/docs/en/manage-claude/workspaces)).
    - When it is used up, Claude refuses, and everything can still be typed in.
    - **Check:** after the first photo, the amount spent is no longer zero.
    - If the key has an end date, note it: from that day on, photos stop working until Vercel has a new one.
11. Add the domain `meals.jagiello.dev`, then create the CNAME that Vercel shows in Cloudflare, with the proxy **off**.

## First login

12. Both adults sign in once. Both see "This account isn't set up yet".
13. Run **snippet C**: two rows, each with `jagiello.org` and `true`. Then **snippet B**: it must list **exactly your two addresses**.
14. **Lock it:** turn on the second hook, `private.hook_before_user_created`, and turn new signups off.
15. Check that nobody else gets in:
    - Sign in on the live site with a personal Gmail. Google refuses with `org_internal`.
    - Run block 1 of `outsider-tests.sql`: six rows, all `DENIED`. Then block 2: a red message that starts with `PASS`. It is red on purpose.
    - Under Authentication, only Google is on, new signups are off and both hooks are on.
16. Open the app and answer the short setup. The other adult opens it afterwards and is asked "Which one are you?". Adults start with general values. Filip has none, so enter his under Nutrition > "What the planner uses"; until then he gets one ordinary serving of each dish.
17. Check that the phones hear each other: open Shopping on both and add a line on one. It must appear on the other within a few seconds, without touching that phone.

On the iPhone: open the site in Safari, then Share > Add to Home Screen.

## If something looks wrong

| What you see | What to do |
|---|---|
| Snippet B stops with a red error | Nobody was added. The message says what is missing |
| The app says "This Google account can't open this app" in step 12, or snippet C shows another `hd` | Check the addresses of snippet A first. If they are right, stop: the rule in `private.google_account_allowed` needs a migration. The second hook comes last for this reason: with it on, a refused login leaves no row to look at |
| The Vercel build fails and its log shows pnpm 9 | Set `ENABLE_EXPERIMENTAL_COREPACK=1` and deploy again ([Vercel](https://vercel.com/docs/package-managers)) |
| No certificate after the CNAME exists | Run `dig CAA jagiello.dev`. If records exist, allow `letsencrypt.org` and `pki.goog` |
| Vercel deploys a pull request | The `git` line in `vercel.json` is missing or not working. Only `main` may go live |
| The other phone shows a change only after you come back to the app | Live updates don't arrive. In Supabase, look under Logs > Realtime, and under Database > Migrations for `realtime` |
| "Not saved. Try again." after an update | The app was faster than the database change. Look under Database > Migrations in Supabase |

## Once it runs

- **An account must go, now:** snippet D, with its address.
- **Updates:** Dependabot opens pull requests on Mondays. A merge goes live. On the first of each month "Pinned versions" checks what Dependabot cannot update; a red run is the reminder, not a fault.
- **Refresh the packages inside packages**, once a month: `pnpm update --depth Infinity --lockfile-only`.
- **Backups:** Supabase Pro makes one every day. Try one once: restore it into a throwaway local database, then delete both copies.

### Small updates that merge by themselves

Not switched on. A merge goes live, so this may only exist while **`e2e` is a required check** (step 2): GitHub waits for required checks only. When that is so, turn on Settings > General > "Allow auto-merge" and add this file as `.github/workflows/dependabot-auto-merge.yml`. Major versions, and anything below 1.0, still wait for a person.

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
