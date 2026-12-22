// D185 — THE RESURRECTION GUARD PINS.
//
// Four cron agent-turn commits (d0e1982, 10fcac4, cc078bf and the older
// 618f72a) re-introduced removed work: the Mixroom routes (~66 files), the
// Vibe view, a stale public/manifest.webmanifest, the red BrandSprite
// crest and the red --tint defaults, plus the dead shadcn scaffold. D185
// stops the resurrection at the scheduler (the foreign 15-minute
// git-add-A committer is deleted; the guardian keepalive runs
// scripts/no-resurrection-guard.sh) and at the repo — THIS suite. Every
// law below fails the build if a cron turn ever re-introduces the work.
//
// All filesystem/pure pins — no network, no DB (the t11/t21 convention).

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SRC = join(ROOT, "src");
const PUBLIC = join(ROOT, "public");

/** Walk a directory, returning every file path below it. */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

// ── THE REMOVED WORK STAYS REMOVED ──────────────────────────────────────────

describe("D185 — removed routes/files may never exist again", () => {
  const removedPaths = [
    "src/app/mixroom",
    "src/app/vibe",
    "src/lib/mixroom",
    "src/lib/vibe",
    "src/components/mixroom",
    "src/components/vibe",
    "src/app/api/v1/mixroom",
    "src/app/api/v1/vibe",
    // The stale static manifest whose existence made Next 500 the manifest
    // route (t21 D1 pins the same file — pinned here too so a cron turn
    // resurrecting it fails THIS suite even if t21 is edited).
    "public/manifest.webmanifest",
  ];
  for (const p of removedPaths) {
    test(`${p} does not exist`, () => {
      expect(existsSync(join(ROOT, p))).toBe(false);
    });
  }
});

describe("D185 — zero live mixroom/vibe references in src/", () => {
  test("no source file names mixroom or vibe (case-insensitive)", () => {
    const offenders = walk(SRC).filter((f) => {
      const raw = readFileSync(f, "utf8");
      return /mixroom|vibe/i.test(raw);
    });
    // The words may exist ONLY in this guard suite (naming what is banned).
    const legal = offenders.filter((f) => f.includes("tests/") || f.includes("d185"));
    expect(legal.length).toBe(offenders.length);
    expect(offenders.filter((f) => !legal.includes(f))).toEqual([]);
  });

  test("the guard script itself names them (it is the purge list)", () => {
    const guard = readFileSync(join(ROOT, "scripts", "no-resurrection-guard.sh"), "utf8");
    expect(guard).toContain("src/app/mixroom");
    expect(guard).toContain("src/app/api/v1/vibe");
    // ...and it is executable, so the guardian keepalive can actually run it.
    expect(statSync(join(ROOT, "scripts", "no-resurrection-guard.sh")).mode & 0o111).not.toBe(0);
  });
});

describe("D185 — the dead shadcn scaffold stays dead", () => {
  const scaffold = [
    "src/components/ui/calendar.tsx",
    "src/components/ui/carousel.tsx",
    "src/components/ui/chart.tsx",
    "src/components/ui/command.tsx",
    "src/components/ui/form.tsx",
    "src/components/ui/resizable.tsx",
    "src/components/ui/toast.tsx",
    "src/components/ui/toaster.tsx",
    "src/hooks/use-toast.ts",
  ];
  for (const p of scaffold) {
    test(`${p} does not exist (its return breaks the build)`, () => {
      expect(existsSync(join(ROOT, p))).toBe(false);
    });
  }
});

// ── THE PLATINUM IDENTITY (red may never return) ────────────────────────────

describe("D185 — the platinum identity: retired red brand hex stays retired", () => {
  const RED = /#d8123c|#ff2d55|#ff8a9c/i;

  test("no retired red hex anywhere in src/", () => {
    const offenders = walk(SRC).filter((f) => RED.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  test("no retired red hex anywhere in public/ (sw.js offline dot included)", () => {
    const offenders = walk(PUBLIC).filter((f) => RED.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  test("--tint defaults are the platinum pair, never red", () => {
    const css = readFileSync(join(SRC, "styles", "tokens.css"), "utf8");
    // :root (dark default) — white-platinum fill, black ink.
    expect(css).toMatch(/--tint:\s*#ffffff/i);
    expect(css).toMatch(/--tint-ink:\s*#0a0a0a/i);
    // Light pose — ink-black fill, white ink.
    expect(css).toMatch(/--tint:\s*#0a0a0a/i);
    expect(css).toMatch(/--tint-ink:\s*#ffffff/i);
    expect(RED.test(css)).toBe(false);
  });

  test("the UI theme registry ships exactly ONE theme (noir) — no red accent option", () => {
    const src = readFileSync(join(SRC, "lib", "ui-theme.ts"), "utf8");
    expect(src).toContain('id: "noir"');
    // A red theme option re-introduced by a cron turn fails here.
    expect(/id:\s*"red"|id:\s*"crimson"|id:\s*"rose"/i.test(src)).toBe(false);
    expect(RED.test(src)).toBe(false);
  });

  test("the BrandSprite crest is the platinum gradient", () => {
    const shell = readFileSync(join(SRC, "components", "layout", "app-shell.tsx"), "utf8");
    // D186 refined the ramp (brighter tip, stronger violet sheen) — the LAW
    // is unchanged: the platinum crest, never red. Both pose gradients must
    // be present (dark platinum + light ink), and the ink pose must NOT
    // regress to a red family.
    expect(shell).toContain("#FAFAFC");
    expect(shell).toContain("#E9E6F0");
    expect(shell).toContain("#B9A8E8");
    expect(shell).toContain("novara-brand-crest-ink");
    expect(RED.test(shell)).toBe(false);
  });

  test("the service worker offline dot is white and the cache version is r3+", () => {
    const sw = readFileSync(join(PUBLIC, "sw.js"), "utf8");
    expect(sw).toMatch(/background:\s*#ffffff/i);
    const v = /const VERSION = "([^"]+)"/.exec(sw)?.[1] ?? "";
    // r3 is the D184 floor; a cron turn rolling it BACK to r2 fails here.
    const rev = /r(\d+)$/.exec(v)?.[1] ?? "0";
    expect(Number(rev)).toBeGreaterThanOrEqual(3);
    expect(RED.test(sw)).toBe(false);
  });
});

// ── THE GUARD'S OWN WIRING ──────────────────────────────────────────────────

describe("D185 — the scheduler cannot resurrect silently", () => {
  test("no-resurrection-guard.sh purges exactly the removed paths", () => {
    const guard = readFileSync(join(ROOT, "scripts", "no-resurrection-guard.sh"), "utf8");
    for (const p of [
      "src/app/mixroom",
      "src/components/mixroom",
      "src/app/api/v1/mixroom",
      "src/app/api/v1/vibe",
      "public/manifest.webmanifest",
      "src/components/ui/calendar.tsx",
    ]) {
      expect(guard).toContain(`"${p}"`);
    }
    // THE TARGETED-COMMIT LAW: the guard stages ONLY the purged paths —
    // a `git add -A` inside the guard would be the very race it exists to
    // prevent (cron commit cc078bf snapshotted mid-session work).
    expect(guard).toContain('git add -- "${staged[@]}"');
    // Executable lines only — the header comment documents the prohibition.
    const exec = guard
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    expect(exec).not.toMatch(/git add -A|git add \.\s/);
    expect(exec).not.toMatch(/git push|git reset/);
    expect(guard).toContain("next build"); // the build-in-flight skip
  });
});
