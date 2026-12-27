import { randomUUID } from "node:crypto";

export const ANALYTICS_COOKIE_V18 = "nsv18_analytics_sid";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeTag(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const tag = value.trim();

  return /^[a-zA-Z0-9._-]{1,80}$/.test(tag)
    ? tag
    : undefined;
}

export function buildAnalyticsSessionV18(
  request: Request,
  rawMetadata: unknown,
  userId: string | null,
  eventName: string
) {
  const cookie = (request.headers.get("cookie") ?? "")
    .split(";")
    .map(value => value.trim())
    .find(value =>
      value.startsWith(ANALYTICS_COOKIE_V18 + "=")
    );

  const previous = cookie?.slice(
    ANALYTICS_COOKIE_V18.length + 1
  );

  const sessionId =
    previous && uuidPattern.test(previous)
      ? previous
      : randomUUID();

  const metadata: Record<string, unknown> =
    rawMetadata &&
    typeof rawMetadata === "object" &&
    !Array.isArray(rawMetadata)
      ? { ...rawMetadata as Record<string, unknown> }
      : {};

  metadata.session_id = sessionId;

  metadata.actor =
    eventName === "re_analytics_probe_v18" ||
    eventName === "re_attribution_probe_v18"
      ? "qa"
      : userId
        ? "member"
        : "guest";

  const tags = [
    "utm_source",
    "utm_medium",
    "utm_campaign"
  ] as const;

  try {
    const referrer = request.headers.get("referer");

    if (referrer) {
      const url = new URL(referrer);

      const acceptedHosts = new Set([
        "nestrovaai.com",
        "www.nestrovaai.com",
        new URL(request.url).hostname
      ]);

      if (
        url.protocol === "https:" &&
        acceptedHosts.has(url.hostname)
      ) {
        for (const key of tags) {
          const value = safeTag(
            url.searchParams.get(key)
          );

          if (value) {
            metadata[key] = value;
          }
        }
      }
    }
  } catch {
    // Attribution must not interrupt analytics.
  }

  for (const key of tags) {
    const value = safeTag(metadata[key]);

    if (value) {
      metadata[key] = value;
    } else {
      delete metadata[key];
    }
  }

  return {
    sessionId,
    metadata
  };
}
