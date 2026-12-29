import { readPriceEvidence } from "./price-evidence-display";
import { priceComparisonForRow } from "./price-comparison-evidence";

type Row = Record<string, unknown>;
const object = (value: unknown): Row =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Row
    : {};

// These are the age assertions emitted by the earlier analysis service.
// Removing them changes presentation only; saved scores are never recomputed.
const priorAgeAssertions = [
  "The property is relatively new, which may reduce maintenance costs.",
  "The property is not very old, but maintenance costs should still be reviewed.",
  "The property is older, so maintenance and repair risks should be reviewed carefully.",
  "Relatively new property (+15)",
  "Built after 2000 (+10)",
  "Older but acceptable condition (+5)",
  "Aging property (-5)",
  "Newer property may reduce maintenance risk.",
  "Older property may carry higher repair risk.",
  "Newer property may reduce repair and maintenance risk.",
  "Relatively modern property condition.",
  "Older property may require more maintenance review.",
];

const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const agePatterns = priorAgeAssertions.map(text => new RegExp(escapePattern(text), "gi"));

function constructionYear(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) &&
    value >= 1600 && value <= 2100 ? value : null;
}

export function prepareAnalysisPresentation<T extends object>(
  raw: T,
  options: { country?: string; now?: number } = {},
) {
  const source = object(raw);
  const year = constructionYear(source.year_built);
  const price = readPriceEvidence(source, options.now);
  const subjectPrice = price.listing
    ? price.listing.fresh ? "observed asking price" : "last observed asking price"
    : "analysis input price";

  const text = (value: unknown): string | undefined => {
    if (typeof value !== "string") return undefined;
    let cleaned = value;
    if (year === null) {
      for (const pattern of agePatterns) cleaned = cleaned.replace(pattern, "");
    } else {
      cleaned = cleaned
        .replace(/Older but acceptable condition \(\+5\)/gi,
          `Reported construction year ${year} (+5)`)
        .replace(/Relatively modern property condition\./gi,
          `Reported construction year: ${year}.`);
    }
    // Keep comparable asking prices intact. Only subject-price phrases change.
    cleaned = cleaned.replace(
      /\bthe (?:current asking price|asking price|current listing price|subject listing(?=\s+is\s+(?:above|below|aligned)))\b(?!\s+(?:of|for)\b)/gi,
      match => `${match[0] === "T" ? "The" : "the"} ${subjectPrice}`,
    );
    return cleaned.replace(/\s+/g, " ").trim() || undefined;
  };
  const list = (value: unknown): string[] | undefined => Array.isArray(value)
    ? value.map(text).filter((item): item is string => item !== undefined)
    : undefined;

  const version = source.analysis_schema_version;
  const revisedScoring = typeof version === "number" &&
    Number.isInteger(version) && version >= 2;
  const needsScoreRefresh = (options.country ?? "US") === "US" &&
    year === null && !revisedScoring;
  const notice = needsScoreRefresh
    ? "Construction year is unavailable. These saved scores may include an assumed year. Run Analyze to update the assessment without an age assumption."
    : null;

  const summary = text(source.summary);
  const result: Row = {
    ...source,
    year_built: year,
    summary: year === null && !/construction year (?:is )?unavailable/i.test(summary ?? "")
      ? [summary, "Construction year is unavailable; verify the property's age and condition."].filter(Boolean).join(" ")
      : summary,
    reasons: list(source.reasons),
    forecast_reasons: list(source.forecast_reasons),
    neighborhood_reasons: list(source.neighborhood_reasons),
    evidence_notice: notice ?? undefined,
  };

  if (source.home_report && typeof source.home_report === "object") {
    const report = object(source.home_report);
    result.home_report = {
      ...report,
      investment_thesis: text(report.investment_thesis),
      key_strengths: list(report.key_strengths),
      key_risks: list(report.key_risks),
    };
  }
  if (source.negotiation && typeof source.negotiation === "object") {
    const negotiation = object(source.negotiation);
    result.negotiation = {
      ...negotiation,
      strategy: text(negotiation.strategy),
      strategy_reasons: list(negotiation.strategy_reasons),
    };
  }
  // Price evidence v19: backend prose and buy/offer verdicts are not proof.
  // With no verified current comparison, maintain the scenario figures and
  // regional scores, but never present an unsupported market-price verdict.
  const comparison = priceComparisonForRow(source, options.now);
  const priceLimited = (options.country ?? "US") === "US" && comparison.gap === null;
  const noSupportedValue = priceLimited && price.market === null;
  const offerUnavailable = priceLimited && comparison.range === null;
  let presentationNotice = notice;
  if (priceLimited) {
    const priceNote = noSupportedValue
      ? "No supported market estimate is available. A current market-price judgment cannot be verified."
      : comparison.reference
        ? `The analysis input is ${comparison.reference.position} the reported estimate range. The range is a reference, not a current market-price judgment.`
        : "The reported estimate is for reference only. A current market-price judgment cannot be verified.";
    const cashFlow = source.estimated_monthly_cash_flow;
    const cashFlowNote = typeof cashFlow === "number" && Number.isFinite(cashFlow)
      ? `Estimated monthly cash flow under the stated assumptions is ${cashFlow < 0 ? "negative" : cashFlow > 0 ? "positive" : "zero"}.`
      : "Monthly cash flow is unavailable.";
    const yearNote = year === null ? "Construction year is unavailable; verify the property's age and condition." : "";
    const summary = [priceNote, cashFlowNote, yearNote].filter(Boolean).join(" ");
    const sourceCaveat = "Model scores are indicative, not a verified pricing recommendation. Confirm actual listing status, dated valuation and comparable sales before deciding.";
    // Model scores and the raw input object remain untouched.
    result.status = "REVIEW PRICE EVIDENCE";
    result.summary = summary;
    result.discount_percent = undefined;
    result.reasons = [priceNote, cashFlowNote, ...(yearNote ? [yearNote] : [])];
    const unsafePriceClaim = /\b(?:underpriced|overpriced|undervalued|overvalued|price gap|market value|fair value|asking price|listing price|price premium|price discount|comparable pric(?:e|es)|median asking)\b/i;
    for (const key of ["forecast_reasons", "neighborhood_reasons"]) {
      result[key] = (list(source[key]) ?? []).filter(item => !unsafePriceClaim.test(item));
    }
    result.home_report = {
      ...object(source.home_report),
      recommended_action: "REVIEW",
      recommendation_label: "Review Price Evidence",
      investment_thesis: summary,
      key_strengths: [],
      key_risks: [
        sourceCaveat,
        "Confirm taxes, insurance, HOA fees, financing and property condition independently.",
      ],
    };
    // Preserve useful modeled offer scenarios when a supported range exists.
    // The absence of a dated comparison prevents an actionable offer verdict.
    result.negotiation = offerUnavailable ? {
      strategy: "Offer targets are unavailable until the underlying price evidence is supported. Review comparable sales and financing assumptions.",
      strategy_reasons: [sourceCaveat],
    } : {
      ...object(source.negotiation),
      strategy: "Illustrative offer scenarios based on the analysis inputs and available reference data. These are not verified offer recommendations or promised savings.",
      strategy_reasons: [sourceCaveat],
    };
    presentationNotice = [notice, sourceCaveat].filter(Boolean).join(" ");
    result.evidence_notice = presentationNotice;
  }
  return {
    result: result as T & { evidence_notice?: string },
    needsScoreRefresh,
    notice: presentationNotice,
    priceLimited,
    noSupportedValue,
    offerUnavailable,
  };
}

export function negotiationSavingsBasis(row: unknown): boolean {
  const result = object(row);
  const negotiation = object(result.negotiation);
  const input = result.listing_price;
  const target = negotiation.recommended_target;
  const savings = negotiation.estimated_savings;
  if (typeof input !== "number" || !Number.isFinite(input) || input <= 0 ||
      typeof target !== "number" || !Number.isFinite(target) || target <= 0 ||
      typeof savings !== "number" || !Number.isFinite(savings) || savings < 0) return false;
  // The service rounds the target and the saving independently to whole units.
  return Math.abs(savings - Math.max(0, input - target)) <= 1.001;
}
