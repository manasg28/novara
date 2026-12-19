// NOVARA — application + player store (zustand).
// One store: auth, view routing, and the unified player state. The PUBLIC
// interface (NovaraState) is the whole surface; implementation composes from
// slices/ — identity/session (D148), view/panel chrome (D148), and the
// queue/transport machine (D149). This file is the interface and the
// composition, nothing else; the machine and its organs (resolve ladder, arm
// keeper, ledgers, persistence, media session) live in slices/transport.ts.
// The AudioEngine is imperative; the transport slice drives it and receives
// its callbacks.

"use client";

import { create } from "zustand";
import type { AuthUserView, PlaybackDescriptorView, TrackView } from "../api-client";
import { audioEngine } from "./audio-engine";
import { createIdentitySlice } from "./slices/identity";
import { createUiChromeSlice } from "./slices/ui-chrome";
import { createTransportSlice, getArmedNextTrackId, prefetchedDescriptors } from "./slices/transport";

export type ViewKey = "home" | "discover" | "search" | "vibe" | "library" | "uploads" | "stats" | "admin" | "settings";
export type DetailKind = "artist" | "album" | "playlist";
export type AnyView = ViewKey | DetailKind;
export type RepeatMode = "OFF" | "ALL" | "ONE";

// VIEW_PATH moved to slices/ui-chrome.ts (D148) — its only consumer, setView,
// lives there. A source-wide sweep found zero external importers before the move.

// The nav seam (navPush / bindNavigator / navigatePath) moved to ./nav (D150)
// — the micro-module that severs the ui-chrome slice's last VALUE import from
// this file. Re-exported here so the public interface does not move: the
// shell's bindNavigator and every navigatePath call site keep their imports
// unchanged.
export { bindNavigator, navigatePath } from "./nav";

export interface PlayerError {
  code: string;
  message: string;
  recoverable: boolean;
}

// The composed public interface — UNCHANGED by the D148 slice split (the
// slices declare their membership with Pick<this, ...>). Exported so the
// slice modules can type their creators against the one true interface.
export interface NovaraState {
  // auth
  // TASK 30 — identity architecture. There is no sign-in WALL: a guest session
  // is provisioned when the listener chooses "Guest" on the opening screen (or
  // implicitly when a route needs one). Account sessions (login/register) ride
  // the same store. The opening experience and the "Who's listening?" switcher
  // (see src/lib/listener.ts) drive adoptSession/continueAsGuest.
  user: AuthUserView | null;
  entitlements: Array<{ key: string; source: string }>;
  authChecked: boolean;
  refreshAuth: () => Promise<void>;
  /** Swap the active session to an existing one (profile switch). Resolves
   *  false when the token no longer resolves — caller flags the profile. */
  adoptSession: (token: string) => Promise<boolean>;
  /** Explicitly provision a fresh guest session (the "Continue as Guest"
   *  choice). Replaces whatever session was active without deleting it —
   *  remembered account profiles keep their own session rows. */
  continueAsGuest: () => Promise<void>;
  logout: () => Promise<void>;

  // view routing — real App Router pages; the shell syncs props into the
  // store so any component can read `view`/`detailId` as before
  view: AnyView;
  detailId: string | null;
  setView: (v: ViewKey) => void;
  openDetail: (kind: DetailKind, id: string) => void;
  goBack: () => void;

  // queue & current
  queue: TrackView[];
  order: number[];
  orderPos: number;
  current: TrackView | null;
  descriptor: PlaybackDescriptorView | null;
  /** Order index where the autoplay-grown tail begins (null = nothing grown).
   *  The queue UI renders the "keeps playing" divider at this boundary. */
  grownFrom: number | null;
  /** The title of the track that seeded the CURRENT grown tail — the queue
   *  divider reads it back to the listener ("Based on …"). Lives and dies
   *  with grownFrom; cosmetic only, the fallback divider never lies. */
  grownSeedLabel: string | null;
  /** A background queue growth is in flight — the queue panel shows it. */
  extending: boolean;

  // transport
  isPlaying: boolean;
  isBuffering: boolean;
  durationMs: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Autoplay: when the queue ends, keep listening with the current genre's live mix */
  autoplay: boolean;
  /** Crossfade-style fade between tracks (seconds, 0 = off) — real engine fades */
  crossfade: number;
  /** Bumped on every blend-arm decision — the live truth the Settings row states. */
  blendRev: number;
  /** Remember queue & exact position across reloads (novara.queueState) */
  rememberQueue: boolean;
  /** THE CLEAN FILTER (QA-02): hide provider-flagged explicit tracks from
   *  BROWSE surfaces (search, home/discover shelves, artist charts). Detail
   *  pages keep their running order — rows badge instead. The listener's own
   *  history is never rewritten. Synced to the account copy from Settings. */
  explicitFilter: boolean;
  /** Sleep timer — epoch-ms deadline, or "end of track" mode. null = off. */
  sleepAt: number | null;
  sleepEndOfTrack: boolean;
  /** The duration the listener actually chose ("15"|"30"|"60"|"end"), so the
   *  menu can tag the ACTIVE item instead of guessing from the countdown. */
  sleepKind: "15" | "30" | "60" | "end" | null;
  /** Sleep timer choices: minutes, "end" (stop after this track), or off. */
  setSleepTimer: (kind: "15" | "30" | "60" | "end" | null) => void;

  // status
  resolving: boolean;
  error: PlayerError | null;

  // UI
  nowPlayingOpen: boolean;
  queueOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;

