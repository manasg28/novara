import type { MetadataRoute } from "next";

// PWA manifest — "Add to Home Screen". The icon is the authored ribbon-N
// lockup on black; the label under it is exactly "NOVARA". Standalone means
// iOS/Android launch it full-bleed, without browser chrome — the app reads
// as an app, because it is one.
// R-03 (Phase 4C): this route is the ONE manifest. The static
// public/manifest.webmanifest used to shadow it (Next 500s on the conflict:
// "A conflicting public file and page file was found for path
// /manifest.webmanifest") and wore an SVG icon set the PNG route never
// served. The static file is deleted; this route keeps its branding.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "NOVARA",
    short_name: "NOVARA",
    scope: "/",
    description:
      "Rights-aware music streaming: search every connected source at once, play up to 320kbps, live radio — plus your personal library.",
    // THE LAUNCH-CACHE BUST (D159): iOS snapshots the home-screen app's
    // start page and serves that snapshot for EVERY future launch — an old
    // snapshot survives even a remove-and-re-add, which is exactly why the
    // owner's freshly re-added icon kept opening the stale, mis-fitted
    // build ("pwa is not working"). A new start_url is a new cache key:
    // newly added icons fetch their first launch FRESH. The query param is
    // invisible to the app router and to every store bootstrap.
    start_url: "/?src=pwa",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    categories: ["music", "entertainment"],
    shortcuts: [
      {
        name: "Search",
        short_name: "Search",
        url: "/search",
      },
      {
        name: "Library",
        short_name: "Library",
        url: "/library",
      },
    ],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      // The lockup sits on a full-bleed black field with generous quiet
      // zone — it survives Android's circular mask without cropping art.
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
