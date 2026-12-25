import { createHmac } from "node:crypto";
import { isIP } from "node:net";

type Reservation =
  | { ok: true; guestKey: string }
  | { ok: false; status: 401 | 429 | 503; detail: string };

export function prepareGuestBrowseV16(request: Request): Reservation {
  const cap = Number(process.env.NESTROVA_GUEST_BROWSE_MONTHLY_CAP ?? "0");
  const secret = process.env.NESTROVA_GUEST_BROWSE_SECRET;

  if (process.env.NESTROVA_GUEST_BROWSE_ENABLED !== "1" || !Number.isSafeInteger(cap) || cap < 1 || cap > 20 ||
      !secret || secret.length < 32) {
    return {
      ok: false,
      status: 401,
      detail: "Guest preview is currently unavailable. Sign in free to search."
    };
  }

  const ip = request.headers.get("x-vercel-forwarded-for")?.trim() ?? "";

  if (process.env.VERCEL !== "1" || isIP(ip) === 0) {
    return {
      ok: false,
      status: 401,
      detail: "Sign in free to search from this connection."
    };
  }

  const guestKey = createHmac("sha256", secret).update(ip).digest("hex");

  return { ok: true, guestKey };
}
