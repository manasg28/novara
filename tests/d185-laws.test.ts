// D185 — REGRESSION PINS FOR THE FOUR P0 LAWS.
//
// The D184 brief's requirement, made literal: every P0 law has a test that
// fails if the law is broken. The pure decision cores were extracted in
// D185 exactly so this suite can pin them:
//
//   DEDUP LAW        → src/lib/catalog/feed-exclude.ts (identity, ring,
//                      page seen, hero partition) + identity.ts
//   QUEUE LAW        → src/lib/player/queue-math.ts (seed cap/dedupe,
//                      grow filter/ceiling, order) + the transport slice
//   SCOPED-REFRESH   → the home/discover routes (builder-direct + no-store),
//                      the adapter's fresh:true pass, and the never-reload law
//
// No network, no DB (the t11/t21 convention). The audio-first law lives in
// tests/d185-race-law.test.ts; the resurrection pins in
// tests/d185-resurrection.test.ts.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createPageSeen,
  excludeParam,
  feedKeyOf,
  partitionHeroAndQuickPicks,
  parseExcludeKeys,
  rememberFeedTracks,
} from "../src/lib/catalog/feed-exclude";
import { identityKey, normalizeText, primaryArtist, DERIVATIVE_MARKER } from "../src/lib/catalog/identity";
import { buildOrder, dedupeSeedTracks, pickGrowFresh, QUEUE_CAP, SEED_CAP } from "../src/lib/player/queue-math";
import type { TrackView } from "../src/lib/api-client";

const ROOT = join(import.meta.dir, "..");

/** Minimal TrackView fixture — only the fields the queue math reads. */
function tv(id: string, sourceId: string, title: string, artistName: string, externalId?: string): TrackView {
  return { id, sourceId, externalId: externalId ?? `${sourceId}-${id}`, title, artistName } as TrackView;
}

// ── THE DEDUP LAW ────────────────────────────────────────────────────────────

describe("D185 — dedup: the source-agnostic identity key", () => {
  test("feedKeyOf is case/whitespace-insensitive (the server's artist|title language)", () => {
    expect(feedKeyOf("Rap Killa", "Karan Aujla")).toBe("karan aujla|rap killa");
    expect(feedKeyOf("  RAP KILLA ", "KARAN AUJLA")).toBe(feedKeyOf("Rap Killa", "Karan Aujla"));
  });

  test("a JioSaavn row and its YouTube sibling collapse to ONE track on the page", () => {
    // The exact cross-source duplicate class the owner reported: a chart row
    // (ytmusic) and its crossmatch (saavn) — same song, two providers.
    const seen = createPageSeen();
    expect(seen.admit("Rap Killa", "Karan Aujla")).toBe(true); // ytmusic row
    expect(seen.admit("Rap Killa", "Karan Aujla")).toBe(false); // its saavn crossmatch
  });

  test("two DIFFERENT songs by the same artist never collapse", () => {
    const seen = createPageSeen();
    expect(seen.admit("Brown Munde", "AP Dhillon")).toBe(true);
    expect(seen.admit("Excuses", "AP Dhillon")).toBe(true);
  });

  test("the catalog identityKey strips feat credits, remaster noise and diacritics", () => {
    const a = identityKey(normalizeText("Tum Hi Ho (feat. Someone)"), normalizeText("Arijit Singh"), 251_000);
    const b = identityKey(normalizeText("Tum Hi Ho"), normalizeText("Arijit Singh"), 249_000);
    // 5s duration buckets absorb source metadata drift (251s vs 249s).
    expect(a).toBe(b);
    expect(primaryArtist("VIBIE, Arijit Singh & Pritam")).toBe("vibie");
    expect(normalizeText("Cafuné")).toBe("cafune");
  });

  test("derivative renditions are marked and never treated as the original", () => {
    expect(DERIVATIVE_MARKER.test("Rap Killa (Lofi Flip)")).toBe(true);
    expect(DERIVATIVE_MARKER.test("Rap Killa (Remix)")).toBe(true);
    expect(DERIVATIVE_MARKER.test("Rap Killa")).toBe(false);
  });

  test("the rotation ring-buffer caps at 150, dedupes, and ships the freshest 120 on the wire", () => {
    // A window-shimmed localStorage — bun test has no DOM.
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    };
    try {
      const tracks = Array.from({ length: 200 }, (_, i) => ({
        title: `Track ${i}`,
        artistName: `Artist ${Math.floor(i / 50)}`, // deliberate repeats across artists
      }));
      rememberFeedTracks(tracks);
      // The same batch pushed twice must not double-count.
      rememberFeedTracks(tracks);
      // excludeParam ships at most 120 keys, all unique, all parseable.
      const wire = excludeParam();
      const keys = parseExcludeKeys(wire);
      expect(keys.size).toBeLessThanOrEqual(120);
      expect(keys.size).toBeGreaterThan(0);
      // The freshest survive: the last batch's keys are on the wire.
      expect(keys.has(feedKeyOf("Track 199", "Artist 3"))).toBe(true);
      // The ring itself holds every distinct key (≤150).
      const ring = JSON.parse(store.get("novara.feedSeen.v1") ?? "[]") as string[];
      expect(ring.length).toBeLessThanOrEqual(150);
      expect(new Set(ring).size).toBe(ring.length);
    } finally {
      delete (globalThis as Record<string, unknown>).window;
    }
  });

  test("parseExcludeKeys skips malformed segments silently", () => {
    const keys = parseExcludeKeys("karan aujla|rap killa, ,,  ,AP DHILLON|BROWN MUNDE");
    expect(keys.size).toBe(2);
    expect(keys.has("ap dhillon|brown mundE".toLowerCase())).toBe(true);
    expect(parseExcludeKeys(null).size).toBe(0);
    expect(parseExcludeKeys("").size).toBe(0);
  });

  test("THE DISJOINT HERO LAW: hero takes the head, quickPicks never repeats it", () => {
    const pool = Array.from({ length: 61 }, (_, i) => ({ id: i }));
    const { hero, quickPicks } = partitionHeroAndQuickPicks(pool, 5);
    expect(hero.length).toBe(5);
    expect(quickPicks.length).toBe(56);
    const heroIds = new Set(hero.map((h) => h.id));
    expect(quickPicks.some((q) => heroIds.has(q.id))).toBe(false);
    // And the partition loses nothing: hero ∪ quickPicks = pool, in order.
    expect([...hero, ...quickPicks]).toEqual(pool);
  });

  test("a pool smaller than the hero count partitions without overlap", () => {
    const pool = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const { hero, quickPicks } = partitionHeroAndQuickPicks(pool, 5);
    expect(hero).toEqual(pool);
    expect(quickPicks).toEqual([]);
  });
});

