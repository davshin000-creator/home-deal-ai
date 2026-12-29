// Display-only price comparison. A returned AVM range is not proof of a
// current valuation. Never treat a saved analysis date as a valuation date.
import { readPriceEvidence } from "./price-evidence-display";

const DAY = 86400000;
export const MAX_VALUATION_AGE_DAYS = 30;
const validAmount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0.01 && value <= 1e12;

type Input = {
  price: number | null;
  askingState: "fresh" | "stale" | "unverified";
  estimate: number | null;
  range: readonly [number, number] | null;
  /** Only a confirmed provider valuation date, never a request/save date. */
  valuationDate: string | null;
};

export type ComparisonReason =
  | "asking_unverified" | "asking_stale" | "estimate_missing"
  | "range_missing" | "valuation_date_unavailable" | "valuation_stale"
  | "ready";

function verifiedDay(value: string | null, now: number): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(t) && t <= now &&
    new Date(t).toISOString().slice(0, 10) === value ? t : null;
}

export function comparePriceEvidence(input: Input, now = Date.now()) {
  const price = validAmount(input.price) ? input.price : null;
  const estimate = validAmount(input.estimate) ? input.estimate : null;
  const r = input.range;
  const range = estimate !== null && r && validAmount(r[0]) && validAmount(r[1]) &&
    r[0] < r[1] && r[0] <= estimate && estimate <= r[1]
    ? [r[0], r[1]] as const : null;
  const valuationTime = verifiedDay(input.valuationDate, now);
  // Date-only values are compared in UTC days, not local time.
  const today = Math.floor(now / DAY) * DAY;
  const valuationAgeDays = valuationTime !== null
    ? (today - valuationTime) / DAY : null;
  const reference = price !== null && range ? {
    position: price < range[0] ? "below" as const :
      price > range[1] ? "above" as const : "within" as const,
    rangeWidthPercent: 100 * (range[1] - range[0]) / estimate!,
  } : null;
  const reason: ComparisonReason =
    input.askingState === "stale" ? "asking_stale" :
    input.askingState !== "fresh" || price === null ? "asking_unverified" :
    estimate === null ? "estimate_missing" :
    !range ? "range_missing" :
    valuationAgeDays === null ? "valuation_date_unavailable" :
    valuationAgeDays > MAX_VALUATION_AGE_DAYS ? "valuation_stale" : "ready";

  // One denominator across all surfaces. No numeric gap for unverified inputs.
  const gap = reason === "ready" && price !== null && estimate !== null
    ? { amount: price - estimate, percent: 100 * (price - estimate) / estimate }
    : null;

  return { price, estimate, range, reference, reason, gap, valuationAgeDays };
}

export function priceComparisonForRow(value: unknown, now = Date.now()) {
  const p = readPriceEvidence(value, now);
  const comparison = comparePriceEvidence({
    price: p.listing?.amount ?? p.input,
    askingState: p.listing ? p.listing.fresh ? "fresh" : "stale" : "unverified",
    estimate: p.market,
    range: p.range,
    valuationDate: p.marketValuationDate,
  }, now);
  return { evidence: p, ...comparison };
}

export const comparisonMessage = (reason: ComparisonReason): string => ({
  asking_unverified: "The analysis input is not a verified active asking price.",
  asking_stale: "The listing observation has expired. Refresh the listing before comparing.",
  estimate_missing: "No supported market estimate is available for this property.",
  range_missing: "A valid estimate range is unavailable.",
  valuation_date_unavailable: "The provider does not report a verified valuation date. The estimate is a reference, not a current market comparison.",
  valuation_stale: "The verified valuation date is outside the 30-day comparison window.",
  ready: "Observed asking price minus the dated market estimate, divided by that estimate.",
})[reason];
