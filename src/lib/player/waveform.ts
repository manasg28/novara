"use client";

// NOVARA — waveform peaks (D155, the wavesurfer timeline).
//
// One fetch + one decode per track per browser: peaks are computed client-side
// from the SAME stream the engine plays, memoized in memory for the session
// and persisted in IndexedDB (idb-keyval) forever after. No second audio
// element, no engine surgery — a pure view-side cache.
//
// Honest fallbacks baked in: cross-origin blocks, embeds (no PCM), private-mode
// IndexedDB and any decode failure all resolve null — the caller keeps the
// Apple hairline instead of inventing a wave.

import { get as idbGet, set as idbSet } from "idb-keyval";

/** Buckets of [min, max] pairs — 600 bars is the right density for a 36px
 *  timeline at every viewport width the desktop stage supports. */
const BUCKETS = 600;

/** Session memo — a re-open of the stage never re-reads IndexedDB. */
const memory = new Map<string, Float32Array>();

/** The peaks for one track — [min0, max0, min1, max1, …], mono-averaged,
 *  visually-strided (step 4) because a 36px bar shows the shape, not the
 *  sample truth. null = no peaks (the caller keeps the hairline). */
export async function getWavePeaks(src: string, cacheKey: string): Promise<Float32Array | null> {
  const key = `novara.wave.v1:${cacheKey}`;
  const seen = memory.get(key);
  if (seen) return seen;
  try {
    const stored = await idbGet<Float32Array>(key);
    if (stored && stored.length === BUCKETS * 2) {
      memory.set(key, stored);
      return stored;
    }
  } catch {
    /* private-mode IndexedDB — the session memo still works */
  }
  try {
    const res = await fetch(src, { mode: "cors" });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !type.includes("audio") && !type.includes("octet-stream")) return null;
    const buf = await res.arrayBuffer();
    if (typeof OfflineAudioContext === "undefined") return null;
    const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf);
    const len = audio.length;
    const data0 = audio.getChannelData(0);
    const data1 = audio.numberOfChannels > 1 ? audio.getChannelData(1) : data0;
    const step = Math.max(1, Math.floor(len / BUCKETS));
    const peaks = new Float32Array(BUCKETS * 2);
    for (let b = 0; b < BUCKETS; b++) {
      const s = b * step;
      const e = Math.min(len, s + step);
      let mn = 0;
      let mx = 0;
      for (let i = s; i < e; i += 4) {
        const v = (data0[i] + data1[i]) / 2;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      peaks[b * 2] = mn;
      peaks[b * 2 + 1] = mx;
    }
    memory.set(key, peaks);
    try {
      await idbSet(key, peaks);
    } catch {
      /* persistence is best-effort; the session memo already holds it */
    }
    return peaks;
  } catch {
    return null;
  }
}
