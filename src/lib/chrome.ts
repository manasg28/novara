// NOVARA — bottom-chrome visibility.
// The mobile dock and the mini-player capsule hide while the person scrolls
// down (content first — the Apple Music gesture) and spring back the moment
// the finger moves up. One tiny store, because the two chrome pieces live in
// different components but must move as one body.
import { create } from "zustand";

interface ChromeState {
  /** true = dock + mini player slid off the bottom edge */
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}

export const useChromeHidden = create<ChromeState>((set) => ({
  hidden: false,
  // Same-value writes are no-ops — the scroll handler fires per frame.
  setHidden: (hidden) => set((s) => (s.hidden === hidden ? s : { hidden })),
}));
