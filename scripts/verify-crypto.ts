/// <reference types="bun-types" />
// NOVARA D-26 — encryption/decryption verification harness.
// Run: bun scripts/verify-crypto.ts
// Verifies the v2 secret-encryption scheme, legacy v1 migration, tamper
// detection, password hashing, session tokens, and the production fail-closed
// guard — without touching the real database.

import { spawnSync } from "bun";
import { tmpdir } from "node:os";
import {
  encryptSecret,
  decryptSecret,
  isLegacySecret,
  upgradeSecret,
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
} from "../src/lib/auth/crypto";
import { createCipheriv, createHash, randomBytes } from "node:crypto";

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  console.log("NOVARA crypto verification (dev-mode secret)");
  console.log("──────────────────────────────────────────────");

  // 1. v2 roundtrip
  const secret = "subsonic-password-пример-パスワード-🔐"; // unicode + emoji on purpose
  const ct = encryptSecret(secret);
  check("v2 roundtrip (unicode plaintext)", decryptSecret(ct) === secret);
  check("v2 format prefix", ct.startsWith("v2.") === true);
  check("v2 randomized (unique ciphertexts)", encryptSecret(secret) !== ct);
  check("legacy detection on fresh ciphertext", isLegacySecret(ct) === false);

  // 2. Tamper detection (AES-256-GCM auth tag)
  const parts = ct.split(".");
  const tamperedData = Buffer.from(parts[4], "base64");
  tamperedData[0] ^= 0xff;
  const tampered = ["v2", parts[1], parts[2], parts[3], tamperedData.toString("base64")].join(".");
  check("tamper detection (GCM tag)", decryptSecret(tampered) === null);
  check("garbage input → null", decryptSecret("not-a-secret") === null);
  check("empty input → null", decryptSecret("") === null);

  // 3. Legacy v1 compatibility — replicate the pre-D-26 encryption exactly:
  //    key = sha256(authSecret), no salt; payload v1.<iv>.<tag>.<data>
  const legacyKey = createHash("sha256")
    .update(process.env.NOVARA_AUTH_SECRET ?? "novara-dev-secret-do-not-use-in-production")
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", legacyKey, iv);
  const enc = Buffer.concat([cipher.update("legacy-password-123", "utf8"), cipher.final()]);
  const legacyCt = `v1.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
  check("legacy v1 decrypt", decryptSecret(legacyCt) === "legacy-password-123");
  const upgraded = upgradeSecret(legacyCt);
  check("legacy → v2 upgrade re-encrypts", upgraded !== null && upgraded.startsWith("v2."));
  check("upgraded ciphertext decrypts", upgraded !== null && decryptSecret(upgraded) === "legacy-password-123");
  check("upgrade is idempotent (v2 in → same out)", upgraded !== null && upgradeSecret(upgraded) === upgraded);

  // 4. Password hashing (scrypt)
  const hash = hashPassword("correct horse battery staple");
  check("password verify (correct)", verifyPassword("correct horse battery staple", hash) === true);
  check("password verify (wrong)", verifyPassword("incorrect horse", hash) === false);
  check("password hash salted", hashPassword("x") !== hashPassword("x"));
  check("password scheme marker", hash.startsWith("scrypt$"));

  // 5. Session tokens
  const token = generateSessionToken();
  check("session token is 32-byte base64url", Buffer.from(token, "base64url").length === 32);
  check("token hash is sha256 hex", /^[a-f0-9]{64}$/.test(hashToken(token)));
  check("token hash deterministic", hashToken(token) === hashToken(token));

  // 6. Production fail-closed guard — subprocess with NODE_ENV=production and
  //    NO NOVARA_AUTH_SECRET: encrypt must throw loudly, and decrypt must
  //    return null EVEN for data encrypted with the old predictable "novara"
  //    key (the pre-D-26 insecure default).
  const probe = `
    const { createCipheriv, createHash, randomBytes } = await import("node:crypto");
    const m = await import("${import.meta.dir}/../src/lib/auth/crypto");
    try { m.encryptSecret("x"); console.log("NO_THROW"); }
    catch { console.log("THREW"); }
    const k = createHash("sha256").update("novara").digest();
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", k, iv);
    const enc = Buffer.concat([c.update("topsecret", "utf8"), c.final()]);
    const ct = "v1." + iv.toString("base64") + "." + c.getAuthTag().toString("base64") + "." + enc.toString("base64");
    console.log(m.decryptSecret(ct) === null ? "NULL" : "LEAKED");
  `;
  // cwd outside the project: bun auto-loads .env from the cwd, which would leak
  // NOVARA_AUTH_SECRET into the "no secret" probe and false-negative the guard.
  const proc = spawnSync(["bun", "-e", probe], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NODE_ENV: "production" },
  });
  const out = proc.stdout.toString().trim().split("\n");
  check("prod without secret: encrypt throws", out[0] === "THREW", `got: ${out[0]}`);
  check("prod without secret: old-key ciphertext unrecoverable", out[1] === "NULL", `got: ${out[1]}`);

  // 7. Production with a valid 48-char secret: v2 works, v1 (old-key) fails closed
  const probe2 = `
    const m = await import("${import.meta.dir}/../src/lib/auth/crypto");
    const ct = m.encryptSecret("prod-secret-roundtrip");
    console.log(ct.startsWith("v2.") ? "V2" : "BAD");
    console.log(m.decryptSecret(ct) === "prod-secret-roundtrip" ? "OK" : "BAD");
  `;
  const proc2 = spawnSync(["bun", "-e", probe2], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NODE_ENV: "production",
      NOVARA_AUTH_SECRET: "prod-secret-0123456789abcdef0123456789abcdef0123456789",
    },
  });
  const out2 = proc2.stdout.toString().trim().split("\n");
  check("prod with valid secret: v2 encrypt", out2[0] === "V2", `got: ${out2[0]}`);
  check("prod with valid secret: roundtrip", out2[1] === "OK", `got: ${out2[1]}`);

  console.log("──────────────────────────────────────────────");
  console.log(`RESULT: ${fail === 0 ? "PASS" : "FAIL"} — ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
