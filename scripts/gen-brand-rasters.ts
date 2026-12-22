/**
 * NOVARA — D184 THE PLATINUM REBRAND raster generator.
 * Renders every brand raster from public/icon.svg (the single source):
 *   icons/icon-512.png, icons/icon-192.png (PWA manifest, any + maskable),
 *   public/apple-touch-icon.png (180), src/app/apple-icon.png (180),
 *   src/app/icon.png (64), public/og-cover.png (1200x630 share card).
 * favicon.ico is rebuilt separately by scripts/build-favicon-ico.ts from
 * the canonical 512. Run: bun run scripts/gen-brand-rasters.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(__dirname, "..");
const SVG = path.join(ROOT, "public", "icon.svg");

async function renderPng(size: number, out: string): Promise<void> {
  const png = await sharp(SVG, { density: 384 }).resize(size, size, { fit: "cover" }).png().toBuffer();
  writeFileSync(out, png);
  console.log("wrote", path.relative(ROOT, out), `${size}x${size}`);
}

async function main(): Promise<void> {
  const svg = readFileSync(SVG, "utf-8");

  await renderPng(512, path.join(ROOT, "public", "icons", "icon-512.png"));
  await renderPng(192, path.join(ROOT, "public", "icons", "icon-192.png"));
  await renderPng(180, path.join(ROOT, "public", "apple-touch-icon.png"));
  await renderPng(180, path.join(ROOT, "src", "app", "apple-icon.png"));
  await renderPng(64, path.join(ROOT, "src", "app", "icon.png"));

  // The share card: full-bleed black, the mark left, the wordmark beside it —
  // the same platinum identity, one quiet composition. D186: the N redraw —
  // two equal stems joined by one rounded diagonal (public/icon.svg is the
  // single source; this embeds the same geometry in the card's own canvas).
  const og = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#000000"/>
  <defs>
    <linearGradient id="crest" x1="150" y1="400" x2="380" y2="90" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FAFAFC"/>
      <stop offset="0.45" stop-color="#E9E6F0"/>
      <stop offset="1" stop-color="#B9A8E8"/>
    </linearGradient>
  </defs>
  <g transform="translate(300 315) scale(0.72) translate(-256 -256)">
    <rect width="512" height="512" fill="none"/>
    <path d="M160 398 L160 150 C160 124 180 114 200 130 L312 354 C330 390 352 388 352 362 L352 114"
          fill="none" stroke="url(#crest)" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M104 206 L104 306" stroke="#E8E7ED" stroke-width="30" stroke-linecap="round" opacity="0.9"/>
    <path d="M64 232 L64 280" stroke="#DCD5EE" stroke-width="24" stroke-linecap="round" opacity="0.65"/>
    <path d="M408 206 L408 306" stroke="#DCD5EE" stroke-width="30" stroke-linecap="round" opacity="0.9"/>
    <path d="M448 232 L448 280" stroke="#CFC2EE" stroke-width="24" stroke-linecap="round" opacity="0.65"/>
  </g>
  <text x="480" y="352" font-family="Helvetica, Arial, sans-serif" font-size="96" font-weight="300" fill="#F4F4F6" letter-spacing="34">NOVARA</text>
  <text x="486" y="410" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="300" fill="#8a8a8f" letter-spacing="6">Every song. One instrument.</text>
</svg>`;
  const ogPng = await sharp(Buffer.from(og)).png().toBuffer();
  writeFileSync(path.join(ROOT, "public", "og-cover.png"), ogPng);
  console.log("wrote public/og-cover.png 1200x630");
}

void main();
