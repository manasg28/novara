"use client";

// NOVARA — accent preference (Settings → Appearance → Accent).
//
// "Auto" keeps the authored behavior: the chrome stays monochrome and Now
// Playing follows the artwork's sampled colour. A fixed accent pins the stage
// to one colour the user chose — the choice is REAL (it drives the Now Playing
// wash, lyric ink, heart and play-button glow the same way the sampled accent
// does) and persists in localStorage["novara.accent"].
//
// Same external-store pattern as use-theme: hydration-safe (server snapshot
// matches SSR), no setState-in-effect, zero re-render storms.

import { useSyncExternalStore } from "react";

// D184 THE PLATINUM LAW: the red accent option is retired with the brand's
// red — a stored "red" preference fails VALID and falls back to "auto".
export type AccentId = "auto" | "violet" | "teal" | "green" | "amber" | "pink";

export interface AccentDef {
  id: AccentId;
  label: string;
  /** "hsl h s l" — exactly the format lib/accent.ts emits (with the leading
   * "hsl" token), so a fixed choice flows through accentCss/accentWithAlpha
   * unchanged. */
  hsl: string | null;
}

export const ACCENTS: AccentDef[] = [
  { id: "auto", label: "From artwork", hsl: null },
  { id: "violet", label: "Violet", hsl: "hsl 262 72 62" },
  { id: "teal", label: "Teal", hsl: "hsl 172 60 48" },
  { id: "green", label: "Green", hsl: "hsl 142 62 50" },
  { id: "amber", label: "Amber", hsl: "hsl 34 90 58" },
  { id: "pink", label: "Pink", hsl: "hsl 330 70 60" },
];

export function accentById(id: AccentId): AccentDef {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/** The [h, s, l] channels of a fixed accent; null for "auto". Tolerates the
 *  leading "hsl" token so both formats parse. */
export function accentTriple(def: AccentDef): [string, string, string] | null {
  if (!def.hsl) return null;
  const parts = def.hsl.split(" ");
  return parts.length === 4 ? [parts[1], parts[2], parts[3]] : [parts[0], parts[1], parts[2]];
}

/** CSS color for a swatch. "auto" renders as a spectrum — every accent, one dot. */
export function accentSwatchCss(def: AccentDef): string {
  const triple = accentTriple(def);
  if (triple) return `hsl(${triple[0]} ${triple[1]}% ${triple[2]}%)`;
  return "conic-gradient(from 210deg, hsl(262 72% 62%), hsl(172 60% 48%), hsl(142 62% 50%), hsl(34 90% 58%), hsl(4 78% 58%), hsl(330 70% 60%), hsl(262 72% 62%))";
}

const STORAGE_KEY = "novara.accent";
const VALID: ReadonlySet<string> = new Set(ACCENTS.map((a) => a.id));

function readStored(): AccentId {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && VALID.has(v)) return v as AccentId;
  } catch {
    /* storage may be unavailable */
  }
  return "auto";
}

let snapshot: AccentId = "auto";
let initialized = false;
const listeners = new Set<() => void>();

function ensureInit(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  snapshot = readStored();
}

function emit(): void {
  for (const l of listeners) l();
}

export function setAccentId(id: AccentId): void {
  if (id === snapshot) return;
  snapshot = id;
  try {
    if (id === "auto") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* best-effort persistence */
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  ensureInit();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AccentId {
  ensureInit();
  return snapshot;
}

function getServerSnapshot(): AccentId {
  return "auto";
}

/** Hydration-safe accent choice + setter. */
export function useAccentChoice(): { accentId: AccentId; setAccentId: (id: AccentId) => void } {
  const accentId = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { accentId, setAccentId };
}

/** THE LIKED HEART'S SIGNATURE — the colour a liked heart wears when no
 *  fixed accent is chosen. A warm rose that reads as "loved" on BOTH the
 *  near-black media chrome and the light page; theme-primary could never do
 *  this job (it is ink-black in light mode — the black-heart mismatch
 *  report), and a per-row artwork accent is sampled only where artwork is
 *  already on screen (the stage, the capsule). */
const HEART_SIGNATURE = "hsl(350 78% 58%)";

/** CSS colour for the liked heart under the current accent choice — the
 *  user's fixed accent when one is chosen, the signature rose for "auto". */
export function heartAccentCss(accentId: AccentId): string {
  const triple = accentTriple(accentById(accentId));
  return triple ? `hsl(${triple[0]} ${triple[1]}% ${triple[2]}%)` : HEART_SIGNATURE;
}

/** React hook: the liked heart's ink for the CURRENT accent choice. */
export function useHeartAccent(): string {
  const { accentId } = useAccentChoice();
  return heartAccentCss(accentId);
}
