#!/bin/bash
# The Supabase CLI for the local stack, on a computer without any account: scripts/supabase.sh start
# The CLI wants an access token and Google's client id to be set. The local stack uses neither, so dummies do; the token also keeps
# the CLI from asking the Mac's keychain. What is exported or stands in supabase/.env wins.
set -euo pipefail
cd "$(dirname "$0")/.."
export SUPABASE_ACCESS_TOKEN="${SUPABASE_ACCESS_TOKEN:-sbp_$(printf '0%.0s' {1..40})}"
for name in LOCAL_GOOGLE_CLIENT_ID LOCAL_GOOGLE_SECRET; do
  if [ -z "${!name:-}" ] && ! grep -qs "^$name=." supabase/.env; then export "$name=not-set"; fi
done
exec pnpm --silent exec supabase "$@"
