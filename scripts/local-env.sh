#!/bin/bash
# Writes the local Supabase address and keys to two gitignored files. Run it after `supabase start`,
# and again after `vercel env pull`. Other lines in .env.local stay as they are.
# The secret key belongs to the throwaway local stack. Only the test login gets it; the app never does.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm --silent supabase status -o env \
  --override-name api.url=NEXT_PUBLIC_SUPABASE_URL \
  --override-name auth.publishable_key=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
  --override-name auth.secret_key=LOCAL_SUPABASE_SECRET_KEY |
  grep -E '^(NEXT_PUBLIC_SUPABASE_(URL|PUBLISHABLE_KEY)|LOCAL_SUPABASE_SECRET_KEY)=' > e2e/.env
touch .env.local
others=$(grep -vE '^NEXT_PUBLIC_SUPABASE_(URL|PUBLISHABLE_KEY)=' .env.local || true)
{
  echo "$others"
  grep '^NEXT_PUBLIC_' e2e/.env
} > .env.local
