#!/usr/bin/env bash
# NOVARA — hot SQLite backup (Phase 5b, Deliverable 1).
#
# The database is the entire library and the server keeps it open around the
# clock, so a plain `cp` can capture a torn state. This script uses SQLite's
# `VACUUM INTO` — executed on a READ-ONLY connection — which produces a fully
# consistent, compacted snapshot while the server keeps running. It then
# writes a sha256 checksum beside the file and prunes backups older than
# RETENTION_DAYS. Fails loudly (non-zero exit, stderr) if the source DB is
# missing or the snapshot fails its integrity check.
#
# Usage: scripts/backup-db.sh
# Output: db/backups/custom-YYYYMMDD-HHMMSS.db (+ .sha256)

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$PROJECT_DIR/db/custom.db"
BACKUP_DIR="$PROJECT_DIR/db/backups"
RETENTION_DAYS=14

# ── Fail loudly when the source is missing ──────────────────────────────────
if [ ! -f "$SRC" ]; then
  echo "BACKUP FAILED: source database not found: $SRC" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="$BACKUP_DIR/custom-$STAMP.db"

# ── The hot snapshot: consistent copy taken while the server is live ────────
bun -e '
const { Database } = require("bun:sqlite");
const d = new Database(process.argv[1], { readonly: true });
d.exec(`VACUUM INTO ${JSON.stringify(process.argv[2])}`);
d.close();
' "$SRC" "$DEST"

# ── Prove the snapshot is a real, intact database before calling it a backup ─
INTEGRITY="$(bun -e '
const { Database } = require("bun:sqlite");
const d = new Database(process.argv[1], { readonly: true });
console.log(d.query("pragma integrity_check").get().integrity_check);
d.close();
' "$DEST")"
if [ "$INTEGRITY" != "ok" ]; then
  echo "BACKUP FAILED: integrity_check said '$INTEGRITY' for $DEST" >&2
  rm -f "$DEST"
  exit 1
fi

# ── Checksum + retention ─────────────────────────────────────────────────────
sha256sum "$DEST" > "$DEST.sha256"
SIZE="$(du -h "$DEST" | cut -f1)"
PRUNED="$(find "$BACKUP_DIR" -name 'custom-*.db' -mtime +$RETENTION_DAYS -delete -print | wc -l)"
find "$BACKUP_DIR" -name 'custom-*.db.sha256' -mtime +$RETENTION_DAYS -delete

echo "backup ok: $DEST ($SIZE, integrity ok, checksum $(cut -c1-16 "$DEST.sha256")…)"
echo "pruned: $PRUNED file(s) older than $RETENTION_DAYS days"
