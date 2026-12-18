#!/usr/bin/env bash
# NOVARA dev test helper — ensures a dev server is listening, then execs the
# given command. Usage: bash scripts/dev-test.sh "<command…>"
# (The sandbox reaps background processes between tool calls, so every batch
# must be self-contained: start-if-down, wait, test.)
set -u
cd "$(dirname "$0")/.."

if ! curl -sf --max-time 2 http://localhost:3000/ >/dev/null 2>&1; then
  setsid bash -c 'exec bunx next dev -p 3000 > dev.log 2>&1' < /dev/null &
  for i in $(seq 1 30); do
    sleep 1
    if curl -sf --max-time 2 http://localhost:3000/ >/dev/null 2>&1; then break; fi
  done
fi

exec "$@"
