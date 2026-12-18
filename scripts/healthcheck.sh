#!/usr/bin/env bash
# NOVARA — external health probe (self-hosting runbook companion).
#
# Prints the HTTP status the app answers with and exits non-zero on any
# failure — usable interactively, in cron, and as a Docker/monitoring check.
#
# Usage: scripts/healthcheck.sh [path]        # default path: /
# Env:   PORT (default 3000)
#
# Probe targets, measured:
#   /      → the app shell (200 when the Next server is alive)   [default]
#   /api   → JSON liveness {ok:true, service:"novara-api"} (no-store)

set -euo pipefail

PORT="${PORT:-3000}"
PATH_="${1:-/}"
URL="http://127.0.0.1:${PORT}${PATH_}"

if ! command -v curl >/dev/null 2>&1; then
  echo "healthcheck FAILED: curl not installed" >&2
  exit 1
fi

STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$URL" || true)"

if [ "$STATUS" = "200" ]; then
  echo "healthcheck OK: ${URL} → 200"
  exit 0
fi

echo "healthcheck FAILED: ${URL} → ${STATUS:-no response}" >&2
exit 1
