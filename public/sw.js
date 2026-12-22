/*
 * NOVARA — the resilience service worker (the anti-crash layer).
 *
 * THE CRASH LAW: when the sandbox server sleeps (chat session ends, cold
 * start, restart), the PWA used to hit the browser's own "can't connect"
 * page — a dead white screen that felt like the app crashing. This worker
 * makes that impossible to feel:
 *
 *   · NAVIGATIONS are network-first with a 4s budget. Success is cached as
 *     the "last good shell". If the network is dead or slow, the last good
 *     shell opens INSTANTLY from cache and the app's own ConnectionBanner
 *     drives the honest "waking up" voice + auto-retry.
 *   · STATIC ASSETS follow one of two laws:
 *       - content-hashed URLs (filename contains a long hex hash) are
 *         immutable → cache-first;
 *       - stable-named files (dev runtime chunks, /wasm/) are network-first
 *         with cache fallback — dev never serves a stale chunk while online.
 *     Artwork families (/icons, /covers, /apple-splash) are stable and
 *     immutable in practice → cache-first.
 *   · /api/* and /download/* are NEVER touched — live data, Range-request
 *     audio, and auth stay exactly as the server serves them.
 *
 * Dev-safety: Turbopack dev chunk names can be stable (not hashed); the
 * hash rule keeps them network-first so hot reloads always win while the
 * server is up. Offline, the cached shell + its cached chunks stay a
 * self-consistent pair (the HTML and the chunks it references were cached
 * together), so the cached boot always resolves.
 */

const VERSION = "2026-12-r3";
const SHELL_CACHE = `novara-shell-${VERSION}`;
const ASSET_CACHE = `novara-assets-${VERSION}`;
const SHELL_CACHE_MAX = 8;
const ASSET_CACHE_MAX = 160;
/* 8s (was 4s): a production cold start of the sandbox (process boot, first
 * compile) could exceed 4s and flip healthy users to the offline screen.
 * 8s still bounds a genuinely dead server tightly enough — the offline
 * screen's own health-poke loop self-heals either way. NOTE: the worker is
 * registered PROD-ONLY now (pwa.ts) — dev compiles can no longer trip it. */
const NAV_TIMEOUT_MS = 8000;

/* Last-resort launch screen: brand-consistent, self-healing. Pokes the
 * health endpoint every 3s and on every foreground; replaces into the app
 * the moment the server answers. Never shown when a cached shell exists. */
const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>NOVARA</title><style>
html,body{margin:0;height:100%;background:#0a0a0b;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center}
.dot{width:10px;height:10px;border-radius:50%;background:#ffffff;animation:p 1.4s ease-in-out infinite}
@keyframes p{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1)}}
h1{font-size:20px;font-weight:700;letter-spacing:.14em;margin:0}
p{font-size:13px;color:#9a9aa2;margin:0;max-width:300px;line-height:1.5}
</style></head><body><main>
<div class="dot" aria-hidden="true"></div>
<h1>NOVARA</h1>
<p>Reconnecting — the music comes right back.</p>
</main><script>
"use strict";
function poke(){
  fetch("/api/health?probe=1",{cache:"no-store"}).then(function(r){
    if(r&&r.ok)location.replace("/");
  }).catch(function(){});
}
setInterval(poke,3000);
document.addEventListener("visibilitychange",function(){if(!document.hidden)poke();});
poke();
</script></body></html>`;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith("novara-") && n !== SHELL_CACHE && n !== ASSET_CACHE)
          .map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event && event.data === "SKIP_WAITING") self.skipWaiting();
});

function sameOrigin(request) {
  try {
    return new URL(request.url).origin === self.location.origin;
  } catch {
    return false;
  }
}

/* Immutable artwork / brand families — stable names, stable content. */
function isArtworkFamily(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/covers/") ||
    pathname.startsWith("/apple-splash/") ||
    pathname === "/icon.svg" ||
    pathname === "/favicon.svg" ||
    pathname === "/favicon.ico" ||
    pathname === "/apple-icon.png" ||
    pathname === "/og-cover.png"
  );
}

/* Content-hashed asset — filename carries a long hex hash (Next/Turbopack
 * build artifacts). Immutable by construction → cache-first is safe. */
function isHashedAsset(pathname) {
  return /[._-][0-9a-f]{8,}\.[a-z0-9]+$/i.test(pathname);
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/_next/image") ||
    isArtworkFamily(pathname) ||
    /\.(?:woff2?|png|jpe?g|gif|svg|webp|avif|ico|wasm)$/i.test(pathname)
  );
}

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
}

async function handleNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(request, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (response && response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      void trimCache(SHELL_CACHE, SHELL_CACHE_MAX);
    }
    return response;
  } catch {
    const exact = await cache.match(request);
    if (exact) return exact;
    const loose = await cache.match(request, { ignoreSearch: true });
    if (loose) return loose;
    const shell = await cache.match("/");
    if (shell) return shell;
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      void trimCache(ASSET_CACHE, ASSET_CACHE_MAX);
    }
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

/* Stable-named statics (dev runtime chunks, /wasm/): network-first so hot
 * reloads and content updates always win while the server is up; the
 * cached copy is the offline fallback. */
async function networkFirstAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      void trimCache(ASSET_CACHE, ASSET_CACHE_MAX);
    }
    return response;
  } catch {
    const hit = await cache.match(request, { ignoreVary: true });
    if (hit) return hit;
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (!sameOrigin(request)) return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  /* Live data, audio streaming (Range requests), auth, downloads: pass
   * through untouched — the server's word is the server's word. */
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/download/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (!isStaticAsset(url.pathname)) return;

  if (isArtworkFamily(url.pathname) || isHashedAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirstAsset(request));
});
