# GITHUB SNAPSHOT — manasg28/novara (public)

**Truth source:** local sandbox repo `/home/z/my-project`, HEAD `bb5b05f` (D188-prep on D187-EXEC `1249d20`).
**Remote model:** GitHub converges to **byte-exact FILE state** via sha-gated sync commits — not a mirror of local commit history. Every landed file is verified with `git hash-object` locally vs the remote blob sha (the "SHA gate").

## Deploy from GitHub (the owner's server flow)

```bash
git clone https://github.com/manasg28/novara && cd novara
cp .env.production.example .env      # fill real values (NOVARA_AUTH_SECRET REQUIRED — server refuses to boot without it)
bun install                          # postinstall auto-runs `bun run assets:restore` (rebuilds fonts/wasm/icons byte-exact)
bun run build                        # next build (standalone)
bun run start                        # NODE_ENV=production, serves on the host/port you map
```

- **Binaries travel as text:** the sync transport is text-only, so the 29 deploy-essential binaries (3 variable fonts, wasm analyzer, PWA icon set, splash, mix covers, favicon, og-cover — 1.67 MB) ride as base64 shards in `assets-b64/` with a sha256 manifest. `scripts/decode-assets.ts` restores them byte-exact (idempotent; wired to `postinstall`). A corrupt shard fails loudly instead of shipping a broken font.
- **bun.lock is artifact-only** (236 KB, above the transport's per-call budget): a fresh clone resolves dependencies from `package.json` via plain `bun install`; `--frozen-lockfile` requires the lockfile from the artifact bundle below.
- **DECISIONS.md is artifact-only** (663 KB) for the same reason — the full decision log lives in the bundle, not the git remote.
- **The SQLite DB is not in git** (never committed, by law): Prisma creates it — `bunx prisma db push` (or `bun run db:push`) on first deploy. `DATABASE_URL` in `.env` points it at `file:/srv/novara/db/custom.db` (or wherever the server keeps it).

## What is on the remote (state of this snapshot)

- **Landed byte-exact (sha-gated):** the full config layer (next.config.ts, package.json with `assets:restore`, tsconfig, tailwind/postcss/eslint, Dockerfile, docker-compose, DEPLOY.md, ARCHITECTURE.md, SECURITY.md, README.md), the D185 law cores (`playback/race.ts`, `player/queue-math.ts`, `catalog/feed-exclude.ts`), the player store + 9 slices + queue-math, the D186 theme/appearance layer (`ui-theme.ts`, `accent-pref.ts`, `nav-intent.ts`, `pwa.ts`), `layout.tsx` (toast-seat 152px + pre-paint bootstrap), `manifest.ts` (PWA route), `public/sw.js` r3, `instrumentation.ts` (boot warmers), prisma schema, the three d185 test suites, the guard + raster/probe/sweep scripts, and the asset-pack layer (`pack-assets.ts`, `decode-assets.ts`, `package.json` wiring).
- **In flight (queue v4):** 471 remaining files / ~6.2 MB — rank 0 = the 30 `assets-b64/` shards, then src (lib → components → features → app), tests, scripts/docs, the rest. Three parallel importer jobs (583652 A / 583653 B / 583654 C) drain ~150 KB per run at the platform's 3-runs/day cap each, verify-then-advance, and can never push mixroom/vibe/manifest.webmanifest/.env/db paths (hard prohibitions in their payloads).
- **Deleted from the remote (resurrection purge):** `src/middleware.ts`, `src/components/mixroom/**` — stale D168/D177-era paths removed locally in D186; the remote must obey the same law.

## True history + full binaries (the one-command path)

The remote's commit chain is sync commits, not the project's real 168-commit history. To land TRUE history AND every binary as real files (no base64, no artifacts needed):

```bash
# on the sandbox's public preview: download all parts from /delivery/
cat novara-v7-part-* > novara.bundle && git bundle verify novara.bundle
git clone -b main novara.bundle novara-full && cd novara-full
git push --force https://github.com/manasg28/novara main   # owner credentials required
```

`public/delivery/` (served by the running app) holds `novara-git-history-v7.bundle` + split parts + `novara-worktree-v7.tar.gz` + `SHA256SUMS.txt` + `MANIFEST.md` — `sha256sum -c` gates the reassembly.

## Secrets posture (public repo)

Audited 2026-12-23 (D188): no `.env`/key/secret file was ever tracked in local history (`git log --all --diff-filter=A` empty for `.env`, `*.pem`, `*.key`, `.novara-secrets*`, `db/*`); tracked templates (`.env.example`, `.env.production.example`) carry empty credential slots only; `.gitignore` blocks `.env*`, `*.db`, `.novara-secrets/`, uploads. The only key-shaped string in source is the **public** YouTube Music WEB_REMIX API key (`src/lib/sources/adapters/ytmusic.ts`) — a public constant embedded in YouTube Music's own web client, annotated as such in code.
