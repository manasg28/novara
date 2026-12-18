# NOVARA MUSIC

**One player. Multiple authorized sources. One personal music experience.**

NOVARA MUSIC is a rights-aware music streaming, discovery and personal music
management platform. Basic listening is free; independent artists get a real
place; every playable track has a verified rights record — the resolver
**fails closed**.

```
┌──────────────────────────────────────────────────────────────────┐
│  One global audio engine · embedded engine · persistent player   │
│  Home · Discover · Search · Radio · Library · Uploads · Admin    │
├──────────────────────────────────────────────────────────────────┤
│  REST API /api/v1  ·  session auth  ·  rate limits  ·  audit     │
│  Rights engine (fail-closed)  ·  Playback resolver  ·  Failover  │
├──────────────────────────────────────────────────────────────────┤
│  Sources: Audius · Archive · Openverse · iTunes/Deezer (30s      │
│  previews) · ccMixter · Radio Browser · YouTube/Jamendo (keys)   │
└──────────────────────────────────────────────────────────────────┘
```

---

## Quick start (clean environment)

Requirements: **Node 20+** (tested on 24) or **Bun 1.1+**, no external services.

```bash
# 1. install
bun install            # or: npm install

# 2. configure
cp .env.example .env   # DATABASE_URL works as-is; add secrets as needed

# 3. create the database schema
bun run db:push        # Prisma → SQLite (db/custom.db)

# 4. run
bun run dev            # http://localhost:3000
```

First account registered becomes **ADMIN**. The sign-in dialog's “Explore with
the demo listener” provisions a dedicated per-visitor guest session on the fly
(`POST /api/v1/auth/demo` — one throwaway USER account per visitor, standard
USER role); there is no shared demo account or fixed password.

## Backend verification

```bash
# dev server must be running; outbound network needed for LIVE checks
bun run verify:backend   # 23-check harness → docs/VERIFICATION_REPORT.md
bun run verify:crypto    # 22-check encryption/decryption harness (D-26)
```

Executes the 23-check verification harness against the live server and writes
`docs/VERIFICATION_REPORT.md` (PASS/FAIL/BLOCKED per check — blocked external
dependencies are never counted as passed). Last run: **23 PASS · 0 FAIL · 0 BLOCKED**
(2026-11-06, live Audius resolve/refresh/failover). The crypto harness verifies
the v2 secret-encryption scheme, legacy migration and the production fail-closed
guard: **22 PASS · 0 FAIL**.

## The architecture in one paragraph

A Next.js 16 modular monolith. Route handlers only validate + delegate; all
logic lives in domain services (`src/lib/{catalog,playback,rights,sources,services}`).
Canonical identity (`Recording` + `TrackIdentifier`) is strictly separated from
provider identity (`TrackSource.sourceId/externalId`) — provider IDs are never
primary keys. Every recording carries a `RightsRecord` (category, evidence,
territory rules) that the playback resolver checks **before** source ranking.
Sources implement a typed `SourceAdapter` contract (search / metadata /
availability / resolvePlayback / refreshPlayback / healthCheck); one broken
source can never break the app (circuit breakers, bounded timeouts, error
normalization). The browser streams authorized audio **directly from the
source** — the app server never proxies third-party audio bytes.

## Key commands

| Command | Purpose |
|---|---|
| `bun run dev` | Dev server on :3000 |
| `bun run lint` | ESLint |
| `bun run typecheck` | Strict TypeScript gate (`tsc --noEmit`; enforced by `next build`) |
| `bun run build` | Production build (standalone output) |
| `bun run db:push` | Apply `prisma/schema.prisma` to SQLite |
| `bun run verify:backend` | 23-check verification harness |
| `bun run verify:crypto` | Encryption/decryption verification harness |
| `GET /api/v1/openapi` | OpenAPI 3.0 document |

## Configuration

See `.env.example` (safe template — real values stay in the untracked `.env`).
Nothing beyond `DATABASE_URL` is required for development:
- **Audius / Internet Archive / Openverse / ccMixter / iTunes / Deezer** work
  with no credentials (iTunes/Deezer serve licensed 30s previews only).
- **Jamendo** activates with `JAMENDO_CLIENT_ID` (free registration); without
  it the source honestly reports `NOT_CONFIGURED` and is excluded.
- **YouTube** activates with `YOUTUBE_API_KEY` (Data API v3) and plays through
  the official IFrame embed (ads/controls per YouTube's terms).
- **SoundCloud** requires official `SOUNDCLOUD_CLIENT_ID` + `_SECRET`; it stays
  honestly `NOT_CONFIGURED` until legitimate credentials exist.
- **NOVARA_AUTH_SECRET** is REQUIRED in production — cryptographically random,
  ≥ 32 chars (`openssl rand -base64 48`). The server refuses to start without
  it (`src/instrumentation.ts`) and the crypto layer never falls back to a
  predictable key. Development uses an isolated fallback with a loud warning.

## Documentation map

| Document | Contents |
|---|---|
| `ARCHITECTURE.md` | System design, module boundaries, data model |
| `IMPLEMENTATION_PLAN.md` | Phase plan + exit criteria |
| `DECISIONS.md` | Every significant engineering decision (D-1…D-12) |
| `SECURITY.md` / `docs/SECURITY_REPORT.md` | Policy + verified review |
| `docs/VERIFICATION_REPORT.md` | Harness results |
| `docs/PERFORMANCE_REPORT.md` | Measured latencies vs targets |
| `docs/GITHUB_RESEARCH.md` | Open-source evaluation (Navidrome, Feishin, …) |

## API surface (all under `/api/v1`)

`auth/{register,login,logout,me,demo}` · `catalog/{search,discover,radio,home}` ·
`tracks/:id`(+`/sources`) · `albums/:id` · `artists/:id` ·
`playback/resolve` · `playback/sessions(+/:id,/refresh,/events,/failover)` ·
`sources(+/:id/health,/:id/connect)` · `library(+/tracks/:id)` ·
`playlists(+/:id,/tracks,/tracks/:itemId)` · `uploads(+/:id,/:id/stream)` ·
`rights/tracks/:id` · `prefs` · `admin/{sources,sources/:id/disable,rights/verify,rights/suspend,playback/metrics}`

## Honest status

**Live and verified**: Audius catalog + playback (real authorized streaming,
full-length), Openverse (full-length CC), Internet Archive (etree/netlabels
search; playback depends on archive.org file availability), iTunes/Deezer
(licensed 30s previews with preview→full crossmatching), ccMixter, Radio
Browser live stations, rights fail-closed engine, territory rules, failover
with recording-identity assertion, uploads (server + device-local), library,
playlists, radio, search, admin console, metrics, rate limiting, session auth,
repository hygiene (`.env`/`db/` untracked; `.env.example` template).

**Intentionally pending**: YouTube (adapter + official IFrame embed engine
ready and wired; needs `YOUTUBE_API_KEY`), Jamendo (adapter ready and
fixture-verified; needs `JAMENDO_CLIENT_ID`), SoundCloud (official API only;
needs legitimate credentials), personal servers (Subsonic/Navidrome — adapter
ready, per-user credentials AES-256-GCM at rest), payment processing
(entitlement infrastructure only — no fake checkout). Full HLS playback
(descriptor transport exists) is not yet bundled with an HLS player library.

**Not permitted by design**: rehosting/transcoding third-party audio, stream
ripping, DRM circumvention, offline caching of provider content beyond terms.

## License / attribution

Application code: NOVARA. Catalog content remains the property of its creators;
sources are attributed in-product (`via {source}`, license badges, source links).
