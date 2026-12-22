// NOVARA — navigation intent (TASK 30, "the pill must not wait for the
// destination").
//
// The dock's active state is derived ONLY from the pathname, so the active
// indicator could not move until the router finished its RSC round-trip and
// React committed the new route. On localhost that is 50–130ms of dead air;
// on a real phone against a remote host it is 1–3 seconds — and it used to
// be WORSE than dead air, it was a visible bounce.
//
// THE PROVEN BUG (D75, reproduced live before the fix): the intent carried a
// blind 1500ms watchdog that nulled it whenever the router had not committed
// yet. A tap on Home painted the intent (pill + optimistic pane) instantly,
// and every navigation slower than 1.5s — routine on a phone — snapped the
// pill, the pane AND the desktop rail back to the old tab in a single frame
// while the RSC fetch was still in flight. Measured on the live app, intent
// without commit: pill read "Home" at 200/800/1400ms and the next tab at
// 1800/2400ms. The owner's exact words: "it takes me back to home, but
// automatically goes back to the old tab."
//
// THE CONTRACT NOW — sticky intent:
//   1. A press writes the intent synchronously (pointerdown) and the chrome
//      paints it within the same frame. The intent is STICKY: it survives
//      for as long as the navigation needs, however slow.
//   2. The ONLY legitimate closer is a committed pathname change — the
//      shell's pathname effect calls clearNavIntent() (any navigation source
//      commits a pathname: tab taps, cards, back/forward, overlays). While
//      the router is in flight the chrome shows the pressed tab, exactly as
//      YouTube/Instagram/Apple Music hold the pressed tab while loading.
//   3. A stalled or silently-failed navigation is NOT reverted behind the
//      user's back. The optimistic pane stays (it fetches its own data and
//      is genuinely useful), and the user's next action — any tab press or
//      any committed route — re-syncs everything. A timer can never know
//      whether the router is "stuck"; the user's next gesture always does.

let intentPath: string | null = null;

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/**
 * Record where the listener intends to go. Called on pointerdown — BEFORE
 * the click, BEFORE the router. Idempotent. Sticky: survives until a
 * committed pathname clears it (or another press replaces it).
 */
export function setNavIntent(path: string) {
  if (intentPath === path) return;
  intentPath = path;
  emit();
}

/**
 * The router committed a path — intent has served its purpose. Called from
 * the shell's pathname effect (and safe to call speculatively).
 */
export function clearNavIntent() {
  if (intentPath !== null) {
    intentPath = null;
    emit();
  }
}

/** Current intent, or null when the truthful pathname is the active state. */
export function getNavIntent(): string | null {
  return intentPath;
}

export function subscribeNavIntent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The path the chrome should treat as active RIGHT NOW: the intent while one
 * exists (it is always at least as fresh as the pathname), otherwise the
 * pathname itself.
 */
export function activeNavPath(pathname: string): string {
  return intentPath ?? pathname;
}
