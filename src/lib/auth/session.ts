// NOVARA — server-side session management.
// Opaque tokens; DB stores sha256(token). Cookie: httpOnly, sameSite=lax,
// secure in production. Sliding expiry. Server-side revocation.
//
// D-Next: bearer-token fallback. Some embed contexts (preview panels,
// third-party iframes) partition or block cookies entirely, which stranded the
// session and made every tap a dead end. The same opaque token is therefore
// ALSO accepted via `Authorization: Bearer` — header auth is immune to CSRF
// and works wherever cookies do not. The client persists it in localStorage.

import { cookies } from "next/headers";
import { db } from "../db";
import { env } from "../env";
import { AppError } from "../errors";
import { generateSessionToken, hashToken } from "./crypto";

export const SESSION_COOKIE = "novara_session";
export const CSRF_HEADER = "novara-csrf";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  plan: string;
  territory: string;
  isActive: boolean;
  sessionId: string;
}

function expiryDate(): Date {
  return new Date(Date.now() + env.sessionTtlDays * 24 * 60 * 60 * 1000);
}

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = expiryDate();
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
      ip: meta.ip?.slice(0, 64) ?? null,
      expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/**
 * Resolve the current user. TASK 30 (listening profiles): the
 * `Authorization: Bearer` header now takes precedence over the session
 * cookie. The bearer token is what the active LISTENING profile presents —
 * the cookie can lag behind it after a profile switch (it is httpOnly and
 * can only be rewritten by the server, and only one profile's session can
 * own it at a time). When no header is present the cookie still resolves
 * exactly as before, so every existing client keeps working unchanged.
 * Returns null when anonymous.
 */
export async function getAuthUser(req?: Request): Promise<AuthUser | null> {
  let token: string | undefined;
  if (req) {
    const header = req.headers.get("authorization");
    if (header?.toLowerCase().startsWith("bearer ")) {
      const bearer = header.slice(7).trim();
      if (bearer) token = bearer;
    }
  }
  if (!token) {
    const store = await cookies();
    token = store.get(SESSION_COOKIE)?.value;
  }
  if (!token) return null;
  return resolveSessionToken(token);
}

export async function resolveSessionToken(token: string): Promise<AuthUser | null> {
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (!session.user.isActive) return null;

  // sliding expiry: extend when more than 1 day since last activity
  if (Date.now() - session.lastSeenAt.getTime() > 24 * 60 * 60 * 1000) {
    await db.session
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date(), expiresAt: expiryDate() } })
      .catch(() => undefined);
  }
  return {
    id: session.user.id,
    email: session.user.email,
    displayName: session.user.displayName,
    role: session.user.role,
    plan: session.user.plan,
    territory: session.user.territory,
    isActive: session.user.isActive,
    sessionId: session.id,
  };
}

/**
 * Revoke the session the request PRESENTS — whichever carrier it arrived on
 * (TASK 11 A3: logout used to read only the cookie, so a session carried by
 * the `Authorization: Bearer` fallback survived logout for its full 30-day
 * window). Either way the DB session row is deleted server-side.
 */
export async function revokeCurrentSession(req?: Request): Promise<void> {
  const store = await cookies();
  let token = store.get(SESSION_COOKIE)?.value;
  if (!token && req) {
    const header = req.headers.get("authorization");
    if (header?.toLowerCase().startsWith("bearer ")) {
      const bearer = header.slice(7).trim();
      if (bearer) token = bearer;
    }
  }
  if (token) {
    await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }
  await clearSessionCookie();
}

/** Throws UNAUTHENTICATED when no valid session exists. */
export async function requireAuth(): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user) throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

/** Throws FORBIDDEN when the caller is not an admin. */
export async function requireAdmin(): Promise<AuthUser> {
  const user = await requireAuth();
  if (user.role !== "ADMIN") throw new AppError("FORBIDDEN", "Administrator access required.");
  return user;
}

/**
 * CSRF defense-in-depth: when a session cookie is present, non-GET requests must
 * carry the novara-csrf header (SameSite=Lax already blocks most vectors; the
 * header blocks the rest, e.g. Lax-tolerant top-level POST navigations).
 */
export async function assertCsrf(req: Request): Promise<void> {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  // Bearer-authenticated requests are structurally immune to CSRF (the header
  // cannot be attached cross-site without CORS approval) — skip the check when
  // no session cookie exists, otherwise cookie-blocked clients are locked out.
  const store = await cookies();
  const hasSession = !!store.get(SESSION_COOKIE)?.value;
  const isBearer = req.headers.get("authorization")?.toLowerCase().startsWith("bearer ") ?? false;
  if (hasSession && !isBearer && !req.headers.get(CSRF_HEADER)) {
    throw new AppError("FORBIDDEN", "Missing CSRF header.");
  }
}
