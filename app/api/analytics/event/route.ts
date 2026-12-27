import { NextResponse } from "next/server";
import {
  ANALYTICS_COOKIE_V18,
  buildAnalyticsSessionV18
} from "@/lib/analytics/session-v18";
import { createSupabaseAdminClient, getCurrentUserProfile } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const { user } = await getCurrentUserProfile();
    const body = await request.json();
    const eventName = String(body.event_name || "").trim();

    if (!eventName) {
      return NextResponse.json({ ok: false, error: "event_name is required." }, { status: 400 });
    }

    const tracking = buildAnalyticsSessionV18(
      request,
      body.metadata,
      user?.id ?? null,
      eventName
    );

    const admin = createSupabaseAdminClient();

    const { error } = await admin.from("analytics_events").insert({
      user_id: user?.id || null,
      event_name: eventName,
      page_path: body.page_path || "",
      metadata: tracking.metadata,
      user_agent: request.headers.get("user-agent") || "",
      created_at: new Date().toISOString(),
    });

    if (error) {
      console.error("analytics_event_insert_error", error);
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const response = NextResponse.json({ ok: true });

    response.cookies.set(
      ANALYTICS_COOKIE_V18,
      tracking.sessionId,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 1800
      }
    );

    return response;
  } catch (error) {
    console.error("analytics_event_unhandled_error", error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Could not record analytics event.",
      },
      { status: 500 },
    );
  }
}