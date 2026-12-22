#!/usr/bin/env bun
// NOVARA — restore the packed binary assets from their base64 shards.
//
// The git repo carries the deploy-essential binaries as ASCII base64 shards
// under assets-b64/ (the sync transport is text-only). This script decodes
// each shard back to its real path and VERIFIES sha256 — a wrong byte fails
// loudly instead of shipping a corrupt font/wasm/icon.
//
// Idempotent: a target that already exists with the exact sha is skipped, so
// `bun install` (postinstall) can run this safely on every machine.
//
// Wired as: bun run assets:restore   (postinstall in package.json)
// Zero dependencies — node stdlib only, runs under bun or node >= 18.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";

const ROOT = join(import.meta.dir, "..");
const PACK = join(ROOT, "assets-b64");
const MANIFEST = join(PACK, "manifest.json");

if (!existsSync(MANIFEST)) {
  console.error("assets:restore FAILED — assets-b64/manifest.json missing (clone incomplete?)");
  process.exit(1);
}

const { assets } = JSON.parse(readFileSync(MANIFEST, "utf8")) as {
  assets: { path: string; sha256: string; bytes: number; shard: string }[];
};

let restored = 0;
let skipped = 0;
let failed = 0;

for (const a of assets) {
  const target = join(ROOT, a.path);

  // Idempotent fast path: already present and byte-exact.
  if (existsSync(target)) {
    const cur = createHash("sha256").update(readFileSync(target)).digest("hex");
    if (cur === a.sha256) {
      skipped++;
      continue;
    }
  }

  const shardPath = join(PACK, a.shard);
  if (!existsSync(shardPath)) {
    console.error(`assets:restore FAILED — shard missing: ${a.shard} (for ${a.path})`);
    failed++;
    continue;
  }

  const b64 = readFileSync(shardPath, "utf8").replace(/\s+/g, "");
  const buf = Buffer.from(b64, "base64");
  const hex = createHash("sha256").update(buf).digest("hex");

  if (hex !== a.sha256) {
    console.error(`assets:restore FAILED — sha mismatch for ${a.path}: expected ${a.sha256}, got ${hex}`);
    failed++;
    continue;
  }

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, buf);
  restored++;
}

console.log(`assets:restore — ${restored} restored, ${skipped} already byte-exact, ${failed} FAILED (${assets.length} total)`);
if (failed > 0) process.exit(1);
