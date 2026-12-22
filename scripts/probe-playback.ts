import { ytmusicAdapter } from "../src/lib/sources/adapters/ytmusic";
import { saavnAdapter } from "../src/lib/sources/adapters/saavn";

async function main() {
  console.log("=== YT Music resolvePlayback (NJAv_7lHUIU = Kesariya) ===");
  const t0 = Date.now();
  try {
    const r = await ytmusicAdapter.resolvePlayback("NJAv_7lHUIU");
    console.log(`OK in ${Date.now() - t0}ms`, JSON.stringify({ kind: r.kind, url: r.url?.slice(0, 110), expiresAt: r.expiresAt, mimeType: r.mimeType, canRefresh: r.canRefresh }));
  } catch (e) {
    console.log(`FAILED in ${Date.now() - t0}ms:`, String(e).slice(0, 600));
  }
  console.log("=== Saavn resolvePlayback (KGfDrbWe = Kesariya) ===");
  const t1 = Date.now();
  try {
    const r = await saavnAdapter.resolvePlayback("KGfDrbWe");
    console.log(`OK in ${Date.now() - t1}ms`, JSON.stringify({ kind: r.kind, url: r.url?.slice(0, 110), mimeType: r.mimeType }));
  } catch (e) {
    console.log(`FAILED in ${Date.now() - t1}ms:`, String(e).slice(0, 600));
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
