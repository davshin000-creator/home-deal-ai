import { readPriceEvidence } from "./price-evidence-display";

function scoreValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= 100 ? value : null;
}

export function comparableScore(value: unknown): number | null {
  const score = scoreValue(value);
  return score === null ? null : Math.round(score);
}

export function rankedComparables<T extends {
  address?: string | null;
  similarity_score?: number | null;
}>(rows: T[] | null | undefined): T[] {
  return (Array.isArray(rows) ? rows : []).filter(row =>
    row && typeof row.address === "string" && row.address.trim()
  ).sort((a, b) =>
    (scoreValue(b.similarity_score) ?? -1) -
    (scoreValue(a.similarity_score) ?? -1)
  ).slice(0, 5);
}

export function comparableDistance(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value.toFixed(2) + " mi" : "Distance unavailable";
}

export function comparablePriceLabel(value: unknown): string {
  const row = value as {price_evidence?: {
    identity?: unknown; comparable_price_kind?: unknown;
  }} | null;
  return readPriceEvidence(value).usesUSD &&
    row?.price_evidence?.identity === "exact_normalized_address" &&
    row.price_evidence.comparable_price_kind === "listing_asking_price"
    ? "Asking price at analysis" : "Price type unverified";
}
