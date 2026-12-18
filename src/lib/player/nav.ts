// NOVARA — THE NAV SEAM (D150 micro-module, cut from store.ts verbatim).
//
// One binding, one fallback, zero knowledge of the store: the App Router is
// React-bound, so the shell binds `router.push` here once (bindNavigator) and
// every store action navigates through navigatePath. Direct calls stay safe
// (SSR/no-shell: the window.location fallback).
//
// WHY A MICRO-MODULE: this seam was the ui-chrome slice's only VALUE import
// from store.ts — the one benign cycle D148 deferred. Housing it here severs
// that edge (slices/ui-chrome.ts imports "../nav", never "../store" for
// values); store.ts re-exports both functions so the public interface does
// not move (the shell's bindNavigator and every navigatePath call site keep
// their imports unchanged).

// The router instance survives route changes; nulling on unmount opened a
// window where navigatePath fell back to window.location.assign — a full
// page reload that killed playback. Once bound, always bound.
type NavFn = (path: string) => void;
let navPush: NavFn | null = null;

export function bindNavigator(fn: NavFn | null) {
  if (fn) navPush = fn;
}

export function navigatePath(path: string) {
  if (navPush) navPush(path);
  else if (typeof window !== "undefined") window.location.assign(path);
}
