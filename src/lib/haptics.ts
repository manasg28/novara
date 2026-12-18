// NOVARA — Haptics. The touch layer: every meaningful tap answers the finger.
// navigator.vibrate covers Android/Chromium; iOS Safari ignores it today, and
// that's fine — the visual press physics (.press, scale springs) carry the
// feel there. One function, one rule: haptics confirm an action, never decorate.

export type HapticPattern = "tick" | "tap" | "success" | "heart" | "thud";

const PATTERNS: Record<HapticPattern, number | number[]> = {
  tick: 6, // nav, small controls
  tap: 12, // primary buttons, play
  heart: [14, 40, 14], // the double-tap — Instagram's signature, rhythmic
  success: [10, 30, 22], // something saved/started
  thud: 20, // heavy confirmations
};

export function haptic(pattern: HapticPattern = "tap"): void {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  try {
    navigator.vibrate(PATTERNS[pattern]);
  } catch {
    // Some browsers throw on rapid-fire calls — silence is correct here.
  }
}
