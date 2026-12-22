import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // D-26: TypeScript errors are build errors. Fixed at the source instead of
  // bypassed — see `bun run typecheck`.
  reactStrictMode: false,
  /* keep the canvas clean — no dev badge over the keynote */
  devIndicators: false,
  /* D81 — THE BACK-NAV FIX ("doing back is very very very very slow"):
     the client Router Cache evicts DYNAMIC payloads immediately by default
     (staleTimes.dynamic = 0), so every back/forward/re-visit refetched the
     RSC payload over the network before it could render. NOVARA's pages are
     client-component shells whose DATA freshness is governed by the
     api-client's own identity-scoped TTLs (and tab-reveal revalidation), so
     caching the shell for two minutes is pure navigation speed with zero
     data-staleness cost. static stays at the 5-minute default floor. */
  experimental: {
    staleTimes: {
      dynamic: 120,
      static: 300,
    },
  },
  /* V-09 (final hardening): security headers on every response.
     CSP contract notes (what NOVARA actually does — measured, not guessed):
       · script-src: 'unsafe-inline' is REQUIRED — Next.js bootstraps hydration
         with inline flight-data scripts and we serve no per-request nonces.
         'unsafe-eval' is dev-only (React refresh / Turbopack HMR); a
         production build needs no eval, so prod ships without it.
         'wasm-unsafe-eval' (D160) is the NARROW WebAssembly-only grant — the
         Audio Intel analyzer compiles its 57KB Rust artifact in-browser;
         general eval stays out of production. No other WASM exists.
         https://w.soundcloud.com is the SoundCloud widget engine's api.js
         (soundcloud-widget-engine.ts loads it via a script tag).
         https://www.youtube.com + https://s.ytimg.com — THE YOUTUBE FIX (the
         "youtube source is not working at all" report): the CSP used to list
         only SoundCloud, so the IFrame API script (youtube.com/iframe_api)
         and the widget bootstrap it injects (s.ytimg.com/www-widgetapi.js)
         were BOTH silently blocked. The embed engine never stood a chance.
       · frame-src — the hidden SoundCloud playback iframe AND the hidden
         YouTube embed (embed-engine.ts mounts host
         https://www.youtube-nocookie.com; www.youtube.com is kept for the
         API's fallback host). frame-ancestors 'none' still forbids anyone
         from framing NOVARA itself.
       · connect-src 'self' https: — descriptor health probes (oEmbed), the
         wave socket + every /api call are same-origin ('self').
       · media-src blob: — decoded audio routes play from blob: URLs.
       · img-src data: — cover placeholders; https: — direct cover art hosts.
     HSTS is served on all responses; the TLS termination layer decides what
     it actually protects (plain-HTTP localhost previews simply ignore it). */
  async headers() {
    const isDev = process.env.NODE_ENV !== "production";
    const csp = [
      "default-src 'self'",
      "img-src 'self' data: https:",
      "media-src 'self' blob: https:",
      `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""} https://w.soundcloud.com https://www.youtube.com https://s.ytimg.com`,
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "frame-src https://w.soundcloud.com https://www.youtube-nocookie.com https://www.youtube.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
      {
        /* D142 — THE WHITE-SCREEN FIX, scoped to what it was for (D152).
           The HTML document was being served with `s-maxage=31536000`
           (Next's default for prerendered pages), so browsers heuristically
           pinned a YEAR-old shell that references content-hashed chunks
           deleted by every rebuild → hydration 404 → blank page
           (owner-reported). HTML must always revalidate; the immutable
           caching of /_next/static chunks is preserved by the negative
           lookahead below.
           D152: `api/` joins the lookahead. The blanket matched every
           non-static path and OVERWROTE the API's own cache policies —
           artwork's immutable year (34 covers re-downloaded per paint,
           zero browser-cache hits, measured), subsonic covers, reco's
           private max-age, lyrics, categories, artists. API cache policy
           now has ONE home: the createRoute seam in src/lib/http.ts
           guarantees every API response carries an explicit Cache-Control
           (default no-store), so the blanket never needs to speak for it. */
        source: "/((?!_next/static|_next/image|api(?:/|$)).*)",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
