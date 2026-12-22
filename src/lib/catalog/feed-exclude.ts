// NOVARA — THE FEED RING-BUFFER (D184, owner bug: "refresh revolves the same
// songs" / "Home and Discover contain repeated tracks").
//
// Two jobs, one module:
//   1. IDENTITY: the source-agnostic dedup key. The old client key was
//      `sourceId|title|artist` — the SAME song arriving from two providers
//      (a YT Music chart row and its JioSaavn crossmatch) passed as two
//      tracks. The server's own builders key on `artist|title` (lowercase);
//      the client now speaks the same language, so a cross-provider sibling
//      is caught client-side too.
//   2. ROTATION: the last ~150 served keys ride in localStorage and ship as
//      the `exclude` param on a scoped refresh — the server subtracts them
//      from every rail, so refresh REPLACES content instead of re-deriving
//      the identical day-rotated payload (and never reloads the app).

const SEEN_KEY = "novara.feedSeen.v1";
const RING_CAP = 150;
const EXCLUDE_WIRE_CAP = 120;

export function feedKeyOf(title: string, artist: string): string {
  return `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

/** Ring-buffer push — deduped insert, oldest evicted past the cap. */
function loadRing(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? arr.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function saveRing(ring: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(ring.slice(-RING_CAP)));
  } catch {
    /* storage unavailable — rotation is best-effort */
  }
}

/** Record what a feed just served (Home rails, Discover rails). The tracks
 *  may be `{ title, artistName }`-shaped views — no coupling to TrackView. */
export function rememberFeedTracks(tracks: ReadonlyArray<{ title?: string | null; artistName?: string | null }>): void {
  if (typeof window === "undefined") return;
  const ring = loadRing();
  const have = new Set(ring);
  for (const t of tracks) {
    if (!t?.title || !t?.artistName) continue;
    const k = feedKeyOf(t.title, t.artistName);
    if (have.has(k)) continue;
    have.add(k);
    ring.push(k);
  }
  saveRing(ring);
}

/** The wire form for `?exclude=` — the freshest keys win when over cap. */
export function excludeParam(): string {
  const ring = loadRing();
  if (ring.length === 0) return "";
  return ring.slice(-EXCLUDE_WIRE_CAP).join(",");
}

/** Page-scoped dedup helper: a per-render Set the views filter rails
 *  through, so one song cannot appear on two rails of the same paint. */
export function createPageSeen(): {
  admit: (title: string, artist: string) => boolean;
} {
  const seen = new Set<string>();
  return {
    admit(title: string, artist: string): boolean {
      const k = feedKeyOf(title, artist);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    },
  };
}

/** THE DISJOINT HERO LAW (D184, owner bug: "the same five songs lead the
 *  page twice", test-pinned in D185): hero and quickPicks PARTITION the
 *  merged pool — the hero takes the head, quickPicks takes everything AFTER
 *  the hero's cut, never the head again. The old code cut both rails from
 *  index 0 of the same pool, structurally guaranteeing five duplicates on
 *  every Home paint. Pure so the law has a failing test if it ever breaks. */
export function partitionHeroAndQuickPicks<T>(pool: ReadonlyArray<T>, heroCount: number): { hero: T[]; quickPicks: T[] } {
  const hero = pool.slice(0, heroCount);
  const quickPicks = pool.slice(hero.length);
  return { hero: [...hero], quickPicks };
}

/** Server side: parse the `?exclude=` wire form into the builders' key set.
 *  Malformed segments are skipped silently — rotation is best-effort, never
 *  a contract a malformed param can break. */
export function parseExcludeKeys(raw: string | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(",")) {
    const key = part.trim().toLowerCase();
    if (key) out.add(key);
  }
  return out;
}
