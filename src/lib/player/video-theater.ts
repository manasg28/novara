"use client";

// NOVARA — the video theater (D83). YouTube Music's headphones↔video toggle,
// honest edition: the YouTube IFrame engine has ALWAYS been mounted (it is
// the audio transport for embed-sourced tracks) — it lives parked, invisible,
// in its corner host. Video mode does not create a second player and never
// re-parents the iframe (a re-parent reloads it and kills playback): the ONE
// host node changes its fixed-position geometry so the real video stream,
// the exact bytes that were already playing, becomes visible where the
// stage's artwork sits. Playback control never moves — NOVARA's transport
// keeps driving the same engine.
//
// UI state only — deliberately NOT in the player store (playback contracts
// stay untouched; the D81 dock-compact precedent). `rect` is the measured
// on-screen slot the stage renders for the video; the host reads it and
// occupies exactly that box. A stale/absent rect keeps the host parked, so
// a closing stage can never leave video pixels floating on their own.

import { create } from "zustand";

export interface TheaterRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface VideoTheaterState {
  /** True while the stage wants the real video visible. */
  active: boolean;
  /** The measured stage slot — null = parked (never paint without a slot). */
  rect: TheaterRect | null;
  open: () => void;
  close: () => void;
  setRect: (rect: TheaterRect | null) => void;
}

export const useVideoTheater = create<VideoTheaterState>((set) => ({
  active: false,
  rect: null,
  open: () => set({ active: true }),
  close: () => set({ active: false, rect: null }),
  setRect: (rect) => set({ rect }),
}));
