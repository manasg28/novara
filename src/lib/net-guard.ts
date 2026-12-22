// NOVARA — shared outbound-URL guard (SSRF hardening, one module for every
// route that fetches a user-influenced URL: the artwork proxy, the
// source-connect flow).
//
// Three layers, in the order a request should pass them:
//   1. isSafePublicUrl(url)         — sync string checks: scheme, embedded
//                                     credentials, localhost-ish names, and
//                                     IP-literal hosts against private ranges.
//   2. assertResolvablePublicHost() — DNS-level check: resolves ALL addresses
//                                     (A + AAAA) and rejects when ANY of them
//                                     is private/loopback/link-local/ULA.
//                                     This is what defeats "the hostname looks
//                                     public but resolves to 10.x" and the
//                                     classic DNS-rebinding pre-check bypass.
//   3. fetchPublicUrl()             — fetch with redirect:"manual", walking up
//                                     to 3 redirect hops and re-running (1)+(2)
//                                     at EVERY hop, so a public entry point can
//                                     never bounce a request into internal
//                                     space.
//
// ESCAPE HATCH: setting ALLOW_PRIVATE_SOURCES=1 skips the private-range
// rejection (both string-level and DNS-level). This exists for deployments
// that intentionally proxy LAN sources — e.g. a user's own Subsonic server on
// 192.168.x.x (NOVARA DECISIONS D-13: the user's own infrastructure, by
// explicit configuration). Never enable it on shared multi-tenant hosts.
//
// Residual risk note (accepted): between the DNS check and the socket connect,
// a rebinding DNS server could still hand out a different address (TOCTOU).
// Closing that fully requires pinning resolved IPs at the transport layer,
// which needs a custom fetch agent (no new dependencies allowed here).

import { lookup } from "node:dns/promises";
import { AppError } from "./errors";

function allowPrivateSources(): boolean {
  return process.env.ALLOW_PRIVATE_SOURCES === "1";
}

// ── Private-address classification ──────────────────────────────────────────

/** IPv4 dotted-quad → private/loopback/link-local/reserved? */
function isPrivateIpv4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a > 255 || b > 255 || c > 255 || Number(m[4]) > 255) return true; // malformed → fail closed
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local + cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** Parse an IPv6 literal (brackets/zone stripped, "::" compression and a
    trailing dotted-quad handled) into eight 16-bit groups. */
function expandIpv6(raw: string): number[] | null {
  let h = raw.trim().toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  const pct = h.indexOf("%");
  if (pct >= 0) h = h.slice(0, pct); // zone id (fe80::1%eth0)
  if (!h) return null;

  const push = (groups: number[], seg: string): boolean => {
    if (seg.includes(".")) {
      // trailing IPv4-dotted-quad (e.g. ::ffff:192.168.0.1) — must land last
      if (groups.length > 6) return false;
      const q = seg.split(".");
      if (q.length !== 4) return false;
      const n = q.map((x) => (/^\d{1,3}$/.test(x) ? Number(x) : -1));
      if (n.some((v) => v < 0 || v > 255)) return false;
      groups.push((n[0] << 8) | n[1], (n[2] << 8) | n[3]);
      return true;
    }
    if (!/^[0-9a-f]{1,4}$/.test(seg)) return false;
    groups.push(parseInt(seg, 16));
    return true;
  };

  const groups: number[] = [];
  const dc = h.indexOf("::");
  if (dc >= 0) {
    if (h.indexOf("::", dc + 1) >= 0) return null; // only one "::"
    const headStr = h.slice(0, dc);
    const tailStr = h.slice(dc + 2);
    const head = headStr ? headStr.split(":") : [];
    const tail = tailStr ? tailStr.split(":") : [];
    for (const s of head) if (!push(groups, s)) return null;
    const tailGroups: number[] = [];
    for (const s of tail) if (!push(tailGroups, s)) return null;
    const fill = 8 - groups.length - tailGroups.length;
    if (fill < 0) return null;
    for (let i = 0; i < fill; i++) groups.push(0);
    groups.push(...tailGroups);
  } else {
    const segs = h.split(":");
    if (segs.length !== 8) return null;
    for (const s of segs) if (!push(groups, s)) return null;
  }
  return groups.length === 8 ? groups : null;
}

function isPrivateIpv6(g: number[]): boolean {
  const allZero = (from: number, to: number): boolean => {
    for (let i = from; i <= to; i++) if (g[i] !== 0) return false;
    return true;
  };
  if (g.every((v) => v === 0)) return true; // "::" unspecified
  if (allZero(0, 6) && g[7] === 1) return true; // ::1 loopback
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  // Embedded IPv4 (mapped / compatible / 6to4 / NAT64): check the v4 target.
  if (allZero(0, 4) && g[5] === 0xffff) return isPrivateIpv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`); // ::ffff:x
  if (allZero(0, 5)) return isPrivateIpv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`); // ::x (IPv4-compatible)
  if (g[0] === 0x2002) return isPrivateIpv4(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`); // 2002::/16 6to4
  if (g[0] === 0x64 && g[1] === 0xff9b && allZero(2, 5)) {
    return isPrivateIpv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`); // 64:ff9b::/96 NAT64
  }
  return false;
}

