# GITHUB_SNAPSHOT — what this repository is

NOVARA's full-fidelity home is the git bundle (`novara-git-history-v5.bundle`) delivered
out-of-band with SHA-256 verification — it contains the complete commit history
including every binary asset. This GitHub repository is the **browsable text snapshot**
of the same tree, imported commit-by-commit under measured transport limits (the
import pipeline carries file contents inside text-only payloads; binaries and
oversized text files cannot transit faithfully and ride the bundle byte-exact).

## Status

- Tree mirrored: local `main` @ `8dd4641` (2026-12-18) — 592 tracked files after the
  artifact-hygiene commit (generated artifacts + reference strays untracked per the
  D171/D172 exclusion policy).
- Imported to GitHub: 50 files — project identity (README, package.json, tsconfig,
  next/tailwind/postcss/eslint configs, components.json, .gitignore), the full Docker
  deploy stack (Dockerfile, docker-compose.yml, .dockerignore), both empty-valued env
  templates, prisma/schema.prisma, the three runbooks (DEPLOY/ARCHITECTURE/SECURITY),
  core boot/security (src/instrumentation.ts, src/middleware.ts, src/lib/env.ts),
  12 ops scripts, and the player store core (zustand store, identity + ui-chrome
  slices, hooks, nav seam, waveform/keyboard/progress/stage-dismiss/video-theater,
  lib primitives: errors/logger/haptics/chrome/utils).
- Verification: every imported file passed per-file line-count equality plus blob-SHA
  spot gates (GitHub blob sha == local `git hash-object`).
- Continuation: a prioritized import queue (510 pending text files, ~4.8 MB) is
  consumed by an automated continuation job; every batch passes the same
  line-count + SHA verification before the queue advances.

## What rides the bundle only

- All binary runtime assets (covers, apple-splash, wasm, icons, og images)
- Text files > 130 KB (DECISIONS.md — the ~560 KB decision ledger — bun.lock, benchmark docs)
- Complete commit history (166 commits on main + the backup-t13-amend branch)

## Secrets posture

- Real `.env` is NOT tracked and NOT imported (gitignored, local-only)
- `.env.example` / `.env.production.example` are empty-valued templates
- Only credential-shaped constant in source is the PUBLIC YouTube Music WEB_REMIX
  key (publicly documented constant, commented as such)
- Every import batch is re-scanned before push; no credentials ship anywhere

## Restore

1. Clone this repo for the browsable source layer.
2. Download the bundle + `SHA256SUMS.txt` from the delivery link, reassemble the
   parts, verify `sha256sum -c`, then:
   `git clone novara-git-history-v5.bundle restored && cd restored && git checkout main`
   — byte-identical to the original tree, full history included.
