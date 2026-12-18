"use client";

// NOVARA — the desktop keyboard. A music app that answers the hand feels
// alive: space owns play/pause, arrows own volume, and the queue is one
// keystroke away. Modeled on the sets Spotify and YouTube Music ship, trimmed
// to what NOVARA actually has (no dead shortcuts, no decorations).
//
// THE NO-10S LAW (the listener's own deletion request): there is no ±10s
// scrub anywhere in NOVARA — the J/L keys are gone, and Media Session's
// seekforward/seekbackward are registered as null (store.ts). Seek belongs
// to the scrub bar and the arrows.
//
// Safety rails: never fires while typing in a field, never fires with a
// modifier (browser and accessibility shortcuts keep their keys), and Space
// never hijacks a focused button's own activation.

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    t.isContentEditable ||
    t.getAttribute("role") === "textbox"
  );
}

interface ShortcutStore {
  volume: number;
  toggle: () => Promise<void>;
  next: (auto?: boolean) => Promise<void>;
  prev: () => Promise<void>;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  queueOpen: boolean;
  setQueueOpen: (open: boolean) => void;
  /** D19: Arrow Left/Right seek ∓/+5s — the master spec's pair. No-ops
   *  without a loaded, seekable stream (dead keys stay dead). */
  seekBy: (deltaMs: number) => void;
}

export function mountKeyboardShortcuts(get: () => ShortcutStore): () => void {
  if (typeof window === "undefined") return () => undefined;

  /** Keys where auto-repeat is the FEATURE (held-key volume rides).
   *  Everything else must fire once per physical press — holding N used to
   *  machine-gun next() through the queue, holding Space strobed play/pause. */
  const REPEAT_OK = new Set(["arrowup", "arrowdown"]);

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target)) return;
    // THE REPEAT RAIL: key auto-repeat is desirable only for volume;
    // every other shortcut fires once per physical press.
    if (e.repeat && !REPEAT_OK.has(e.key.toLowerCase())) return;
    // A focused button activates on Space natively — never steal it.
    // A focused slider owns its arrows natively (Radix: value stepping) —
    // never steal them either; the seek pair works from everywhere else.
    const el = e.target instanceof HTMLElement ? e.target : null;
    const onButton = el ? el.tagName === "BUTTON" || el.tagName === "A" : false;
    const onSlider = el ? el.getAttribute("role") === "slider" || el.closest('[role="slider"]') !== null : false;
    const s = get();
    switch (e.key) {
      case " ":
      case "k":
      case "K":
        if (onButton && e.key === " ") return;
        e.preventDefault();
        void s.toggle();
        break;
      case "n":
      case "N":
        e.preventDefault();
        void s.next();
        break;
      case "p":
      case "P":
        e.preventDefault();
        void s.prev();
        break;
      case "ArrowUp":
        e.preventDefault();
        s.setVolume(Math.min(1, Math.round((s.volume + 0.05) * 100) / 100));
        break;
      case "ArrowDown":
        e.preventDefault();
        s.setVolume(Math.max(0, Math.round((s.volume - 0.05) * 100) / 100));
        break;
      case "m":
      case "M":
        e.preventDefault();
        s.toggleMute();
        break;
      case "ArrowLeft":
        if (onSlider) return;
        e.preventDefault();
        s.seekBy(-5000);
        break;
      case "ArrowRight":
        if (onSlider) return;
        e.preventDefault();
        s.seekBy(5000);
        break;
      case "s":
      case "S":
        e.preventDefault();
        s.toggleShuffle();
        break;
      case "r":
      case "R":
        e.preventDefault();
        s.cycleRepeat();
        break;
      case "q":
      case "Q":
        e.preventDefault();
        s.setQueueOpen(!s.queueOpen);
        break;
      default:
        return;
    }
  };

  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
