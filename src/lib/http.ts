// NOVARA — HTTP route wrapper. The ONLY place Next.js primitives touch business code.
// Chain: rate-limit → csrf → auth → zod validation → handler → error mapping.
// Adds security headers, metrics observation, consistent problem responses.

import { NextRequest, NextResponse } from "next/server";
import { ZodError, ZodType } from "zod";
import { AppError, isAppError } from "./errors";
import { log } from "./logger";
import { metrics } from "./metrics";
import { clientIp, enforceRateLimit, RATE_LIMITS } from "./ratelimit";
import {
  assertCsrf,
  getAuthUser,
  type AuthUser,
} from "./auth/session";

export interface RouteContext<P = Record<string, string>> {
  params: Promise<P>;
}

interface HandlerArgs<P> {
  req: NextRequest;
  params: P;
  user: AuthUser | null;
  body: unknown;
  query: URLSearchParams;
}

type Handler<T, P> = (args: HandlerArgs<P>) => Promise<T>;

interface Options {
  auth?: "required" | "optional" | "admin" | "anonymous";
  rateLimit?: keyof typeof RATE_LIMITS;
  bodySchema?: ZodType;
  querySchema?: ZodType;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export function jsonOk(data: unknown, init?: { status?: number; headers?: Record<string, string>; cache?: string }) {
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json",
    ...(init?.cache ? { "Cache-Control": init.cache } : { "Cache-Control": "no-store" }),
    ...(init?.headers ?? {}),
  };
  return NextResponse.json(data, { status: init?.status ?? 200, headers });
}

export function jsonError(err: AppError) {
  const headers: Record<string, string> = { ...SECURITY_HEADERS, "Cache-Control": "no-store" };
  if (err.retryAfterSeconds) headers["Retry-After"] = String(err.retryAfterSeconds);
  return NextResponse.json(
    {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    },
    { status: err.status, headers },
  );
}

function errorToAppError(e: unknown): AppError {
  if (isAppError(e)) return e;
  if (e instanceof ZodError) {
    return new AppError("VALIDATION_ERROR", "Invalid request.", {
      details: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  // Unknown error: log internally, return generic message (no leakage)
  log.error("unhandled route error", { error: e instanceof Error ? e.stack : String(e) });
  return new AppError("INTERNAL_ERROR", "An unexpected error occurred.");
}

export function createRoute<P = Record<string, string>>(
  handler: Handler<unknown, P>,
  options: Options = {},
) {
  return async (req: NextRequest, ctx?: RouteContext<P>): Promise<Response> => {
    const started = Date.now();
    const routeTag = routeLabel(req);
    let status = 500;
    try {
      // 1. rate limit
      const bucket = options.rateLimit ?? "default";
      enforceRateLimit(`${bucket}:${clientIp(req)}`, RATE_LIMITS[bucket].limit, RATE_LIMITS[bucket].windowMs);

      // 2. csrf (defense in depth for cookie sessions)
      await assertCsrf(req);

      // 3. auth (cookie first, Authorization: Bearer fallback)
      const authMode = options.auth ?? "optional";
      let user: AuthUser | null = null;
      if (authMode !== "anonymous") {
        user = await getAuthUser(req);
        if (authMode === "required" && !user) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
        if (authMode === "admin" && (!user || user.role !== "ADMIN"))
          throw new AppError(user ? "FORBIDDEN" : "UNAUTHENTICATED", user ? "Administrator access required." : "Sign in to continue.");
      }

      // 4. validation
      let body: unknown = undefined;
      if (options.bodySchema) {
        let raw: unknown;
        try {
          raw = await req.json();
        } catch {
          throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON.");
        }
        body = options.bodySchema.parse(raw);
      }
      let query = req.nextUrl.searchParams;
      if (options.querySchema) {
        const parsed = options.querySchema.parse(Object.fromEntries(query.entries()));
        query = new URLSearchParams(
          Object.entries(parsed as Record<string, unknown>)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => [k, String(v)]),
        );
      }

      // 5. handler
      const params = ((await ctx?.params) ?? {}) as P;
      const result = await handler({ req, params, user, body, query });
      status = result instanceof NextResponse ? result.status : 200;
      // CACHE POLICY SEAM (D152): every API response leaves this wrapper with
      // an explicit Cache-Control. A handler that declares one (artwork's
      // immutable year, reco's private max-age, lyrics' 10 minutes, …) keeps
      // it untouched; anything else defaults to no-store so a private or
      // authed GET can never be heuristically cached. This guarantee is what
      // lets the global document blanket in next.config.headers exempt /api/:
      // that blanket (D142) was matching every non-static path and silently
      // OVERWROTE each deliberate policy — measured as 34 cover re-downloads
      // per paint (avg 317ms each, zero browser-cache hits) and every card
      // feed re-fetched on every navigation.
      const res = result as Response;
      if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", "no-store");
      return res;
    } catch (e) {
      const appErr = errorToAppError(e);
      status = appErr.status;
      return jsonError(appErr);
    } finally {
      metrics.observeHttp(routeTag, status, Date.now() - started);
    }
  };
}

function routeLabel(req: NextRequest): string {
  const p = req.nextUrl.pathname.replace(/^\/api\/v1/, "") || "/";
  return `${req.method} ${p}`;
}
