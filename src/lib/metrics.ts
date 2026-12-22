// NOVARA — in-process metrics registry (observability without external deps).
// Tracks request counts/latencies per route bucket and playback resolution outcomes.

interface Histogram {
  count: number;
  sum: number;
  buckets: Map<number, number>;
  values: number[]; // bounded reservoir for percentile estimation
}

const MAX_RESERVOIR = 500;
const BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];

function newHistogram(): Histogram {
  return {
    count: 0,
    sum: 0,
    buckets: new Map(BUCKETS_MS.map((b) => [b, 0])),
    values: [],
  };
}

function observe(h: Histogram, ms: number) {
  h.count++;
  h.sum += ms;
  for (const b of BUCKETS_MS) if (ms <= b) h.buckets.set(b, (h.buckets.get(b) ?? 0) + 1);
  h.values.push(ms);
  if (h.values.length > MAX_RESERVOIR) h.values.shift();
}

function percentiles(h: Histogram): { p50: number; p95: number; p99: number } {
  if (h.values.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...h.values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}

interface CounterSet {
  [label: string]: number;
}

class Metrics {
  private httpHistograms = new Map<string, Histogram>();
  private httpStatuses = new Map<string, CounterSet>();
  private counters = new Map<string, CounterSet>();

  observeHttp(route: string, status: number, ms: number) {
    const key = route;
    if (!this.httpHistograms.has(key)) this.httpHistograms.set(key, newHistogram());
    observe(this.httpHistograms.get(key)!, ms);
    const sKey = `${route}:${Math.floor(status / 100)}xx`;
    const set = this.httpStatuses.get(sKey) ?? {};
    set[status] = (set[status] ?? 0) + 1;
    this.httpStatuses.set(sKey, set);
  }

  increment(name: string, label: string) {
    const set = this.counters.get(name) ?? {};
    set[label] = (set[label] ?? 0) + 1;
    this.counters.set(name, set);
  }

  snapshot() {
    const http: Record<string, { count: number; avgMs: number } & { p50: number; p95: number; p99: number }> = {};
    for (const [route, h] of this.httpHistograms) {
      const pct = percentiles(h);
      http[route] = {
        count: h.count,
        avgMs: h.count ? Math.round(h.sum / h.count) : 0,
        ...pct,
      };
    }
    return {
      uptimeSeconds: Math.round(process.uptime()),
      http,
      counters: Object.fromEntries(this.counters),
      statusFamilies: Object.fromEntries(this.httpStatuses),
    };
  }

  playbackSnapshot() {
    return this.counters["playback.resolve"] ?? {};
  }
}

const globalForMetrics = globalThis as unknown as { __novaraMetrics?: Metrics };
export const metrics = globalForMetrics.__novaraMetrics ?? new Metrics();
if (process.env.NODE_ENV !== "production") globalForMetrics.__novaraMetrics = metrics;
