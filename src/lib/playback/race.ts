// NOVARA — THE PLAYBACK RACE (extracted from resolver.ts in D185).
//
// The audio-first law's award engine, now a pure module with injected
// policy so tests/d185-race-law.test.ts can fail the build when the law
// breaks (the brief: "every P0 law has a test that fails if the law is
// broken"). Behavior is EXACTLY the resolver's 2026-12 race, with two
// D185 additions:
//
//   1. THE POST-AWARD ABORT: the race owns an AbortController. The moment
//      a winner is awarded (direct, embed-grace or preview-grace), every
//      still-in-flight attempt's signal fires — adapters that honor the
//      signal (saavn via sourceFetch) stop burning bandwidth, delayed
//      starts never launch, and the rescue's row walk stops between rows.
//      Losers that settle AFTER the award are discarded silently: no
//      noteCandidateFailure, no health writes — a race that is already
//      decided must not pollute the circuit breaker (the D184 deferral).
//
//   2. Ownership of the settle contract: success bookkeeping and honest
//      loser bookkeeping arrive through the policy, so the module itself
//      never touches the db or the breaker.
//
// THE GRACE CONTRACT (unchanged, restated):
//   Audio (full-length) > embed (full-length) > preview — ALWAYS,
//   regardless of arrival order. An embed answering in ~10ms waits up to
//   embedGraceMs for real audio; a preview-only answer waits up to
//   previewGraceMs for anything full-length. The graces are the award-layer
//   enforcement of source precedence (D184: "JioSaavn must always beat
//   YouTube - no music videos with intro skits").

import type { PlaybackResource } from "../sources/types";

export interface RaceWinner {
  sourceId: string;
  externalId: string;
  resource: PlaybackResource;
}

export interface RaceAttempt {
  /** Adapter sourceId, or a synthetic key starting with "__" (the rescue). */
  key: string;
  /** The signal fires when the race awards ANY winner — attempts must stop
   *  their network work when they can, and never be booked as failures. */
  run: (signal: AbortSignal) => Promise<RaceWinner>;
}

export interface RacePolicy {
  /** Full-length audio attempt? (the rescue is audio by construction;
   *  preview-only sources are NOT audio for the grace windows). */
  isAudioAttempt(key: string): boolean;
  /** Embed-only attempt (every declared transport is EMBED). */
  isEmbedAttempt(key: string): boolean;
  /** Preview-only attempt (the catalogue's floor). */
  isPreviewAttempt(key: string): boolean;
  /** Descriptor validation — url present, supported transport. */
  validate(w: RaceWinner): { ok: boolean; error?: unknown };
  /** Honest loser bookkeeping for PRE-award settlements (item-level
   *  refusal policy lives in the resolver's noteCandidateFailure). */
  onSettledFailure(key: string, e: unknown): void;
  /** Awarded/settled-healthy bookkeeping (recordSuccess + health touch). */
  onSuccess(sourceId: string): void;
  embedGraceMs: number;
  previewGraceMs: number;
}

export interface RaceResult {
  winner: RaceWinner | null;
  /** The last pre-award failure — the resolver turns it into the thrown
   *  error when the whole race runs empty. */
  lastError: unknown;
  /** Fires when a winner is awarded; callers pass it into adapters that
   *  accept a signal and into any delayed-start wrapper. */
  signal: AbortSignal;
}

/** Race every attempt AT ONCE; the first answer that validates wins —
 *  unless it is an embed (or a preview) with better attempts still in
 *  flight, in which case the grace window decides. */
