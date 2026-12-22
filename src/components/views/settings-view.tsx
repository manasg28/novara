"use client";

// NOVARA — Settings, the minimal edition.
//
// iOS Settings idiom, spoken with fewer words than ever: inset grouped cards,
// compact rows, a switch where there is a switch, a value where there is a
// fact, a chevron only where something genuinely opens. There are no
// information rows, no explanatory footnotes, no toast essays — if a row is
// on this page it either WORKS (toggles, navigates, connects, clears) or it
// IS a live fact. A music app does not explain itself.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import { AnimatePresence, motion } from "framer-motion";
import {
  AudioLines, BarChart3, Blend, Check, ChevronRight, Database, FastForward, HardDrive, Info, Palette, ShieldCheck, SquarePlus, UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { usePlayer, navigatePath, getBlendStatus } from "@/lib/player/store";
import { presentGuestName, useListenerUi } from "@/lib/listener";
import { useThemeState, type ThemeMode } from "@/lib/use-theme";
import { ACCENTS, accentById, accentSwatchCss, accentTriple, useAccentChoice, type AccentId } from "@/lib/accent-pref";
import { PLAYER_OPACITIES, usePlayerOpacity } from "@/lib/player-opacity";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { radioGroupArrows } from "@/lib/a11y/radio-group";

// ══════════════════════════════════════════════════════════════════════════════
// THE PAGE — one scroll, four groups. Every row works, nothing explains.
// ══════════════════════════════════════════════════════════════════════════════

export function SettingsView() {
  return (
    <div className="mx-auto max-w-2xl pt-1 pb-10">
      <motion.header
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="mb-6"
      >
        <h1 className="novara-h1">Settings</h1>
      </motion.header>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="space-y-7"
      >
        <AccountSection />
        <GeneralSection />
        <InstallAppSection />
        <PlaybackSection />
        <CustomizeSection />
        <LibrarySection />
        <InstrumentsSection />
      </motion.div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// PRIMITIVES — the iOS idiom, spoken once and reused everywhere.
// ══════════════════════════════════════════════════════════════════════════════

/** A grouped card with its quiet uppercase header — the iOS section.
 *  THE OWNER'S CARD LAW (Step 7, Task 5): bg-surface-2 rounded-2xl, rows
 *  separated by a divide-y hairline. The divider rides foreground ink at 5%
 *  — the theme-honest translation of the owner's `divide-white/5` (a white
 *  hairline is invisible on the light canvas; ink/5 reads identically in
 *  both poses). Rows stay full-bleed inside the card so every row owns the
 *  card's 16px gutters — the same padding outcome as the owner's `p-4`. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mb-6 space-y-1.5">
      <p className="px-3 text-caption font-bold uppercase tracking-[0.16em] text-muted-foreground">{title}</p>
      <div className="divide-y divide-foreground/5 overflow-hidden rounded-2xl bg-surface-2">{children}</div>
    </section>
  );
}

/** The small icon tile that leads a row. Neutral, always — icons identify. */
function IconTile({ icon: Icon }: { icon: React.ComponentType<{ className?: string }> }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-muted" aria-hidden>
      <Icon className="h-4 w-4 text-foreground/65" />
    </span>
  );
}

/**
 * The one row. Controls put the real control in the trailing slot as a
 * SIBLING of the row button (buttons never nest); navigators carry a
 * chevron; facts render as plain, quiet rows — never fake buttons.
 */
function Row({
  icon,
  label,
  value,
  valueClassName,
  onClick,
  chevron = false,
  trailing,
  destructive = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value?: string;
  valueClassName?: string;
  onClick?: () => void;
  chevron?: boolean;
  trailing?: React.ReactNode;
  destructive?: boolean;
  /** Legacy seam: rows no longer paint their own divider (the card's
   *  divide-y owns it — the owner's Task 5 law). Accepted and ignored so
   *  call sites stay untouched. */
  last?: boolean;
}) {
  const interactive = Boolean(onClick);

  const inner = (
    <>
      <IconTile icon={icon} />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm font-semibold", destructive && "text-destructive")}>{label}</span>
      </span>
      {value && (
        <span className={cn("max-w-[38%] shrink-0 truncate text-right text-caption text-muted-foreground", valueClassName)}>{value}</span>
      )}
      {interactive && chevron && (
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
      )}
    </>
  );

  const rowClasses = cn(
    // THE DESIGN CONTRACT 3G (D89): cells are 44px tall minimum, 12/16 padding.
    // Row dividers are the card's divide-y hairline (the owner's Task 5 law) —
    // rows paint no border of their own.
    "group flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left",
    interactive &&
      "press transition-colors hover:bg-muted/50 active:bg-muted [--press-scale:0.99] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
  );

  // A row with a trailing control keeps the control a SIBLING of the row
  // button — nested <button> elements are invalid HTML.
  if (trailing) {
    return (
      <div className="flex items-center gap-2 pr-4">
        <button
          type="button"
          onClick={onClick}
          className={cn(rowClasses, "min-w-0 flex-1 border-0 hover:bg-transparent active:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")}
        >
          {inner}
        </button>
        {trailing}
      </div>
    );
  }

  if (!interactive) {
    return <div className={rowClasses}>{inner}</div>;
  }

  return (
    <button type="button" onClick={onClick} className={rowClasses}>
      {inner}
    </button>
  );
}


// ══════════════════════════════════════════════════════════════════════════════
// Tracks package.json (the build's release label — the iOS About idiom).
const APP_VERSION = "1.0.0";

// GENERAL (D189) — the country row is GONE (the owner's call: "remove the
// country option, it's waste" — the Home chip remains the lens's one door).
// What stays: the two rows every listener actually uses.
// ══════════════════════════════════════════════════════════════════════════════

function GeneralSection() {
  // THE LIVE CACHE FACT: the origin's real storage usage (browser caches +
  // storage), measured after mount — the server snapshot is a dash. Clearing
  // purges every novara-* Cache Storage bucket (shell, assets); the service
  // worker re-caches what it needs on the next load. Nothing user-owned is
  // touched: preferences, likes and the remembered queue live elsewhere.
  const [cacheLabel, setCacheLabel] = useState<string>("");
  useEffect(() => {
    let alive = true;
    try {
      navigator.storage
        ?.estimate?.()
        .then(({ usage }) => {
          if (!alive || usage == null) return;
          setCacheLabel(usage >= 1e6 ? `${(usage / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(usage / 1e3))} KB`);
        })
        .catch(() => undefined);
    } catch {
      /* no estimate API — the row shows the purge without the number */
    }
    return () => {
      alive = false;
    };
  }, []);
  const clearCache = () => {
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("novara-")).map((k) => caches.delete(k))))
      .then(() => {
        setCacheLabel("");
        toast.success("Cached files cleared");
      })
      .catch(() => toast.error("Couldn't clear the cache"));
  };

  return (
    <Section title="General">
      <Row
        icon={Database}
        label="Cached files"
        value={cacheLabel || undefined}
        onClick={clearCache}
      />
      <Row icon={Info} label="Version" value={APP_VERSION} last />
    </Section>
  );
}


