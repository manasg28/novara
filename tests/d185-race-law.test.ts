// D185 — THE AUDIO-FIRST LAW, PINNED.
//
// The brief's requirement: "a validated full-length audio (PROGRESSIVE/HLS)
// always beats EMBED/PREVIEW regardless of arrival order; embed wins only if
// the audio wave is empty after grace". The award engine lives in
// src/lib/playback/race.ts (extracted from the resolver in D185 exactly so
// THIS suite can fail the build when the law breaks). No network, no DB —
// the policy is injected with recording fakes.

import { describe, expect, test } from "bun:test";
import { raceForSound } from "../src/lib/playback/race";
import type { RaceAttempt, RacePolicy, RaceWinner } from "../src/lib/playback/race";
import type { PlaybackResource } from "../src/lib/sources/types";

// ── fixtures ─────────────────────────────────────────────────────────────────

function resource(transport: PlaybackResource["transport"], url = "https://cdn.example/audio.mp3"): PlaybackResource {
  return { url, transport, mimeType: "audio/mp4", expiresAt: null, canRefresh: false, seekable: true };
}
const audioWin = (source = "saavn"): RaceWinner => ({ sourceId: source, externalId: "a1", resource: resource("PROGRESSIVE") });
const hlsWin = (source = "saavn"): RaceWinner => ({ sourceId: source, externalId: "h1", resource: resource("HLS") });
const embedWin = (source = "ytmusic"): RaceWinner => ({ sourceId: source, externalId: "e1", resource: resource("EMBED", "https://www.youtube-nocookie.com/embed/e1") });
const previewWin = (source = "itunes"): RaceWinner => ({ sourceId: source, externalId: "p1", resource: resource("PROGRESSIVE", "https://cdn.example/preview.mp3") });

const AUDIO_KEYS = new Set(["saavn", "__rescue"]);
const PREVIEW_KEYS = new Set(["itunes", "deezer"]);
const EMBED_KEYS = new Set(["ytmusic", "youtube"]);

function policy(book: { failures: string[]; successes: string[] }, opts?: { embedGraceMs?: number; previewGraceMs?: number }): RacePolicy {
  return {
    isAudioAttempt: (key) => AUDIO_KEYS.has(key),
    isEmbedAttempt: (key) => EMBED_KEYS.has(key),
    isPreviewAttempt: (key) => PREVIEW_KEYS.has(key),
    validate: (w) => (w.resource.url && ["PROGRESSIVE", "HLS", "DASH", "EMBED"].includes(w.resource.transport) ? { ok: true } : { ok: false, error: new Error("no usable URL") }),
    onSettledFailure: (key) => book.failures.push(key),
    onSuccess: (sourceId) => book.successes.push(sourceId),
    embedGraceMs: opts?.embedGraceMs ?? 120,
    previewGraceMs: opts?.previewGraceMs ?? 120,
  };
}

/** An attempt that settles `afterMs` after the race starts. The value may
 *  be a winner, an error, or a factory for either. */
function delayed(key: string, make: RaceWinner | Error | (() => RaceWinner | Error), afterMs: number): RaceAttempt {
  return {
    key,
    run: async () => {
      await new Promise((r) => setTimeout(r, afterMs));
      const v = typeof make === "function" ? make() : make;
      if (v instanceof Error) throw v;
      return v;
    },
  };
}
/** An attempt that NEVER settles on its own — but records the signal so
 *  the post-award abort can be observed from the test. */
function hung(key: string, seenSignals: AbortSignal[]): RaceAttempt {
  return {
    key,
    run: (signal) => {
      seenSignals.push(signal);
      return new Promise<RaceWinner>(() => undefined); // never settles
    },
  };
}

// ── THE AUDIO-FIRST LAW ──────────────────────────────────────────────────────

