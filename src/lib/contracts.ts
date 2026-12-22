// NOVARA — shared Zod API contracts (runtime validation for every route).

import { z } from "zod";

// ── Auth ─────────────────────────────────────────────────────────────────────
export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(200),
  displayName: z.string().min(2).max(60),
});

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(200),
});

// The one identity field a listening profile carries: its name. Naming is the
// whole "Add profile" flow — provision, name, listen.
export const identityPatchSchema = z.object({
  displayName: z.string().trim().min(1).max(40),
});

// ── Catalog ──────────────────────────────────────────────────────────────────
export const searchQuerySchema = z.object({
  q: z.string().min(1).max(120),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  genre: z.string().max(60).optional(),
});

export const idParamSchema = z.object({ id: z.string().min(1).max(64) });

// ── D93: client track metadata (the cold-ingest payload) ────────────────────
// The client hands over what the provider's own search response gave it, so
// persist-by-reference (playlist add, like, first resolve) never blocks on an
// external provider fetch. The server re-validates everything and derives
// rights from its own source policy — client data never mints rights.
export const clientTrackMetaSchema = z.object({
  sourceId: z.string().min(1).max(40),
  externalId: z.string().min(1).max(120),
  title: z.string().min(1).max(300),
  artistName: z.string().min(1).max(200),
  albumTitle: z.string().max(300).nullable().optional(),
  durationMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  artworkUrl: z.string().max(2048).nullable().optional(),
  genre: z.string().max(60).nullable().optional(),
  playCount: z.number().int().min(0).nullable().optional(),
  isPreview: z.boolean().optional(),
  explicit: z.boolean().optional(),
  isOfficialArtistChannel: z.boolean().optional(),
  externalUrl: z.string().max(2048).nullable().optional(),
  availability: z.enum(["playable", "preview", "external"]).nullable().optional(),
});

// ── Playback ─────────────────────────────────────────────────────────────────
export const resolveSchema = z
  .object({
    trackId: z.string().min(1).max(80).optional(),
    recordingId: z.string().min(1).max(80).optional(),
    sourceId: z.string().min(1).max(40).optional(),
    externalId: z.string().min(1).max(120).optional(),
    positionMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
    preferredSourceId: z.string().max(40).optional(),
    // TASK 13: the tapping context's genre (from the card the user tapped).
    // Purely additive metadata — rides into session clientInfoJson so a
    // qualified listen can carry a genre signal when the persisted track row
    // has none. Never used for playback decisions.
    genre: z.string().max(60).optional(),
    // D93: the full metadata payload for play-by-reference — the catalog row
    // ingests from it directly instead of a ~5s provider fetch.
    track: clientTrackMetaSchema.optional(),
  })
  .refine((v) => v.trackId || v.recordingId || (v.sourceId && v.externalId), {
    message: "trackId, recordingId, or sourceId+externalId required",
  });

export const sessionEventSchema = z.object({
  // PROGRESS (T09): the 15s while-playing heartbeat — keeps the server's
  // position fresh so a genuine listen qualifies even if the tab later dies
  // without a PAUSE/COMPLETE.
  // SKIP (T13): the listener moved on before the listen qualified. The events
  // route records the row and feeds the taste profile's skip signal ONLY for
  // sessions that never qualified (a real listen followed by a switch is not
  // a skip). Prefetches cannot send it (they have no audible start).
  type: z.enum(["PLAY", "PAUSE", "SEEK", "BUFFER", "COMPLETE", "ERROR", "PROGRESS", "SKIP"]),
  positionMs: z.coerce.number().int().min(0).max(86_400_000),
  reason: z.string().max(500).optional(),
  // Engine diagnostic codes ride here (SRC_UNSUPPORTED, MEDIA_ERR_DECODE,
  // SOUNDCLOUD_WIDGET, NO_EMBED_HOST…) — an 8-char cap once rejected every
  // recovery report with a 400, which is why failover never ran and playback
  // fell over on embed errors. Diagnostic string, not an enum: room to breathe.
  status: z.string().max(48).optional(),
});

export const failoverSchema = z.object({
  reason: z.string().max(500).optional(),
  status: z.string().max(48).optional(),
  positionMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
});

// ── Recommendations (TASK 13) ────────────────────────────────────────────────
export const recEventSchema = z.object({
  type: z.enum(["IMPRESSION", "SELECT"]),
  surface: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9:_-]+$/i, "surface is a slug"),
  items: z
    .array(
      z.object({
        refKey: z.string().min(1).max(120),
        trackKey: z.string().min(1).max(180),
        recordingId: z.string().max(64).nullable().optional(),
        rank: z.coerce.number().int().min(0).max(999).optional(),
      }),
    )
    .min(1)
    .max(24),
});

// ── Library ──────────────────────────────────────────────────────────────────
export const libraryAddSchema = z.object({
  itemType: z.enum(["TRACK", "ALBUM", "ARTIST", "PLAYLIST"]),
  itemId: z.string().min(1).max(64),
});

export const libraryQuerySchema = z.object({
  type: z.enum(["TRACK", "ALBUM", "ARTIST", "PLAYLIST"]).optional(),
});

// ── Playlists ────────────────────────────────────────────────────────────────
export const playlistCreateSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  isPublic: z.boolean().optional(),
});

export const playlistPatchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  isPublic: z.boolean().optional(),
});

export const playlistAddTrackSchema = z.object({
  trackId: z.string().min(1).max(64),
  // D93: metadata payload for ephemeral refs — makes the add a ~50ms DB
  // transaction instead of a cold provider fetch.
  track: clientTrackMetaSchema.optional(),
});

// D108 — playlist drag-reorder: the client sends the FULL post-move order
// (every item id exactly once). The server validates set membership before
// writing positions, so a stale client can never drop or duplicate rows.
export const playlistReorderSchema = z.object({
  itemIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export const playlistQuerySchema = z.object({
  includeItems: z.coerce.boolean().optional(),
});

// ── Preferences ──────────────────────────────────────────────────────────────
export const prefsPatchSchema = z.object({
  theme: z.enum(["dark", "light", "system"]).optional(),
  accent: z.string().max(20).optional(),
  volume: z.coerce.number().min(0).max(1).optional(),
  autoplayRadio: z.boolean().optional(),
  explicitFilter: z.boolean().optional(),
  preferredSourceIds: z.array(z.string().max(40)).max(8).optional(),
});

// ── Admin ────────────────────────────────────────────────────────────────────
export const rightsVerifySchema = z.object({
  recordingId: z.string().min(1).max(64),
  status: z.enum(["VERIFIED", "PENDING", "SUSPENDED", "REJECTED"]),
  note: z.string().max(500).optional(),
});

export const rightsSuspendSchema = z.object({
  recordingId: z.string().min(1).max(64),
  reason: z.string().min(3).max(500),
});

// ── Uploads (multipart handled in route; JSON fields validated here) ─────────
export const uploadLocalSchema = z.object({
  fileName: z.string().min(1).max(180),
  sizeBytes: z.coerce.number().int().min(1).max(1024 * 1024 * 1024),
  durationMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
  title: z.string().max(160).optional(),
});
