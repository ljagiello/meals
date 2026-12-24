#!/bin/bash
# The app on this computer, with sample people and food: pnpm demo
# The names of the people: DEMO_NAMES="Ann, Ben, Cleo" in .env.demo, which git ignores. Without it they are Adult 1, Adult 2 and Teen.
# Safe to run again: it starts and adds only what is missing. Ctrl+C stops the app; the local Supabase keeps running until `pnpm db:stop`.
set -euo pipefail
cd "$(dirname "$0")/.."

APP=http://127.0.0.1:3000
HELPER=http://127.0.0.1:3999
LOG="${TMPDIR:-/tmp/}meals-demo.log"
stop_with() { echo "$1" >&2; exit 1; }
answers() { curl --silent --fail --output /dev/null --max-time 5 "$1"; }
listens() { curl --silent --output /dev/null --max-time 5 "$1"; }

[ -d node_modules ] || stop_with "The packages are missing: run pnpm install, then pnpm demo again."
command -v docker > /dev/null || stop_with "Docker is missing: install Docker Desktop and open it, then run pnpm demo again."
docker_ready() { docker info > /dev/null 2>&1; }
if ! docker_ready; then
  pgrep -f com.docker.backend > /dev/null || stop_with "Docker is not running: open Docker Desktop, then run pnpm demo again."
  echo "Docker is starting. Waiting up to a minute."
  for _ in {1..30}; do
    docker_ready && break
    sleep 2
  done
  docker_ready || stop_with "Docker is still not ready: look at Docker Desktop, then run pnpm demo again."
fi

: > "$LOG"
if ! listens http://127.0.0.1:54321/auth/v1/health; then
  echo "Starting the local Supabase. The first time takes a few minutes."
  scripts/supabase.sh start >> "$LOG" 2>&1 || stop_with "Supabase did not start: see $LOG"
fi
scripts/supabase.sh migration up --local >> "$LOG" 2>&1 ||
  stop_with "The local database is out of date: run pnpm db:reset (it empties the sample data), then pnpm demo again."
scripts/supabase.sh db query --file supabase/seed.sql >> "$LOG" 2>&1 || stop_with "The sample accounts could not be added: see $LOG"
scripts/local-env.sh 2>> "$LOG" || stop_with "The local settings could not be written: see $LOG"
node=$(pnpm --silent exec node -p process.execPath) # the version from package.json, not the computer's own
"$node" tests/support/fill.ts home >> "$LOG" 2>&1 || stop_with "The sample food could not be added: see $LOG"

started=()
stop_started() { for pid in ${started[@]+"${started[@]}"}; do kill "$pid" 2> /dev/null || true; done; }
trap stop_started EXIT
trap 'exit 0' INT TERM

if ! answers $APP/icon.svg; then
  listens $APP && stop_with "Another program uses port 3000: close it, then run pnpm demo again."
  # A key for the AI stays in 1Password: .env.1password, which git ignores, only says where it is, for example
  #   ANTHROPIC_API_KEY="op://Private/My key/credential"
  # 1Password asks for your OK and hands the key to the app, not to a file. Without a key, photos get fixed sample answers.
  with_key=()
  if [ -f .env.1password ]; then
    echo "1Password may ask for your OK now."
    if op run --env-file=.env.1password -- true 2>> "$LOG"; then
      with_key=(op run --env-file=.env.1password --)
      echo "Claude reads photos and recipes. Each one costs a little."
    else
      echo "No key from 1Password: photos get fixed sample answers. Run pnpm demo again to try once more."
    fi
  fi
  [ ${#with_key[@]} -gt 0 ] || grep -qs '^ANTHROPIC_API_KEY=.' .env.local || export MEALS_SAMPLE_AI=1
  ${with_key[@]+"${with_key[@]}"} "$node" node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3000 >> "$LOG" 2>&1 &
  started+=($!)
fi
if ! listens $HELPER/favicon.ico; then
  "$node" scripts/sign-in.ts >> "$LOG" 2>&1 &
  started+=($!)
fi

for _ in {1..60}; do
  if answers $APP/icon.svg && listens $HELPER/favicon.ico; then
    echo "Open $HELPER/?as=home.1 (the other phone: home.2)"
    [ ${#started[@]} -eq 0 ] && exit 0
    echo "Ctrl+C stops the app."
    wait
    exit 0
  fi
  for pid in ${started[@]+"${started[@]}"}; do
    kill -0 "$pid" 2> /dev/null || stop_with "The app did not start: see $LOG"
  done
  sleep 1
done
stop_with "The app did not start within a minute: see $LOG"