export function raceForSound(list: readonly RaceAttempt[], policy: RacePolicy): Promise<RaceResult> {
  const controller = new AbortController();

  return (async (): Promise<RaceResult> => {
    type Outcome = { i: number; kind: "ok"; winner: RaceWinner } | { i: number; kind: "fail"; key: string; error: unknown };
    const byIndex = new Map<number, Promise<Outcome>>();
    const attemptByIndex = new Map<number, RaceAttempt>();
    const pending = new Set<Promise<Outcome>>();
    list.forEach((attempt, i) => {
      const p = (async (): Promise<Outcome> => {
        try {
          return { i, kind: "ok", winner: await attempt.run(controller.signal) };
        } catch (e) {
          return { i, kind: "fail", key: attempt.key, error: e };
        }
      })();
      byIndex.set(i, p);
      attemptByIndex.set(i, attempt);
      pending.add(p);
    });

    const settleOk = (w: RaceWinner): RaceWinner => {
      policy.onSuccess(w.sourceId);
      return w;
    };
    const award = (w: RaceWinner): RaceWinner => {
      // THE POST-AWARD ABORT (D185): the race is decided — every loser's
      // signal fires now. Their late settlements are discarded silently
      // (the consumer loops below have already exited; nothing re-enters).
      controller.abort();
      return w;
    };

    let last: unknown = null;
    while (pending.size > 0) {
      const out = await Promise.race(pending);
      pending.delete(byIndex.get(out.i)!);
      if (out.kind === "fail") {
        policy.onSettledFailure(out.key, out.error);
        last = out.error;
        continue;
      }
      const { resource, sourceId } = out.winner;
      const verdict = policy.validate(out.winner);
      if (!verdict.ok) {
        last = verdict.error;
        policy.onSettledFailure(sourceId, verdict.error);
        continue;
      }

      // ── THE EMBED GRACE WINDOW ──────────────────────────────────────────
      // An embed may not win the whole race while full-length audio is
      // still resolving: wait up to embedGraceMs for an audio winner.
      const pendingAudioIndices = [...attemptByIndex.entries()]
        .filter(([i, a]) => pending.has(byIndex.get(i)!) && policy.isAudioAttempt(a.key))
        .map(([i]) => i);
      if (resource.transport === "EMBED" && pendingAudioIndices.length > 0) {
        const audioIndices = new Set(pendingAudioIndices);
        const embedWinner = out.winner; // settled healthy — a full fallback, never a failure
        const grace = await Promise.race([
          (async (): Promise<RaceWinner | null> => {
            let audioLast: unknown = null;
            while (pending.size > 0) {
              const o = await Promise.race(pending);
              pending.delete(byIndex.get(o.i)!);
              // D185 — BOOK EVERY PRE-AWARD SETTLE (the module's own contract:
              // "losers are recorded as what they are, never silently
              // dropped" — the old sub-loops booked invalid winners but
              // dropped failed attempts). Booking happens BEFORE the class
              // check, so a failed straggler is honest too; only a WINNING
              // straggler is skipped (it cannot win this window).
              if (o.kind === "fail") {
                policy.onSettledFailure(o.key, o.error);
                audioLast = o.error;
                continue;
              }
              if (!audioIndices.has(o.i)) continue; // a non-audio straggler — keep waiting
              const v = policy.validate(o.winner);
              if (!v.ok) {
                audioLast = v.error;
                policy.onSettledFailure(o.winner.sourceId, v.error);
                continue;
              }
              return o.winner;
            }
            if (audioLast) last = audioLast;
            return null;
          })(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), policy.embedGraceMs)),
        ]);
        // Health bookkeeping: the embed DID answer (never punish it); the
        // racing audio attempt settles its own health inside the sub-race.
        if (grace) {
          policy.onSuccess(embedWinner.sourceId);
          return { winner: settleOk(award(grace)), lastError: last, signal: controller.signal };
        }
        return { winner: settleOk(award(embedWinner)), lastError: last, signal: controller.signal };
      }

      // ── THE PREVIEW GRACE WINDOW ────────────────────────────────────────
      // A preview-only answer must not win the whole race while full-length
      // attempts (audio or embed) are still in flight — wait once for a
      // better copy, then ship the preview rather than silence.
      const winnerAttempt = attemptByIndex.get(out.i);
      const winnerIsPreview = winnerAttempt ? policy.isPreviewAttempt(winnerAttempt.key) : false;
      if (winnerIsPreview) {
        const pendingBetter = [...attemptByIndex.entries()]
          .filter(([i, a]) => pending.has(byIndex.get(i)!) && (policy.isAudioAttempt(a.key) || policy.isEmbedAttempt(a.key)))
          .map(([i]) => i);
        if (pendingBetter.length > 0) {
          const betterIndices = new Set(pendingBetter);
          const previewWinner = out.winner; // settled healthy — the floor, never a failure
          const better = await Promise.race([
            (async (): Promise<RaceWinner | null> => {
              let betterLast: unknown = null;
              while (pending.size > 0) {
                const o = await Promise.race(pending);
                pending.delete(byIndex.get(o.i)!);
                // D185 — book every pre-award settle (see the embed grace).
                if (o.kind === "fail") {
                  policy.onSettledFailure(o.key, o.error);
                  betterLast = o.error;
                  continue;
                }
                if (!betterIndices.has(o.i)) continue; // another preview — keep waiting
                const v = policy.validate(o.winner);
                if (!v.ok) {
                  betterLast = v.error;
                  policy.onSettledFailure(o.winner.sourceId, v.error);
                  continue;
                }
                return o.winner;
              }
              if (betterLast) last = betterLast;
              return null;
            })(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), policy.previewGraceMs)),
          ]);
          if (better) {
            policy.onSuccess(previewWinner.sourceId);
            return { winner: settleOk(award(better)), lastError: last, signal: controller.signal };
          }
          return { winner: settleOk(award(previewWinner)), lastError: last, signal: controller.signal };
        }
      }
      return { winner: settleOk(award(out.winner)), lastError: last, signal: controller.signal };
    }
    return { winner: null, lastError: last, signal: controller.signal };
  })();
}
