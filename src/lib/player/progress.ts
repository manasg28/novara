"use client";

// NOVARA — playback progress, isolated from the main store.
//
// The engine reports time ~4-5×/sec. If that lands in the main player store,
// every selector-less subscriber (track rows, cards, the whole shell)
// re-renders ~4×/sec — the measured root cause of "laggy to touch" during
// playback (hundreds of renders/sec on a fully loaded Home). Position now
// lives in this tiny store: only true tick consumers (player bar, scrub,
// lyrics) subscribe, while the main store keeps coarse transport state.

import { create } from "zustand";

interface ProgressState {
  positionMs: number;
  setPosition: (ms: number) => void;
}

export const useProgressStore = create<ProgressState>((set) => ({
  positionMs: 0,
  setPosition: (positionMs) => set({ positionMs }),
}));

/** Point-in-time read for logic (events, persistence, resume decisions). */
export function currentTimeMs(): number {
  return useProgressStore.getState().positionMs;
}

/** Store write from the engine callbacks / seek. */
export function setProgress(ms: number): void {
  useProgressStore.getState().setPosition(ms);
}
