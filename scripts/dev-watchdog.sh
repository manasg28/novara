#!/usr/bin/env bash
# NOVARA — the dev-server watchdog (the anti-OOM self-healing layer).
#
# THE LAW: the 4GB sandbox box OOM-killed next-server at 2.3GB RSS (dmesg
# evidence) — mid-session, while the listener was browsing. A dead server
# with nothing to revive it is a dead app. This watchdog probes the health
# endpoint every 10s and revives the dev server the moment it stops
# answering. The heap cap in the dev script (NODE_OPTIONS=--max-old-space-
# size=1024) makes V8 collect aggressively instead of eating the box — the
# watchdog catches whatever still slips through.
#
# Usage: nohup bash scripts/dev-watchdog.sh > /dev/null 2>&1 &

cd "$(dirname "$0")/.." || exit 1

probe() {
  curl -sf -o /dev/null --max-time 5 "http://localhost:3000/api/health"
}

while true; do
  if ! probe; then
    # One retry beat — a slow compile or a momentary stall is not a death.
    sleep 4
    if ! probe; then
      echo "[watchdog $(date '+%H:%M:%S')] server not answering — reviving"
      nohup bun run dev >> dev.log 2>&1 &
      # Give the server its startup window before probing again.
      sleep 15
    fi
  fi
  sleep 10
done