  // actions
  initEngine: () => void;
  playTracks: (tracks: TrackView[], startIndex: number) => Promise<void>;
  /** Song Radio: seed = this track, grow = its genre's live mix */
  startRadio: (seed: TrackView) => Promise<void>;
  playTrack: (track: TrackView, context?: TrackView[]) => Promise<void>;
  /** Warm the server playback cache for a track (hover/touch intent) —
      the real tap then resolves from cache in tens of milliseconds. */
  prefetchTrack: (track: TrackView) => void;
  /** Batch warm-up: resolve several tracks' playback descriptors in the
   *  background (search-results render). Fire-and-forget; staggered so the
   *  server's rate limiter never sees a burst. The tap then hits the
   *  resolver's descriptor cache — the difference between 3s and instant. */
  prefetchTracks: (tracks: TrackView[]) => void;
  toggle: () => Promise<void>;
  /** THE IMPATIENT TAP LAW (2026-11, "I have to click two times to play") —
   *  the row/tile tap action. While the current track's resolve is still in
   *  flight NOTHING has made a sound, so a re-tap means "hurry up", never
   *  "pause": the optimistic tap shows "playing" while the resolve runs, and
   *  routing that tap into toggle() aborted the pending start (resolveGen++
   *  + pause) — the song then needed a third tap to actually start. Reads
   *  LIVE state at click time (a component closure could be one render
   *  stale), then defers to toggle() for every real pause. Explicit play/
   *  pause controls (player bar, now-playing, keyboard space) keep calling
   *  toggle() directly — a pause there is deliberate. */
  tapCurrentTrack: () => Promise<void>;
  next: (auto?: boolean) => Promise<void>;
  prev: () => Promise<void>;
  seek: (positionMs: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  retryCurrent: () => Promise<void>;
  dismissError: () => void;
  /** Returns whether the removal actually landed — a stale index (the row
   *  already adopted/advanced mid-gesture) rejects silently and the caller
   *  must NOT toast success (inverse-bug audit). */
  removeQueued: (index: number) => boolean;
  /** Reorder an UPCOMING track (order position > current) — real drag support.
   *  Returns whether the move landed (stale-index guard ⇒ false). */
  moveQueued: (from: number, to: number) => boolean;
  /** Start playback at an upcoming order position (queue stays intact) */
  playAt: (orderIndex: number) => Promise<void>;
  /** "Play next" — insert a track immediately after the playing one. The
   *  newest play-next lands right after the current song (LIFO insertion),
   *  pushing earlier picks down. With nothing playing it starts playback. */
  playNext: (track: TrackView) => boolean;
  /** "Add to queue" — append at the END of the user queue, always BEFORE any
   *  autoplay-grown tail (user additions outrank recommendations, the Apple
   *  Music "Playing Next vs Suggested" split). With nothing playing it plays. */
  addToQueue: (tracks: TrackView[]) => boolean;
  /** Clear everything after the playing track; the current song keeps playing */
  clearQueue: () => void;
  /** Grow the queue tail from a track's artist/genre (autoplay continuation).
   *  Uses the personal radio endpoint (taste-aware) with an honest genre-mix
   *  fallback. Fire-and-forget safe; returns whether the queue grew. */
  _growQueue: (seed?: TrackView | null) => Promise<boolean>;
  /** STOP — end the session for real: unload audio, drop the queue, clear the
      persisted restore state. The mini player disappears; nothing resumes. */
  stop: () => void;
  setAutoplay: (v: boolean) => void;
  setCrossfade: (seconds: number) => void;
  setRememberQueue: (v: boolean) => void;
  setExplicitFilter: (v: boolean) => void;

  // internal (single resolution path)
  _startTrack: (track: TrackView, positionMs: number) => Promise<void>;
  _handleError: (info: { code: string; message: string }) => Promise<void>;
}

export const usePlayerStore = create<NovaraState>((set, get, store) => ({
  // ── SLICES (D148/D149) — the store's implementation is composed entirely
  // from slice modules under slices/. The public interface (NovaraState,
  // above) is UNCHANGED — every caller imports exactly what it always did —
  // and there is still ONE runtime store: a slice's set() is the store's
  // set(), so every transition stays atomic. The slices: identity/session
  // (slices/identity.ts, with the authReady coalescing flags behind its
  // pendingAuthFlight() seam), view routing + panel chrome
  // (slices/ui-chrome.ts), and the queue/transport machine — the deep heart,
  // behind it its resolve ladder, arm keeper, ledgers, and persistence organs
  // (slices/transport.ts).
  ...createIdentitySlice(set, get, store),
  ...createUiChromeSlice(set, get, store),
  ...createTransportSlice(set, get, store),
}));

// getBlendStatus moved with the arm state into slices/transport.ts (D149);
// re-exported here so the Settings row's import never moves.
export { getBlendStatus } from "./slices/transport";

export const usePlayer = usePlayerStore;

// Dev introspection — the playback chain spans store → engines → network, and
// debugging "no sound" blind costs hours. Expose the store (and engines via
// their modules if they opt in) for agent-browser/window eval in dev only.
// The debug handles (the warm-descriptor ledger, the current arm decision)
// are private to the machine and exported from slices/transport.ts; this
// block stays here because __novaraPlayer must be assigned after the store
// exists (module-eval order — see THE CYCLE LAW in slices/transport.ts).
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  (window as unknown as { __novaraPlayer?: typeof usePlayerStore }).__novaraPlayer = usePlayerStore;
  (window as unknown as { __novaraPlayerDebug?: object }).__novaraPlayerDebug = {
    prefetchedDescriptors,
    armedNextTrackId: getArmedNextTrackId,
    // DEV-ONLY engine introspection — the keep-sounding switch's internals
    // (scratch readyState, promotion state) are otherwise invisible to eval,
    // and debugging "no sound" blind costs hours.
    engine: audioEngine,
  };
}
