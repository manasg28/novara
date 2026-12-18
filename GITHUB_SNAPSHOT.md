# GITHUB_SNAPSHOT — repository state, verification gates, restore paths

_Last updated 2026-12-18, after the D168 full recovery & synchronization pass. Ledger of record: `DECISIONS.md` D168/D168-EXEC/D168-FIN (in the preservation artifacts; the copy here summarizes)._

## 1. What this GitHub repository currently contains

**49 files, all byte-exact against the authoritative working tree @ `1724c32`** (blob-SHA gates passed: `next.config.ts` `b8ce6838…`, `src/lib/player/store.ts` `1c5fc3ec…`, `DEPLOY.md` `683ff393…`, plus line-count gates on every import):

- Project identity + configs: `README.md`, `package.json`, `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `components.json`, `.gitignore`, `.dockerignore`
- Deploy stack: `Dockerfile`, `docker-compose.yml`, both env templates (`.env.example`, `.env.production.example` — empty-valued)
- Docs: `ARCHITECTURE.md`, `DEPLOY.md`, `SECURITY.md`, this file
- `prisma/schema.prisma`
- Boot/security core: `src/instrumentation.ts`, `src/middleware.ts`, `src/lib/env.ts`
- Lib primitives: `src/lib/{chrome,errors,haptics,logger,utils}.ts`
- **Player store core**: `src/lib/player/{store,hooks,keyboard,nav,progress,stage-dismiss,video-theater,waveform}.ts` + `src/lib/player/slices/{identity,ui-chrome}.ts`
- 12 ops scripts incl. `verify-crypto.ts`

## 2. What is NOT yet on GitHub (honest inventory)

- **497 text files** (4.77 MB) — queued in `/home/z/backup-delivery/github-import-queue.json`, priority-ranked (rank 1 = player engine/playback resolver/source adapters), imported by cron `579040` (3×/day, ≤200 KB/run, verify-then-advance). Until those land, **a fresh clone of ONLY this GitHub tree is not buildable** — it lacks most of `src/`.
- **100 binaries** (fonts, PNG artwork, wasm, ico) — the plugin JSON transport mangles binary content; they ride the artifacts only.
- **5 oversize text files** (`DECISIONS.md` 555 KB, `bun.lock` 231 KB, 3 benchmark JSONs) — same channel.

## 3. The complete project — one command away

The authoritative tree + FULL git history (170 commits @ `1724c32`, incl. `backup-t13-amend`) is preserved and served by the app itself:

| Artifact | Size | SHA-256 |
|---|---|---|
| `novara-git-history-v6.bundle` | 643,655,371 B | `fd578a17865b3da2d2d235f4562b8785aa4bbcfdf8c5ac73f43562c886605bba` |
| `novara-worktree-v6.tar.gz` | tracked tree @ `1724c32` | `b2d44779eaa714d904f72620ba2a4ca8b54740adf844370ac6ddf5b7e4ae6667` |
| 14 bundle parts | reassembly SHA EXACT | see `SHA256SUMS.txt` |

**Fetch** (from the app's public origin): `/delivery/novara-worktree-v6.tar.gz`, `/delivery/novara-v6-part-00` … `-13`, `/delivery/SHA256SUMS.txt`, `/delivery/MANIFEST.md`. Range/206 verified.

**Restore full history:** `cat novara-v6-part-* > bundle && git bundle verify bundle && git clone -b main bundle novara`

**Complete this GitHub repo with one push** (owner credentials): restore from the bundle, then `git push https://github.com/manasg28/novara main` — or let the cron queue finish (~9 days).

## 4. Security posture

- Zero credentials in every pushed file and artifact (full-set scan: credential patterns + high-entropy assignments). Only hit: the **public** YouTube Music WEB_REMIX innertube constant in `ytmusic.ts`, commented as public-by-design (D171-D173 law).
- `.env*`, `db/`, `node_modules/`, `.next/` are untracked (gitignore audited). Real secrets stay env-only; templates ship empty-valued.

## 5. Verification gates (2026-12-18, all executed)

eslint EXIT 0 · `tsc --noEmit` clean · bun test **211/211** (928 expects) · `verify:crypto` **22/22** · `verify:backend` **24/24** · `/manifest.webmanifest` 200 via dynamic route · fresh-clone buildability restored (9 orphan ui components importing uninstalled peer deps removed — commit `40d5615`). Production build intentionally not run in-sandbox (D29 law; off-sandbox `scripts/start-prod.sh` path).
