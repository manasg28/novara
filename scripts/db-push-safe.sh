#!/usr/bin/env bash
# NOVARA — guarded `prisma db push` (audit fix, D103).
#
# Default (bun run db:push): pushes the schema WITHOUT --accept-data-loss.
#   If the push would destroy data, Prisma REFUSES — nothing is lost.
# Explicit data loss requires one of:
#   bun run db:push -- --force        (alias: bun run db:push:force)
#   NOVARA_ALLOW_DATA_LOSS=1 bun run db:push
#
# Wise before any forced push: bash scripts/backup-db.sh  (hot, consistent snapshot)

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PRISMA="$PROJECT_DIR/node_modules/.bin/prisma"
if [ ! -x "$PRISMA" ]; then PRISMA="bunx prisma"; fi

FORCE=0
PASSTHROUGH=()
for arg in "$@"; do
  case "$arg" in
    --force|-f|--accept-data-loss) FORCE=1 ;;
    *) PASSTHROUGH+=("$arg") ;;
  esac
done

if [ "$FORCE" -eq 1 ] || [ "${NOVARA_ALLOW_DATA_LOSS:-0}" = "1" ]; then
  echo "db:push: DATA-LOSS MODE explicitly requested — pushing with --accept-data-loss."
  echo "         (a hot snapshot first is wise: bash scripts/backup-db.sh)"
  exec $PRISMA db push --accept-data-loss ${PASSTHROUGH[@]+"${PASSTHROUGH[@]}"}
fi

echo "db:push (safe): pushing schema WITHOUT --accept-data-loss."
echo "                If Prisma refuses because data would be lost, re-run explicitly:"
echo "                bun run db:push -- --force   (or: bun run db:push:force)"
exec $PRISMA db push ${PASSTHROUGH[@]+"${PASSTHROUGH[@]}"}
