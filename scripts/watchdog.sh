#!/usr/bin/env bash
# NOVARA — process watchdog (Phase 5b, Deliverable 2).
#
# Every WATCH_INTERVAL seconds it pings http://127.0.0.1:3000/. If the server
# does not answer — the sandbox reaper, an OOM kill, any crash — it rotates
# logs and calls start-prod.sh, then records the event in watchdog.log:
# timestamp, what it saw, and the new PID. `--once` runs a single check and
# exits (that is the mode the kill-test uses; without it the script loops
# forever — under supervision or cron off-sandbox).

set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
URL="${WATCH_URL:-http://127.0.0.1:3000/}"
WATCH_INTERVAL="${WATCH_INTERVAL:-60}"
LOG_FILE="$PROJECT_DIR/watchdog.log"

once=0
[ "${1:-}" = "--once" ] && once=1

log() { echo "[$(date '+%Y-%m-%dT%H:%M:%S%z')] $*" >> "$LOG_FILE"; }

check() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$URL" 2>/dev/null)
  if [ "$code" = "200" ]; then
    log "healthcheck ok (200)"
    return 0
  fi
  log "healthcheck FAILED (code=${code:-none}) — restarting server"
  bash "$PROJECT_DIR/scripts/rotate-logs.sh"
  if bash "$PROJECT_DIR/scripts/start-prod.sh" >> "$LOG_FILE" 2>&1; then
    local new_pid
    new_pid=$(cat "$PROJECT_DIR/run/novara.pid" 2>/dev/null || echo unknown)
    log "restart complete — server back up (pidfile pid=$new_pid)"
  else
    log "RESTART FAILED — start-prod.sh exited non-zero (see server.log)"
    return 1
  fi
}

if [ "$once" -eq 1 ]; then
  check
  exit $?
fi

log "watchdog started (interval ${WATCH_INTERVAL}s, target $URL)"
while true; do
  check
  sleep "$WATCH_INTERVAL"
done
