"use client";

// NOVARA — the IDENTITY slice (D148, store-split slice 1 of N).
//
// Identity is a subsystem, not a grab-bag member: who is speaking (session
// token), what they may do (entitlements), and the four actions that manage
// that (refreshAuth / adoptSession / continueAsGuest / logout). Until D148 it
// lived inline in the 2,500-line store, so auth reasoning meant bouncing
// between transport, queue and engine code. This slice gives it LOCALITY:
// the coalescing flags, the token discipline and the identity guard live in
// one file, behind the SAME public interface the store has always exported
// (store.ts composes this slice into the single NovaraState — no caller
// changes, atomicity unchanged: one store, one set() per transition).
//
// THE SEAM: `pendingAuthFlight()` is the only thing outside this file that ever
// touches `authReady` (playTracks' boot waterfall waits it). The flag is an
// implementation detail; the await is the interface.

import type { StateCreator } from "zustand";
import { api, saveSessionToken, loadSessionToken, clearSessionToken, clearApiCache, type AuthUserView } from "../../api-client";
import { audioEngine } from "../audio-engine";
import type { NovaraState } from "../store";

/** THE /AUTH/ME ANSWER — one shape, one door. Every identity action that needs
 *  the server's word on who is speaking asks through fetchAuthMe: the GET, its
 *  response shape, and the failure-to-null law (a failed or offline /auth/me
 *  is "no answer", never an exception — each caller decides what no answer
 *  means) live here. D150: the inline shape rode three call sites (D148
 *  carried it verbatim out of the store split; this cut gives it ONE home). */
type AuthMeAnswer = { user: AuthUserView | null; entitlements?: Array<{ key: string; source: string }> };

function fetchAuthMe(): Promise<AuthMeAnswer | null> {
  return api.get<AuthMeAnswer>("/auth/me").catch(() => null);
}

// The one shared auth resolution (TASK 30 — resolve-only /auth/me; a browser
// without a resolvable session has no listening identity until the listener
// chooses one) and every late caller awaits the same flight. A play request
// that lands while that round-trip is still flying awaits it instead of
// failing — the first tap must never be a wasted tap.
// PERF (2026-12 "very very slow"): the /auth/me answer is written into the
// store in ONE atomic set() before this promise resolves, so no consumer
// (Home's token-gated reco fetches included) can ever observe a half-settled
// identity.
let authReady: Promise<void> | null = null;

// Guest provisioning coalescing (PERF, same sweep): the opening veil can ask
// for a guest TWICE in one slow boot — the 3.5s watchdog fires while a slow
// /auth/me is still flying, then the stage machine fires again the moment
// /auth/me resolves with no user. Each POST /auth/demo mints a REAL user row
// + session; the un-coalesced double call turned every slow cold boot into
// two identities (the second silently winning) and two redundant round-trips
// competing with Home's reco fetches. Concurrent callers now share ONE flight.
let guestProvisionInFlight: Promise<void> | null = null;

/** The in-flight auth resolution, or null when none is running. The ONE read
 *  seam for the transport flow's boot waterfall (playTracks in
 *  slices/transport.ts). Named for what it RETURNS (the flight, if any) — the
 *  caller decides whether awaiting it is warranted; this function never
 *  awaits. */
export function pendingAuthFlight(): Promise<void> | null {
  return authReady;
}

// THE PERSISTED-QUEUE KEY (audit P1) — the exact literal transport.ts persists
// the queue state under (its QUEUE_KEY constant is module-private there, so
// the literal lives here too, named for what it stores). A profile switch or
// logout must remove the same bytes, or a switch + reload boots the NEW
// listener into the OLD listener's queue.
const QUEUE_KEY = "novara.queueState";

export type IdentitySlice = Pick<
  NovaraState,
  "user" | "entitlements" | "authChecked" | "refreshAuth" | "adoptSession" | "continueAsGuest" | "logout"
>;

