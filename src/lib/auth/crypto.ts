// NOVARA — password hashing (scrypt) + token generation + AES-256-GCM helpers.
// Pure node:crypto — no third-party dependency. Server-only.

import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
  createCipheriv,
  createDecipheriv,
  hkdfSync,
} from "node:crypto";
import { DEV_FALLBACK_SECRET, MIN_SECRET_LENGTH, env } from "../env";

// ── Passwords ────────────────────────────────────────────────────────────────

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, n, r, p, saltB64, hashB64] = stored.split("$");
    if (scheme !== "scrypt") return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const actual = scryptSync(password.normalize("NFKC"), salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ── Session tokens ───────────────────────────────────────────────────────────

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// ── Generic secrets encryption (ConnectedAccount credentials at rest) ────────
//
// v2 (current): AES-256-GCM, key derived from NOVARA_AUTH_SECRET via
// HKDF-SHA256 with a per-ciphertext random salt. The secret is required to be
// cryptographically random (>= 32 chars), so HKDF is the appropriate KDF — a
// memory-hard KDF would add cost without security benefit for high-entropy
// input. Format: v2.<salt>.<iv>.<tag>.<ciphertext> (all base64).
//
// v1 (legacy, decrypt-only): key = SHA-256(authSecret), no salt. Kept ONLY so
// credentials written before D-26 remain readable; callers transparently
// upgrade them to v2 (see upgradeSecret / subsonic adapter lazy migration).
//
// Production without a valid NOVARA_AUTH_SECRET: encrypt/decrypt THROW.
// A predictable key is never used.

const SECRET_INFO = "novara:secret-encryption:v2";

/** Fail closed when no usable secret exists — never derive a predictable key. */
function assertUsableSecret(): Buffer {
  const secret = env.authSecret;
  if (env.isProd && (!secret || secret.length < MIN_SECRET_LENGTH)) {
    throw new Error(
      "NOVARA_AUTH_SECRET missing or too short in production — refusing to use a predictable encryption key.",
    );
  }
  return Buffer.from(secret ?? DEV_FALLBACK_SECRET, "utf8");
}

function deriveV2Key(secret: Buffer, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, salt, SECRET_INFO, 32));
}

export function encryptSecret(plaintext: string): string {
  const secret = assertUsableSecret();
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveV2Key(secret, salt), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2.${salt.toString("base64")}.${iv.toString("base64")}.${tag.toString("base64")}.${enc.toString("base64")}`;
}

/** Legacy v1 derivation, exactly as it existed before D-26. */
function legacyV1Key(): Buffer {
  return createHash("sha256").update(env.authSecret ?? "novara").digest();
}

let legacyHintLogged = false;

export function decryptSecret(ciphertext: string): string | null {
  try {
    const parts = ciphertext.split(".");
    if (parts[0] === "v2" && parts.length === 5) {
      const [, saltB64, ivB64, tagB64, dataB64] = parts;
      const key = deriveV2Key(assertUsableSecret(), Buffer.from(saltB64, "base64"));
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
      decipher.setAuthTag(Buffer.from(tagB64, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
    }
    if (parts[0] === "v1" && parts.length === 4) {
      assertUsableSecret(); // v1 must also fail closed in unconfigured production
      const [, ivB64, tagB64, dataB64] = parts;
      const decipher = createDecipheriv("aes-256-gcm", legacyV1Key(), Buffer.from(ivB64, "base64"));
      decipher.setAuthTag(Buffer.from(tagB64, "base64"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(dataB64, "base64")),
        decipher.final(),
      ]).toString("utf8");
      if (!legacyHintLogged) {
        legacyHintLogged = true;
        console.warn("[novara:security] legacy v1 secret decrypted — it will be upgraded to v2 on next use");
      }
      return plaintext;
    }
    return null;
  } catch {
    return null;
  }
}

export function isLegacySecret(ciphertext: string): boolean {
  return ciphertext.startsWith("v1.");
}

/**
 * Transparently re-encrypt a legacy (v1) ciphertext with the current v2
 * scheme. Returns the input unchanged when already v2, or null when
 * undecryptable (wrong key / tampered payload).
 */
export function upgradeSecret(ciphertext: string): string | null {
  if (!isLegacySecret(ciphertext)) return ciphertext;
  const plaintext = decryptSecret(ciphertext);
  if (plaintext === null) return null;
  try {
    return encryptSecret(plaintext);
  } catch {
    return null;
  }
}
