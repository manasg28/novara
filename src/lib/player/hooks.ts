"use client";

// NOVARA — Player hooks (D146 — one voice for the play-state question).
//
// Every track-bearing surface used to re-derive the same three-field
// predicate from raw store fields — eight hand-rolled copies of
// `s.current?.id === track.id` / `isPlaying && …` / `resolving && …` —
// the store's interface leaking into its callers. This hook asks the
// store ONE question instead: "how is THIS track sounding?"
//
// Each field stays its own narrow selector (the TASK 26 law): a card
// re-renders only when IT is or becomes the current track, or its own
// play/resolve state flips — never on unrelated store writes.

import { usePlayerStore } from "@/lib/player/store";
import type { TrackView } from "@/lib/api-client";

export interface TrackPlayback {
  /** this track is the loaded current track */
  isCurrent: boolean;
  /** the current track is this one AND audio is playing */
  isPlaying: boolean;
  /** the current track is this one AND its rendition is still resolving */
  isResolving: boolean;
}

export function useTrackPlayback(track: Pick<TrackView, "id">): TrackPlayback {
  const id = track.id;
  const isCurrent = usePlayerStore((s) => s.current?.id === id);
  const isPlaying = usePlayerStore((s) => s.isPlaying && s.current?.id === id);
  const isResolving = usePlayerStore((s) => s.resolving && s.current?.id === id);
  return { isCurrent, isPlaying, isResolving };
}
