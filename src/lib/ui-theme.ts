"use client";

// NOVARA — the interface theme.
//
// NOVARA ships exactly ONE interface theme: Noir — the owner's law (D94,
// restated by the Step-7 theme mandate): PURE WHITE ink on the black canvas
// (#FFFFFF — the mandate's exact hex, not the old creme), ink-black on the
// white one. Monochrome, the streaming-app neutral.
//
// The old brand presets (Apple Music / YouTube Music / Spotify) were removed
// at the owner's request — the Settings picker is gone and every stored
// preference collapses to Noir. The apply path stays: a single `data-uit`
// attribute on <html> hooks tokens.css (the pre-paint bootstrap in
// app/layout.tsx stamps the attribute BEFORE first paint — no flash), and
// the runtime belt-and-braces stamps the resolved hex family onto
// documentElement.style (--tint / --tint-hover / --tint-ink) on every apply
// AND on every light/dark mode change (applyTheme calls syncInlineTint), so
// the accent retunes even if a stylesheet layer ever failed to load.
// Same external-store pattern as accent-pref/use-theme: hydration-safe
// (server snapshot matches SSR), no setState-in-effect, zero re-render storms.

import { useSyncExternalStore } from "react";

export type UiThemeId = "noir";

export interface UiThemeDef {
  id: UiThemeId;
  label: string;
  /** One-line soul of the preset, spoken in the picker. */
  hint: string;
  /** The preset's accent ink on the DARK canvas — the picker's preview. */
  darkTint: string;
  /** Pressed/hover lift on the dark canvas. */
  darkHover: string;
  /** Ink that sits ON the dark tint (the pill's label). */
  darkInk: string;
  /** The preset's accent ink on the LIGHT canvas. */
  lightTint: string;
  lightHover: string;
  lightInk: string;
}

export const UI_THEMES: UiThemeDef[] = [
  {
    id: "noir",
    label: "Noir",
    hint: "Pure white, monochrome",
    darkTint: "#ffffff",
    darkHover: "#ffffff",
    darkInk: "#0a0a0a",
    lightTint: "#0a0a0a",
    lightHover: "#2a2a2a",
    lightInk: "#ffffff",
  },
];

export function uiThemeById(id: UiThemeId): UiThemeDef {
  return UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0];
}

export const DEFAULT_UI_THEME: UiThemeId = "noir";

/** THE APPLY — one attribute + the inline stamp, the whole instrument
 *  retunes. Called by the pre-paint bootstrap's client twin (ensureInit)
 *  and by setUi. The attribute drives the stylesheet blocks (pre-paint and
 *  steady state); the setProperty stamp pins the exact hex onto the element
 *  so the accent survives even a failed stylesheet layer — and is re-synced
 *  here on EVERY apply, pose included, because inline styles outrank
 *  stylesheet blocks and must never go stale. */
export function applyUiTheme(id: UiThemeId): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-uit", id);
  syncInlineTint();
}

/** THE INLINE STAMP: resolve the CURRENT data-uit + light/dark pose and
 *  setProperty the exact hex family onto documentElement. Read from the
 *  live attributes (not the store snapshot) so BOTH callers — theme
 *  switches and light/dark mode switches (use-theme's applyTheme) — can
 *  share one truth. */
export function syncInlineTint(): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  const def = uiThemeById(DEFAULT_UI_THEME);
  const light = el.classList.contains("light");
  el.style.setProperty("--tint", light ? def.lightTint : def.darkTint);
  el.style.setProperty("--tint-hover", light ? def.lightHover : def.darkHover);
  el.style.setProperty("--tint-ink", light ? def.lightInk : def.darkInk);
}

let snapshot: UiThemeId = DEFAULT_UI_THEME;
let initialized = false;
const listeners = new Set<() => void>();

function ensureInit(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  // Stale brand presets from before the removal (novara.uit = apple/youtube/
  // spotify in localStorage) collapse to Noir — the only theme there is.
  try {
    localStorage.removeItem("novara.uit");
  } catch {
    /* storage may be unavailable */
  }
  applyUiTheme(DEFAULT_UI_THEME);
}

function emit(): void {
  for (const l of listeners) l();
}

/** Kept for API compatibility — there is one theme; calls are no-ops that
 *  still emit so any future consumer stays honest. */
export function setUiTheme(_id: UiThemeId): void {
  snapshot = DEFAULT_UI_THEME;
  applyUiTheme(DEFAULT_UI_THEME);
  emit();
}

function subscribe(listener: () => void): () => void {
  ensureInit();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): UiThemeId {
  ensureInit();
  return snapshot;
}

function getServerSnapshot(): UiThemeId {
  return DEFAULT_UI_THEME;
}

/** Hydration-safe interface theme + setter. */
export function useUiTheme(): { uiTheme: UiThemeId; setUiTheme: (id: UiThemeId) => void } {
  const uiTheme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { uiTheme, setUiTheme };
}
