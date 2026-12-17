import { unstable_cache } from "next/cache";
import { parseLocalMarketCsv, type LocalMarketSnapshot } from "./local-market-v12p";

const source = "https://econdata.s3-us-west-2.amazonaws.com/Reports/Core/RDC_Inventory_Core_Metrics_Zip.csv";
const maximumBytes = 20 * 1024 * 1024;
let inFlight: Promise<LocalMarketSnapshot> | null = null;

async function downloadSnapshot(): Promise<LocalMarketSnapshot> {
  const response = await fetch(source, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000)
  });
  if (response.status !== 200 || !response.body) throw new Error("MARKET_SOURCE_UNAVAILABLE");
  const declared = Number(response.headers.get("content-length"));
  if (declared > maximumBytes) { await response.body.cancel(); throw new Error("MARKET_SOURCE_TOO_LARGE"); }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maximumBytes) { await reader.cancel(); throw new Error("MARKET_SOURCE_TOO_LARGE"); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const snapshot = parseLocalMarketCsv(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes), response.headers.get("last-modified") ?? ""
  );
  // Cache only the compact numeric lookup, never the multi-megabyte CSV body.
  if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 1_800_000) throw new Error("MARKET_CACHE_TOO_LARGE");
  return snapshot;
}

function sharedDownload() {
  if (!inFlight) {
    const pending = downloadSnapshot();
    inFlight = pending;
    void pending.then(
      () => { if (inFlight === pending) inFlight = null; },
      () => { if (inFlight === pending) inFlight = null; }
    );
  }
  return inFlight;
}

export const getLocalMarketSnapshot = unstable_cache(
  sharedDownload, ["local-market-v12p-csv-schema-1"], { revalidate: 21_600 }
);
