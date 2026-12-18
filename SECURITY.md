# NOVARA MUSIC — Security Policy (v1.1, D-26)

## Threat model summary
Public web app; untrusted clients; server is the only authority for rights,
territory, entitlements and playback resources. Provider credentials never leave
the server.

## Controls implemented in the Foundation Build

| Area | Control |
|---|---|
| Password storage | scrypt (N=16384, r=8, p=1) with 16-byte salt, timing-safe comparison. No plaintext ever stored/logged. |
| Session tokens | 32-byte CSPRNG opaque tokens; DB stores sha256(token) only; httpOnly, sameSite=lax, secure in production cookies; 30-day sliding expiry; server-side revocation (logout, admin disable). |
| Authorization | Every protected endpoint resolves the session server-side. Role gate helper for ADMIN endpoints. Owner checks on playlists/library/uploads (per-row `userId` predicates). |
| Input validation | Every route body/query validated with Zod contracts before services run. Unknown keys stripped; sizes and lengths bounded. |
| Rate limiting | In-process sliding-window limiter per IP+bucket (auth: 10/min, playback write ops: 60/min, default: 240/min). Returns 429 with Retry-After. |
| SQL injection | Prisma parameterized queries exclusively; no string-built SQL. |
| SSRF / URL validation | Playback URLs may only originate from server-side adapters; adapters must return https URLs on per-source allowlisted host families. Client-supplied playback URLs are never accepted by any endpoint. |
| Upload safety | MIME allowlist (audio/*, specific), 25 MB cap, extension/mime cross-check, sha256 fingerprint, stored outside public directory, streamed only to the owning session with Range support, never executed. |
| Secrets | Provider credentials via env only (`JAMENDO_CLIENT_ID`, `YOUTUBE_API_KEY`, …). Never sent to the client; `/sources` exposes capability + status, never credentials. **D-26**: per-user credentials in `ConnectedAccount` (Subsonic password, Jamendo client_id) are encrypted at rest with AES-256-GCM, key derived from `NOVARA_AUTH_SECRET` via HKDF-SHA256 with a per-ciphertext random salt (format `v2`). Legacy `v1` payloads (unsalted SHA-256 key) remain decrypt-only and are transparently re-encrypted to `v2` on next use. |
| Production secret guard | **D-26**: `NOVARA_AUTH_SECRET` is REQUIRED in production — cryptographically random, ≥ 32 chars. The server fails to start without it (`src/instrumentation.ts` startup assertion); encrypt/decrypt refuse to derive keys without it (fail closed). A predictable key is never used in production. Development falls back to an isolated dev-only constant with a one-time loud warning. |
| Rights fail-closed | Playback requires a verified, non-expired, non-suspended RightsRecord with territory allowance. Unknown/missing ⇒ 403 `RIGHTS_UNVERIFIED`. Admin verify/suspend flows write an audit trail. |
| User data isolation | All library/playlist/upload/session queries include `userId` predicates; playback sessions are bound to owning user; admin metrics are aggregate-only. |
| Error hygiene | Central error mapper: known `AppError`s → typed problem responses; unknown errors → 500 with generic message + logged correlation id. No stack traces/secrets in responses. |
| Logging | Structured JSON logs; password/token/credential fields are never logged (redaction in logger). |
| CSRF | Auth uses httpOnly SameSite=Lax cookies + JSON-only APIs with no cross-site form posts; state-changing routes additionally require the `novara-csrf` header on non-GET when the cookie is present (defense in depth). Bearer-authenticated requests skip the header check (structurally CSRF-immune). |
| Session token storage (browser) | The httpOnly cookie is the primary session carrier. A documented **fallback** sends the same opaque token as `Authorization: Bearer` for cookie-blocked embed contexts (sandboxed preview iframes partition cookies); the client persists that token in `localStorage["novara.sessionToken"]` (`src/lib/api-client.ts`). Trade-off, stated plainly: localStorage is readable by any same-origin script, so an XSS vulnerability could exfiltrate the session token in addition to riding the session. Mitigations: the token is opaque (no PII, no credentials inside), stored hashed at rest, expires on a 30-day sliding window, and is revocable server-side (logout/admin disable). Deployments that never embed the app can remove the fallback without server changes. |
| Headers | X-Content-Type-Options: nosniff; Referrer-Policy; X-Frame-Options: DENY on API responses. Content types strictly `application/json` (audio only on the gated upload-stream route). |

## Explicit prohibitions (product-level security policy)
- No extraction of audio from YouTube/Spotify or any DRM/ad/subscription-protected service.
- No scraping of protected commercial services; no stream-ripping.
- No caching/redistribution of Jamendo audio beyond its terms; streaming only.
- No fabricated playback URLs; only source-authorized resources.
- The server never trusts client-declared rights, source permissions, or playback URLs.

## Known limitations (honest list)
- Rate limiter, circuit breakers and the provider quota ledger are in-process / single-instance (quota ledger is a JSON file, `NOVARA_QUOTA_FILE` override); horizontal scaling needs a shared store.
- Session fixation: new token issued at every login; cookie flags enforced at the app layer.
- Upload virus scanning is out of scope for v1.1 (files are audio-mime validated and served only to their owner).
- CSRF defense relies on SameSite + custom header (no server-rendered forms exist).
- The localStorage bearer-token fallback (see table) is required for cookie-blocked embed contexts; deployments that never embed the app can drop it.
- Legacy `v1` encrypted credentials created under a DIFFERENT secret than the current `NOVARA_AUTH_SECRET` are unrecoverable by design (GCM auth fails) — the affected connection simply needs re-connecting. Credentials created under the old predictable key are NOT silently migrated into production trust: production requires a real secret and old-key ciphertexts are unreadable there (verified by `bun run verify:crypto`).
