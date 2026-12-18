# NOVARA MUSIC — Architecture

> One player. Your music. Your way.

NOVARA MUSIC is a music streaming, discovery and personal music management platform.
This document describes the system architecture of the Foundation Build (v1.0).

---

## 1. System Overview

NOVARA MUSIC is a **modular monolith** built on Next.js 16 (App Router) with a strictly
layered backend and a view-driven single-page frontend. The application server never
proxies third-party audio bytes: authorized playback resources are handed to the browser
as short-lived playback descriptors and consumed directly by the unified audio engine.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                            CLIENT (Browser)                             │
│  ┌───────────────┐  ┌──────────────┐  ┌──────────────────────────────┐  │
│  │  App Router     │  │ Player Store │  │      Audio Engine            │  │
│  │ (18 real       │←→│  (zustand)   │←→│ (1 HTMLAudioElement,         │  │
│  └───────────────┘  └──────────────┘  │  Media Session, recovery)    │  │
│                                       └──────────────┬───────────────┘  │
│  UI: design tokens · views · persistent player · full-screen NP        │
└──────────────────────────────────────────────────────┼──────────────────┘
                          fetch (JSON, cookies/bearer)       │ direct authorized audio
┌──────────────────────────────────────────────────────▼──────────────────┐
│                        NEXT.JS APPLICATION SERVER                       │
│  ┌──────────────────────── Route Layer: /api/v1 ─────────────────────┐  │
│  │  auth · catalog · playback · sources · library · playlists ·      │  │
│  │  uploads · rights · admin · openapi                               │  │
│  │  middleware chain: rate-limit → auth → zod validation → handler    │  │
│  └──────────────────────────────┬────────────────────────────────────┘  │
│  ┌──────────────────────────────▼────────────────────────────────────┐  │
│  │                        SERVICE LAYER (domains)                     │  │
│  │  ┌──────────┐ ┌──────────┐ ┌─────────┐ ┌──────────┐ ┌──────────┐ │  │
│  │  │ catalog  │ │ rights   │ │ playback│ │ sources  │ │ library/ │ │  │
│  │  │ search   │ │ engine   │ │ resolver│ │ registry │ │ playlists│ │  │
│  │  │ identity │ │ territory│ │ sessions│ │ adapters │ │ uploads  │ │  │
│  │  └──────────┘ └──────────┘ └─────────┘ └──────────┘ └──────────┘ │  │
│  │  ┌──────────┐ ┌──────────┐ ┌─────────┐ ┌──────────┐ ┌──────────┐ │  │
│  │  │ auth     │ │ users &  │ │ admin & │ │ health/  │ │ metrics &│ │  │
│  │  │ sessions │ │ prefs    │ │ audit   │ │ breaker  │ │ cache    │ │  │
│  │  └──────────┘ └──────────┘ └─────────┘ └──────────┘ └──────────┘ │  │
│  └──────────────────────────────┬────────────────────────────────────┘  │
│  ┌──────────────────────────────▼────────────────────────────────────┐  │
│  │                INFRASTRUCTURE (Prisma/SQLite, fs, cache)          │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
                    │                          │
      ┌─────────────▼──────────┐   ┌───────────▼─────────────┐
      │   External sources     │   │  First-party storage    │
      │  Audius (public API)   │   │  SQLite (db/custom.db)  │
      │  Jamendo (needs key)   │   │  /db/uploads (user-owned│
      │  future: Funkwhale,    │   │   files, server-side)   │
      │  Navidrome, radio …    │   └─────────────────────────┘
      └────────────────────────┘
```

### Hard boundary rule
Route handlers contain **no business logic**. They: parse input (zod), call exactly one
service, and map results/errors to HTTP. Services never import Next.js primitives.

---

## 2. Backend Modules (domains)

| Module | Location | Responsibility |
|---|---|---|
| Auth | `src/lib/auth` | Argon-style scrypt password hashing, opaque session tokens (sha256 at rest), httpOnly cookie sessions, admin gating |
| Users | `src/lib/services/users` | Accounts, preferences, entitlements, subscriptions |
| Catalog | `src/lib/catalog` | Canonical Tracks/Recordings, identity normalization, search, discover, ensure-identity pipeline |
| Source registry | `src/lib/sources/registry.ts` | Source records, statuses, enable/disable, capability manifests |
| Source adapters | `src/lib/sources/adapters` | One module per provider; normalized `SourceTrack/SourceAlbum/SourceArtist`; resolve authorized playback |
| Rights engine | `src/lib/rights/engine.ts` | Rights records, evidence, territory rules, fail-closed verification, audit trail |
| Playback resolver | `src/lib/playback/resolver.ts` | Rights-aware resolution pipeline (auth → recording identity → cross-source preview→full upgrade → candidates → circuit/health → rights → territory → entitlement → ranking → resolve → descriptor → session) |
| Failover | `src/lib/playback/failover.ts` | Expiry/network/decode classification; refresh on same source or re-resolve excluding the failed source; recording identity can never change mid-session |
| Sessions | `src/lib/playback/sessions.ts` | Playback session lifecycle, events, refresh, failover, expiry cleanup |
| Health & breaker | `src/lib/sources/health.ts`, `circuit-breaker.ts` | Circuit breakers per source, latency/uptime tracking, health snapshots |
| Library/Playlists | `src/lib/services/library.ts`, `playlists.ts` | User collections, playlist CRUD with position management |
| Uploads | `src/lib/services/uploads.ts` | User-owned file ingest (validated, size-limited, sha256 fingerprint), server-side storage, authenticated range streaming |
| Observability | `src/lib/logger.ts`, `src/lib/metrics.ts` | Structured JSON logs, in-memory request/playback metrics (p50/p95) |
| Cache | `src/lib/cache.ts` | Bounded TTL memory cache (catalog/search/source health); user data never cached globally |

## 3. Data model (summary)

Canonical identity is separated from provider identity:

- **Track** — user-facing catalog entry (album/artist/artwork provenance).
- **Recording** — the canonical recorded rendition; the playback target.
- **TrackIdentifier** — standard identifiers (ISRC, MusicBrainz, GTIN…). Provider IDs are *never* primary keys.
- **TrackSource** — (recording, source, externalId) mapping with match confidence + verification.
- **SourceRegistry / SourceHealth** — source config, status, circuit state.
- **RightsRecord / RightsEvidence / TerritoryRule** — fail-closed rights verification per recording.
- **PlaybackSession / PlaybackEvent** — authoritative playback state + audit.
- **User, Session, UserPreference, Entitlement, Subscription** — identity, prefs, plans.
- **Playlist, PlaylistTrack, UserLibrary, Upload, ConnectedAccount, ArtistProfile, AuditLog** — personal + operational data.

Full schema: `prisma/schema.prisma` (UUID primary keys, FK constraints, indexes, unique
constraints, timestamps; SQLite has no native enums — enum-like strings are validated at
the Zod contract layer).

## 4. Source integration framework

Every source implements `SourceAdapter` (see `src/lib/sources/types.ts`):

```
capabilities · searchTracks · searchArtists · getAlbum · getTrack
· checkAvailability · resolvePlayback · refreshPlayback · healthCheck
```

Statuses: `CONNECTED · NOT_CONFIGURED · AUTH_REQUIRED · DEGRADED · UNAVAILABLE · DISABLED`.
A missing credential ⇒ the source reports `NOT_CONFIGURED` and is excluded from resolution —
it never appears functional. Adapters are independent; a broken source cannot break the app
(circuit breaker + error normalization + bounded timeouts).

| Source | Auth | Status in reference env | Notes |
|---|---|---|---|
| Audius | none (public API, app_name attribution) | CONNECTED — full-length playback verified live | Discovery host election, trending/search/stream per official docs; 20-min signed CDN URLs, refreshable |
| Internet Archive | none | CONNECTED | etree/netlabels/musopen + PD ≤1925 clause; file picked at play time from `/metadata` |
| Openverse | optional `OPENVERSE_API_KEY` | CONNECTED (anonymous limits) | Full-length CC audio; host-allowlisted; 24h search cache |
| ccMixter | none | CONNECTED | First-party byte proxy with `Referer` (hotlink 403 bypass), Range forwarded |
| iTunes | none (`ITUNES_COUNTRY` storefront, default `in`) | CONNECTED — previews only | Licensed 30s previews; `previewOnly`; 3s serialized rate limit; preview→full crossmatch via Audius |
| Deezer | none (keyless public API) | CONNECTED (upstream availability varies) | 30s previews; `previewOnly` |
| Jamendo | `JAMENDO_CLIENT_ID` env or user-supplied client_id (live-validated) | NOT_CONFIGURED until key set | CC full-length catalog; streaming only, no caching beyond terms |
| YouTube | `YOUTUBE_API_KEY` (Data API v3) | NOT_CONFIGURED until key set | Official search (quota-accounted, 6h cache, dedup) + official IFrame embed playback (`youtube-nocookie`) |
| SoundCloud | official `SOUNDCLOUD_CLIENT_ID` + `_SECRET` (OAuth2) | NOT_CONFIGURED — no unofficial IDs, no scraping | Full-length public tracks; SNIPPET policy surfaced honestly |
| Subsonic (personal server) | user credentials via `ConnectedAccount` (AES-256-GCM at rest) | NOT_CONFIGURED until connected | `search3`/`getAlbum`/`getSong`; first-party 302 stream bridge |
| Uploads | user session | CONNECTED | User-owned audio; USER_OWNED rights; never public catalog |
| Radio Browser | none | CONNECTED (`/radio`) | Live station directory; tag-based tuning |

## 5. Playback resolution (authoritative order)

1. authenticate → 2. load Track→Recording → 3. candidate TrackSources → 4. source enabled
→ 5. circuit/health gate → 6. rights verification (fail-closed) → 7. territory check
→ 8. entitlements (if source requires) → 9. ranking (reliability, match confidence,
quality, latency, user preference) → 10. adapter.resolvePlayback() → 11. descriptor
validation (https-only, no fabricated URLs) → 12. PlaybackSession persisted → 13. authorized descriptor returned.

Rights/territory/recording-identity are **hard gates**, not ranking preferences.

## 6. Frontend architecture

Real App Router pages (deep-linkable, reload-safe): `/` (Home), `/search`,
`/radio`, `/discover`, `/vibe`, `/library` (+ `/liked`, `/history`,
`/playlists`), `/artist/[id]`, `/album/[id]`, `/playlist/[id]`,
`/now-playing`, `/queue`, `/lyrics`, `/settings`, `/stats`, `/uploads`,
`/premium`, `/admin`, `/mixroom`.

**Mixroom** (`src/lib/mixroom/`, `src/components/mixroom/`): three rooms on
ONE AudioContext and one instrument shell (Groove | Decks | Remix) — a
Groovebox (16 DSP-synthesized voices x 6 banks, 25 ms look-ahead sequencer,
bar-quantized pattern slots), the dual-deck DJ (load gate, BPM/beat grid,
sync, cues, loops, FX, EQ/filter, crossfader), and a Remix Lab (multitrack
arrangement of pattern clips, captured deck loops, pad hits; per-layer
gain/pan/mute). A MediaRecorder taps the master bus for performance capture
(audio never leaves the device). Sessions are versioned JSON (v1-compatible
with optional groove/remix slices): named saves + autosave + refresh
recovery; restore always re-resolves through the fresh load gate. One global playback engine pair driven by a zustand
store: the **audio engine** (one `HTMLAudioElement`, watchdog refresh for
expiring URLs, failover) and the **embed engine** (official YouTube IFrame
player in a single session-long host element) — the store cannot tell the
two transports apart. Queue/order/position persist in
`localStorage["novara.queueState"]` and restore paused after reload;
player prefs persist in `localStorage["novara.playerPrefs"]`. Persistent
player bar (desktop bottom / mobile mini-player capsule above the floating
Listen–Search–Radio–Library dock) and a full-screen immersive Now Playing
page. Media Session API integration for OS-level controls. Direct authorized
audio streaming — the app server never proxies third-party audio (first-party
bridges exist only for Subsonic 302 redirects, the ccMixter byte proxy and
user uploads).

Design system: dark-first editorial-minimalist identity — display serif (Fraunces) +
Inter body, brass accent, hairline borders, generous spacing, restrained motion
(`prefers-reduced-motion` respected). Tokens live in `src/app/globals.css`.

## 7. Non-goals (v1.1)

- Full HLS playback (the descriptor `transport: "HLS"` exists and SoundCloud's
  fallback can yield it; a bundled HLS player library is still a non-goal until
  a configured source requires it).
- Redis, Kubernetes, microservices — justified only by scale evidence.
- Payment processing (entitlement infrastructure only; marked *pending*).
- Server-side transcoding or rehosting of third-party audio (prohibited by policy).
