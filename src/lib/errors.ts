// NOVARA — application error taxonomy + HTTP problem responses.

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "RIGHTS_UNVERIFIED"
  | "RIGHTS_SUSPENDED"
  | "RIGHTS_EXPIRED"
  | "TERRITORY_BLOCKED"
  | "SOURCE_UNAVAILABLE"
  | "SOURCE_NOT_CONFIGURED"
  | "SOURCE_CIRCUIT_OPEN"
  | "NO_PLAYABLE_SOURCE"
  | "RESOLUTION_FAILED"
  | "SESSION_NOT_FOUND"
  | "SESSION_EXPIRED"
  | "REFRESH_UNSUPPORTED"
  | "UPLOAD_INVALID"
  | "PLAYBACK_FAILED"
  | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  RIGHTS_UNVERIFIED: 403,
  RIGHTS_SUSPENDED: 403,
  RIGHTS_EXPIRED: 403,
  TERRITORY_BLOCKED: 403,
  SOURCE_UNAVAILABLE: 503,
  SOURCE_NOT_CONFIGURED: 409,
  SOURCE_CIRCUIT_OPEN: 503,
  NO_PLAYABLE_SOURCE: 404,
  RESOLUTION_FAILED: 502,
  SESSION_NOT_FOUND: 404,
  SESSION_EXPIRED: 410,
  REFRESH_UNSUPPORTED: 409,
  UPLOAD_INVALID: 400,
  PLAYBACK_FAILED: 502,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ErrorCode,
    message: string,
    opts?: { details?: unknown; retryAfterSeconds?: number; cause?: unknown },
  ) {
    super(message, { cause: opts?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.details = opts?.details;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/** Normalizes any thrown value into an AppError (used by adapters + services). */
export function normalizeError(e: unknown, fallbackCode: ErrorCode = "INTERNAL_ERROR"): AppError {
  if (isAppError(e)) return e;
  const msg = e instanceof Error ? e.message : String(e);
  return new AppError(fallbackCode, msg, { cause: e });
}
