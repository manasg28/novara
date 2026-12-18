#!/usr/bin/env bash
# NOVARA — dev server watchdog (D4-A operational mitigation).
# The sandbox container's memory cgroup OOM-kills the Next dev server when
# dev-mode's module graph outgrows the ceiling (kernel evidence: "Killed
# process next-server, anon-rss ~2GB"). The bun wrapper survives, so the
# death is SILENT — no log line, no crash banner. The platform owns the
# memory limit; this watchdog owns recovery: poll, detect, restart, log.
# It restarts ONLY the server — it never touches code or data.
#
# D92: `--once` runs ONE check+heal cycle and exits. The D91 keepalive
# protocol calls this form and HUNG here twice (60s+120s timeouts) because
# the flag was silently ignored and the loop never returned. Default (no
# flag) remains the standing poll loop. The once-mode heal is bounded by
# `timeout 45` so a wedged start-prod.sh can never hang the caller either.
PORT=3000
LOG=/home/z/my-project/dev-watchdog.log
cd /home/z/my-project || exit 1
MODE="${1:-loop}"

check_once() {
  if ! curl -s -o /dev/null --max-time 5 "http://localhost:${PORT}/"; then
    echo "$(date -u +%FT%TZ) server down on :${PORT} — restarting" >> "$LOG"
    # D75: heal via start-prod.sh — it auto-selects the production build when
    # .next/BUILD_ID exists (7ms HTML vs dev's on-demand compile stall) and
    # falls back to dev otherwise. Idempotent, logs to server.log.
    (timeout 45 bash /home/z/my-project/scripts/start-prod.sh >> /home/z/my-project/server.log 2>&1 &)
    # give the server time to bind; do not spam restarts if binding is slow
    sleep 20
    # report the truth: did the heal land?
    if curl -s -o /dev/null --max-time 5 "http://localhost:${PORT}/"; then
      echo "$(date -u +%FT%TZ) heal confirmed on :${PORT}" >> "$LOG"
      return 0
    fi
    return 1
  fi
  return 0
}

if [ "$MODE" = "--once" ]; then
  check_once
  exit $?
fi

while true; do
  check_once || true
  sleep 5
done