// ══════════════════════════════════════════════════════════════════════════════
// ACCOUNT — the profile and Who's Listening. That is all. (D189: the uploads
// row is GONE — the owner removed it as clutter.)
// ══════════════════════════════════════════════════════════════════════════════

function AccountSection() {
  const user = usePlayer((s) => s.user);
  const openSwitcher = useListenerUi((s) => s.openSwitcher);
  const name = user ? presentGuestName(user.displayName) : null;
  const planLabel = user?.plan === "PREMIUM" ? "Premium" : "Listener";
  const isGuest = !user || name === "Guest";

  return (
    <Section title="Account">
      {/* The iOS profile row — identity first. The avatar is the generic user
          icon (or the profile image when one exists) — never a letter (the
          owner's avatar mandate). A guest identity carries the subtle
          "Sign In" affordance — the owner's polish mandate — and it opens the
          identity surface where accounts live. */}
      <div className="flex items-center gap-3.5 px-4 py-4">
        <span
          className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-foreground text-background"
          aria-hidden
        >
          {user?.imageUrl ? (
            <img src={user.imageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <UserRound className="h-[22px] w-[22px] [stroke-width:2.5]" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lead font-bold leading-tight">{name ?? "Guest"}</p>
          <p className="mt-0.5 truncate text-caption text-muted-foreground">{planLabel}</p>
        </div>
        {isGuest && (
          <button
            type="button"
            onClick={() => openSwitcher()}
            className="press relative flex h-8 shrink-0 items-center rounded-full border border-border bg-muted/50 px-3.5 text-caption font-semibold text-foreground/80 transition-colors duration-200 hover:border-foreground/30 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring before:absolute before:-inset-2 before:rounded-full before:content-['']"
          >
            Switch
          </button>
        )}
      </div>
      <Row icon={UserRound} label="Who's listening" onClick={() => openSwitcher()} chevron last />
    </Section>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// INSTRUMENTS (D92) — the desktop sidebar's More group has no
// phone equivalent (the dock holds the daily doors), so Stats was
// URL-only on the phone — a feature the owner owns but could not reach. One
// grouped card gives it a real door. Hidden at ≥lg: desktop keeps its
// sidebar rows and this page stays exactly as it was there.
// ══════════════════════════════════════════════════════════════════════════════

function InstrumentsSection() {
  return (
    <div className="lg:hidden">
      <Section title="Instruments">
        <Row icon={BarChart3} label="My Stats" onClick={() => navigatePath("/stats")} chevron last />
      </Section>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// PLAYBACK — three real controls. The crossfade opens into its own stage:
// ONE full-range slider (1–60s — the DJ law: long blends are a legitimate
// style), quick presets as landing points, and the blend's live truth in
// one short line. No capped slider with a secret second row — the range
// you can set is the range you see.
// ══════════════════════════════════════════════════════════════════════════════

const CROSSFADE_CHIPS = [5, 8, 15, 30, 60];

/** THE HOME-SCREEN DOOR (D159): "I am not able to add it to the home
 *  screen" — iOS has no install banner, and the Add-to-Home-Screen action
 *  hides in the share sheet's second act, so the door must be NAMED. The
 *  section exists only where it means something: iOS/iPadOS Safari, OUTSIDE
 *  the standalone app (in the installed app the row would be a lie; other
 *  platforms have their own install idiom). A live fact row — the value IS
 *  the instruction, never a fake button. useSyncExternalStore is the
 *  hydration-safe probe (the server snapshot is false — a server has no
 *  navigator): the row paints on exactly the clients that qualify, with no
 *  effect-flip and no flash. */
const subscribeNoop = () => () => {};

function qualifiesForInstallHint(): boolean {
  try {
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone = nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    return isIOS && !standalone;
  } catch {
    return false; // detection is best-effort — a miss just hides the row
  }
}

function InstallAppSection() {
  const show = useSyncExternalStore(subscribeNoop, qualifiesForInstallHint, () => false);
  if (!show) return null;
  return (
    <Section title="App">
      <Row
        icon={SquarePlus}
        label="Install on the Home Screen"
        value="Share → Add to Home Screen"
      />
    </Section>
  );
}

function PlaybackSection() {
  const { autoplay, setAutoplay, crossfade, setCrossfade, rememberQueue, setRememberQueue, blendRev, explicitFilter, setExplicitFilter } = usePlayer(useShallow((s) => ({ autoplay: s.autoplay, setAutoplay: s.setAutoplay, crossfade: s.crossfade, setCrossfade: s.setCrossfade, rememberQueue: s.rememberQueue, setRememberQueue: s.setRememberQueue, blendRev: s.blendRev, explicitFilter: s.explicitFilter, setExplicitFilter: s.setExplicitFilter })));
  const [open, setOpen] = useState(false);
  // null = untouched this visit · true = PATCH confirmed · false = sync failed.
  // PER-CONTROL (inverse-bug audit): one shared flag let a failed Clean-filter
  // PATCH mislabel the Autoplay row (and vice versa). Each control speaks for
  // itself now.
  const [syncState, setSyncState] = useState<{ autoplay: boolean | null; explicitFilter: boolean | null }>({
    autoplay: null,
    explicitFilter: null,
  });

  const changeAutoplay = (v: boolean) => {
    setAutoplay(v); // store persists novara.playerPrefs immediately
    // Best-effort server sync (autoplayRadio) — the account copy follows the
    // device; if the sync fails the device preference still stands.
    api
      .patch("/prefs", { autoplayRadio: v })
      .then(() => setSyncState((s) => ({ ...s, autoplay: true })))
      .catch(() => {
        setSyncState((s) => ({ ...s, autoplay: false }));
        toast.warning("Saved on this device");
      });
  };

  const changeExplicitFilter = (v: boolean) => {
    setExplicitFilter(v); // store persists novara.playerPrefs immediately
    // Best-effort server sync (explicitFilter) — same contract as autoplay.
    api
      .patch("/prefs", { explicitFilter: v })
      .then(() => setSyncState((s) => ({ ...s, explicitFilter: true })))
      .catch(() => {
        setSyncState((s) => ({ ...s, explicitFilter: false }));
        toast.warning("Saved on this device");
      });
  };

  // THE BLEND'S MEMORY (inverse-bug audit): flipping the switch used to
  // hard-code 8s — 30s → off → on silently became 8s. The last non-zero
  // choice is remembered and restored on ON.
  const rememberXfade = (v: number) => {
    if (v >= 1) {
      try {
        localStorage.setItem("novara.xfade.last", String(v));
      } catch {
        /* private mode — the store still holds the live value */
      }
    }
    setCrossfade(v);
  };
  const restoreXfade = () => {
    let last = 8;
    try {
      const raw = Number(localStorage.getItem("novara.xfade.last"));
      if (Number.isFinite(raw) && raw >= 1 && raw <= 60) last = raw;
    } catch {
      /* unreadable storage — the default lands */
    }
    setCrossfade(last);
  };

  // The blend's live truth in one short line — never a promise the engine
  // cannot keep, never an essay. blendRev re-renders on every arm decision.
  const blendLine = useMemo(() => {
    void blendRev;
    if (crossfade <= 0) return undefined;
    const s = getBlendStatus();
    if (s.armed) return "Blends into the next song";
    switch (s.deny) {
      case "embed": return "Fades around official videos";
      case "none": return "Waits for a next song";
      case "short": return "Next song is too short to blend";
      case "repeat": return "Repeat-one plays straight through";
      case "sleep": return "Off while the sleep timer ends the night";
      case "cold": return "Available once the session warms up";
      case "expired": return "Re-arms with the next song";
      default: return "Blends into the next song";
    }
  }, [crossfade, blendRev]);

  const blendOn = crossfade > 0;

  return (
    <Section title="Playback">
      <Row
        icon={FastForward}
        label="Autoplay"
        value={syncState.autoplay === false ? "Device only" : undefined}
        onClick={() => changeAutoplay(!autoplay)}
        trailing={
          <Switch
            checked={autoplay}
            onCheckedChange={changeAutoplay}
            aria-label="Autoplay similar music when the queue ends"
          />
        }
      />
      <Row
        icon={ShieldCheck}
        label="Clean filter"
        value={syncState.explicitFilter === false ? "Device only" : undefined}
        onClick={() => changeExplicitFilter(!explicitFilter)}
        trailing={
          <Switch
            checked={explicitFilter}
            onCheckedChange={changeExplicitFilter}
            aria-label="Hide explicit songs from search and browse"
          />
        }
      />
      <Row
        icon={AudioLines}
        label="Crossfade"
        value={blendOn ? `${crossfade}s` : "Off"}
        onClick={() => setOpen((v) => !v)}
        chevron
      />
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-4 bg-muted/25 px-4 py-4">
              <div className="flex items-center justify-between">
                <p className="text-body font-semibold">Blend songs together</p>
                <Switch
                  checked={blendOn}
                  onCheckedChange={(v) => (v ? restoreXfade() : rememberXfade(0))}
                  aria-label="Blend each song into the next"
                />
              </div>
              {!blendOn && (
                <p className="text-caption font-medium text-muted-foreground">
                  Songs still hand over with no gap — albums play whole.
                </p>
              )}
              {blendOn && (
                <div className="space-y-4">
                  <div className="flex items-end justify-between gap-3">
                    <span className="text-[30px] font-bold leading-none tracking-tight tabular-nums">
                      {crossfade}
                      <span className="ml-0.5 text-lead font-semibold text-muted-foreground">s</span>
                    </span>
                    <span className="pb-0.5 text-right text-caption font-medium text-muted-foreground">
                      {blendLine ?? "DJ-style fade into the next song"}
                    </span>
                  </div>
                  <Slider
                    value={[crossfade]}
                    min={1}
                    max={60}
                    step={1}
                    onValueChange={([v]) => rememberXfade(v)}
                    aria-label="Crossfade seconds, 1 to 60"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-caption font-bold uppercase tracking-[0.14em] text-muted-foreground">Presets</p>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {CROSSFADE_CHIPS.map((s) => {
                        const active = crossfade === s;
                        return (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={active}
                            onClick={() => rememberXfade(s)}
                            className={cn(
                              // D162 — the 44px touch halo (visual size kept).
                              "press relative h-7 min-w-11 rounded-full border px-2.5 text-caption font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring before:absolute before:-inset-2 before:rounded-full before:content-['']",
                              active
                                ? "border-transparent bg-foreground text-background"
                                : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                            )}
                          >
                            {s}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Row
        icon={HardDrive}
        label="Remember playback"
        onClick={() => setRememberQueue(!rememberQueue)}
        trailing={
          <Switch
            checked={rememberQueue}
            onCheckedChange={setRememberQueue}
            aria-label="Remember queue and playback position across reloads"
          />
        }
        last
      />
    </Section>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// CUSTOMIZE — the whole UI's personality in one place. NOVARA ships ONE
// interface theme (Noir — the owner's pure-white-on-black law); the old
// brand-preset picker (Apple Music / YouTube Music / Spotify) left with the
// owner's request. The mode segmented and the accent complete the instrument.
// ══════════════════════════════════════════════════════════════════════════════

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string }> = [
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
  { mode: "system", label: "System" },
];

function CustomizeSection() {
  // THE OWNER'S WORD LAW (D186): the section header reads the CURRENT pose —
  // "Light" when the app is light, "Dark" when it is dark. System mode shows
  // the RESOLVED pose (what the listener is actually looking at), never the
  // word "Appearance".
  const resolved = useThemeState().resolved;
  return (
    <Section title={resolved === "dark" ? "Dark" : "Light"}>
      <ThemeSegmented />
      <PlayerOpacityRow />
    </Section>
  );
}

/** THE LIBRARY CARD (the owner's Step-7 four-card law): the Now Playing
 *  accent — the artwork-sampled auto ink or a fixed colour — its own card. */
function LibrarySection() {
  return (
    <Section title="Library">
      <AccentPicker />
    </Section>
  );
}

function ThemeSegmented() {
  const theme = useThemeState();

  return (
    <div className="px-4 py-3.5">
      <div role="radiogroup" aria-label="Theme mode" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" onKeyDown={radioGroupArrows}>
        {THEME_OPTIONS.map(({ mode, label }) => {
          const active = theme.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => theme.setMode(mode)}
              tabIndex={active ? 0 : -1}
              className={cn(
                "press flex h-9 items-center justify-center rounded-lg text-body font-semibold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-ring",
                active ? "bg-card shadow-[0_1px_3px_rgba(0,0,0,0.12)] text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// THE PLAYER OPACITY (the owner's P2 mandate): the mini-player pill's
// surface in three honest densities — Solid / Glass (default) / Ultra Glass.
// The classes live in player-opacity.ts (ONE source of truth, consumed by
// both pill seats); the segmented control mirrors the Theme mode pattern.
function PlayerOpacityRow() {
  const { opacity, setPlayerOpacity } = usePlayerOpacity();

  return (
    <div className="px-4 py-3.5">
      <div className="mb-3.5 flex items-center gap-3">
        <IconTile icon={Blend} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Player Style</p>
          <p className="text-caption text-muted-foreground">The Now Playing pill's surface</p>
        </div>
      </div>
      <div role="radiogroup" aria-label="Player opacity" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" onKeyDown={radioGroupArrows}>
        {PLAYER_OPACITIES.map(({ id, label }) => {
          const active = opacity === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setPlayerOpacity(id)}
              tabIndex={active ? 0 : -1}
              className={cn(
                "press flex h-9 items-center justify-center rounded-lg text-body font-semibold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-ring",
                active ? "bg-card shadow-[0_1px_3px_rgba(0,0,0,0.12)] text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AccentPicker() {
  const { accentId, setAccentId } = useAccentChoice();
  const current = accentById(accentId);

  return (
    <div className="px-4 py-3.5">
      <div className="mb-3.5 flex items-center gap-3">
        <IconTile icon={Palette} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Accent</p>
          <p className="text-caption text-muted-foreground">
            {current.id === "auto" ? "From artwork" : current.label}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Accent colour" onKeyDown={radioGroupArrows}>
        {ACCENTS.map((def) => {
          const active = def.id === accentId;
          return (
            <button
              key={def.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={def.label}
              title={def.label}
              onClick={() => setAccentId(def.id)}
              tabIndex={active ? 0 : -1}
              className={cn(
                "press relative h-10 w-10 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                active && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
              )}
            >
              <span className="absolute inset-0 rounded-full border border-foreground/15" style={{ background: accentSwatchCss(def) }} aria-hidden />
              {active && <Check className="absolute inset-0 m-auto h-4 w-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" aria-hidden />}
            </button>
          );
        })}
      </div>
      <StagePreview accentId={accentId} />
    </div>
  );
}

/** A live miniature of the Now Playing stage — the dots change it instantly. */
function StagePreview({ accentId }: { accentId: AccentId }) {
  const triple = accentTriple(accentById(accentId));
  const css = triple ? `hsl(${triple[0]} ${triple[1]}% ${triple[2]}%)` : "#e9e7e4";
  const glow = triple ? `hsl(${triple[0]} ${triple[1]}% ${triple[2]}% / 0.35)` : "rgba(255,255,255,0.18)";

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-border/70" aria-hidden>
      <div className="relative bg-[var(--stage-veil)] p-4">
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: `radial-gradient(70% 90% at 50% 0%, ${glow}, transparent 70%)` }}
        />
        <div className="relative flex items-center gap-3">
          <span className="h-11 w-11 shrink-0 rounded-lg bg-gradient-to-br from-neutral-700 via-neutral-800 to-black ring-1 ring-white/10" />
          <span className="min-w-0 flex-1">
            <span className="block h-2 w-3/4 rounded-full bg-white/70" />
            <span className="mt-1.5 block h-1.5 w-1/2 rounded-full bg-white/25" />
          </span>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: css }}>
            <svg viewBox="0 0 12 12" className="h-3.5 w-3.5 translate-x-px fill-black"><path d="M3 1.5v9l7-4.5z" /></svg>
          </span>
        </div>
        <div className="relative mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-1/3 rounded-full" style={{ background: css }} />
        </div>
      </div>
    </div>
  );
}
