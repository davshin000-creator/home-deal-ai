// V11B4: presentation only, never infer an active listing from an estimate.
type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};

const money = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

const stamp = (v: unknown): number =>
  typeof v === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)
    ? Date.parse(v) : NaN;

const day = (v: unknown, now: number): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(v + "T00:00:00Z");
  return Number.isFinite(t) && t <= now &&
    new Date(t).toISOString().slice(0,10) === v ? v : null;
};

const HOUR = 3600000;

export const priceUSD = (v: number | null) =>
  v === null ? "Not available" : new Intl.NumberFormat("en-US", {
    style:"currency",currency:"USD",maximumFractionDigits:0
  }).format(v);

export function readPriceEvidence(value: unknown, now = Date.now()) {
  const r = obj(value), e = obj(r.price_evidence), input = money(r.listing_price);

  const present = r.price_evidence !== undefined && r.price_evidence !== null;

  const valid = e.schema_version === 1 && e.currency === "USD" &&
    input !== null && money(e.analysis_input_price) === input;

  const l = obj(e.current_listing);
  const seen = stamp(l.last_seen_at);
  const observed = stamp(l.observed_at);
  const expiry = stamp(l.fresh_until);

  const listingValid = valid &&
    l.currency === "USD" &&
    l.source === "RentCast sale listings" &&
    l.status_at_observation === "Active" &&
    typeof l.provider_property_id === "string" &&
    !!l.provider_property_id.trim() &&
    money(l.amount) === input &&
    Number.isFinite(seen) &&
    Number.isFinite(observed) &&
    Number.isFinite(expiry) &&
    seen <= observed && observed <= now &&
    observed-seen <= 48*HOUR &&
    expiry >= observed &&
    expiry <= Math.min(seen+48*HOUR,observed+24*HOUR);

  const listing = listingValid ? {
    amount:input!,
    lastSeen:new Date(seen).toISOString().slice(0,10),
    fresh:now<expiry
  } : null;

  const matched = valid && e.identity === "exact_normalized_address";
  const m = obj(e.market_value);

  const verifiedValue = matched && m.source === "RentCast AVM"
    ? money(m.amount) : null;

  const market = present ? verifiedValue : money(r.fair_value);
  const low = money(m.low), high = money(m.high);

  const range = verifiedValue !== null && low !== null && high !== null &&
    low <= verifiedValue && verifiedValue <= high
    ? [low,high] as const : null;

  const s = obj(e.last_recorded_sale);
  const saleDate = day(s.date,now);
  const saleAmount = money(s.amount);

  const sale = matched && s.source === "RentCast subjectProperty" &&
    saleDate && saleAmount !== null
    ? {date:saleDate,amount:saleAmount} : null;

  const history = listingValid && Array.isArray(l.listing_history)
    ? l.listing_history.slice(0,100).flatMap(item => {
        const h=obj(item);
        const d=day(h.listing_date,now);
        const p=money(h.last_known_asking_price);
        return d && p!==null ? [{date:d,amount:p}] : [];
      }).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20)
    : [];

  return {
    input,market,range,
    marketSource: verifiedValue !== null
      ? "RentCast AVM - valuation date unavailable"
      : market !== null
        ? "Prior estimate - source date unverified"
        : "No supported estimate",
    listing,sale,history,usesUSD:valid
  };
}

export function listingPriceText(row: unknown, now = Date.now()): string {
  const p=readPriceEvidence(row,now);

  if (p.listing) return priceUSD(p.listing.amount) +
    (p.listing.fresh ? " (observed " : " (last observed ") +
    p.listing.lastSeen +
    (p.listing.fresh ? ")" : "; refresh needed)");

  return p.input===null
    ? "Not available"
    : priceUSD(p.input)+" (unverified)";
}