// ── THE QUEUE LAW ────────────────────────────────────────────────────────────

describe("D185 — queue: the smart seed law", () => {
  test("SEED_CAP is 25 and QUEUE_CAP is 200 (the documented contract)", () => {
    expect(SEED_CAP).toBe(25);
    expect(QUEUE_CAP).toBe(200);
    // The transport slice consumes the SAME constants — no drift.
    const transport = readFileSync(join(ROOT, "src/lib/player/slices/transport.ts"), "utf8");
    expect(transport).toContain('from "../queue-math"');
    expect(transport).not.toMatch(/const (QUEUE_CAP|SEED_CAP) =/);
  });

  test("a raw 60-row search list seeds to 25 deduplicated tracks", () => {
    const raw = Array.from({ length: 60 }, (_, i) => tv(`t${i}`, "saavn", `Song ${i}`, `Artist ${i}`));
    const seed = dedupeSeedTracks(raw);
    expect(seed.length).toBe(SEED_CAP);
    expect(new Set(seed.map((t) => t.id)).size).toBe(25);
  });

  test("repeated rows (same external id, or same title|artist) collapse", () => {
    const raw = [
      tv("t1", "saavn", "Rap Killa", "Karan Aujla", "ext-1"),
      tv("t1-dup", "saavn", "Rap Killa", "Karan Aujla", "ext-1"), // same source+externalId
      tv("t2", "ytmusic", "Rap Killa", "Karan Aujla", "yt-1"), // DIFFERENT source — legitimately distinct
      tv("t3", "saavn", "  rap killa ", "karan aujla", "ext-3"), // same source+title|artist
    ];
    const seed = dedupeSeedTracks(raw);
    expect(seed.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  test("order preserved, first occurrence wins — the tapped track never vanishes", () => {
    const raw = [tv("a", "saavn", "One", "A"), tv("b", "saavn", "Two", "B"), tv("a", "saavn", "One", "A", "again"), tv("c", "saavn", "Three", "C")];
    const seed = dedupeSeedTracks(raw);
    expect(seed.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});

describe("D185 — queue: the grow filter + ceiling law", () => {
  test("grow candidates dedupe against the LIVE queue and among themselves", () => {
    const live = new Set(["live-1", "live-2"]);
    const candidates = [
      tv("live-1", "saavn", "Held", "X"), // already queued — skipped
      tv("g1", "saavn", "Fresh", "X"),
      tv("g1", "saavn", "Fresh", "X"), // duplicate candidate — skipped
      tv("g2", "saavn", "Fresh 2", "Y"),
    ];
    const fresh = pickGrowFresh(candidates, live, 2, QUEUE_CAP, 15);
    expect(fresh.map((t) => t.id)).toEqual(["g1", "g2"]);
  });

  test("growth stops at the QUEUE_CAP ceiling — never past 200", () => {
    const candidates = Array.from({ length: 30 }, (_, i) => tv(`g${i}`, "saavn", `G ${i}`, "X"));
    const fresh = pickGrowFresh(candidates, new Set(), 195, QUEUE_CAP, 15);
    expect(fresh.length).toBe(5); // 195 + 5 = 200 exactly
    // And a queue already at the ceiling grows NOTHING.
    expect(pickGrowFresh(candidates, new Set(), 200, QUEUE_CAP, 15)).toEqual([]);
  });

  test("growth stops at maxFresh (the bounded tail)", () => {
    const candidates = Array.from({ length: 30 }, (_, i) => tv(`g${i}`, "saavn", `G ${i}`, "X"));
    expect(pickGrowFresh(candidates, new Set(), 0, QUEUE_CAP, 15).length).toBe(15);
  });
});

describe("D185 — queue: the order law", () => {
  test("sequential order keeps the tapped index", () => {
    const { order, orderPos } = buildOrder(6, 3, false);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(orderPos).toBe(3);
  });

  test("shuffle re-seats the tapped track at the head (the tap is never wasted)", () => {
    for (let i = 0; i < 20; i++) {
      const { order, orderPos } = buildOrder(10, 7, true);
      expect(orderPos).toBe(0);
      expect(order[0]).toBe(7);
      expect(new Set(order).size).toBe(10); // a permutation — nothing lost
    }
  });
});

// ── THE SCOPED-REFRESH LAW ───────────────────────────────────────────────────

describe("D185 — scoped refresh: builder-direct + no-store, never a reload", () => {
  const homeRoute = readFileSync(join(ROOT, "src/app/api/v1/catalog/home/route.ts"), "utf8");
  const discoverRoute = readFileSync(join(ROOT, "src/app/api/v1/catalog/discover/route.ts"), "utf8");

  test("the home route's forced path calls the BUILDER directly (refreshHome + exclude)", () => {
    expect(homeRoute).toContain("refreshHome(country, exclude)");
    expect(homeRoute).toContain("getHome(country)");
    expect(homeRoute).toContain('query.get("refresh") === "1" || exclude.size > 0');
    // `?refresh=1` ALONE (empty ring-buffer) must also force the rebuild.
    expect(homeRoute).toMatch(/forceRefresh \? refreshHome/);
  });

  test("the forced path answers no-store; the SWR path keeps its short max-age", () => {
    expect(homeRoute).toContain('forceRefresh ? "private, no-store" : "private, max-age=30"');
    expect(discoverRoute).toContain('forceRefresh ? "private, no-store" : "private, max-age=60"');
  });

  test("the client fetch runs fresh:true on refresh (the browser cache cannot replay)", () => {
    const adapter = readFileSync(join(ROOT, "src/data/adapter.ts"), "utf8");
    expect(adapter).toMatch(/opts\?\.refresh \? \{ fresh: true \}/);
    const home = readFileSync(join(ROOT, "src/features/home/index.tsx"), "utf8");
    // The refresh control bumps a nonce that drives the refresh fetch —
    // never a location.reload.
    expect(home).toContain("refreshNonce");
  });

  test("NEVER window.location.reload in any feed/view code", () => {
    // The ONLY allowed reload in the entire src tree is the SW-eviction
    // self-heal (a corrupt service worker is unregistered once, then one
    // repair reload) — everything else must swap state in place.
    const offenders: string[] = [];
    const files = ["src/features/home/index.tsx", "src/features/discover/index.tsx", "src/components/views/home-view.tsx", "src/components/views/discover-view.tsx", "src/data/adapter.ts", "src/app/api/v1/catalog/home/route.ts", "src/app/api/v1/catalog/discover/route.ts"];
    for (const f of files) {
      try {
        if (/location\.reload/.test(readFileSync(join(ROOT, f), "utf8").replace(/^\s*\/\/.*$/gm, ""))) offenders.push(f);
      } catch {
        /* file not present — skip */
      }
    }
    expect(offenders).toEqual([]);
  });
});
