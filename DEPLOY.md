# NOVARA — DEPLOY.md (the self-hosting runbook)

How to put NOVARA on **your own server** and keep it alive. Written for the
state the repo ships in: Bun + Next.js 16 (App Router, standalone output) +
Prisma/SQLite, one live database at `db/custom.db`, ops scripts under
`scripts/`, deployment packaging in `Dockerfile` / `docker-compose.yml` /
`.env.production.example`.

Everything below was measured on the actual artifact, not guessed. The one
law repeated throughout: **the SQLite database is the only irreplaceable
state in the entire system — everything else is rebuildable.**

---

## 1. What you are deploying

| Piece | What it is | Where it lives |
|---|---|---|
| Next.js app (standalone) | UI + all APIs; built by `bun run build` into `.next/standalone/`, started with `node server.js` | image `/app` (Docker) or project tree (bare metal) |
| SQLite database | users, sessions, library, likes, history, playlists, the Wave feed | `db/custom.db` — **the only state that matters** |
| User uploads | owner-uploaded audio (25 MB cap, per-user isolation) | `db/uploads/` (`process.cwd()/db/uploads`) |
| Artwork cache | mirrored cover art, self-refilling, safe to lose | `db/artwork-cache/` (override: `ARTWORK_CACHE_DIR`) |
| Provider quota ledger | YouTube/others daily budget (JSON) | `db/provider-quotas.json` (override: `NOVARA_QUOTA_FILE`) |
| Wave relay (optional) | tiny socket.io service for live "listening now" + nudges; owns no data | `mini-services/wave-socket` (port 3033) |

**Runtime decision (measured):** production runs the standalone server under
**Node** (`node .next/standalone/server.js`). `src/` contains zero `bun:*`
imports and zero `Bun.*` API usage — nothing needs the Bun runtime — and the
Prisma engine traced into the bundle is
`libquery_engine-debian-openssl-3.0.x.so.node` (Debian glibc + OpenSSL 3.0),
which is why the Docker runner is `node:22-bookworm-slim`. Bun remains the
build/package manager (`bun.lock`, `bun run build`); package.json's
`bun .next/standalone/server.js` and `node …server.js` are behaviorally
equivalent here.

**Outbound network:** playback resolves through saavn / YouTube Music /
iTunes / Openverse / Jamendo / archive.org etc.; artwork proxy fetches
upstream covers. **Inbound:** only the app port (plus 80/443 if you terminate
TLS on the box).

---

## 2. Prerequisites

| What | Value | Note |
|---|---|---|
| OS | any Linux with Docker, or Node 22+ | sandbox-verified: Bun 1.3.14, Node 24 |
| RAM | 1 GB floor, 2 GB comfortable | container steady-state < 512 MB; the 1.5 GB spike is at **image build** time (Dockerfile pins `NODE_OPTIONS=--max-old-space-size=1536`) |
| Disk | ≥ 4 GB free | image + db + artwork cache + backups |
| Domain | optional but recommended | needed for HTTPS (§reverse proxy); app runs fine on a LAN IP |
| Docker | 20.10+ / Compose v2 | the easy path; without it use §bare metal |

---

## 3. The environment — read this before first boot

Copy the template and fill it in:

```bash
cp .env.production.example .env
openssl rand -base64 48        # → NOVARA_AUTH_SECRET
nano .env
```

### THE PATH TRAP (read twice)

Prisma resolves a **relative** `file:./db/custom.db` URL against the directory
of the *generated Prisma client* (`node_modules/.prisma/client`, inside the
standalone bundle) — **not** against the project root. In a full checkout it
happens to land close enough; in a rebuilt/standalone layout it silently
creates a **brand-new empty database** somewhere under `.next/`. Production
therefore always uses an **absolute** path:

- bare metal: `DATABASE_URL="file:/srv/novara/db/custom.db"`
- Docker: `file:/app/db/custom.db` (compose enforces this override; the
  `environment:` map wins over `env_file:`)

### Env var table (complete, audited against src/)

