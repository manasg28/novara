#!/usr/bin/env bash
# NOVARA — log rotation (Phase 5b, Deliverable 4).
#
# Size-based rotation, cronolog-style: when a log crosses ROTATE_BYTES it is
# shifted .log → .log.1 → … → .log.5 (oldest dropped), so the live file never
# grows unbounded and five historical generations are kept. Called by
# watchdog.sh every cycle; safe to run standalone or from cron.
#
# Usage: scripts/rotate-logs.sh [file.log ...]   (defaults to the NOVARA set)

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROTATE_BYTES=$((50 * 1024 * 1024))   # 50MB
KEEP=5

FILES=("$@")
if [ ${#FILES[@]} -eq 0 ]; then
  FILES=("$PROJECT_DIR/server.log" "$PROJECT_DIR/watchdog.log" "$PROJECT_DIR/dev.log")
fi

for f in "${FILES[@]}"; do
  [ -f "$f" ] || continue
  size=$(stat -c%s "$f" 2>/dev/null || echo 0)
  if [ "$size" -lt "$ROTATE_BYTES" ]; then
    continue
  fi
  # shift generations: .4 → .5, .3 → .4, … so .1 is always the freshest
  for i in $(seq $((KEEP - 1)) -1 1); do
    [ -f "$f.$i" ] && mv -f "$f.$i" "$f.$((i + 1))"
  done
  mv -f "$f" "$f.1"
  : > "$f"   # truncate in place — the server's open fd keeps writing here
  echo "rotated $f ($size bytes → $f.1; keeping $KEEP generations)"
done
