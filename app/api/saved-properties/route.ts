import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  getCurrentUserProfile,
} from "@/lib/supabase/server";
import { getRealEstateCountryConfig } from "@/lib/real-estate/global/country-config";

export async function GET() {
  const { user } = await getCurrentUserProfile();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in." },
      { status: 401 }
    );
  }

  const supabase = createSupabaseAdminClient();

  const { data, error } = await supabase
    .from("saved_properties")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);

    return NextResponse.json(
      { error: "Could not load saved properties." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    properties: data ?? [],
  });
}

export async function POST(request: Request) {
  const { user } = await getCurrentUserProfile();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in." },
      { status: 401 }
    );
  }

  const property = await request.json().catch(() => null);
  if (!property || typeof property.address !== "string" || !property.address.trim()) {
    return NextResponse.json({ error: "Property address is required." }, { status: 400 });
  }
  const address = property.address.trim();

  const requestedCountry = String(
    property.country || "US",
  ).toUpperCase();

  if (
    requestedCountry !== "US" &&
    requestedCountry !== "CA" &&
    requestedCountry !== "KR"
  ) {
    return NextResponse.json(
      { error: "Unsupported real estate country." },
      { status: 400 }
    );
  }

  const country =
    getRealEstateCountryConfig(
      requestedCountry,
    ).code;

  const supabase = createSupabaseAdminClient();

  const listingSummary = "Saved sale listing. Detailed value analysis has not been requested.";
  const text = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined;
  const number = (value: unknown) => {
    if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) {
      value = Number(value);
    }
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value : undefined;
  };
  const positive = (value: unknown) => {
    const n = number(value);
    return n !== undefined && n > 0 ? n : undefined;
  };
  const price = positive(property.price);
  const fairValue = positive(property.fairValue);
  const estimatedRent = positive(property.estimatedRent);
  const score = number(property.brainScore);
  const brainScore = score !== undefined && score <= 100 ? Math.round(score) : undefined;
  const recommendation = text(property.recommendation);
  const summary = text(property.summary);
  const listingOnly = property.saveMode === "listing" || summary === listingSummary ||
    (fairValue === undefined && estimatedRent === undefined && brainScore === undefined);
  const city = text(property.city);
  const state = text(property.state);
  const image = text(property.imageUrl);
  const metadata = {
    ...(city !== undefined ? { city } : {}),
    ...(state !== undefined ? { state } : {}),
    ...(price !== undefined ? { listing_price: price } : {}),
    ...(image !== undefined ? { image_url: image } : {}),
  };
  const analysis = listingOnly ? {} : {
    ...(fairValue !== undefined ? { fair_value: fairValue } : {}),
    ...(estimatedRent !== undefined ? { estimated_rent: estimatedRent } : {}),
    ...(brainScore !== undefined ? { brain_score: brainScore } : {}),
    ...(recommendation !== undefined ? { recommendation } : {}),
    ...(summary !== undefined ? { summary } : {}),
    ...(Array.isArray(property.strengths) && property.strengths.length ? { strengths: property.strengths } : {}),
    ...(Array.isArray(property.risks) && property.risks.length ? { risks: property.risks } : {}),
  };
  // Existing schema defaults are placeholders for unavailable analysis, not estimates.
  const insertPayload = {
    user_id: user.id, address, country,
    listing_price: 0, fair_value: 0, estimated_rent: 0, brain_score: 0,
    recommendation: "WAIT", strengths: [], risks: [],
    summary: listingOnly ? listingSummary : (summary ?? null),
    ...metadata, ...analysis,
  };
  const success = () => NextResponse.json({ success: true }, {
    headers: { "x-nestrova-saved-version": "12z" },
  });
  const conflict = () => NextResponse.json(
    { error: "Saved property conflict. Please refresh and try again." },
    { status: 409 },
  );
  const failed = (stage: string, error: { code?: string; message?: string }) => {
    const column = /^null value in column "([a-z_][a-z0-9_]*)"/.exec(error.message ?? "")?.[1];
    console.error("saved_properties_write_v12z", stage, error.code ?? "UNKNOWN", column ?? "-");
    return NextResponse.json({ error: "Could not save property." }, { status: 500 });
  };
  // Match the observed database uniqueness key; never merge across countries.
  const findExisting = () => supabase.from("saved_properties").select("id,country")
    .eq("user_id", user.id).eq("address", address).limit(2);
  const updateExisting = async (row: { id: string | number; country: string }) => {
    if (row.country !== country) return conflict();
    // Saving a search result twice must not erase a completed analysis.
    if (listingOnly) return success();
    const { data, error } = await supabase.from("saved_properties")
      .update({ ...metadata, ...analysis })
      .eq("id", row.id).eq("user_id", user.id).eq("country", country).eq("address", address)
      .select("id");
    if (error) return failed("update", error);
    return data?.length === 1 ? success() : conflict();
  };
  const existing = await findExisting();
  if (existing.error) return failed("lookup", existing.error);
  const rows = existing.data ?? [];
  if (rows.length > 1) return conflict();
  if (rows.length === 1) return updateExisting(rows[0]);
  const inserted = await supabase.from("saved_properties").insert(insertPayload);
  if (!inserted.error) return success();
  if (inserted.error.code !== "23505") return failed("insert", inserted.error);
  // Recover once if a concurrent request inserted the same property.
  const raced = await findExisting();
  if (raced.error) return failed("retry_lookup", raced.error);
  const racedRows = raced.data ?? [];
  return racedRows.length === 1 ? updateExisting(racedRows[0]) : conflict();
}

export async function DELETE(request: Request) {
  const { user } = await getCurrentUserProfile();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in." },
      { status: 401 }
    );
  }

  const { id } = await request.json();

  if (!id) {
    return NextResponse.json(
      { error: "Property id is required." },
      { status: 400 }
    );
  }

  const supabase = createSupabaseAdminClient();

  const { error } = await supabase
    .from("saved_properties")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    console.error(error);

    return NextResponse.json(
      { error: "Could not delete property." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
  });
}
