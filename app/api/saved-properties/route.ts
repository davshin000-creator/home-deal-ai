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

  const payload = {
    user_id: user.id,
    address,
    country,
    city: property.city,
    state: property.state,
    listing_price: property.price,
    fair_value: property.fairValue,
    estimated_rent: property.estimatedRent,
    brain_score: property.brainScore,
    recommendation: property.recommendation,
    summary: property.summary,
    image_url: property.imageUrl ?? null,
    strengths: property.strengths,
    risks: property.risks,
  };

  const success = () => NextResponse.json({ success: true });
  const conflict = () => NextResponse.json(
    { error: "Saved property conflict. Please refresh and try again." },
    { status: 409 },
  );
  const failed = (stage: string, code?: string) => {
    console.error("saved_properties_write", stage, code ?? "UNKNOWN");
    return NextResponse.json(
      { error: "Could not save property." },
      { status: 500 },
    );
  };

  const findExisting = () => supabase
    .from("saved_properties")
    .select("id")
    .eq("user_id", user.id)
    .eq("country", country)
    .eq("address", address)
    .limit(2);

  const updateExisting = async (id: string | number) => {
    const { data, error } = await supabase
      .from("saved_properties")
      .update(payload)
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("country", country)
      .eq("address", address)
      .select("id");
    if (error) return failed("update", error.code);
    return data?.length === 1 ? success() : conflict();
  };

  const existing = await findExisting();
  if (existing.error) return failed("lookup", existing.error.code);
  const rows = existing.data ?? [];
  if (rows.length > 1) return conflict();
  if (rows.length === 1) return updateExisting(rows[0].id);

  const inserted = await supabase.from("saved_properties").insert(payload);
  if (!inserted.error) return success();
  if (inserted.error.code !== "23505") {
    return failed("insert", inserted.error.code);
  }

  // Another request may have inserted the same property meanwhile.
  const raced = await findExisting();
  if (raced.error) return failed("retry_lookup", raced.error.code);
  const racedRows = raced.data ?? [];
  return racedRows.length === 1 ? updateExisting(racedRows[0].id) : conflict();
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
