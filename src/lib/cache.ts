// NOVARA — bounded TTL + LRU memory cache (D-2).
// Never stores user-private data. Entries are (value, expiresAt) pairs with an
// LRU eviction bound so memory growth is capped. Redis-swappable interface.

interface Entry<V> {
  value: V;
  expiresAt: number; // epoch ms
  createdAt: number;
}

export interface CacheStats {
  size: number;
  hits: number;
  misses: number;
  evictions: number;
  maxEntries: number;
}

export class TTLCache<V> {
  private store = new Map<string, Entry<V>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(
    private readonly maxEntries = 1000,
    private readonly defaultTtlMs = 60_000,
  ) {}

  get(key: string): V | undefined {
    const e = this.store.get(key);
    if (!e) {
      this.misses++;
      return undefined;
    }
    if (Date.now() > e.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return undefined;
    }
    // LRU refresh
    this.store.delete(key);
    this.store.set(key, e);
    this.hits++;
    return e.value;
  }

  set(key: string, value: V, ttlMs?: number): void {
    if (this.store.size >= this.maxEntries) {
      // evict oldest (insertion order head)
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
        this.evictions++;
      }
    }
    const ttl = ttlMs ?? this.defaultTtlMs;
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttl,
      createdAt: Date.now(),
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  /** Delete every entry whose key matches `test`. Returns the number removed.
   *  Used for targeted invalidation (e.g. the resolver cache when rights are
   *  suspended) without clearing the whole namespace. */
  deleteWhere(test: (key: string) => boolean): number {
    let removed = 0;
    for (const key of [...this.store.keys()]) {
      if (test(key)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  getOrCreate<T extends V>(key: string, ttlMs: number, factory: () => Promise<T>): Promise<T> {
    const existing = this.get(key);
    if (existing !== undefined) return Promise.resolve(existing as T);
    return factory().then((v) => {
      this.set(key, v, ttlMs);
      return v;
    });
  }

  stats(): CacheStats {
    return {
      size: this.store.size,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      maxEntries: this.maxEntries,
    };
  }
}

// Shared namespace caches (bounded). catalogCache holds full payload pages
// (search/discover results ≈ 100-200KB each) — 600 entries × 5min TTL is the
// measured working set plus generous headroom, without giving a burst of
// crawls a gigabyte of RSS on a 4GB host.
export const catalogCache = new TTLCache<unknown>(600, 5 * 60_000); // provider metadata
export const searchCache = new TTLCache<unknown>(500, 60_000); // search result pages
export const healthCache = new TTLCache<unknown>(50, 30_000);

export function cacheStatsAll(): Record<string, CacheStats> {
  return {
    catalog: catalogCache.stats(),
    search: searchCache.stats(),
    health: healthCache.stats(),
  };
}
