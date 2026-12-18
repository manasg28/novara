"use client";

// NOVARA — the stage dismissal flags (D101 + D133).
//
// THE MORPHLESS DISMISSAL LAW (D101). The stage's swipe-down dismissal was the one
// close path that kept deadlocking on real iPhones, through two repair
// generations (D96's deferred handoff, D98's measured walk): the shared
// layoutId flight (pill + artwork) hands a framer projection node between the
// exiting stage and the remounting capsule WHILE the drag gesture's spring
// still owns the shared layout tree — headless Chrome runs that handoff fine,
// WebKit on a real device freezes mid-flight and leaves the owner's screenshot
// ghost: a translucent frozen artwork plane stuck over Home, eating every tap.
//
// The structural cure: a drag-COMMITTED dismissal drops every shared layoutId
// from the flight. The flag flips BEFORE the close render; the stage exits as
// a fast fade, the artwork and the capsule mount morph-free, and no shared
// projection handoff exists to deadlock. Every other close path — chevron,
// Escape, backdrop tap — keeps the full Apple-grade morph untouched.
//
// THE EXIT WINDOW (D133 — the swipe-freeze long-task fix). `exiting` is the
// WHOLE exit window for EVERY close path: it flips true the instant
// closeNowPlaying() runs (before the close render) and false only when the
// stage's exit animation has physically completed. The underlying page's
// chrome (docks, inert wrappers) reads it, so the page re-render — dock
// remounts, inert lift — waits until the sheet has left the viewport
// (the owner's onAnimationComplete law), instead of paying for it inside the
// dismissal commit (measured baseline: one 63ms long task).

import { create } from "zustand";

interface StageDismissState {
  /** True from the instant a drag-committed dismissal is requested until the
   *  stage's exit animation completes. Read at render time by the three
   *  morph participants (stage root, stage artwork, capsule). */
  active: boolean;
  /** True from ANY dismissal request until the exit animation completes.
   *  The chrome (docks + inert wrappers) stands down on this window — the
   *  underlying page does not re-render until the sheet is gone. */
  exiting: boolean;
  begin: () => void;
  beginExit: () => void;
  end: () => void;
}

export const useStageDismiss = create<StageDismissState>((set) => ({
  active: false,
  exiting: false,
  begin: () => set({ active: true }),
  beginExit: () => set({ exiting: true }),
  end: () => set({ active: false, exiting: false }),
}));
