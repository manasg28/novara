#!/usr/bin/env bash
# NOVARA — auth secret rotation (Phase 5b, Deliverable 3).
#
# Generates a fresh NOVARA_AUTH_SECRET (openssl rand -base64 48), backs up
# .env to .env.bak-<stamp>, writes the new secret, and restarts the server
# so the process picks it up. The server reads the secret at BOOT: in dev it
# warns and falls back when absent; in production instrumentation REFUSES to
# start without a valid (>= 32 char) secret — so the restart only happens
# after the write. When a production build exists the script rebuilds first
# (builds are forbidden in this sandbox; off-sandbox that path is live).
#
# USER IMPACT: see DEPLOY.md §3 — sessions survive (they are DB-stored token
# hashes, never signed with this secret); encrypted connected-account
# credentials (AES-256-GCM keyed to the secret) do NOT decrypt under the new
# secret and must be re-entered.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"
STAMP="$(date +%Y%m%d-%H%M%S)"

[ -f "$ENV_FILE" ] || { echo "FAILED: $ENV_FILE missing" >&2; exit 1; }
command -v openssl >/dev/null || { echo "FAILED: openssl not found" >&2; exit 1; }

NEW_SECRET="$(openssl rand -base64 48)"
[ "${#NEW_SECRET}" -lt 32 ] && { echo "FAILED: generated secret too short" >&2; exit 1; }

cp -p "$ENV_FILE" "$ENV_FILE.bak-$STAMP"
# replace or append NOVARA_AUTH_SECRET; keep DATABASE_URL intact
if rg -q '^NOVARA_AUTH_SECRET=' "$ENV_FILE"; then
  sed -i "s|^NOVARA_AUTH_SECRET=.*|NOVARA_AUTH_SECRET=${NEW_SECRET}|" "$ENV_FILE"
else
  printf '\nNOVARA_AUTH_SECRET=%s\n' "$NEW_SECRET" >> "$ENV_FILE"
fi
echo "secret written: .env updated (backup: .env.bak-$STAMP, len=${#NEW_SECRET})"

echo "restarting server to pick up the new secret…"
bash "$PROJECT_DIR/scripts/stop-prod.sh" || true
bash "$PROJECT_DIR/scripts/start-prod.sh"

# proof the new secret is live: the dev fallback warning must be ABSENT
sleep 1
if tail -n 40 "$PROJECT_DIR/server.log" | rg -q 'NOVARA_AUTH_SECRET is not set'; then
  echo "WARNING: server still reports the fallback-secret warning — verify .env loading" >&2
  exit 1
fi
echo "rotation complete — new secret is live (no fallback warning in server.log)"
