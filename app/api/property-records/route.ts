import { NextResponse } from "next/server";
import { getCurrentUserProfile } from "@/lib/supabase/server";
import { parseListingLocation } from "@/lib/real-estate/listing-location";

const API =
  process.env.HOME_DEAL_API_URL ||
  "https://home-deal-api.onrender.com";

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(request: Request) {

  try {

    const {user, isPro} = await getCurrentUserProfile();

    if (!user) {
      return reply({detail:"Please sign in."}, 401);
    }

    const key = process.env.NESTROVA_INTERNAL_API_KEY;

    if (!key?.trim()) {
      return reply({detail:"Property records are unavailable."},503);
    }

    const raw = await request.json().catch(() => null);

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return reply({detail:"Invalid property record request."},400);
    }

    const place = typeof raw.address === "string"
      ? parseListingLocation(raw.address)
      : null;

    const pid = raw.property_id;
    const mode = raw.mode;

    if (
      place?.kind !== "address" ||
      !place.property_address ||
      typeof pid !== "string" ||
      !pid.length || pid.length > 400 ||
      pid !== pid.trim() ||
      pid === "." || pid === ".." ||
      /[\u0000-\u001f\u007f/\\%]/.test(pid) ||
      !["cached","full"].includes(mode)
    ) {
      return reply({detail:"Invalid property record request."},400);
    }

    const response = await fetch(`${API}/property-records`, {
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "X-Nestrova-Internal-Key":key
      },
      body:JSON.stringify({
        address:place.property_address,
        property_id:pid,
        mode,
        user_id:user.id,
        is_pro:isPro === true
      }),
      redirect:"error",
      cache:"no-store"
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      return reply({
        detail:typeof data?.detail === "string"
          ? data.detail
          : "Property records could not be loaded."
      },response.status);
    }

    if (
      !data ||
      data.property_id !== pid ||
      data.address !== place.property_address ||
      data.currency !== "USD" ||
      !["record","cached_sale","missing"].includes(data.kind) ||
      !Array.isArray(data.sale_history)
    ) {
      return reply({detail:"Property record identity was not verified."},502);
    }

    return reply({
      kind:data.kind,
      currency:data.currency,
      address:data.address,
      property_id:data.property_id,
      source:data.source,
      reason:data.reason,
      fetched_at:data.fetched_at,
      sale_history:data.sale_history,
      facts:data.facts,
      cache_status:data.cache_status,
      conflicting_sale_dates_omitted:
        data.conflicting_sale_dates_omitted === true,
      usage_charged:data.usage_charged === true
    });

  } catch {
    return reply({detail:"Property records are unavailable."},502);
  }
}
