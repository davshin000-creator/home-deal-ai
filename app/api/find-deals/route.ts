import { NextResponse } from "next/server";
import { parseListingFilters, sameListingFilters, type ListingFilters } from "@/lib/real-estate/listing-filters";
import { parseListingLocation, type ListingLocation } from "@/lib/real-estate/listing-location";
import { getCurrentUserProfile } from "@/lib/supabase/server";
import { prepareGuestBrowseV16 } from "@/lib/real-estate/guest-browse-v16";

const HOME_DEAL_API_URL =
  process.env.HOME_DEAL_API_URL ||
  "https://home-deal-api.onrender.com";

const INTERNAL_API_KEY =
  process.env.NESTROVA_INTERNAL_API_KEY;

export async function POST(request: Request) {
  const requestStartedAt = Date.now();

  try {
    const profileStartedAt = Date.now();

    const { user, isPro } = await getCurrentUserProfile();

    const profileMs =
      Date.now() - profileStartedAt;

    console.log(
      "[FIND_DEALS_PROXY_PROFILE]",
      {
        profile_ms: profileMs,
      }
    );

    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ detail: "Invalid search request." }, { status: 400 });
    }

    const browse = body.mode === "browse";

    if (!user && (!browse || body.page_offset !== 0 ||
        body.expected_page_size !== undefined || body.map_bounds != null ||
        body.property_address !== undefined ||
        (body.listing_filters !== undefined &&
          (!body.listing_filters || typeof body.listing_filters !== "object" ||
            Array.isArray(body.listing_filters) || Object.keys(body.listing_filters).length !== 0)))) {
      return NextResponse.json({
        detail: "Sign in free for address, map, advanced filters, or additional listing pages.",
        requires_signup: true
      }, { status: 401 });
    }

    if (browse && !INTERNAL_API_KEY?.trim()) {
      return NextResponse.json(
        { detail: "Listing search is not configured." },
        { status: 503 }
      );
    }

    const paged = browse && body.page_offset !== undefined;
    if (paged && (!Number.isSafeInteger(body.page_offset) || body.page_offset < 0 || body.page_offset > 75 ||
        (body.expected_page_size !== undefined && ![10,25].includes(body.expected_page_size)))) {
      return NextResponse.json({ detail: "Invalid listing page." }, { status: 400 });
    }
    const area = browse && body.map_bounds != null;

    let bounds: Record<string, number> | undefined;

    if (area) {
      const v = body.map_bounds;

      if (!v || typeof v !== "object" || Array.isArray(v) ||
          !["south", "west", "north", "east"].every(k =>
            typeof v[k] === "number" && Number.isFinite(v[k])
          )) {
        return NextResponse.json(
          { detail: "Invalid map bounds." },
          { status: 400 }
        );
      }

      bounds = {
        south: v.south,
        west: v.west,
        north: v.north,
        east: v.east
      };
    }

    const hasZip = body.zip_code !== undefined;
    const hasAddress = body.property_address !== undefined;

    let location: ListingLocation | null = null;

    if (hasZip || hasAddress) {
      if (!paged || area || hasZip === hasAddress) {
        return NextResponse.json(
          { detail: "Invalid listing search location." },
          { status: 400 }
        );
      }

      const value = hasZip ? body.zip_code : body.property_address;

      location = typeof value === "string"
        ? parseListingLocation(value)
        : null;

      if (
        !location ||
        location.kind !== (hasZip ? "zip" : "address")
      ) {
        return NextResponse.json(
          { detail: "Enter a valid ZIP code or complete US property address." },
          { status: 400 }
        );
      }
    }

    const city = area ? "Map area" : location?.city ?? String(body.city || "").trim();
    const state = area ? "US" : location?.state ?? String(body.state || "").trim().toUpperCase();

    const maxPrice = Number(body.max_price);

    if (!city) {
      return NextResponse.json(
        { detail: "City is required." },
        { status: 400 }
      );
    }

    if (!state) {
      return NextResponse.json(
        { detail: "State is required." },
        { status: 400 }
      );
    }

    if (
      browse
        ? typeof body.max_price !== "number" || !Number.isSafeInteger(maxPrice) || maxPrice < 0
        : !Number.isFinite(maxPrice) || maxPrice <= 0
    ) {
      return NextResponse.json(
        {
          detail: "Please enter a valid max price.",
        },
        { status: 400 }
      );
    }

    let filters: ListingFilters = {};

    if (body.listing_filters !== undefined) {

      if (!paged) {
        return NextResponse.json(
          { detail: "Advanced filters require paged listing search." },
          { status: 400 }
        );
      }

      try {
        filters = parseListingFilters(body.listing_filters, maxPrice);
      } catch (error) {
        return NextResponse.json(
          { detail: error instanceof Error ? error.message : "Invalid filters." },
          { status: 400 }
        );
      }
    }

    const hasFilters = Object.keys(filters).length > 0;
    let guestKey: string | null = null;

    if (!user) {
      if (!hasZip && (typeof body.city !== "string" ||
          typeof body.state !== "string" || city.length > 100 ||
          !/^[A-Z]{2}$/.test(state) || !parseListingLocation(city + ", " + state))) {
        return NextResponse.json({
          detail: "Enter a valid city and state or ZIP code."
        }, { status: 400 });
      }

      const slot = prepareGuestBrowseV16(request);

      if (!slot.ok) {
        return NextResponse.json({
          detail: slot.detail,
          requires_signup: slot.status === 401 || slot.status === 429
        }, { status: slot.status });
      }
      guestKey = slot.guestKey;
    }

    const backendStartedAt = Date.now();

    const response = await fetch(
      `${HOME_DEAL_API_URL}${guestKey ? "/find-deals/guest-preview" : paged ? "/find-deals/browse-page" : area ? "/find-deals/browse-area" : browse ? "/find-deals/browse" : "/find-deals"}`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",

          ...(INTERNAL_API_KEY
            ? {
                "X-Nestrova-Internal-Key":
                  INTERNAL_API_KEY,
              }
            : {}),
        },

        body: JSON.stringify(guestKey ? {
          city,
          state,
          max_price: maxPrice,
          ...(location?.zip_code ? { zip_code: location.zip_code } : {}),
          guest_key: guestKey,
        } : {
          city,
          state,

          max_price: maxPrice,
          ...(hasFilters ? { listing_filters: filters } : {}),
          ...(bounds ? { map_bounds: bounds } : {}),
          ...(location?.zip_code ? { zip_code: location.zip_code } : {}),
          ...(location?.property_address ? { property_address: location.property_address } : {}),
          ...(paged ? { page_offset: body.page_offset, expected_page_size: body.expected_page_size } : {}),

          limit: Number(body.limit || 20),

          user_id: user?.id ?? null,

          is_pro: user ? isPro : false,
        }),

        cache: "no-store",
        ...(guestKey ? { redirect: "error" as const } : {}),
      }
    );

    const data =
      await response.json().catch(() => ({}));

    const backendMs =
      Date.now() - backendStartedAt;

    console.log(
      "[FIND_DEALS_PROXY_BACKEND]",
      {
        backend_ms: backendMs,
        status: response.status,
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        data,
        { status: response.status }
      );
    }

    console.log(
      "[FIND_DEALS_PROXY_TOTAL]",
      {
        total_ms:
          Date.now() - requestStartedAt,
      }
    );

    if (guestKey && (
      data.guest_preview !== true ||
      data.plan !== "free" ||
      !Array.isArray(data.deals) ||
      data.deals.length > 10 ||
      data.pagination?.page_size !== 10
    )) {
      return NextResponse.json({
        detail: "Guest listing preview is unavailable."
      }, { status: 502 });
    }

    if (hasFilters && !sameListingFilters(data.listing_filters, filters)) {
      return NextResponse.json(
        { detail: "Advanced search is not available or the filter response is invalid." },
        { status: 502 }
      );
    }

    if (browse && (data.mode !== "browse" || !Array.isArray(data.deals) || (area && data.search_scope !== "viewport") || (paged && data.pagination?.offset !== body.page_offset) ||
      (location && (
        data.search_scope !== location.kind ||
        data.location_value !== (location.zip_code ?? location.property_address)
      )))) {
      return NextResponse.json(
        { detail: "Listing search upgrade is not available." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ...data,

      is_guest: !user,
      server_verified_pro: user ? isPro : false,

      plan: user && isPro
        ? "pro"
        : "free",
    });
  } catch (error) {
    console.error(
      "secure find-deals proxy failed:",
      error
    );

    return NextResponse.json(
      {
        detail:
          "Find deals request failed.",
      },
      { status: 500 }
    );
  }
}
