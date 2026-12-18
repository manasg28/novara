#!/usr/bin/env bash
# NOVARA — disk & log report (Phase 5b, Deliverable 4).
#
# Prints the numbers an operator needs at a glance: project size (and the
# heavyweight sub-trees inside it), database + backup + artwork-cache sizes,
# every log file's size, and free disk on the volume. Read-only; changes
# nothing.

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

du_sh() { du -sh "$1" 2>/dev/null | cut -f1 || echo "-"; }

echo "== NOVARA disk report ($(date '+%Y-%m-%d %H:%M:%S %Z')) =="
echo "project (total, incl. node_modules): $(du_sh "$PROJECT_DIR")"
echo "  node_modules:                      $(du_sh "$PROJECT_DIR/node_modules")"
echo "  .next build dir:                   $(du_sh "$PROJECT_DIR/.next")"
echo "database (db/custom.db):             $(du_sh "$PROJECT_DIR/db/custom.db")"
echo "artwork cache (db/artwork-cache):    $(du_sh "$PROJECT_DIR/db/artwork-cache")"
echo "backups (db/backups):                $(du_sh "$PROJECT_DIR/db/backups")"
echo "  backup files:                      $(ls "$PROJECT_DIR/db/backups"/custom-*.db 2>/dev/null | wc -l)"
echo "logs:"
for f in "$PROJECT_DIR"/*.log "$PROJECT_DIR"/*.log.[1-9]; do
  [ -f "$f" ] && printf '  %-28s %s\n' "$(basename "$f")" "$(du -h "$f" | cut -f1)"
done
echo "disk free:"
df -h "$PROJECT_DIR" | tail -n 1 | awk '{print "  " $NF ": total " $2 " · used " $3 " · available " $4 " (" $5 " used)"}'
