"use client";

// NOVARA — the UI CHROME slice (D148, store-split slice 2 of N).
//
// Where the listener is looking (view routing) and which panels are open
// (stage, queue) — the shell's coarse surface state. The smallest, most
// independent region of the store: no async, no engine, no token; every
// write is one set() plus a history-honest navigation. It moves out first
// among the small slices because nothing else in the store needs it and it
// needs nothing from them (only the router binding, via navigatePath).
//
// One store still — these writes compose with transport/identity atomically;
// the slice split is about LOCALITY of implementation, not about a second
// runtime store. The public interface (NovaraState) is unchanged.
//
// D150: the router binding comes from the nav micro-module (../nav), not from
// ../store — this slice's last VALUE edge into the store file is severed (the
// remaining ../store import is type-only, erased at compile time).

import type { StateCreator } from "zustand";
import { navigatePath } from "../nav";
import type { NovaraState, ViewKey } from "../store";

// Every flat view owns a real URL — App Router pages render the shell with
// that view; the store navigates by pushing the path (history-honest).
// (Moved from store.ts in D148 — its only consumer is setView below, and a
// source-wide import sweep found zero external readers.)
export const VIEW_PATH: Record<ViewKey, string> = {
  home: "/",
  search: "/search",
  discover: "/discover",
  vibe: "/vibe",
  library: "/library",
  uploads: "/uploads",
  stats: "/stats",
  admin: "/admin",
  settings: "/settings",
};

export type UiChromeSlice = Pick<
  NovaraState,
  | "view"
  | "detailId"
  | "setView"
  | "openDetail"
  | "goBack"
  | "nowPlayingOpen"
  | "queueOpen"
  | "setNowPlayingOpen"
  | "setQueueOpen"
>;

export const createUiChromeSlice: StateCreator<NovaraState, [], [], UiChromeSlice> = (set) => ({
  // view routing — real App Router pages; the shell syncs props into the
  // store so any component can read `view`/`detailId` as before
  view: "home",
  detailId: null,
  setView: (v) => {
    set({ view: v, detailId: null });
    navigatePath(VIEW_PATH[v]);
  },
  openDetail: (kind, id) => {
    set({ view: kind, detailId: id });
    navigatePath(`/${kind}/${encodeURIComponent(id)}`);
  },
  goBack: () => {
    if (typeof window === "undefined") return;
    // Real routes push real history entries — back is the browser's back.
    if (window.history.length > 1) window.history.back();
    else navigatePath("/");
  },

  // panel chrome
  nowPlayingOpen: false,
  queueOpen: false,
  setNowPlayingOpen: (open) => set({ nowPlayingOpen: open }),
  setQueueOpen: (open) => set({ queueOpen: open }),
});
