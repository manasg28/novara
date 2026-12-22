// NOVARA — in-process sliding-window rate limiter (per IP + bucket).
// Single-instance scope documented in SECURITY.md; Redis-swappable later.

import { AppError } from "./errors";

interface Window {
  hits: number[];
}

const windows = new Map<string, Window>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, w] of windows) {
    if (w.hits.length === 0 || now - w.hits[w.hits.length - 1] > 10 * 60_000) {
      windows.delete(key);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  sweep(now);
  const w = windows.get(key) ?? { hits: [] };
  w.hits = w.hits.filter((t) => now - t < windowMs);

  if (w.hits.length >= limit) {
    const oldest = w.hits[0];
    windows.set(key, w);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      limit,
    };
  }
  w.hits.push(now);
  windows.set(key, w);
  return {
    allowed: true,
    remaining: limit - w.hits.length,
    retryAfterSeconds: 0,
    limit,
  };
}

export function enforceRateLimit(key: string, limit: number, windowMs: number): void {
  const r = rateLimit(key, limit, windowMs);
  if (!r.allowed) {
    throw new AppError("RATE_LIMITED", "Too many requests. Please slow down.", {
      retryAfterSeconds: r.retryAfterSeconds,
    });
  }
}

// Bucket presets
export const RATE_LIMITS = {
  auth: { limit: 10, windowMs: 60_000 },
  // 2026-12: raised 60→120 — the client's prefetch warm-up (search paints →
  // top-8 descriptors resolve) plus the real taps of a fast listener share
  // this bucket. The old 60/min 429'd honest prefetch bursts and read as
  // "songs are on but are not playing".
  playbackWrite: { limit: 120, windowMs: 60_000 },
  upload: { limit: 12, windowMs: 60_000 },
  admin: { limit: 60, windowMs: 60_000 },
  // The Wave room — social writes (pulses, reactions, replies, presence).
  // Conversational cadence, but it IS user-generated content: capped tighter
  // than reads, looser than uploads. Upstream caps and sanitizers are the
  // real hygiene; this bucket just stops a runaway client from flooding.
  wave: { limit: 60, windowMs: 60_000 },

  // The artwork proxy — one Home paint alone names ~100 covers, and the
  // browser fetches them the moment tiles mount. The old shared `default`
  // bucket 429'd honest bursts (23 of 250 measured), and every 429 fell back
  // to the slow raw third-party fetch. Own bucket: a full paint of every
  // shelf still fits, a runaway client still can't.
  artwork: { limit: 900, windowMs: 60_000 },

  // Ask Music (D83) — every message is one upstream LLM completion, the
  // slowest and costliest call in the app. Conversational cadence, capped
  // tighter than Wave: a real listener asks a handful of questions a
  // minute; this bucket stops a runaway loop from flooding the provider.
  ai: { limit: 12, windowMs: 60_000 },

  default: { limit: 240, windowMs: 60_000 },
} as const;

export function clientIp(req: Request): string {
  // F-AUDIT-1: the deployment sits behind a trusted edge proxy that APPENDS the
  // real client address to x-forwarded-for. Taking the FIRST entry trusted a
  // client-supplied header verbatim, letting any caller rotate fake IPs across
  // buckets (limit bypass). The LAST entry is the one our own proxy added.
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return req.headers.get("x-real-ip") ?? "127.0.0.1";
}