| Variable | Required? | Purpose / default |
|---|---|---|
| `DATABASE_URL` | **REQUIRED** | SQLite location — use an absolute `file:` path (see trap above) |
| `NOVARA_AUTH_SECRET` | **REQUIRED in prod** | ≥ 32 random chars (`openssl rand -base64 48`). The server **refuses to boot** without it (`instrumentation.ts → assertAuthSecret`) |
| `NOVARA_DOWNLOAD_KEY` | optional | key-gates `GET /api/v1/download?key=…`; unset ⇒ honest 404 for everyone (`openssl rand -hex 24`) |
| `NEXT_PUBLIC_SITE_URL` | optional | canonical public origin for share-card `og:image` URLs; unset ⇒ falls back to the request origin |
| `JAMENDO_CLIENT_ID` | optional | full-length CC playback; absent ⇒ NOT_CONFIGURED |
| `YOUTUBE_API_KEY` | optional | official search + IFrame embed; quota-ledgered (~100 searches/day) |
| `SOUNDCLOUD_CLIENT_ID` / `SOUNDCLOUD_CLIENT_SECRET` | optional | official API; absent ⇒ NOT_CONFIGURED |
| `OPENVERSE_API_KEY` | optional | raises Openverse rate limits |
| `SAAVN_BASE_URL` | optional | pin a self-hosted JioSaavn API base (kills the public mirror's cold starts) |
| `YT_REGION` | optional | YouTube geo bias, ISO-3166 alpha-2, default `US` |
| `AUDIUS_APP_NAME` | optional | Audius attribution, default `NOVARA` |
| `ITUNES_COUNTRY` | optional | iTunes storefront, default `in` |
| `NOVARA_ALLOW_LAN` | optional | `=1` lets source fetches hit LAN/private IPs (trusted networks only) |
| `ALLOW_PRIVATE_SOURCES` | optional | `=1` disables the private-range guard entirely — **never in production** |
| `NOVARA_QUOTA_FILE` | optional | quota ledger path; default `db/provider-quotas.json` |
| `ARTWORK_CACHE_DIR` | optional | artwork cache dir; default `<cwd>/db/artwork-cache` |
| `PORT` / `HOSTNAME` | deployment | standalone server bind (`HOSTNAME=0.0.0.0` is pinned by the Dockerfile) |
| `NODE_ENV` | deployment | `production` — set by start scripts / Dockerfile |

Discrepancy worth knowing: `.env.example` suggested `AUDIUS_APP_NAME="NOVARA-Music"`
but the code default (`src/lib/env.ts`) is `NOVARA` — cosmetic either way;
`.env.production.example` follows the code.

---

## 4. Quick start — Docker Compose (recommended)

```bash
# on the server, from the checkout
mkdir -p db                                   # the bind-mount target
cp .env.production.example .env && nano .env  # REAL secret, absolute path baked by compose
bun install && bunx prisma db push            # schema → ./db/custom.db (host-side)
docker compose up -d --build
./scripts/healthcheck.sh                      # → "healthcheck OK: … → 200"
```

What compose does:

- builds the multi-stage `Dockerfile` (bun deps → bun build → **node:22-bookworm-slim** runner, non-root `node` user, `HEALTHCHECK` on `/`)
- binds `./db:/app/db` — chosen over a named volume **on purpose**: the host
  tooling this repo ships (`scripts/backup-db.sh`, `scripts/rotate-secret.sh`,
  `bunx prisma db push`) all expect the database in the project tree
- overrides `DATABASE_URL=file:/app/db/custom.db` (environment beats env_file)
- `restart: unless-stopped`; container healthcheck every 30 s
- commented-out, ready-to-uncomment: **caddy** (auto-HTTPS) and the **Wave
  relay** service

Container quirks to know:

- uid: the container runs as `node` (uid 1000) — `chown -R 1000:1000 db` if
  the bind mount ever mismatches.
- The runner image contains **only the standalone bundle** (no bun, no prisma
  CLI). Schema operations therefore run **from the host checkout** against
  `./db` (§migrations) — that is also why the bind mount exists.
- Logs: `docker compose logs -f app` (add the commented `logging: max-size`
  block so json-file logs don't grow forever).

---

## 5. Bare metal (no Docker)

```bash
# Node 22+ and Bun 1.3+ installed, repo checked out
bun install
cp .env.production.example .env && nano .env       # secrets! (§3)
mkdir -p db && bunx prisma db push                 # fresh DB only — skip if you bring one
bun run build                                      # production build (~40 s, 1.5 GB spike)
node .next/standalone/server.js                    # or: bun run start
./scripts/healthcheck.sh
```

`scripts/start-prod.sh` / `scripts/stop-prod.sh` wrap this: start-prod is
idempotent (refuses to double-boot), auto-detects a production build via
`.next/BUILD_ID`, writes `run/novara.pid`, logs to `server.log`.

### systemd unit (VPS)

```bash
sudo tee /etc/systemd/system/novara.service >/dev/null <<'UNIT'
[Unit]
Description=NOVARA music server
After=network-online.target
[Service]
User=novara
WorkingDirectory=/srv/novara
# .env is loaded by Next from the WorkingDirectory — secrets stay out of the unit
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /srv/novara/.next/standalone/server.js
Restart=always
RestartSec=5
# hardening (optional but free)
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/srv/novara/db
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl enable --now novara
```

pm2 also works (`pm2 start "bun run start" --name novara && pm2 save`) —
under pm2, skip `scripts/watchdog.sh`; keep `scripts/backup-db.sh` in cron.

### PaaS — honest SQLite verdict

- **Works only with a real persistent volume:** Fly.io (volume at `/data`,
  `DATABASE_URL=file:/data/db/custom.db`), VPS-like container hosts, Docker
  hosts with a bind mount.
- **Fails with SQLite:** Railway/Render/Heroku-style ephemeral filesystems —
  every redeploy **wipes the entire library**; NFS-backed disks corrupt
  SQLite WAL state under load.
- Correct PaaS pattern = managed Postgres, which is a schema/datasource
  change and explicitly out of scope for this snapshot.

---

## 6. Reverse proxy (WebSocket-aware)

The Wave client opens a **socket.io** connection to your public origin with
path `/` and query `?XTransformPort=3033`; the proxy must route that query to
the relay (port 3033) and everything else to the app (port 3000). Without a
relay running, the socket just never connects — the app degrades gracefully
(live presence stays empty, nothing else breaks).

### Caddy (automatic HTTPS)

`Caddyfile.production`:

```caddyfile
music.example.com {
        @wave query XTransformPort=*
        handle @wave {
                reverse_proxy 127.0.0.1:3033
        }
        handle {
                reverse_proxy 127.0.0.1:3000
        }
}
```

Caddy issues/renews certificates automatically and forwards WebSocket
upgrades natively. In the commented compose `caddy` service, point it at
`app:3000` (and `host.docker.internal:3033` + `extra_hosts:
["host.docker.internal:host-gateway"]` for the host-networked relay). A
sandbox-era reference lives in the repo-root `Caddyfile` (:81, same query
routing).

### nginx (WebSocket headers REQUIRED)

```nginx
# http{} context — how a socket.io Upgrade is recognized
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
# the XTransformPort router: ?XTransformPort=3033 → relay, else → app
map $arg_XTransformPort $novara_upstream {
    default 127.0.0.1:3000;
    3033    127.0.0.1:3033;
}
server {
    listen 80;
    server_name music.example.com;
    client_max_body_size 30m;          # uploads are app-capped at 25 MB

    location / {
        proxy_pass http://$novara_upstream;
        proxy_http_version 1.1;                       # REQUIRED for WebSocket
        proxy_set_header Upgrade    $http_upgrade;    # REQUIRED for WebSocket
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;       # idle sockets live through long listens
        proxy_buffering off;           # audio Range responses stream untouched
    }
}
```

For TLS with nginx: `certbot --nginx -d music.example.com` (or terminate at
Caddy and drop nginx). In Docker, replace `127.0.0.1` upstreams with
compose service names.

### HTTPS notes

- The app already sends `Strict-Transport-Security: max-age=31536000;
  includeSubDomains` on **every** response — once browsers see it over HTTPS,
  plain-HTTP subdomains of that hostname are forced to HTTPS. Point HSTS at a
  hostname you will keep on TLS.
- Set `NEXT_PUBLIC_SITE_URL=https://music.example.com` so share-card images
  resolve to absolute https URLs.
- Behind a proxy, `X-Forwarded-Proto: https` must be forwarded (both configs
  above do it) — the download route's rate limiter keys off `x-real-ip`.

---

## 7. Migrations

This project uses **`prisma db push`** (schema sync), not migrate files —
`package.json` wires it through `scripts/db-push-safe.sh`:

- `bun run db:push` — pushes WITHOUT `--accept-data-loss`: a change that
  would destroy data makes Prisma **REFUSE** instead of wiping. Default is safe.
- `bun run db:push -- --force` (or `NOVARA_ALLOW_DATA_LOSS=1`) — explicit
  data-loss intent. **Take a hot snapshot first:** `bash scripts/backup-db.sh`.
- Fresh box: `mkdir -p db && bunx prisma db push` creates the schema (no
  seed required; nothing else to initialize).
- Bring your own DB: copy a backup (§8) into `db/custom.db` and skip the push.

Docker: schema ops run **from the host checkout** (the runner image has no
Prisma CLI by design) — `DATABASE_URL` must point at the same `./db` the
container uses; on the host that means the absolute path from §3.

---

## 8. Backups & restore — The One Thing

**Copies of the database, off the machine, on a schedule.** Everything else
here is replaceable — code is in git, secrets are re-generable — but
`db/custom.db` holds the library, likes, history, playlists, and sessions. A
backup on the same disk as the database is not a backup, it is a wish.

`scripts/backup-db.sh` already does the hard part: a `VACUUM INTO` snapshot
on a read-only connection (consistent while the server stays up), an
integrity check, a `.sha256` checksum, and 14-day retention into
`db/backups/`.

```bash
# cron — every 30 minutes is enough for a music library
*/30 * * * * cd /srv/novara && ./scripts/backup-db.sh >> /var/log/novara-backup.log 2>&1
# off-box copy (pick one) — this line is the difference between feature and survival
rsync -a /srv/novara/db/backups/ backup-host:/novara-backups/
rclone copy /srv/novara/db/backups/ remote:novara-backups
```

**Restore:** stop the server (`scripts/stop-prod.sh` or
`docker compose stop app`), verify the checksum (`sha256sum -c
<file>.sha256`), copy the snapshot over `db/custom.db`, start again. The
snapshot is a complete, compacted database — no replay, no WAL surgery.
`db/artwork-cache/` never needs restoring (it refills itself); `db/uploads/`
does — include it in your off-box copy if you use uploads.

---

## 9. Secret rotation

`scripts/rotate-secret.sh` generates a fresh `NOVARA_AUTH_SECRET`
(`openssl rand -base64 48`), backs up `.env` to `.env.bak-<timestamp>`,
writes it, and restarts the server. What the listener experiences:

- **Active sessions do NOT die.** Session tokens are opaque random values
  stored as SHA-256 hashes in the database — never signed with this secret
  (verified: `/api/v1/auth/me` answered 200 before and after rotation).
- **What breaks:** connected-account credentials (Subsonic, SoundCloud keys —
  anything in the AES-256-GCM v2 envelope) are encrypted with a key derived
  from the secret. Under the new secret their GCM auth tags fail, decryption
  fails **closed** (null, no crash), and those integrations present as
  not-configured until re-entered.
- Liked songs, history, playlists, queue: plain DB rows — unaffected.

Docker: rotate the `.env`, then `docker compose up -d` (recreate, not
restart, so env_file is re-read). The bare-metal script restarts for you.
Note for the archive-download key: a `.novara-secrets/download-key` file
(chmod 600) **wins** over `NOVARA_DOWNLOAD_KEY` — containers use the env
channel only; never ship the file.

A secret that shipped once? Rotate, don't hope.

---

## 10. Health checks & monitoring

| Probe | What it answers | Use for |
|---|---|---|
| `/` | 200 + app shell | the default liveness probe (Dockerfile HEALTHCHECK, scripts/healthcheck.sh) |
| `/api` | `{ok:true, service:"novara-api", time:…}`, `no-store` | JSON monitoring, uptime services |

```bash
./scripts/healthcheck.sh          # → healthcheck OK: http://127.0.0.1:3000/ → 200
./scripts/healthcheck.sh /api     # → healthcheck OK: http://127.0.0.1:3000/api → 200
PORT=3000 ./scripts/healthcheck.sh
```

Watch for: `docker compose ps` (healthy/unhealthy), `docker compose logs -f
app`, or journalctl under systemd. Boot-time behavior worth knowing:
`instrumentation.ts` warms provider sessions + the catalog artwork sweeper at
boot (≈1 s, background) — first taps are warm by design, so a healthy
healthcheck on `/` implies the warm path ran.

---

## 11. Upgrade procedure

**Docker:**

```bash
cd /srv/novara && git pull
bash scripts/backup-db.sh                      # always before an upgrade
bun install && bunx prisma db push             # host-side schema sync (safe-guarded)
docker compose up -d --build                   # rebuild + recreate in one step
./scripts/healthcheck.sh
```

**Bare metal:**

```bash
cd /srv/novara && git pull
bash scripts/backup-db.sh
bun install && bunx prisma db push
bun run build                                  # new BUILD_ID
scripts/stop-prod.sh && scripts/start-prod.sh
./scripts/healthcheck.sh
```

Rollback = redeploy the previous git revision (image or checkout); the DB
snapshot from before the upgrade is your undo button for schema changes.

---

## 12. Troubleshooting (the guardian lessons, distilled)

- **"Port 3000 already in use" / start-prod says "already running"** —
  something serves the port (a second instance, a dev server). `ss -ltnp |
  grep 3000` to find it; `scripts/stop-prod.sh` stops the one with the
  pidfile truth; dev servers hold `.next/dev/lock` and must not run in prod
  anyway.
- **Server refuses to boot with a NOVARA_AUTH_SECRET error** — that is
  `assertAuthSecret()` doing its job: production without a ≥ 32-char secret
  is a fatal config error by design. Fix `.env` (§3), restart. In dev the
  same miss only warns (fallback secret) — do not carry that habit to prod.
- **Blank pages after an upgrade / "BUILD_ID missing"** — a stale or partial
  build: HTML pinned by an old build references content-hashed chunks that
  no longer exist. Rebuild (`bun run build`), confirm `.next/BUILD_ID` and
  `.next/standalone/.next/static/` exist, restart, hard-refresh. The
  Dockerfile `test`s these artifacts during the image build so the failure
  surfaces at build time, not at 2 a.m.
- **Fresh empty library after a rebuild** — the relative `DATABASE_URL` trap
  (§3): Prisma created a new DB inside the bundle. Point
  `DATABASE_URL` at the absolute path, delete the stray file, restore your
  real `db/custom.db`.
- **Uploads vanish** — uploads live in `db/uploads/` (cwd-relative): keep the
  cwd stable (systemd `WorkingDirectory`, compose bind mount) or set
  `ARTWORK_CACHE_DIR`-style discipline for `NOVARA_QUOTA_FILE` too.
- **The Wave never connects** — no relay is running (normal for a personal
  deployment) or the proxy doesn't route `?XTransformPort=3033` (§6). With
  the relay in Docker it needs `network_mode: host` because its
  `APP_ORIGIN`/port are hardcoded (`mini-services/wave-socket/index.ts`).
- **`/api/v1/download` always 404** — fail-closed by design: no
  `NOVARA_DOWNLOAD_KEY` set (or no archive in `download/`) means no download
  endpoint, ever. Also: the key alphabet is URL-safe — a base64 `+` in a
  query param decodes as a space and silently 404s a correct key; use
  `openssl rand -hex 24`.
- **`.next/standalone/` is full of project files (an `.env` copy! `db/`, `download/`)** — not a leak in your packaging, but stock Next 16 behavior: it copies `.env`/`.env.production` into the standalone tree by design, and its file tracer pulls any literally-referenced `fs` paths (this app reads `db/provider-quotas.json`, `download/novara-project.tar.gz`, `db/uploads`…) into the trace. Consequences: (a) **never archive or ship `.next/`** — §13's archive rules exclude it; (b) the Docker image stays clean anyway, because `.env`/`db/`/`download/` never enter the build context (`.dockerignore`); (c) runtime secrets still come only from the real environment — the standalone `.env` copy is a build-time snapshot and is why compose overrides `DATABASE_URL` at runtime.
- **Permission denied writing to ./db (Docker)** — uid mismatch: the
  container writes as uid 1000; `chown -R 1000:1000 db`.
- **Healthcheck flapping right after start** — `start_period: 25s` covers
  boot warm-up; a probe failing *after* that means the app is actually
  unhappy — read the logs.

---

## 13. Archive & command safety (audit fixes D103/D108)

- **Archives never carry secrets.** Distributable archives exclude `.env`,
  `.env.bak-*`, `.novara-secrets/`, runtime logs, build artifacts. Same law
  for the Docker build context: `.dockerignore` keeps `.env`,
  `.novara-secrets/`, `db/` and `node_modules/` out — no secrets and no live
  database in image layers. Only `.env.example` / `.env.production.example`
  (placeholders) ship.
- **The archive download is key-gated (F-AUDIT-1, P0).** The full-project
  archive carries the live database, so `/api/v1/download` requires
  `?key=$NOVARA_DOWNLOAD_KEY` (never in logs, docs, or inside the archive);
  missing/wrong key ⇒ 404 (fail closed), rate-limited 8/min/IP, file lives
  ONLY in `download/` outside the served `public/` tree — a plain static URL
  must never exist (delete stale `public/novara-project.tar.gz` on sight).
- **Destructive DB commands are guarded** (§7): refuse-by-default pushes,
  explicit `--force`/`NOVARA_ALLOW_DATA_LOSS=1`, warned `db:reset`.
