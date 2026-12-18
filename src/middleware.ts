import { NextResponse, type NextRequest } from "next/server";

// NOVARA — V-01 (final security hardening, audit finding V-01).
//
// The six mixroom bench/poc routes are DEV-ONLY research harnesses (audit-5e
// F-04 gated them with `process.env.NODE_ENV === "production" → notFound()`
// inside each page). That gate is unreliable for HTTP status purposes:
// /mixroom/bench is a client component, so its notFound() throws only during
// hydration — the server still answers the document request with 200. This
// middleware is the deterministic outer gate: in a production build it
// answers every dev-only harness path with the app's real 404 (rendered by
// rewriting to a route that cannot match), before any page code runs.
//
// NODE_ENV is inlined at build time by the bundler, so "production" here is
// compiled into the production middleware bundle and never fires in dev —
// the benches keep working exactly as before during development.
//
// Segment-based (not path-equality) so any future `<name>-bench` harness is
// dev-only by convention with zero code changes.

const DEV_ONLY_SEGMENTS: ReadonlySet<string> = new Set([
  "bench",
  "poc",
  "aac-bench",
  "t19-bench",
  "t20-bench",
  "t23-bench",
]);

function isDevOnlyHarnessPath(pathname: string): boolean {
  // /mixroom/<segment>[/<rest>] — the harness identity lives in segment 2.
  const segment = pathname.split("/")[2];
  if (!segment) return false;
  return DEV_ONLY_SEGMENTS.has(segment) || segment.endsWith("-bench");
}

export function middleware(req: NextRequest) {
  if (process.env.NODE_ENV === "production" && isDevOnlyHarnessPath(req.nextUrl.pathname)) {
    // Rewrite to a guaranteed-unmatched route: the App Router resolves it to
    // the real not-found boundary with a true HTTP 404 status (curl -i
    // verifiable). A bare 404 response would skip the styled page.
    return NextResponse.rewrite(new URL("/__novara_unmatched__", req.url));
  }
  return NextResponse.next();
}

export const config = {
  // Only pay middleware cost on mixroom paths — nothing else is gated here.
  matcher: ["/mixroom/:path*"],
};
