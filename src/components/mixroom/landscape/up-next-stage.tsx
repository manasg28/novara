"use client";

// NOVARA MIXROOM — THE LANDSCAPE UP NEXT STAGE (D177).
//
// The D163 Up Next sheet is the right language for PORTRAIT (decks stack
// above the sheet) but the last portrait-language surface left on the
// landscape stage: a bottom drawer capped at 86dvh floats a 560px list card
// over a viewport that is 390px tall — it covers the crossfader, the tool
// tabs and most of both platters, the exact defect class D176 killed for
// the tool panels.
//
// In landscape the queue instead becomes THE STAGE: a centered blur-carousel
// (the reacticx aesthetic translated to the web) over the three.js Stage
// Field. Laws:
//   · Centered card = sharp, full-scale, the one card with load controls.
//     Neighbors are blurred, scaled and dimmed — what you can act on is
//     what is centered (tap a neighbor to focus it).
//   · Scroll-snap + declarative state classes only: the blur/scale is a
//     STATE (one index), never per-frame JS style writes — the RESTING-DOM
//     law holds (between swipes the DOM is plain, fully-rendered nodes).
//   · The decks keep playing — the engine is untouched; the overlay dims
//     them visually, never audibly (a browse moment sits ON TOP of a mix,
//     not instead of it).
//   · Radix Dialog owns Escape, focus and aria-modal; the decks stay
//     inert behind it. X / backdrop / Escape all close.
//   · Empty state is the honest one: "Tracks you load appear here."
//   · Portrait is untouched — this component renders ONLY from the
//     landscape branch of mobile-dj; the D163 drawer remains portrait's.

import * as React from "react";
import dynamic from "next/dynamic";
import { Music2, Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { haptic } from "@/lib/haptics";
import type { TrackView } from "@/lib/api-client";
import type { MixroomDeckKey } from "@/lib/mixroom/engine";
import type { RecentMixTrack } from "@/lib/mixroom/recents";
import { DECK_HUE, DECK_RGB } from "../mobile/mobile-deck";

// The three.js capability loads ONLY when this stage mounts (first landscape
// open) — tree-shaken from every other route until then (the D172 promise).
const StageField = dynamic(() => import("./stage-field").then((m) => m.StageField), { ssr: false });

export interface UpNextStageProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recents: RecentMixTrack[];
  deckBpmFor: (r: RecentMixTrack) => { bpm: number | null; deck: MixroomDeckKey | null };
  onLoadTrack: (deck: MixroomDeckKey, track: TrackView) => void;
  onFindMusic: () => void;
}

/** Card width + gap — the scroll math's step (see centerTo). */
const CARD_W = 200;
const GAP = 24;
const STEP = CARD_W + GAP;

const FOCUS_STATES = [
  "opacity-100 scale-100 blur-0", // d = 0 — the focused card
  "opacity-55 scale-[0.86] blur-[3px]", // d = 1 — the neighbor
  "opacity-30 scale-[0.78] blur-[6px]", // d ≥ 2 — the wings
] as const;

