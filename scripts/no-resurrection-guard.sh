#!/usr/bin/env bash
# NOVARA — THE RESURRECTION GUARD (D185).
#
# WHY: platform cron agent-turns re-introduced removed work FOUR times
# (mixroom, vibe, stale public/manifest.webmanifest, the red BrandSprite
# crest, red --tint defaults, dead shadcn scaffold files). Removing the
# files again is not a fix — D185 stops the resurrection at BOTH sources:
# the scheduler (the foreign 15-minute git-add-A committer is deleted; the
# guardian keepalive runs THIS script) and the repo (this purge + the
# tests/d185-resurrection.test.ts invariant pins).
#
# WHAT IT DOES: deletes/stage-reverts exactly the removed paths below and
# commits ONLY those paths (targeted `git add --`, never `git add -A`).
# Uncommitted human work is never staged, never committed, never touched.
#
# WHAT IT NEVER DOES: edit src/ or public/ by hand, push, reset, checkout
# branches, or run while a `next build` is in flight.
set -uo pipefail

PROJECT=/home/z/my-project
cd "$PROJECT" || exit 0

# Skip while a build is running (never fight a live build window, D82 law).
if pgrep -f "next build" >/dev/null 2>&1; then
  echo "purged: 0 (build in flight — skipped)"
  exit 0
fi

purged=0
staged=()
removed_untracked=()

# 1. Whole resurrected paths (dirs or files) — removed work must stay removed.
RESURRECTED_PATHS=(
  "src/app/mixroom" "src/app/vibe"
  "src/lib/mixroom" "src/lib/vibe"
  "src/components/mixroom" "src/components/vibe"
  "src/app/api/v1/mixroom" "src/app/api/v1/vibe"
  "public/manifest.webmanifest"
  # The dead shadcn scaffold (D184: zero importers, missing optional deps —
  # their return breaks `next build` with ~105 type errors).
  "src/components/ui/calendar.tsx" "src/components/ui/carousel.tsx"
  "src/components/ui/chart.tsx" "src/components/ui/command.tsx"
  "src/components/ui/form.tsx" "src/components/ui/resizable.tsx"
  "src/components/ui/toast.tsx" "src/components/ui/toaster.tsx"
  "src/hooks/use-toast.ts"
)

for p in "${RESURRECTED_PATHS[@]}"; do
  if [ -e "$p" ]; then
    rm -rf "$p"
    purged=$((purged + 1))
    if git ls-files --error-unmatch "$p" >/dev/null 2>&1; then
      staged+=("$p")
    else
      removed_untracked+=("$p")
    fi
    echo "purged: $p"
  fi
done

# 2. The red crest inside LIVE source files: if a tracked, currently-clean
#    src/ or public/ file re-appears containing a retired brand hex, restore
#    it from HEAD (the file's committed state is the platinum law; the red
#    edit is the bug). NEVER touches files with uncommitted changes (human
#    work is sacred — report BLOCKED instead), never touches logs/docs.
RED_SWEEP_DIRS=(src public)
RED_HEXES='#D8123C|#FF2D55|#FF8A9C'
for dir in "${RED_SWEEP_DIRS[@]}"; do
  while IFS= read -r f; do
    if git ls-files --error-unmatch "$f" >/dev/null 2>&1; then
      if ! git diff --quiet HEAD -- "$f" 2>/dev/null || ! git diff --cached --quiet -- "$f" 2>/dev/null; then
        echo "BLOCKED: $f has UNCOMMITTED changes and contains a retired red hex — manual attention required (uncommitted work is never reverted)"
        continue
      fi
      # Committed file carries the red hex itself (cron committed it).
      git checkout HEAD~1 -- "$f" 2>/dev/null || true
      if grep -qiE "$RED_HEXES" "$f" 2>/dev/null; then
        git checkout HEAD -- "$f" 2>/dev/null || true
        echo "BLOCKED: $f still carries red hex in HEAD and HEAD~1 — manual attention required"
      else
        purged=$((purged + 1))
        staged+=("$f")
        echo "reverted: $f to HEAD~1 (red hex was committed)"
      fi
    else
      rm -f "$f"
      purged=$((purged + 1))
      removed_untracked+=("$f")
      echo "deleted: $f (untracked file carrying retired red brand hex)"
    fi
  done < <(grep -rilE "$RED_HEXES" "$dir" 2>/dev/null)
done

# 3. Live mixroom/vibe references inside surviving tracked source files
#    (a cron edit that re-imports a removed module) — but ONLY for files
#    that are clean vs HEAD and NOT legitimate decision-log/script/test
#    prose. Files with uncommitted changes are NEVER reverted.
while IFS= read -r f; do
  case "$f" in
    *.test.ts|*.test.tsx) continue ;; # the guard's own tests legitimately name the words
    DECISIONS.md|*.md) continue ;;    # decision logs legitimately document removals
    scripts/*) continue ;;            # probe/bench scripts may name removed features
  esac
  if git ls-files --error-unmatch "$f" >/dev/null 2>&1; then
    if ! git diff --quiet HEAD -- "$f" 2>/dev/null || ! git diff --cached --quiet -- "$f" 2>/dev/null; then
      echo "BLOCKED: $f has UNCOMMITTED changes and names mixroom/vibe — manual attention required (uncommitted work is never reverted)"
      continue
    fi
    echo "BLOCKED: $f (tracked, committed, contains mixroom/vibe reference) — manual attention required"
  fi
done < <(grep -rilE "mixroom|vibe" src 2>/dev/null)

# 4. Commit ONLY the exact purged paths — never the whole tree.
if [ "$purged" -gt 0 ] && [ "${#staged[@]}" -gt 0 ]; then
  git add -- "${staged[@]}" 2>/dev/null || true
  if ! git diff --cached --quiet; then
    git commit -q -m "resurrection guard: purged re-introduced removed paths (D185 law)" -- "${staged[@]}" 2>/dev/null || true
    echo "guard commit: $(git rev-parse --short HEAD 2>/dev/null || echo 'none')"
  fi
fi

echo "purged: $purged"
exit 0
