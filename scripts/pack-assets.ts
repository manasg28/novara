#!/usr/bin/env bun
// NOVARA — pack the deploy-essential binary assets into base64 shards.
//
// The GitHub sync transport carries UTF-8 text only (the plugin JSON transport
// mangles raw binary — D168 platform fact). But base64 IS text: this packer
// turns the small set of binaries a server deploy actually NEEDS into ASCII
// shards under assets-b64/ with a sha256-verified manifest, and
// scripts/decode-assets.ts restores them byte-exact at deploy time
// (wired as `bun run assets:restore`).
//
// Scope is deliberate — what a BUILD or first RUN needs, nothing more:
//   · src/fonts/*.woff2            — next/font/local imports; build FAILS without them
//   · src/app/{icon,apple-icon}.png — Next app-icon conventions
//   · public PWA set               — icons 192/512, apple-touch-icon, favicon.ico,
//                                    og-cover.png, apple-splash/*, covers/*
//   · public/wasm/*.wasm           — the Audio Intel analyzer (runtime-critical)
// The remaining binaries (QA screenshots, design process shots) stay
// artifact-only (public/delivery/ + GITHUB_SNAPSHOT.md) — 40 MB of process
// shots have no deploy value and would bloat the repo.
//
// Deterministic: same tree → same shards → same manifest (sorted paths,
// fixed shard names). Run again after changing any packed asset.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const PACK = join(ROOT, "assets-b64");

/** Expand a directory into its sorted file list. */
function dirFiles(rel: string): string[] {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .map((n) => `${rel}/${n}`)
    .filter((p) => existsSync(join(ROOT, p)))
    .sort();
}

// THE PACK LIST — every path a build or first run needs (order = priority).
const ESSENTIALS: string[] = [
  "src/fonts/inter-var.woff2", // BUILD-CRITICAL: next/font/local (layout.tsx)
  "src/fonts/inter-tight-var.woff2",
  "src/fonts/geist-mono-var.woff2",
  "src/app/icon.png",
  "src/app/apple-icon.png",
  "public/icons/icon-192.png",
  "public/icons/icon-512.png",
  "public/apple-touch-icon.png",
  "public/favicon.ico",
  "public/og-cover.png",
  "public/wasm/novara_audio_intel.wasm",
  ...dirFiles("public/apple-splash"),
  ...dirFiles("public/covers"),
];

/** Slugify a path into a stable shard filename. */
function shardName(path: string): string {
  return path.replace(/\//g, "__") + ".b64";
}

mkdirSync(PACK, { recursive: true });

const assets: { path: string; sha256: string; bytes: number; shard: string; shardBytes: number }[] = [];
let totalBin = 0;
let totalB64 = 0;

for (const rel of ESSENTIALS) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {
    console.error(`PACK SKIPPED (missing): ${rel}`);
    continue;
  }
  const buf = readFileSync(abs);
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const b64 = buf.toString("base64");
  const shard = shardName(rel);
  writeFileSync(join(PACK, shard), b64, { mode: 0o644 });
  assets.push({ path: rel, sha256, bytes: buf.length, shard, shardBytes: b64.length });
  totalBin += buf.length;
  totalB64 += b64.length;
}

writeFileSync(
  join(PACK, "manifest.json"),
  JSON.stringify({ version: 1, generatedFrom: "scripts/pack-assets.ts", assets }, null, 2) + "\n",
  { mode: 0o644 },
);

console.log(`packed ${assets.length} assets: ${totalBin} bytes bin -> ${totalB64} bytes b64 (${Math.round((totalB64 / totalBin) * 100)}%)`);
for (const a of assets) console.log(`  ${a.path}  ${a.bytes}B -> ${a.shard} (${a.shardBytes}B) sha ${a.sha256.slice(0, 12)}…`);
