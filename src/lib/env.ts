// NOVARA — environment access. Server-only module.
//
// D-26 hardening:
//  - NOVARA_AUTH_SECRET is REQUIRED in production (>= 32 chars, cryptographically
//    random). The server fails to start without it (src/instrumentation.ts) and
//    the crypto helpers refuse to derive keys without it — a predictable key is
//    never used in production.
//  - In development a stable fallback secret keeps local flows working, with a
//    loud one-time warning.

export const DEV_FALLBACK_SECRET = "novara-dev-secret-do-not-use-in-production";
export const MIN_SECRET_LENGTH = 32;

const hasSecret = () => {
  const s = process.env.NOVARA_AUTH_SECRET;
  return typeof s === "string" && s.length >= MIN_SECRET_LENGTH;
};

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd: process.env.NODE_ENV === "production",

  // Auth secret. In production this is undefined unless a valid (>= 32 char)
  // NOVARA_AUTH_SECRET is provided — callers must treat undefined as fatal.
  authSecret: hasSecret()
    ? (process.env.NOVARA_AUTH_SECRET as string)
    : process.env.NODE_ENV === "production"
      ? undefined
      : process.env.NOVARA_AUTH_SECRET || DEV_FALLBACK_SECRET,

  databaseUrl: process.env.DATABASE_URL ?? "",

  // Provider credentials (server-side only, never exposed to client)
  jamendoClientId: process.env.JAMENDO_CLIENT_ID ?? "",
  youtubeApiKey: process.env.YOUTUBE_API_KEY ?? "", // official YouTube Data API + IFrame embed
  // SoundCloud official API (D-22 Phase 2) — self-service registration for
  // Artist Pro subscribers. Absent ⇒ NOT_CONFIGURED, honestly hidden.
  soundcloudClientId: process.env.SOUNDCLOUD_CLIENT_ID ?? "",
  soundcloudClientSecret: process.env.SOUNDCLOUD_CLIENT_SECRET ?? "",
  // Openverse registered-app key (free, official) — raises anonymous rate
  // limits. Absent ⇒ anonymous access with its stricter limits.
  openverseApiKey: process.env.OPENVERSE_API_KEY ?? "",
  saavnBaseUrl: process.env.SAAVN_BASE_URL ?? "", // optional pinned JioSaavn API base (self-hosted instance)
  // YouTube Music session region (ISO-3166 alpha-2). Pinned so the catalogue
  // is worldwide-complete regardless of the server's IP location.
  ytRegion: (process.env.YT_REGION ?? "US").toUpperCase(),

  // Audius developer app name (self-identifies NOVARA to the Audius API —
  // their apps are expected to pass a stable app_name for rate fairness).
  audiusAppName: process.env.AUDIUS_APP_NAME ?? "NOVARA",
  // iTunes storefront (ISO-3166 alpha-2) — storefront-aware search (D-18).
  itunesCountry: (process.env.ITUNES_COUNTRY ?? "US").toUpperCase(),

  // Limits
  uploadMaxBytes: 25 * 1024 * 1024, // 25 MB
  sessionTtlDays: 30,
} as const;

let devWarned = false;

/** Clear one-time warning when development is running on the fallback secret. */
export function warnDevFallbackSecret(): void {
  if (devWarned || env.isProd || hasSecret()) return;
  devWarned = true;
  console.warn(
    "[novara:security] NOVARA_AUTH_SECRET is not set — using a development-only fallback key. " +
      "Generate a real one with: openssl rand -base64 48",
  );
}

/**
 * Startup assertion (called from src/instrumentation.ts).
 * Production without a cryptographically random NOVARA_AUTH_SECRET (>= 32
 * chars) is a fatal configuration error — the server must not start.
 * Development only warns.
 */
export function assertAuthSecret(): void {
  if (!env.isProd) {
    warnDevFallbackSecret();
    return;
  }
  if (!hasSecret()) {
    throw new Error(
      "NOVARA_AUTH_SECRET must be set to at least 32 cryptographically random characters in production. " +
        "Generate one with: openssl rand -base64 48",
    );
  }
}
