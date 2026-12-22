// NOVARA — shared playback descriptor contract (server + client types).

export interface PlaybackLicenseInfo {
  category: string;
  licenseId: string | null;
  attributionText?: string | null;
  attributionUrl?: string | null;
  /** TASK 11 L5: recorded permission flags (server-recorded facts consumed
   *  by the licence engine; null = not recorded). */
  commercialAllowed?: boolean | null;
  redistributionAllowed?: boolean | null;
}

export interface PlaybackDescriptor {
  sessionId: string;
  trackId: string | null;
  recordingId: string;
  sourceId: string;
  sourceName: string;
  transport: "PROGRESSIVE" | "HLS" | "DASH" | "EMBED";
  /** Authorized playback URL (source-authorized or first-party). Never fabricated. */
  url: string;
  /** ISO timestamp when the resource expires; null = does not expire */
  expiresAt: string | null;
  mimeType: string;
  codecs: string[];
  seekable: boolean;
  durationMs: number | null;
  quality?: string;
  license: PlaybackLicenseInfo;
  canRefresh: boolean;
  positionMs: number;
  failoverCount: number;
  /** what the listener is actually hearing, surfaced honestly in the UI */
  playedVersion?: "FULL" | "PREVIEW" | "RADIO";
  /** set when cross-source matching upgraded/downgraded the rendition */
  matchedSourceId?: string | null;
}

export interface TrackView {
  id: string;
  title: string;
  artistName: string;
  albumTitle: string | null;
  artworkUrl: string | null;
  durationMs: number | null;
  genre: string | null;
  playCount: number | null;
  recordingId: string;
  sourceId: string;
  /** provider-native id — used for play-by-reference on ephemeral tracks */
  externalId: string;
  /** true when the best available rendition from this source is a short preview */
  isPreview: boolean;
  /** provider-declared explicit-content flag — undefined/null = the source said nothing */
  explicit?: boolean | null;
  externalUrl: string | null;
  /** same recording found on other sources (multi-source search merge) */
  alsoOn?: Array<{ sourceId: string; externalId: string; isPreview: boolean }> | null;
  /** D-18: honest availability state — playable | preview | external */
  availability?: "playable" | "preview" | "external" | null;
  /** D-18: every authorized playback source underneath this canonical entry */
  sources?: Array<{ sourceId: string; externalId: string; isPreview: boolean }> | null;
  /** D-18: canonical identity — MusicBrainz MBID when verified, else fingerprint */
  canonicalId?: string | null;
  /** D-18: official external playback links (MusicBrainz URL relations) */
  externalLinks?: Array<{ kind: string; url: string }> | null;
  /** D-22 Phase 1: verifiably official artist channel (YouTube "- Topic") */
  isOfficialArtistChannel?: boolean | null;
  /** the source's own album id when the result row carries it (an MPREb…
   *  browse id on YT Music, the raw album id on JioSaavn) — lets derived
   *  album cards open the real album page. null = the source shipped none. */
  albumExternalId?: string | null;
}

export interface ResolveRequest {
  trackId?: string;
  recordingId?: string;
  /** play-by-reference for ephemeral (browsed) tracks — persisted on first play */
  sourceId?: string;
  externalId?: string;
  positionMs?: number;
  preferredSourceId?: string;
}
