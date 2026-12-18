import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const statuses = new Set([
  "status", "disabled", "no_eligible_target", "target_unresolved",
  "not_started", "expired", "matched", "cache_fresh", "weekly_limit",
  "monthly_limit", "completed", "already_completed"
]);
const outcomes = new Set([
  "reserved", "stored", "not_found", "provider_error", "invalid_record"
]);

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" }
  });
}

function headerSecret(value: string | undefined): value is string {
  return !!value && value === value.trim() && /^[\x21-\x7e]+$/.test(value);
}

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!headerSecret(secret)) return false;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function safeStatus(value: unknown) {
  const raw = record(value);
  if (!raw || raw.schema_version !== 1 || typeof raw.status !== "string" ||
      !statuses.has(raw.status) || typeof raw.attempted !== "boolean") return null;

  const safe: Record<string, unknown> = {
    schema_version: 1, status: raw.status, attempted: raw.attempted
  };
  for (const key of ["enabled", "pilot_selected", "cache_saved", "capture_complete"]) {
    if (!(key in raw)) continue;
    if (typeof raw[key] !== "boolean") return null;
    safe[key] = raw[key];
  }
  for (const key of ["attempts_7d", "attempts_utc_month", "sale_rows_in_record", "captured_sale_rows"]) {
    if (!(key in raw)) continue;
    const n = raw[key];
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return null;
    safe[key] = n;
  }
  for (const key of ["last_tick_at", "last_claimed_at", "last_completed_at", "next_due_at"]) {
    if (!(key in raw)) continue;
    const date = raw[key];
    if (date !== null && (typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(date) ||
        !Number.isFinite(Date.parse(date)))) return null;
    safe[key] = date;
  }
  for (const key of ["outcome", "latest_outcome"]) {
    if (!(key in raw)) continue;
    const outcome = raw[key];
    if (!(key === "latest_outcome" && outcome === null) &&
        (typeof outcome !== "string" || !outcomes.has(outcome))) return null;
    safe[key] = outcome;
  }
  if ("limits" in raw) {
    const limits = record(raw.limits);
    if (limits?.attempts_per_7_days !== 1 || limits.attempts_per_utc_month !== 5) return null;
    safe.limits = { attempts_per_7_days: 1, attempts_per_utc_month: 5 };
  }
  return safe;
}

export async function GET(request: Request) {
  if (!authorized(request)) return reply({ error: "Unauthorized" }, 401);

  const query = new URL(request.url).searchParams;
  const mode = query.get("mode") ?? "run";
  if ((mode !== "run" && mode !== "status") || query.getAll("mode").length > 1 ||
      [...query.keys()].some(key => key !== "mode")) {
    return reply({ error: "Invalid refresh request." }, 400);
  }

  const internalKey = process.env.NESTROVA_INTERNAL_API_KEY;
  if (!headerSecret(internalKey)) return reply({ error: "Refresh is unavailable." }, 503);

  try {
    const configured = process.env.HOME_DEAL_API_URL || "https://home-deal-api.onrender.com";
    const base = new URL(configured);
    if (configured !== configured.trim() || base.protocol !== "https:" ||
        base.username || base.password || base.search || base.hash || base.pathname !== "/") {
      return reply({ error: "Refresh is unavailable." }, 503);
    }
    const response = await fetch(new URL("/internal/sale-refresh", base), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Nestrova-Internal-Key": internalKey },
      body: JSON.stringify({ mode }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(55_000)
    });
    if (!response.ok) return reply({ error: "Refresh is unavailable." }, 502);
    const safe = safeStatus(await response.json());
    if (!safe || (mode === "status" && safe.attempted !== false)) {
      return reply({ error: "Invalid refresh response." }, 502);
    }
    return reply(safe);
  } catch {
    return reply({ error: "Refresh is unavailable." }, 502);
  }
}

// Next otherwise routes HEAD through GET, which must not start a paid attempt.
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
}
