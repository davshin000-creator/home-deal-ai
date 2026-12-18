import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  getCurrentUserProfile,
} from "@/lib/supabase/server";

function savedAnalysisUnavailable() {
  return NextResponse.json(
    {
      code: "SAVED_ANALYSIS_UNAVAILABLE",
      error: "Saved analysis is temporarily unavailable. Please try again shortly.",
    },
    { status: 503, headers: { "Cache-Control": "private, no-store" } }
  );
}

// Read the stored detailed report without consuming analysis usage.
export async function GET(request: Request) {
  try {
    const { user } = await getCurrentUserProfile();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const url = new URL(request.url);
    const address = (url.searchParams.get("address") ?? "").trim();

    if (!address || address.length > 500) {
      return NextResponse.json(
        { error: "A valid address is required." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const admin = createSupabaseAdminClient();

    // Full reports and price evidence live in deal_history, scoped to their owner.
    const deal = await admin
      .from("deal_history")
      .select("result_json, created_at")
      .eq("user_id", user.id)
      .eq("address", address)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (deal.error) {
      return savedAnalysisUnavailable();
    }

    const saved = deal.data?.result_json;

    if (
      saved &&
      typeof saved === "object" &&
      !Array.isArray(saved) &&
      typeof saved.address === "string" &&
      typeof saved.fair_value === "number"
    ) {
      return NextResponse.json(
        {
          analysis: saved,
          source: "deal_history",
          saved_at: deal.data?.created_at ?? null,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return NextResponse.json(
      {
        code: "NO_SAVED_ANALYSIS",
        error: "No previous detailed analysis was found for this address.",
      },
      { status: 404, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    return savedAnalysisUnavailable();
  }
}
