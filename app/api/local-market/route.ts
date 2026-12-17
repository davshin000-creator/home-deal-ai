import { localMarketForZip } from "@/lib/real-estate/local-market-v12p";
import { getLocalMarketSnapshot } from "@/lib/real-estate/local-market-server-v12p";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const zip = params.get("zip") ?? "";
  if (!/^\d{5}$/.test(zip) || params.getAll("zip").length !== 1) {
    return Response.json({ status: "unavailable", zip }, {
      status: 400, headers: { "Cache-Control": "no-store" }
    });
  }
  try {
    const snapshot = await getLocalMarketSnapshot();
    // Evaluate age after the persistent cache lookup, on every request.
    const ready = localMarketForZip(snapshot, zip);
    return Response.json(ready ?? { status: "unavailable", zip }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json({ status: "unavailable", zip }, {
      status: 503, headers: { "Cache-Control": "no-store" }
    });
  }
}
