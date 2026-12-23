#!/bin/bash
# Writes the local Supabase address and keys to two gitignored files. Run it after `pnpm db:start`,
# and again after `vercel env pull`. Other lines in .env.local stay as they are.
# The secret key belongs to the throwaway local stack. Only the test login gets it; the app never does.
set -euo pipefail
cd "$(dirname "$0")/.."

values=$(scripts/supabase.sh status -o env \
  --override-name api.url=NEXT_PUBLIC_SUPABASE_URL \
  --override-name auth.publishable_key=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
  --override-name auth.secret_key=LOCAL_SUPABASE_SECRET_KEY |
  grep -E '^(NEXT_PUBLIC_SUPABASE_(URL|PUBLISHABLE_KEY)|LOCAL_SUPABASE_SECRET_KEY)=')

# Only when something changed: a running `pnpm dev` starts over when its settings are written.
write() { if [ "$(cat "$1" 2> /dev/null)" != "$2" ]; then printf '%s\n' "$2" > "$1"; fi; }

others=$(grep -vE '^NEXT_PUBLIC_SUPABASE_(URL|PUBLISHABLE_KEY)=' .env.local 2> /dev/null || true)
write e2e/.env "$values"
write .env.local "${others:+$others
}$(grep '^NEXT_PUBLIC_' <<< "$values")"
