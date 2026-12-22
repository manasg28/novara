// NOVARA — THE QUEUE MATH (D185).
//
// The queue law's pure decision cores, extracted from the transport slice
// exactly so tests/d185-laws.test.ts can fail the build when the law breaks:
//
//   THE SMART SEED LAW (D184, owner bug: "queueing just appends the raw
//   search list"): the tapped context is a SEED for the radio engine, never
//   the queue itself — deduplicated and capped (SEED_CAP), the tapped track
//   always surviving.
//
//   THE GROW FILTER LAW: candidates from the taste-aware grower are deduped
//   against the LIVE queue and stop at the QUEUE_CAP ceiling (200 — ~13
//   hours of music; persistence and render costs are O(queue)).
//
//   THE ORDER LAW: shuffle is a Fisher-Yates that re-seats the tapped track
//   at the head; sequential order keeps the tapped index.

import type { TrackView } from "../api-client";

/** THE QUEUE CEILING (D184): order[] grows monotonically with every radio
 *  growth. 200 queued songs is ~13 hours of music — beyond any real
 *  listening session. Growth stops at the ceiling (manual Play Next /
 *  Add to Queue always honor user intent). */
export const QUEUE_CAP = 200;
/** THE SEED CAP (D184): the tapped context is a seed, never an unbounded
 *  queue — raw provider lists stop here. */
export const SEED_CAP = 25;

export function buildOrder(length: number, startIndex: number, shuffle: boolean): { order: number[]; orderPos: number } {
  const idx = Array.from({ length }, (_, i) => i);
  if (shuffle && length > 1) {
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    const at = idx.indexOf(startIndex);
    if (at > 0) [idx[0], idx[at]] = [idx[at], idx[0]];
  }
  return { order: idx, orderPos: shuffle ? 0 : startIndex };
}

/** THE SMART SEED LAW — dedupe the tapped context (identity:
 *  `sourceId|externalId`, then `sourceId|title|artist` fallback so a raw
 *  provider list's repeated rows collapse) and cap at SEED_CAP. Order is
 *  preserved — the first occurrence wins, exactly the transport slice's
 *  inline behavior this extraction pins. */
export function dedupeSeedTracks(tracks: ReadonlyArray<TrackView>, cap: number = SEED_CAP): TrackView[] {
  const seen = new Set<string>();
  const out: TrackView[] = [];
  for (const t of tracks) {
    const k1 = `${t.sourceId}|${t.externalId ?? t.id}`;
    const k2 = `${t.sourceId}|${(t.title || "").trim().toLowerCase()}|${(t.artistName || "").trim().toLowerCase()}`;
    if (seen.has(k1) || seen.has(k2)) continue;
    seen.add(k1);
    seen.add(k2);
    out.push(t);
    if (out.length >= cap) break;
  }
  return out;
}

/** THE GROW FILTER LAW — the grower's candidates are deduped against the
 *  LIVE queue's ids (and among themselves), stop at the QUEUE_CAP ceiling,
 *  and stop at maxFresh. The seed itself is always "known" (the caller
 *  adds it to knownIds) — a radio suggestion never queues twice. */
export function pickGrowFresh(
  candidates: ReadonlyArray<TrackView>,
  knownIds: ReadonlySet<string>,
  currentQueueLength: number,
  cap: number = QUEUE_CAP,
  maxFresh: number = 15,
): TrackView[] {
  const seen = new Set<string>();
  const fresh: TrackView[] = [];
  for (const t of candidates) {
    if (knownIds.has(t.id) || seen.has(t.id)) continue;
    if (currentQueueLength + fresh.length >= cap) break; // the ceiling law
    seen.add(t.id);
    fresh.push(t);
    if (fresh.length >= maxFresh) break;
  }
  return fresh;
}
