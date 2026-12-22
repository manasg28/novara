// NOVARA — service worker registration (the resilience layer's mount).
//
// PROD-ONLY (2026-12, "the starting loading takes a lot of times"): the
// resilience worker intercepts every navigation with a 4s budget and falls
// back to its offline screen when the server is slower than that. In the
// dev sandbox a cold route compile routinely exceeds 4s — the worker was
// serving "Reconnecting" over a perfectly healthy server, then poking and
// reloading: the app LOOKED broken/slow while nothing was wrong. So:
//
//   · DEV  — the worker is actively EVICTED: any previously-registered /sw.js
//     is unregistered and every novara-* cache is deleted (a visitor whose
//     browser still holds the old worker is freed the moment they load this
//     bundle), then the page reloads once if an eviction actually happened.
//   · PROD — the worker registers on idle exactly as before; production
//     navigations are fast and the anti-crash layer only speaks when the
//     server is truly unreachable.
//
// Silent by contract: a browser without SW support, a non-secure context,
// or a failed registration must never surface as user-visible noise — the
// app works exactly as before when this is a no-op.

const IS_PROD = process.env.NODE_ENV === "production";

export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  const secure = window.location.protocol === "https:" || window.location.hostname === "localhost";
  if (!secure) return;

  const whenIdle =
    typeof window.requestIdleCallback === "function"
      ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 4000 })
      : (cb: () => void) => window.setTimeout(cb, 1500);

  whenIdle(() => {
    if (!IS_PROD) {
      void evictDevWorker();
      return;
    }
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* a failed registration is a graceful degradation, never an error
         surface — the app remains fully functional without the worker */
    });
  });
}

/** DEV EVICTION: unregister every SW on this origin and drop the novara
 *  caches. Returns true when anything was actually removed — the caller
 *  reloads once in that case so the page is served clean, no worker. */
async function evictDevWorker(): Promise<boolean> {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    let removed = false;
    for (const reg of regs) {
      await reg.unregister();
      removed = true;
    }
    if ("caches" in window) {
      const names = await caches.keys();
      const novara = names.filter((n) => n.startsWith("novara-"));
      await Promise.all(novara.map((n) => caches.delete(n)));
      if (novara.length > 0) removed = true;
    }
    if (removed && !sessionStorage.getItem("novara.sw-evicted")) {
      sessionStorage.setItem("novara.sw-evicted", "1");
      window.location.reload();
    }
    return removed;
  } catch {
    return false;
  }
}