/** True when the address is private/loopback/link-local/unique-local/reserved
    (IPv4 or IPv6). Unparseable input fails CLOSED. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.trim().toLowerCase();
  if (v.includes(":")) {
    const g = expandIpv6(v);
    return g === null ? true : isPrivateIpv6(g);
  }
  return isPrivateIpv4(v);
}

// ── Layer 1: sync URL checks ────────────────────────────────────────────────

/** String-level SSRF check. Validates scheme, credentials, localhost-ish
    names and IP-literal hosts. Hostnames still need the DNS-level check
    (assertResolvablePublicHost) — a public-looking name can resolve private. */
export function isSafePublicUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".ipv6-literal.net")
  ) {
    return false;
  }
  if (allowPrivateSources()) return true;
  // WHATWG URL normalizes numeric hosts (0x7f000001, 2130706433, [::1]) to
  // canonical dotted-quad / bracketed IPv6, so the literal checks below cover
  // the obfuscated forms too.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return !isPrivateIpv4(host);
  if (host.startsWith("[")) {
    const groups = expandIpv6(host.slice(1, -1));
    return groups !== null && !isPrivateIpv6(groups);
  }
  return true;
}

// ── Layer 2: DNS-level host check ───────────────────────────────────────────

const BLOCKED_HOST_MESSAGE = "This address is not allowed.";

function stripBrackets(host: string): string {
  const h = host.trim().toLowerCase();
  return h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
}

/** Resolve EVERY address (A + AAAA) for `hostname` and reject when ANY of
    them is private/loopback/link-local/unique-local. IP literals are checked
    directly without DNS. Throws AppError with a generic message (no upstream
    detail is echoed back to callers). */
export async function assertResolvablePublicHost(hostname: string): Promise<void> {
  const host = stripBrackets(hostname);
  if (!host) throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
  if (allowPrivateSources()) return;
  // IP literals need no DNS.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    if (isPrivateAddress(host)) throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
    return;
  }
  let addrs: Array<{ address: string; family: number }>;
  try {
    addrs = await lookup(host, { all: true, verbatim: true });
  } catch {
    // ENOTFOUND / SERVFAIL etc — generic message, no resolver detail echoed.
    throw new AppError("VALIDATION_ERROR", "That host could not be resolved.");
  }
  if (addrs.length === 0) throw new AppError("VALIDATION_ERROR", "That host could not be resolved.");
  for (const a of addrs) {
    if (isPrivateAddress(a.address)) throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
  }
}

// ── Layer 3: guarded fetch with manual redirect walk ────────────────────────

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
export const MAX_REDIRECT_HOPS = 3;

// V-03 (final hardening): every hop is time-bounded. Without this, a hostile
// or simply broken upstream can wedge the route handler forever (slowloris at
// the connect/read layer), starving the request slot. The budget is PER HOP —
// each redirect hop is a fresh request with a fresh deadline — so the worst
// case for a full redirect walk stays finite and known (4 × 8 s + body reads
// on the final hop, which the same signal bounds).
const PER_HOP_TIMEOUT_MS = 8_000;

export interface PublicFetchInit extends Omit<RequestInit, "redirect"> {
  /** redirect hops followed (each hop re-validated); default 3 */
  maxRedirects?: number;
}

/**
 * fetch() for user-influenced URLs: validates the URL at every hop, resolves
 * DNS before every hop, and follows redirects manually (never trusting the
 * runtime's auto-follow to land somewhere public). Returns the final Response.
 * Throws AppError (generic messages) on any guard violation.
 */
export async function fetchPublicUrl(url: string, init: PublicFetchInit = {}): Promise<Response> {
  const maxRedirects = init.maxRedirects ?? MAX_REDIRECT_HOPS;
  let current = url;
  let method = init.method;
  let body = init.body;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafePublicUrl(current)) throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
    }
    await assertResolvablePublicHost(parsed.hostname);

    // V-03: bind the per-hop deadline. A caller-supplied signal (init.signal)
    // still wins — AbortSignal.any fires when EITHER input aborts, and the
    // timeout discriminator below checks OUR signal only, so caller
    // cancellations keep propagating as plain aborts, never as "timed out".
    const timeoutSignal = AbortSignal.timeout(PER_HOP_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(current, {
        ...init,
        method,
        body,
        redirect: "manual",
        cache: init.cache ?? "no-store",
        signal: init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal,
      });
    } catch (e) {
      if (timeoutSignal.aborted) {
        // TimeoutError (not a guard violation): generic message, no upstream
        // detail echoed. Callers already map AppError → problem responses.
        throw new AppError("SOURCE_UNAVAILABLE", "The source took too long to respond.");
      }
      throw e;
    }
    if (!REDIRECT_STATUSES.has(res.status)) return res;

    const location = res.headers.get("location");
    void res.body?.cancel().catch(() => undefined); // drain the redirect response
    if (!location) return res;
    if (hop === maxRedirects) throw new AppError("VALIDATION_ERROR", "Too many redirects.");

    let next: URL;
    try {
      next = new URL(location, res.url || current);
    } catch {
      throw new AppError("VALIDATION_ERROR", BLOCKED_HOST_MESSAGE);
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
      method = "GET"; // 303 (and legacy 301/302 POST rewrites) never replay a body
      body = undefined;
    }
    current = next.toString();
  }
  throw new AppError("VALIDATION_ERROR", "Too many redirects."); // unreachable
}
