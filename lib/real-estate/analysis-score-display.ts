function displayedScore(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= 100 ? Math.round(value) : null;
}

export function readAnalysisScores(value: unknown) {
  const row = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const deal = displayedScore(row.deal_score);
  const forecast = displayedScore(row.forecast_score);
  const neighborhood = displayedScore(row.neighborhood_score);

  // Average the three displayed component scores, preserving a real zero.
  // The weighted overall score and provider confidence remain separate fields.
  const combined = deal !== null && forecast !== null && neighborhood !== null
    ? Math.round((deal + forecast + neighborhood) / 3)
    : null;

  return { deal, forecast, neighborhood, combined };
}
