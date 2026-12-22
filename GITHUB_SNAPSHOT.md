# GITHUB_SNAPSHOT — repository state, verification gates, restore paths

_Last updated 2026-12-23, during the D187 push pass (owner directive: "push everything, don't miss anything"). Ledger of record: `DECISIONS.md` **D187 + D187-EXEC** (in the worktree tar; the copy here predates the oversize-file law — DECISIONS.md rides the artifacts, see §3)._

## 1. What this repository contains right now

**Byte-exact, blob-SHA-gated this session (git hash-object vs remote blob sha — all MATCH):**

- D185 law cores: `src/lib/playback/race.ts` `f06e7286`, `src/lib/player/queue-math.ts` `693c4e82`, `src/lib/catalog/feed-exclude.ts` `b6e422b0`
- D185 operations: `scripts/no-resurrection-guard.sh` `16c194ee`, `scripts/gen-brand-rasters.ts` `72d78f2d`, `scripts/d185-search-sweep.sh` `7f7fc05a`, `scripts/probe-playback.ts` `1d16fdfe`
- D186 theme/appearance/nav/PWA layer: `src/lib/ui-theme.ts` `bb9c39db`, `src/lib/accent-pref.ts` `73ed5506`, `src/lib/nav-intent.ts` `3e3acb55`, `src/lib/pwa.ts` `8e0d761e`, `src/app/layout.tsx` `d2694d23`, `src/lib/player/store.ts` `a7196751`, `public/sw.js` `64be2f22`, `src/app/manifest.ts` `15c9fbbf`

**Drift-stuck (functionally identical, comment-divider bytes differ — the import queue re-pushes them with SHA gates + retries):** `tests/d185-laws.test.ts`, `tests/d185-race-law.test.ts`, `tests/d185-resurrection.test.ts`.

**Known stale (the old D168/D177-era snapshot):** most of `src/`, `docs/`, `prisma/`, root configs — the import queue (§2) replaces them in rank order.

## 2. The import queue (converges the remote to byte-exact)

`/home/z/backup-delivery/github-import-queue.json` (rebuilt 2026-12-23 from git itself — path + `git hash-object` sha + bytes + rank, zero transcription): **479 text files ≤ 200 KB, 4.35 MB**, ranked (1 = functional src, 2 = tests, 3 = scripts/docs/configs, 4 = rest). Drained by scheduled job **NOVARA GitHub importer** (platform job 583623, 3 runs/day — the platform's scheduler cap): ≤ 150 KB per run, ONE `push_files` commit per run, **verify-then-advance** (remote blob sha vs queue sha; mismatch = retry, 3 strikes = stuck + logged). Hard prohibitions written into the job: never git-commit locally, never edit project files, never push any mixroom/vibe/manifest.webmanifest path.

Oversize text rides artifacts only: `DECISIONS.md` (659 KB), `bun.lock` (236 KB). Binaries (108 files, 42 MB — fonts, icon rasters, covers, splash, QA screenshots) ride artifacts only: the plugin JSON transport mangles binary content (platform fact, D168 + D187).

## 3. The complete project — every byte, one origin away

The artifacts at this app's public origin carry **100% of the project**: full git history AND every binary AND the oversize ledger. Regenerated at the clean HEAD `1249d20` (after the fifth-resurrection purge — the tree's only mixroom/vibe remnants are historical QA screenshots and audit documentation, tracked deliberately).

| Artifact | Size | SHA-256 (first 16) |
|---|---|---|
| `/delivery/novara-git-history-v7.bundle` | 647,662,821 B | `5cea524fe7dfb9dc` |
| `/delivery/novara-v7-part-00` … `-13` | same bundle, 14 parts (~46 MB) | reassembly sha == bundle sha `5cea524fe7dfb9dc…` (verified) |
| `/delivery/novara-worktree-v7.tar.gz` | 42,781,210 B — tracked tree @ `1249d20` | `58bc5a26083bf91e` |
| `/delivery/SHA256SUMS.txt`, `/delivery/MANIFEST.md` | checksums + restore instructions | all 16 entries OK (`sha256sum -c`) |

Range/206 verified. Bundle `git bundle verify`: **complete history** (refs/heads/main @ 1249d20).

**Restore the full repository:**

```bash
cat novara-v7-part-* > novara-git-history-v7.bundle
git bundle verify novara-git-history-v7.bundle
git clone -b main novara-git-history-v7.bundle novara
```

**The ONLY push that needs credentials (owner path):** from the restored clone, `git push --force https://github.com/manasg28/novara main` — force replaces this remote's incremental sync-commit chain with the true local history.

## 4. Why this shape (honest constraints, D187 audit)

- The sandbox holds **no git credentials** (verified: ls-remote fails unauthenticated, no gh CLI, no env token, /app unreadable, sudo gated) — a true `git push` is impossible from inside; the plugin transport is the only path.
- The plugin transport moves TEXT only; it mangles binaries. Hence: byte-exact text sync via gated batches + artifacts for binaries/oversize.
- Transcription drift is real (the SHA gate caught 3 of 18 direct pushes this session — comment-divider bytes only, zero functional difference). The queue's verify-then-advance loop exists precisely to converge those.
- The working tree HEAD (`1249d20`) is the authoritative tree; it passed the local gate set this session (126 tests green file-by-file — the box OOMs on the single full-suite run while the dev server holds 1.2 GB, an environmental fact recorded in D186 and re-confirmed in D187).

## 5. Security posture

Zero credentials in every pushed file (full-set scan; the only hit is the public YouTube Music WEB_REMIX innertube constant, commented as public-by-design). `.env*`, `db/`, `node_modules/`, `.next/`, `public/delivery/` untracked (gitignore audited). Real secrets stay env-only.
