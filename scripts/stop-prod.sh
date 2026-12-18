#!/usr/bin/env bash
# NOVARA — stop the server (Phase 5b, Deliverable 2).
#
# Finds the process LISTENING on port 3000 (the truth, not a stale pidfile),
# sends SIGTERM, waits up to 10s for a clean exit, then escalates to SIGKILL.
# Reports every step; exits non-zero when nothing was running.

set -euo pipefail

PORT="${PORT:-3000}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_FILE="$PROJECT_DIR/run/novara.pid"

PID="$(ss -ltnp 2>/dev/null | awk -v p=":$PORT" '$4 ~ p {print $NF}' | rg -o 'pid=([0-9]+)' -r '$1' | head -n 1 || true)"

if [ -z "$PID" ]; then
  echo "nothing listening on port $PORT"
  [ -f "$PID_FILE" ] && rm -f "$PID_FILE" && echo "stale pidfile removed"
  exit 1
fi

echo "stopping pid $PID (port $PORT)"
if kill -TERM "$PID" 2>/dev/null; then
  for _ in $(seq 1 20); do
    kill -0 "$PID" 2>/dev/null || { echo "stopped cleanly (SIGTERM)"; rm -f "$PID_FILE"; exit 0; }
    sleep 0.5
  done
fi

echo "SIGTERM insufficient — escalating to SIGKILL"
kill -KILL "$PID" 2>/dev/null || true
sleep 1
if kill -0 "$PID" 2>/dev/null; then
  echo "FAILED: pid $PID still alive after SIGKILL" >&2
  exit 1
fi
echo "stopped (SIGKILL)"
rm -f "$PID_FILE"