export function UpNextStage({ open, onOpenChange, recents, deckBpmFor, onLoadTrack, onFindMusic }: UpNextStageProps) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const rafRef = React.useRef(0);
  const [active, setActive] = React.useState(0);

  // rAF-throttled scroll → ONE index state. No per-frame style writes; the
  // blur/scale/dim follow declaratively from this index.
  const onScroll = React.useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = trackRef.current;
      if (!el) return;
      const idx = Math.max(0, Math.min(recents.length - 1, Math.round(el.scrollLeft / STEP)));
      setActive((prev) => (prev === idx ? prev : idx));
    });
  }, [recents.length]);
  React.useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const centerTo = (idx: number) => {
    const el = trackRef.current;
    if (!el) return;
    haptic("tick");
    el.scrollTo({ left: idx * STEP, behavior: "smooth" });
    setActive(Math.max(0, Math.min(recents.length - 1, idx)));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") centerTo(active - 1);
    if (e.key === "ArrowRight") centerTo(active + 1);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        onKeyDown={onKeyDown}
        className="fixed inset-0 left-0 top-0 z-[80] h-full max-h-none w-full max-w-none sm:max-w-none translate-x-0 translate-y-0 overflow-hidden rounded-none border-0 bg-transparent p-0 shadow-none duration-200"
      >
        <DialogTitle className="sr-only">Up next — recently mixed tracks</DialogTitle>
        <div
          className="absolute inset-0 flex flex-col bg-[#0A0A0C]/[0.94] px-5 text-white"
          style={{
            paddingTop: "max(0.75rem, env(safe-area-inset-top))",
            paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
          }}
        >
          {/* The stage field — behind everything, gesture-transparent. */}
          <StageField />

          {/* Header — chrome only */}
          <header className="relative z-10 flex shrink-0 items-center justify-between pb-1">
            <div className="flex items-baseline gap-2">
              <span className="eyebrow">Up next</span>
              {recents.length > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-white/35">
                  {active + 1} / {recents.length}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                haptic("tick");
                onOpenChange(false);
              }}
              aria-label="Close up next"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4.5 w-4.5" aria-hidden />
            </button>
          </header>

          {recents.length === 0 ? (
            /* The honest empty state */
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <Music2 className="h-8 w-8 text-white/20" aria-hidden />
              <p className="text-[13px] text-white/60">Tracks you load appear here.</p>
              <button
                type="button"
                onClick={onFindMusic}
                className="flex h-11 items-center gap-2 rounded-full bg-white px-5 text-[13px] font-semibold text-black transition-colors hover:bg-white/90"
              >
                <Plus className="h-4 w-4" aria-hidden />
                Find music
              </button>
            </div>
          ) : (
            <>
              {/* THE CAROUSEL — snap centers; the layout padding keeps the
                  first and last card centerable (coverflow geometry). */}
              <div
                ref={trackRef}
                onScroll={onScroll}
                aria-label="Recently mixed tracks — swipe to browse, tap a card to focus it"
                className="novara-scroll relative z-10 flex min-h-0 flex-1 items-center gap-6 overflow-x-auto overflow-y-hidden px-[calc(50%-100px)] pb-1 snap-x snap-mandatory"
              >
                {recents.map((r, i) => {
                  const live = deckBpmFor(r);
                  const focused = i === active;
                  const state = FOCUS_STATES[Math.min(2, Math.abs(i - active))];
                  return (
                    <div
                      key={`${r.sourceId}|${r.externalId ?? ""}|${r.recordingId ?? ""}|${i}`}
                      className={`flex w-[200px] shrink-0 snap-center flex-col items-center gap-3 text-center transition-[opacity,transform,filter] duration-300 ease-out ${state}`}
                    >
                      <button
                        type="button"
                        onClick={() => (focused ? undefined : centerTo(i))}
                        aria-label={focused ? `${r.title}` : `Focus ${r.title}`}
                        className="h-[160px] w-[160px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06] shadow-[0_18px_50px_rgba(0,0,0,0.6)]"
                      >
                        {r.artworkUrl ? (
                          <img src={r.artworkUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center">
                            <Music2 className="h-6 w-6 text-white/25" aria-hidden />
                          </span>
                        )}
                      </button>
                      <div className="min-w-0 max-w-[200px]">
                        <p className="truncate text-[15px] font-semibold leading-tight" style={{ color: live.deck ? DECK_HUE[live.deck] : "#ffffff" }}>
                          {r.title}
                        </p>
                        <p className="truncate text-[12px] leading-tight text-white/45">{r.artistName}</p>
                      </div>
                      {live.deck && live.bpm != null ? (
                        <p
                          className="rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold tabular-nums"
                          style={{
                            borderColor: `${DECK_HUE[live.deck]}55`,
                            color: DECK_HUE[live.deck],
                            backgroundColor: `rgba(${DECK_RGB[live.deck]},0.08)`,
                          }}
                        >
                          ON DECK {live.deck.toUpperCase()} · {live.bpm.toFixed(1)}
                        </p>
                      ) : (
                        <p className="text-[10px] text-white/30">load to analyse</p>
                      )}
                      {/* The action row is RESERVED on every card (constant
                          height — no vertical jitter when focus moves); the
                          controls exist only on the focused card. */}
                      <div className="flex h-11 items-center gap-2">
                        {focused &&
                          (["a", "b"] as const).map((deck) => (
                            <button
                              key={deck}
                              type="button"
                              onClick={() => {
                                haptic("tick");
                                onLoadTrack(deck, { ...r, id: r.externalId ?? r.recordingId ?? r.sourceId } as unknown as TrackView);
                              }}
                              aria-label={`Load ${r.title} on deck ${deck.toUpperCase()}`}
                              className="h-11 rounded-full px-4 font-display text-[12px] font-bold transition-colors duration-150 active:bg-white/10"
                              style={{
                                borderColor: `${DECK_HUE[deck]}55`,
                                color: DECK_HUE[deck],
                                backgroundColor: `rgba(${DECK_RGB[deck]},0.08)`,
                                borderStyle: "solid",
                                borderWidth: 1,
                              }}
                            >
                              LOAD {deck.toUpperCase()}
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pager — indicators only (swipe + arrows browse); the focused
                  position is also stated as text for screen readers. */}
              <div className="relative z-10 flex shrink-0 flex-col items-center gap-1.5 pb-1">
                <div className="flex items-center gap-1.5" aria-hidden>
                  {recents.map((_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 rounded-full transition-all duration-300 ${i === active ? "w-4 bg-white" : "w-1.5 bg-white/25"}`}
                    />
                  ))}
                </div>
                <p className="text-[10px] text-white/30">
                  {`Track ${active + 1} of ${recents.length}`} · swipe to browse · tap LOAD A or LOAD B
                </p>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