export const createIdentitySlice: StateCreator<NovaraState, [], [], IdentitySlice> = (set, get) => ({
  user: null,
  entitlements: [],
  authChecked: false,
  refreshAuth: () => {
    if (!authReady) {
      authReady = (async () => {
        try {
          // TASK 30 — resolve only, never provision silently. A browser
          // without a resolvable session has no listening identity yet: the
          // opening veil asks "Who's listening?" and the Guest card provisions
          // through continueAsGuest() when the listener chooses it. (The old
          // behavior minted a guest on every cold boot before anyone asked.)
          const me = await fetchAuthMe();
          set({ user: me?.user ?? null, entitlements: me?.entitlements ?? [], authChecked: true });
        } catch {
          set({ user: null, authChecked: true });
        }
      })().finally(() => {
        authReady = null;
      });
    }
    return authReady;
  },
  adoptSession: async (token) => {
    // Profile switch (TASK 30): present the chosen profile's session token on
    // every request, drop every cached GET (the person asking changed), and
    // re-resolve identity. The server enforces per-user data isolation; this
    // action only changes whose session is speaking.
    saveSessionToken(token);
    clearApiCache();
    authReady = null;
    const me = await fetchAuthMe();
    if (me?.user) {
      // THE PROFILE-QUEUE LAW (audit P1): a profile switch is a new listener —
      // continuity is NOT intended across profiles. The previous listener's
      // queue dies with their session: the engine pauses, the in-memory queue
      // (and the playing session anchored to it) resets exactly like logout,
      // and the persisted queue key is removed — or a switch + reload boots
      // the NEW listener into the OLD listener's queue. One store, one atomic
      // set; the write deliberately crosses the slice boundary, the same
      // one-store atomicity law logout's reset rides.
      audioEngine.pause();
      try {
        localStorage.removeItem(QUEUE_KEY);
      } catch {
        /* storage unavailable */
      }
      set({
        user: me.user,
        entitlements: me.entitlements ?? [],
        authChecked: true,
        current: null,
        descriptor: null,
        isPlaying: false,
        queue: [],
        order: [],
        orderPos: -1,
        grownFrom: null,
        grownSeedLabel: null,
        nowPlayingOpen: false,
      });
      return true;
    }
    // Token no longer resolves — leave nothing pretending.
    clearSessionToken();
    set({ user: null, entitlements: [] });
    return false;
  },
  continueAsGuest: () => {
    // The explicit "Guest" choice (TASK 30). Provisions a dedicated guest
    // identity through the documented demo route — the only path that mints
    // one now. Bearer-first session resolution means a cookie still holding
    // a previous profile's session cannot answer for this one.
    //
    // PERF (2026-12 "very very slow") — the boot waterfall, collapsed here
    // instead of in refreshAuth: the veil's stage machine and its 3.5s
    // watchdog can both reach this in one slow boot; without coalescing each
    // call minted its OWN guest row + session (two identities, the second
    // silently winning) and doubled the round-trips in front of Home's
    // personal shelves. Concurrent callers now ride ONE provisioning flight.
    // The identity the demo route RETURNS is settled straight into the store
    // (same fields /auth/me would have normalized: user + authChecked) —
    // no second /auth/me is awaited before Home can see a user.
    if (guestProvisionInFlight) return guestProvisionInFlight;
    guestProvisionInFlight = (async () => {
      clearSessionToken();
      clearApiCache();
      authReady = null;
      const demo = await api
        .post<{ user?: AuthUserView | null; sessionToken?: string }>("/auth/demo")
        .catch(() => null);
      if (demo?.sessionToken) saveSessionToken(demo.sessionToken);
      if (demo?.user) {
        // Identity guard: a profile switch (adoptSession) or logout that lands
        // during the demo round-trip must win — the provisioning answer may
        // only settle the store while the session it minted is still the one
        // speaking. Without this, a slow demo would wear a newer identity.
        // A token-less demo answer (never produced by this route) keeps the
        // old unconditional settle.
        if (demo.sessionToken) {
          const tokenAtSettle = loadSessionToken();
          if (!tokenAtSettle || tokenAtSettle !== demo.sessionToken) {
            // Superseded mid-flight: never settle this identity, and never
            // leave authChecked unset (the opening stage machine waits on it)
            // — re-resolve truthfully against whoever is speaking now.
            await get().refreshAuth();
            return;
          }
        }
        set({ user: demo.user, entitlements: [], authChecked: true });
        // Entitlements are only consumed by the stats gate — never on the
        // boot path. They used to be fetched the instant the demo answer
        // landed, exactly when Home's reco pair starts racing the paint
        // (the measured "second /auth/me" sitting in front of the shelves);
        // the fetch now waits for the browser to go idle first. The token
        // guard keeps a profile switch during the idle window from wearing
        // this identity's entitlements.
        const tokenAtProvision = loadSessionToken();
        const fetchEntitlements = () => {
          // fetchAuthMe already reduces a failed GET to null; the trailing
          // catch keeps guarding the .then body itself (same observable
          // behavior as the old inline chain — the idle-window refresh is
          // best-effort and can never reject into the void).
          void fetchAuthMe()
            .then((m) => {
              if (m?.user && loadSessionToken() === tokenAtProvision) set({ entitlements: m.entitlements ?? [] });
            })
            .catch(() => undefined);
        };
        if (typeof requestIdleCallback === "function") requestIdleCallback(fetchEntitlements, { timeout: 4000 });
        else window.setTimeout(fetchEntitlements, 1500);
        return;
      }
      // Provisioning failed — surface the truthful state (opening screen
      // stays available; the error is shown by its caller).
      await get().refreshAuth();
    })().finally(() => {
      guestProvisionInFlight = null;
    });
    return guestProvisionInFlight;
  },
  logout: async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      clearSessionToken();
      audioEngine.pause();
      // The identity's exit resets the LISTENING session too — one store, one
      // atomic set: current/descriptor/isPlaying/queue/nowPlayingOpen die with
      // the session that was playing them. Note the write deliberately crosses
      // the slice boundary (queue/transport/panel members): that is the ONE-STORE
      // atomicity law at work. If slices ever become separate runtime stores,
      // this transition is a redesign point, not a mechanical move.
      set({ user: null, current: null, descriptor: null, isPlaying: false, queue: [], nowPlayingOpen: false });
      // THE PERSISTED-QUEUE LAW (audit P1): the in-memory reset above dies with
      // the session — the persisted queue key dies with it too, or a reload
      // after logout boots the next listener into the old one's queue.
      try {
        localStorage.removeItem(QUEUE_KEY);
      } catch {
        /* storage unavailable */
      }
    }
  },
});
