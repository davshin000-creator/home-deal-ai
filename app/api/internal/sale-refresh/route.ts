import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

// Free Render instances can need about a minute to wake. Only read-only status
// calls are retried. A run can keep executing after its response is lost.
const WAKE_BUDGET_MS = 120_000;
const STATUS_REQUEST_MS = 20_000;
const WAKE_PAUSE_MS = 15_000;
const MAX_STATUS_REQUESTS = 8;
const RUN_REQUEST_MS = 75_000;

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
    headers: { "Cache-Control": "private, no-store", "X-Nestrova-Refresh-Version": "12x" }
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
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 1_000_000) return null;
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

function checkedResult(value: unknown, mode: "status" | "run") {
  const safe = safeStatus(value);
  if (!safe) return null;
  if (mode === "status") {
    const required = ["enabled", "pilot_selected", "limits", "attempts_7d",
      "attempts_utc_month", "last_tick_at", "last_claimed_at", "last_completed_at", "latest_outcome"];
    if (safe.status !== "status" || safe.attempted !== false || required.some(key => !(key in safe)) ||
        (safe.attempts_7d as number) > 1 || (safe.attempts_utc_month as number) > 5) return null;
  } else {
    const completed = safe.status === "completed" || safe.status === "already_completed";
    if (safe.status === "status" || safe.attempted !== completed) return null;
    if (completed && (typeof safe.outcome !== "string" || safe.outcome === "reserved" ||
        typeof safe.cache_saved !== "boolean" || typeof safe.capture_complete !== "boolean" ||
        typeof safe.sale_rows_in_record !== "number" || typeof safe.captured_sale_rows !== "number" ||
        safe.cache_saved !== (safe.outcome === "stored") || safe.sale_rows_in_record > 20 ||
        safe.captured_sale_rows > safe.sale_rows_in_record)) return null;
  }
  return safe;
}

type Result = { ok: true; data: Record<string, unknown> } | { ok: false; retryable: boolean };

async function backendRequest(url: URL, key: string, mode: "status" | "run", timeoutMs: number): Promise<Result> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const operation = async (): Promise<Result> => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Nestrova-Internal-Key": key },
      body: JSON.stringify({ mode }), cache: "no-store", redirect: "error", signal: controller.signal
    });
    reader = response.body?.getReader();
    if (!response.ok) return { ok: false, retryable: [502, 503, 504].includes(response.status) };
    if (!reader) return { ok: false, retryable: false };
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 16_384) return { ok: false, retryable: false };
      chunks.push(chunk.value);
    }
    let value: unknown;
    try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return { ok: false, retryable: false }; }
    const data = checkedResult(value, mode);
    return data ? { ok: true, data } : { ok: false, retryable: false };
  };
  try {
    return await Promise.race([
      operation(),
      new Promise<Result>(resolve => {
        timer = setTimeout(() => {
          controller.abort();
          resolve({ ok: false, retryable: true });
        }, timeoutMs);
      })
    ]);
  } catch {
    return { ok: false, retryable: true };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
    // Cancellation must not make a bounded request wait on the upstream body.
    if (reader) void reader.cancel().catch(() => {});
  }
}

async function readyStatus(url: URL, key: string, signal: AbortSignal) {
  const deadline = performance.now() + WAKE_BUDGET_MS;
  let requests = 0;
  let result: Result = { ok: false, retryable: true };
  while (requests < MAX_STATUS_REQUESTS && !signal.aborted) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    requests++;
    result = await backendRequest(url, key, "status", Math.min(STATUS_REQUEST_MS, remaining));
    if (result.ok || !result.retryable) break;
    const pause = Math.min(WAKE_PAUSE_MS, deadline - performance.now());
    if (requests >= MAX_STATUS_REQUESTS || pause <= 0 || signal.aborted) break;
    await new Promise<void>(resolve => setTimeout(resolve, pause));
  }
  return { result, requests };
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

  let url: URL;
  try {
    const configured = process.env.HOME_DEAL_API_URL || "https://home-deal-api.onrender.com";
    const base = new URL(configured);
    if (configured !== configured.trim() || base.protocol !== "https:" ||
        base.username || base.password || base.search || base.hash || base.pathname !== "/") {
      return reply({ error: "Refresh is unavailable." }, 503);
    }
    url = new URL("/internal/sale-refresh", base);
  } catch {
    return reply({ error: "Refresh is unavailable." }, 503);
  }

  const started = performance.now();
  const ready = await readyStatus(url, internalKey, request.signal);
  const audit = (phase: string, runSent: boolean) => console.info(JSON.stringify({
    event: "nestrova_sale_refresh", version: "12x", mode, phase,
    readiness_status_requests: ready.requests, run_sent: runSent,
    elapsed_ms: Math.max(0, Math.round(performance.now() - started))
  }));
  if (request.signal.aborted) {
    audit("cancelled_before_run", false);
    return reply({ error: "Refresh request was cancelled.", code: "REFRESH_CANCELLED", run_sent: false }, 503);
  }
  if (!ready.result.ok) {
    audit("preflight_failed", false);
    return reply({ error: "Refresh is temporarily unavailable.",
      code: ready.result.retryable ? "BACKEND_NOT_READY" : "REFRESH_PREFLIGHT_FAILED", run_sent: false
    }, ready.result.retryable ? 503 : 502);
  }
  if (mode === "status") {
    audit("status_ready", false);
    return reply(ready.result.data);
  }

  const before = ready.result.data;
  const skip = !before.enabled ? "disabled" : (before.attempts_7d as number) >= 1 ? "weekly_limit" :
    (before.attempts_utc_month as number) >= 5 ? "monthly_limit" : null;
  if (skip) {
    audit(skip, false);
    return reply({ ...before, status: skip });
  }

  // No loop or retry around the only operation that can reserve a paid lookup.
  const run = await backendRequest(url, internalKey, "run", RUN_REQUEST_MS);
  if (run.ok) {
    audit(run.data.status as string, true);
    return reply(run.data);
  }

  // A fresh snapshot is informative, but it cannot prove which request produced
  // the latest outcome. Keep this response unconfirmed even if it says stored.
  const after = await backendRequest(url, internalKey, "status", STATUS_REQUEST_MS);
  audit("run_unconfirmed", true);
  return reply({ error: "Refresh result could not be confirmed.",
    code: "REFRESH_RESULT_UNCONFIRMED", run_sent: true,
    status_after: after.ok ? after.data : null
  }, 502);
}

// Next otherwise routes HEAD through GET, which must not start a paid attempt.
export function HEAD() {
  return new Response(null, { status: 405, headers: {
    Allow: "GET", "Cache-Control": "no-store", "X-Nestrova-Refresh-Version": "12x"
  } });
}
