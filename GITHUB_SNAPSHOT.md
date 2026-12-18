# NOVARA — GitHub Snapshot Provenance

This repository is a **byte-exact partial import** of the NOVARA working tree (base commit `ef1aca6`, 165-commit history), executed via the GitHub Contents/Trees API on 2026-12-18. The full project — every source file, all binaries (fonts, icons, covers, screenshots), the complete 555,608-byte decision ledger, and the full git history — is preserved in companion artifacts delivered through the project's verified delivery infrastructure:

- `novara-working-tree-snapshot.tar.gz` — 716 files, SHA-256 `ef7d84f8a97675d44acddddd1eace25553aa8ee721233555d0188461b60aa1fb` (extracted-and-cmp-verified 716/716 vs the working tree)
- `novara-git-history-v4.bundle` — complete RAW history: `main` @ `ef1aca6` (165 commits) + `backup-t13-amend-4786dcd`, 642,608,100 B, SHA-256 `406e42eebe3c170353a8e47515658f4bac54c98c4fcf32076e38b4dda1f4f24f` — byte-identical to the earlier D171 v3 identity (deterministic bundle); `git bundle verify` = complete history; served as 14 resumable 45 MB parts.

## What is imported here (all files SHA-verified: GitHub blob SHA == local `git hash-object`)

- **Project identity**: `README.md`, `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `components.json`, `.gitignore`, `.dockerignore`
- **Deployment stack**: `Dockerfile`, `docker-compose.yml`, `.env.example`, `.env.production.example` (both templates verified empty-valued — no secrets)
- **Data**: `prisma/schema.prisma` (full 549-line schema: identity, catalog, sources, rights, playback, uploads, Wave)
- **Runbooks**: `DEPLOY.md` (self-hosting runbook), `ARCHITECTURE.md`, `SECURITY.md`
- **Core boot/security**: `src/instrumentation.ts`, `src/middleware.ts`, `src/lib/env.ts`
- **Ops scripts**: `scripts/backup-db.sh`, `scripts/db-push-safe.sh`, `scripts/healthcheck.sh`, `scripts/start-prod.sh`, `scripts/stop-prod.sh`, `scripts/rotate-secret.sh`, `scripts/rotate-logs.sh`, `scripts/watchdog.sh`, `scripts/dev-watchdog.sh`, `scripts/disk-report.sh`, `scripts/dev-test.sh`, `scripts/verify-crypto.ts`

## What is NOT imported here (and exactly where it lives)

1. **Application source bodies (~460 text files under `src/`, plus tests, rust/, remaining scripts and docs)** — the API-mediated import carries file content inside model-emitted payloads with a hard per-call ceiling; the complete tree rides the tarball and bundle byte-exact.
2. **Binaries (85 files: QA screenshots, mix covers, PWA icons, 3 variable fonts)** — text-only transport cannot carry binary faithfully; all present in the tarball and bundle.
3. **Oversize text (>130 KB)**: `DECISIONS.md` (555,608 B, the full D-1…D172 decision ledger) and `bun.lock` (231,699 B) — in the tarball.
4. **QA/reference artifacts** (`.screenshots/`, `qa-shots/`, `np-ref-*`, `search-ref-*`, `rss-watch.sh`, `ia_india.json`, `public/mixroom-export.zip`) — excluded per the standing "unnecessary generated files" law; preserved in the tarball.

## Secrets posture (measured before any upload)

- Env templates are empty-valued placeholders; the real `.env` is untracked by construction (`.gitignore`).
- The only credential-shaped constant in the codebase is the public YouTube Music WEB_REMIX API key — a public constant, commented as such in `src/lib/sources/adapters/ytmusic.ts`.
- The dev fallback secret is dev-only and fail-closed in production (`src/instrumentation.ts` refuses to boot without a ≥32-char random `NOVARA_AUTH_SECRET`).

## Restore paths

- **Full history**: `git clone novara-git-history-v4.bundle novara-restored` → 165 commits, fsck-clean, both branches.
- **Complete working tree (incl. binaries)**: extract the tarball into the checkout.
- **This repo**: `git clone` yields the import set above; combine with the tarball for a complete checkout.