describe("D185 — audio-first: full-length audio always beats embed/preview", () => {
  test("embed answers FIRST, audio lands inside the grace window → AUDIO wins", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("ytmusic", embedWin, 5), delayed("saavn", audioWin, 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    expect(result.winner?.resource.transport).toBe("PROGRESSIVE");
    // The embed DID answer healthy — credited, never punished.
    expect(book.successes).toContain("ytmusic");
    expect(book.successes).toContain("saavn");
  });

  test("HLS full-length audio beats an embed the same way", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("ytmusic", embedWin, 5), delayed("saavn", hlsWin, 60)],
      policy(book),
    );
    expect(result.winner?.resource.transport).toBe("HLS");
  });

  test("AUDIO answers first → awarded immediately, embed never steals", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("saavn", audioWin, 5), delayed("ytmusic", embedWin, 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    // The late embed never got to be awarded.
    expect(book.successes).not.toContain("ytmusic");
  });

  test("PREVIEW answers first → waits for the full-length sibling (embed wins the better window)", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("itunes", previewWin, 5), delayed("ytmusic", embedWin, 60)],
      policy(book),
    );
    // An embed is a FULL song — it outranks the 30-second preview.
    expect(result.winner?.sourceId).toBe("ytmusic");
    expect(result.winner?.resource.transport).toBe("EMBED");
    expect(book.successes).toContain("itunes"); // the preview answered healthy — credited
  });

  test("PREVIEW answers first, audio lands instead → AUDIO wins (the region-songs law)", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("deezer", previewWin, 5), delayed("saavn", audioWin, 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    expect(result.winner?.resource.transport).toBe("PROGRESSIVE");
  });

  test("embed answers, audio NEVER lands → embed is awarded when the grace empties (the honest fallback)", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("ytmusic", embedWin, 5), delayed("saavn", () => new Error("mirror dead"), 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("ytmusic");
    expect(book.failures).toContain("saavn"); // the audio attempt's failure IS booked pre-award
  });

  test("embed answers, audio hangs forever → embed awarded at grace expiry, never earlier", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const started = Date.now();
    const result = await raceForSound(
      [delayed("ytmusic", embedWin, 5), hung("saavn", [])],
      policy(book, { embedGraceMs: 120 }),
    );
    expect(result.winner?.sourceId).toBe("ytmusic");
    const elapsed = Date.now() - started;
    // The embed waited AT LEAST the grace window for the audio wave.
    expect(elapsed).toBeGreaterThanOrEqual(110);
  });

  test("an invalid winner (no URL) is rejected and booked, the race continues", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const bad: RaceWinner = { sourceId: "ytmusic", externalId: "e1", resource: resource("EMBED", "") };
    const result = await raceForSound(
      [delayed("ytmusic", bad, 5), delayed("saavn", audioWin, 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    expect(book.failures).toContain("ytmusic");
  });
});

// ── THE POST-AWARD ABORT + BOOKKEEPING LAW (the D184 deferral) ───────────────

describe("D185 — post-award abort: losers stop and are never booked", () => {
  test("the awarded race aborts its signal — hung losers can see the fire", async () => {
    const seenSignals: AbortSignal[] = [];
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("saavn", audioWin, 5), hung("ytmusic", seenSignals)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    expect(seenSignals.length).toBe(1);
    expect(seenSignals[0].aborted).toBe(true);
  });

  test("a loser settling AFTER the award never reaches onSettledFailure", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    // ytmusic fails 30ms after saavn wins at 5ms — a post-award settler.
    const result = await raceForSound(
      [delayed("saavn", audioWin, 5), delayed("ytmusic", () => new Error("late loser"), 30)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("saavn");
    // THE LAW: post-award settlers are discarded silently — booking them
    // polluted the circuit breaker for sources that lost a decided race.
    expect(book.failures).toEqual([]);
  });

  test("PRE-award failures ARE booked honestly", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const result = await raceForSound(
      [delayed("saavn", () => new Error("mirror dead"), 5), delayed("ytmusic", embedWin, 60)],
      policy(book),
    );
    expect(result.winner?.sourceId).toBe("ytmusic");
    expect(book.failures).toContain("saavn");
    expect(book.successes).toContain("ytmusic");
  });
});

// ── THE RUN-EMPTY LAW ────────────────────────────────────────────────────────

describe("D185 — a race where everything fails returns null with the last error", () => {
  test("all attempts fail → winner null, lastError carried", async () => {
    const book = { failures: [] as string[], successes: [] as string[] };
    const boom = new Error("dead");
    const result = await raceForSound(
      [delayed("saavn", boom, 5), delayed("ytmusic", boom, 10)],
      policy(book),
    );
    expect(result.winner).toBeNull();
    expect(result.lastError).toBe(boom);
    expect(book.failures).toEqual(["saavn", "ytmusic"]);
    expect(book.successes).toEqual([]);
  });
});
