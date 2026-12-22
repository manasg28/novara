// NOVARA — server bootstrap checks (Next.js instrumentation hook).
// Runs once when a server instance boots. Skipped during `next build`
// (phase-production-build) so builds never require runtime secrets.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { assertAuthSecret } = await import("./lib/env");
  assertAuthSecret();
  void startSourceWarmer();
  // THE CATALOG ARTWORK SWEEPER (2026-12, "cards are slow everywhere"):
  // walks every catalog cover into the artwork store's warm queue at both
  // rendered tiers, so the FIRST visit to any surface paints warm tiles
  // instead of paying a cold mirror walk per cover. Gentle cursor batches,
  // fully background — see lib/artwork/sweeper.
  const { startArtworkSweeper } = await import("./lib/artwork/sweeper");
  startArtworkSweeper();
  // The InnerTube session bootstrap (≈1s) must be paid at BOOT, never by the
  // first tap — a cold session on first play was part of the five-second start.
  const { warmYtSession } = await import("./lib/sources/adapters/ytmusic");
  warmYtSession();
  // THE FIRST VISITOR'S HOME (2026-12): build the home payload in the
  // background at boot so the very first request serves a warm box instead of
  // paying the multi-search build inline (the "blank room on open" feeling).
  // THE COUNTRY LENS (2026-12, "starting loading takes a lot of times"):
  // every lens country warms too — a guest choosing India or Brazil on first
  // open used to pay the full multi-search build inline (measured 4.7s), now
  // every box is hot before a human can click. Discover warms alongside.
  const { getHome, getDiscover } = await import("./lib/catalog/discover");
  for (const country of ["world", "in", "br"] as const) {
    void getHome(country).catch(() => undefined);
    void getDiscover(country).catch(() => undefined);
  }
  // THE SESSION REAPER, ACTUALLY SCHEDULED (T09): cleanupExpiredSessions
  // existed but nothing ever called it — prefetch/hover sessions accumulated
  // as ACTIVE forever. Half-hourly idle sweep (6h idle → EXPIRED); the
  // qualified-listen gate keeps history honest regardless of session status.
  const { cleanupExpiredSessions } = await import("./lib/playback/sessions");
  const reap = async () => {
    try {
      await cleanupExpiredSessions();
    } catch {
      // best-effort hygiene — never a boot failure
    }
  };
  void reap();
  setInterval(reap, 30 * 60_000).unref?.();
}

// ── Source keep-warm ──────────────────────────────────────────────────────────
// The JioSaavn mirror is a free-tier deployment: after ~minutes of silence its
// instance sleeps, and the next search eats a multi-second cold start — which
// starves search results and starves the playback sibling rescue. A tiny
// heartbeat keeps it awake so a tap never pays the cold-start tax. Failures
// are ignored by design: this is a courtesy ping, not a health check.
const WARM_INTERVAL_MS = 4 * 60_000;
const WARM_URL = "https://api-jio-saavan.vercel.app/api/search/songs?query=novara&page=0&limit=1";

async function startSourceWarmer(): Promise<void> {
  const { sourceFetch } = await import("./lib/sources/http-client");
  const ping = async () => {
    try {
      await sourceFetch("saavn", WARM_URL, { timeoutMs: 9_000, retries: 0 });
    } catch {
      // mirror asleep or unreachable — next tick retries; playback paths
      // have their own mirror walk, this only prevents the cold start.
    }
  };
  await ping();
  const timer = setInterval(ping, WARM_INTERVAL_MS);
  // Never hold the process open for the heartbeat alone.
  timer.unref?.();
}
