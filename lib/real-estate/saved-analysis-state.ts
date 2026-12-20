type SavedAnalysisRecord = {
  fair_value?: number | null;
  estimated_rent?: number | null;
  brain_score?: number | null;
  summary?: string | null;
};

const LISTING_SUMMARY = "Saved sale listing. Detailed value analysis has not been requested.";

export function savedPositiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function validScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

export function hasSavedAnalysis(record: SavedAnalysisRecord): boolean {
  const summary = record.summary?.trim();
  return savedPositiveNumber(record.fair_value) !== null ||
    savedPositiveNumber(record.estimated_rent) !== null ||
    (validScore(record.brain_score) &&
      (record.brain_score > 0 || Boolean(summary && summary !== LISTING_SUMMARY)));
}

export function savedAnalysisScore(record: SavedAnalysisRecord): number | null {
  return hasSavedAnalysis(record) && validScore(record.brain_score) ? record.brain_score : null;
}

type PortfolioMetrics = {
  listing_price: number;
  deal_score: number;
  gross_rent_yield: number;
  estimated_monthly_cash_flow: number;
  analysisPending?: boolean;
};

export function summarizeSavedPortfolio<T extends PortfolioMetrics>(deals: T[]) {
  const analyzed = deals.filter(deal => !deal.analysisPending);

  const scores = analyzed.filter(deal => validScore(deal.deal_score));

  const yields = analyzed.filter(deal =>
    Number.isFinite(deal.gross_rent_yield) &&
    deal.gross_rent_yield >= 0
  );

  const flows = analyzed.filter(deal =>
    Number.isFinite(deal.estimated_monthly_cash_flow)
  );

  const prices = deals.filter(deal =>
    savedPositiveNumber(deal.listing_price) !== null
  );

  return {
    count: deals.length,

    avgScore: scores.length
      ? Math.round(scores.reduce((sum, deal) => sum + deal.deal_score, 0) / scores.length)
      : Number.NaN,

    avgYield: yields.length
      ? yields.reduce((sum, deal) => sum + deal.gross_rent_yield, 0) / yields.length
      : Number.NaN,

    avgCashFlow: flows.length
      ? Math.round(flows.reduce((sum, deal) => sum + deal.estimated_monthly_cash_flow, 0) / flows.length)
      : Number.NaN,

    totalListingValue: prices.length
      ? prices.reduce((sum, deal) => sum + deal.listing_price, 0)
      : Number.NaN,

    bestDeal: scores.reduce<T | null>((best, deal) =>
      !best || deal.deal_score > best.deal_score ? deal : best, null),
  };
}
