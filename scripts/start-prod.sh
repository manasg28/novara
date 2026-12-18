#!/usr/bin/env bash
# NOVARA — detached server start (Phase 5b, Deliverable 2).
#
# The sandbox reaper kills background processes at tool-call boundaries, so
# every ad-hoc boot dies with the call that made it. This script starts the
# server in its own session (setsid, the D45 pattern) with nohup so it
# survives the parent shell, writes the PID to run/novara.pid and everything
# the server prints to server.log. Idempotent: if port 3000 already serves,
# it says so and exits 0 instead of double-booting.
#
# Server mode: if a production build exists (.next/BUILD_ID) it runs
# `bun run start` — otherwise it runs `bun run dev`. (This sandbox forbids
# production builds — D29 memory discipline — so the persistent server here
# is the dev server; off-sandbox, run `bun run build` once and this script
# automatically switches to the production server.)
#
# Usage: scripts/start-prod.sh

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-3000}"
PID_FILE="$PROJECT_DIR/run/novara.pid"
LOG_FILE="$PROJECT_DIR/server.log"
mkdir -p "$PROJECT_DIR/run"

# Idempotency: already serving on the port?
if curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/" 2>/dev/null; then
  if [ -f "$PID_FILE" ]; then echo "already running (pid $(cat "$PID_FILE"), port $PORT)"; else echo "already running (port $PORT, pid not recorded)"; fi
  exit 0
fi

if [ -f "$PROJECT_DIR/.next/BUILD_ID" ]; then
  MODE="production"
  CMD=(bun run start)
else
  MODE="dev"
  CMD=(bun run dev)
fi

# setsid → new session, detached from the calling shell; nohup → ignores
# hangups; </dev/null → no inherited stdin; the file redirections survive
# because the child owns them after exec.
( cd "$PROJECT_DIR" && setsid nohup "${CMD[@]}" > "$LOG_FILE" 2>&1 < /dev/null & echo $! > "$PID_FILE" )

# Wait until it actually serves (or report the failure honestly).
for _ in $(seq 1 90); do
  if curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/" 2>/dev/null; then
    echo "started: mode=$MODE pid=$(cat "$PID_FILE") port=$PORT log=$LOG_FILE"
    exit 0
  fi
  sleep 2
done

echo "START FAILED: server did not answer on port $PORT within 180s — see $LOG_FILE" >&2
tail -n 5 "$LOG_FILE" >&2 || true
exit 1
