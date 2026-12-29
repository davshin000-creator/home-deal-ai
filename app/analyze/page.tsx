"use client";
import PropertyPriceDetailsV11 from "@/components/real-estate/report/PropertyPriceDetailsV11";
import LocalMarketContext from "@/components/real-estate/LocalMarketContextV12P";


import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { SignInButton, useUser } from "@/components/auth/ClerkCompat";
import { supabase } from "@/lib/supabase";
import AddressAutocomplete from "@/components/AddressAutocomplete";
import PropertyMap from "@/components/PropertyMap";
import FloatingAIAssistant from "@/components/assistant/FloatingAIAssistant";
import RealEstateAnalyzeShell from "@/components/shell/RealEstateAnalyzeShell";
import { formatRealEstateCurrency } from "@/lib/real-estate/global/formatters";
import { readPriceEvidence, priceUSD } from "@/lib/real-estate/price-evidence-display";
import { comparablePriceLabel, rankedComparables } from "@/lib/real-estate/comparable-display";
import { readAnalysisScores } from "@/lib/real-estate/analysis-score-display";
import { prepareAnalysisPresentation, negotiationSavingsBasis } from "@/lib/real-estate/analysis-presentation";
import { parseRealEstateLocation } from "@/lib/real-estate/global/location-parser";
import {
  getRealEstateCountryConfig,
  type RealEstateCountryCode,
} from "@/lib/real-estate/global/country-config";
import {
  AIHeadToHead,
  ComparableProperties,
  FiveYearForecast,
  NegotiationAI,
  PriceValueComparison,
  ScoreProgressCard,
} from "@/components/real-estate/report";
import {
  BrainIcon,
  GaugeIcon,
  LocationIcon,
  TrendUpIcon,
} from "@/components/ui/NestrovaIcons";

type ComparableProperty = {
  id?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip_code?: string | null;
  property_type?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  square_footage?: number | null;
  lot_size?: number | null;
  year_built?: number | null;
  status?: string | null;
  price?: number | null;
  listing_type?: string | null;
  listed_date?: string | null;
  removed_date?: string | null;
  days_on_market?: number | null;
  distance_miles?: number | null;
  days_old?: number | null;
  rentcast_correlation?: number | null;
  similarity_score?: number | null;
};

type NegotiationResult = {
  suggested_offer?: number;
  recommended_target?: number;
  maximum_offer?: number;
  walk_away_price?: number;
  estimated_savings?: number;
  comparable_median?: number | null;
  best_match_price?: number | null;
  market_reference?: number | null;
  comparable_count?: number;
  strategy?: string;
  strategy_reasons?: string[];
};

type AnalysisResult = {
  analysis_schema_version?: number;
  evidence_notice?: string;
  address: string;
  listing_price: number;
  fair_value: number;
  fair_value_low?: number;
  fair_value_high?: number;
  image_url?: string | null;
  thumbnail?: string | null;
  photo_url?: string | null;
  property_type?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  square_footage?: number | null;
  year_built?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  estimated_monthly_rent: number;
  discount_percent: number;
  gross_rent_yield: number;
  status: string;
  deal_score: number;
  reasons?: string[];
  summary?: string;
  forecast_score?: number;
  forecast_outlook?: string;
  forecast_reasons?: string[];
  neighborhood_score?: number;
  neighborhood_grade?: string;
  neighborhood_reasons?: string[];
  expected_appreciation?: number;
  confidence_score?: number;
  overall_score?: number;
  comparables?: ComparableProperty[];
  comparable_count?: number;
  home_report?: {
    recommended_action?: string;
    recommendation_label?: string;
    investment_thesis?: string;
    key_strengths?: string[];
    key_risks?: string[];
  };
  negotiation?: NegotiationResult;
  down_payment?: number;
  loan_amount?: number;
  monthly_mortgage?: number;
  monthly_property_tax?: number;
  monthly_insurance?: number;
  monthly_maintenance?: number;
  estimated_monthly_cash_flow: number;
  usage?: { count?: number; limit?: number; remaining?: number; is_pro?: boolean } | null;
  server_verified_pro?: boolean;
  plan?: string;
};

function money(
  value: number | null | undefined,
  countryCode: RealEstateCountryCode = "US",
) {
  return typeof value === "number" && Number.isFinite(value)
    ? formatRealEstateCurrency(value, countryCode)
    : "Not available";
}

function percent(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(2)}%`
    : "Not available";
}

function parsePropertyLocation(
  address: string,
  countryCode: RealEstateCountryCode = "US",
) {
  const location = parseRealEstateLocation(
    address,
    countryCode,
  );

  return {
    city: location.city,
    state: location.region,
  };
}

function getGrade(score: number) {
  if (score >= 95) return "A+";
  if (score >= 90) return "A";
  if (score >= 85) return "A-";
  if (score >= 80) return "B+";
  if (score >= 75) return "B";
  if (score >= 70) return "B-";
  if (score >= 65) return "C+";
  if (score >= 60) return "C";
  return "D";
}

function getVerdictStyle(status: string) {
  const value = (status || "").toLowerCase();
  if (value.includes("under") || value.includes("buy")) {
    return "border-emerald-400/20 bg-emerald-400/10 text-emerald-300";
  }
  if (value.includes("over") || value.includes("risk") || value.includes("pass")) {
    return "border-rose-400/20 bg-rose-400/10 text-rose-300";
  }
  return "border-amber-300/20 bg-amber-300/10 text-amber-200";
}

export default function AnalyzePage() {
  const { isLoaded, isSignedIn, user } = useUser();

  const [address, setAddress] = useState("");
  const [listingPrice, setListingPrice] = useState("");
  const [countryCode, setCountryCode] =
    useState<RealEstateCountryCode>("US");
  const moneyForCountry = (
    value: number | null | undefined,
  ) => money(value, countryCode);

  const parsePropertyLocationForCountry = (
    value: string,
  ) => parsePropertyLocation(
    value,
    countryCode,
  );

  const downPaymentPercent = 25;
  const interestRate = 6.5;
  const loanTermYears = 30;
  const [isPro, setIsPro] = useState(false);
  const [isAllAccess, setIsAllAccess] = useState(false);
  const [rawResult, setResult] = useState<AnalysisResult | null>(null);
  const [priceEvidenceRevision, refreshPriceEvidence] = useState(0);
  const observedPriceFresh = readPriceEvidence(rawResult).listing?.fresh ?? null;
  const presentation = useMemo(
    () => rawResult ? prepareAnalysisPresentation(rawResult, { country: countryCode }) : null,
    [rawResult, countryCode, priceEvidenceRevision, observedPriceFresh],
  );
  const result = presentation?.result ?? null;
  const [loading, setLoading] = useState(false);
  const [analysisSeconds, setAnalysisSeconds] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [usageRemaining, setUsageRemaining] = useState<number | null>(null);
  const [analysisGoal, setAnalysisGoal] = useState("investment");
  const [isGuestResult, setIsGuestResult] = useState(false);
  const [guestEmail, setGuestEmail] = useState("");
  const [guestUnlocked, setGuestUnlocked] = useState(false);
  const [guestSubmitting, setGuestSubmitting] = useState(false);
  const [guestRequiresSignup, setGuestRequiresSignup] = useState(false);
  const autoRunStartedRef = useRef(false);
  const analysisStartedRef = useRef(false);
  const savedReportRequestRef = useRef<AbortController | null>(null);
  const analysisRequestRef = useRef<AbortController | null>(null);
  const actionRequestsRef = useRef(new Set<AbortController>());
  const accountKey = isLoaded ? user?.id ?? "guest" : null;
  const accountRef = useRef<string | null>(accountKey);
  accountRef.current = accountKey;
  const previousAccountRef = useRef<string | null>(null);

  function cancelAccountRequests() {
    analysisRequestRef.current?.abort();
    analysisRequestRef.current = null;
    savedReportRequestRef.current?.abort();
    savedReportRequestRef.current = null;
    actionRequestsRef.current.forEach(controller => controller.abort());
    actionRequestsRef.current.clear();
  }

  useEffect(() => () => cancelAccountRequests(), []);

  useEffect(() => {
    if (!isLoaded) return;
    const previous = previousAccountRef.current;
    previousAccountRef.current = accountKey;
    if (previous === null || previous === accountKey) return;
    cancelAccountRequests();
    analysisStartedRef.current = false;
    setResult(null);
    setLoading(false);
    setSaving(false);
    setReportLoading(false);
    setAnalysisSeconds(null);
    setMessage("");
    setIsGuestResult(false);
    setGuestEmail("");
    setGuestUnlocked(false);
    setGuestSubmitting(false);
    setGuestRequiresSignup(false);
    setShowUpgradeModal(false);
  }, [isLoaded, accountKey]);

  function consumeAutoStart() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("autostart")) return;
    params.delete("autostart");
    const query = params.toString();
    window.history.replaceState(window.history.state, "",
      window.location.pathname + (query ? `?${query}` : "") + window.location.hash);
  }

  function accountRequest() {
    const controller = new AbortController();
    const owner = accountRef.current;
    actionRequestsRef.current.add(controller);
    return {
      controller,
      current: () => !controller.signal.aborted && accountRef.current === owner,
      finish: () => actionRequestsRef.current.delete(controller),
    };
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryAddress = params.get("address");
    const queryPrice = params.get("listing_price") || params.get("price");
    const queryCountry = params.get("country");

    const countryConfig =
      getRealEstateCountryConfig(queryCountry);

    if (queryAddress) setAddress(queryAddress);
    if (queryPrice) setListingPrice(queryPrice);

    if (countryConfig.enabled) {
      setCountryCode(countryConfig.code);
    }
  }, []);
  // NESTROVA_V9F4B_AUTOSTART
  // Start one analysis for a deliberate Explore -> Analyze navigation.
  useEffect(() => {
    if (
      autoRunStartedRef.current ||
      analysisStartedRef.current ||
      !isLoaded ||
      !isSignedIn ||
      !address.trim() ||
      !Number.isFinite(Number(listingPrice)) ||
      Number(listingPrice) <= 0
    ) {
      return;
    }

    const params = new URLSearchParams(window.location.search);

    if (params.get("autostart") !== "1") return;

    const queryAddress = params.get("address")?.trim();
    const queryPrice =
      params.get("listing_price") || params.get("price");

    if (
      queryAddress !== address.trim() ||
      queryPrice?.trim() !== listingPrice.trim()
    ) {
      return;
    }

    const requestedCountry = params.get("country");

    if (requestedCountry) {
      const requestedConfig =
        getRealEstateCountryConfig(requestedCountry);

      if (
        requestedConfig.enabled &&
        requestedConfig.code !== countryCode
      ) {
        return;
      }
    }

    // Mark as started before any asynchronous analysis work.
    autoRunStartedRef.current = true;

    // Remove the flag so a page refresh will not charge another
    // analysis request automatically.
    consumeAutoStart();

    // Reuse the existing API, subscription and usage-limit handling.
    void analyzeProperty();
  }, [
    isLoaded,
    isSignedIn,
    address,
    listingPrice,
    countryCode,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const owner = accountKey;
    const current = () => !controller.signal.aborted && accountRef.current === owner;
    setIsPro(false);
    setIsAllAccess(false);
    setUsageRemaining(null);
    if (!isLoaded || !isSignedIn || !user?.id) return;

    async function loadAccountStatus() {
    try {
      const proResponse = await fetch("/api/me/pro-status", {
        cache: "no-store",
        signal: controller.signal,
      });

      const proData = await proResponse.json();
      if (!current()) return;
      if (proResponse.ok) {
      setIsPro(Boolean(proData?.is_pro));
      setIsAllAccess(
        proData?.subscription_type === "all_access"
      );
      }

const usageResponse = await fetch(
  `/api/usage?feature=analysis&user_id=${encodeURIComponent(user.id)}`,
  {
    cache: "no-store",
    signal: controller.signal,
  }
);

      const usageData = await usageResponse.json();
      if (!current()) return;

      if (usageResponse.ok) {
        setUsageRemaining(
          typeof usageData.remaining === "number"
            ? usageData.remaining
            : null,
        );
      }
    } catch (error) {
      if (current()) console.error("account_status_load_failed", error);
    }
  }

    void loadAccountStatus();
    return () => controller.abort();
}, [isLoaded, isSignedIn, user?.id, accountKey]);



  // NESTROVA_V9F7A_SAVED
  // Viewing a saved report is a read-only operation.
  useEffect(() => {
    const loadingMessage = "Loading previously saved analysis...";
    setMessage(current => current === loadingMessage ? "" : current);

    if (
      analysisStartedRef.current ||
      !isLoaded ||
      !isSignedIn ||
      !address.trim()
    ) {
      return;
    }

    const params = new URLSearchParams(window.location.search);

    // V9F7B: older Saved links may not contain saved=1.
    // Restore the existing report whenever an address was supplied,
    // except when Explore explicitly requested a fresh analysis.
    if (
      autoRunStartedRef.current ||
      params.get("autostart") === "1" ||
      params.get("address")?.trim() !== address.trim()
    ) {
      return;
    }

    const requestedAddress = address.trim();
    const owner = accountKey;
    const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
    const controller = new AbortController();
    savedReportRequestRef.current = controller;
    setMessage(loadingMessage);

    void (async () => {
      try {
        const response = await fetch(
          `/api/analyze/saved?address=${encodeURIComponent(requestedAddress)}`,
          { method: "GET", cache: "no-store", credentials: "same-origin", signal: controller.signal }
        );

        const payload = (await response.json().catch(() => null)) as {
          analysis?: AnalysisResult;
          error?: string;
        } | null;

        if (controller.signal.aborted || savedReportRequestRef.current !== controller || accountRef.current !== owner) return;

        if (
          response.ok &&
          payload?.analysis &&
          typeof payload.analysis.address === "string" &&
          normalize(payload.analysis.address) === normalize(requestedAddress)
        ) {
          setResult(payload.analysis);
          setIsGuestResult(false);
          setMessage(
            "Showing a previously completed analysis. Select Analyze only if updated estimates are needed."
          );
        } else {
          setMessage(
            payload?.error ??
              "No previous detailed report was found. Select Analyze to create one."
          );
        }
      } catch {
        if (controller.signal.aborted || savedReportRequestRef.current !== controller || accountRef.current !== owner) return;
        setMessage(
          "Saved report could not be loaded. You can run a new analysis manually."
        );
      }
    })();

    return () => {
      controller.abort();
      if (savedReportRequestRef.current === controller) savedReportRequestRef.current = null;
    };
  }, [isLoaded, isSignedIn, user?.id, address]);
  async function analyzeProperty() {
  if (!isLoaded || analysisRequestRef.current) return;
  analysisStartedRef.current = true;
  consumeAutoStart();
  savedReportRequestRef.current?.abort();
  savedReportRequestRef.current = null;
  setAnalysisSeconds(null);
  setMessage("");
  setResult(null);
  setGuestUnlocked(false);
  setGuestEmail("");
  setGuestRequiresSignup(false);

  if (!address.trim()) {
    setMessage("Property address is required.");
    return;
  }

  if (!listingPrice || !Number.isFinite(Number(listingPrice)) || Number(listingPrice) <= 0) {
    setMessage("Listing price must be greater than 0.");
    return;
  }

  setLoading(true);
  const controller = new AbortController();
  const owner = accountRef.current;
  analysisRequestRef.current = controller;
  const current = () => !controller.signal.aborted &&
    analysisRequestRef.current === controller && accountRef.current === owner;

  try {
    const analysisStartedAt = performance.now();
    const response = await fetch("/api/analyze", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        address: address.trim(),
        listing_price: Number(listingPrice),
        down_payment_percent: downPaymentPercent,
        interest_rate: interestRate,
        loan_term_years: loanTermYears,
        analysis_goal: analysisGoal,
        country: countryCode,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!current()) return;
    setAnalysisSeconds((performance.now() - analysisStartedAt) / 1000);

    if (!response.ok) {
  if (
    response.status === 429 &&
    data.code === "PROPERTY_ANALYSIS_LIMIT_REACHED"
  ) {
    setMessage(
      data.error ??
        "Real Estate Pro or Nestrova AI Pro is required for unlimited property analyses.",
    );

    setGuestRequiresSignup(false);
    setShowUpgradeModal(true);
  } else if (response.status === 429) {
    setMessage(
      data.detail ??
        "You have reached the current analysis limit.",
    );

    setGuestRequiresSignup(
      Boolean(data.requires_signup),
    );

    setShowUpgradeModal(true);
  } else if (response.status === 401) {
    setMessage(
      data.detail ??
        "Please sign in to analyze properties.",
    );
  } else {
    setMessage(
      data.detail ??
        data.error ??
        "Could not analyze this property.",
    );
  }

  return;
}

    setResult(data);
    setIsGuestResult(Boolean(data.is_guest));
    setIsPro(Boolean(data.server_verified_pro));

    if (typeof data?.usage?.remaining === "number") {
      setUsageRemaining(data.usage.remaining);
    }
  } catch {
    if (current()) setMessage("Server connection failed.");
  } finally {
    if (analysisRequestRef.current === controller) {
      analysisRequestRef.current = null;
      setLoading(false);
    }
  }
}

 async function unlockGuestResult() {
  if (!isLoaded || guestSubmitting) return;
  if (!guestEmail.trim() || !guestEmail.includes("@")) {
    setMessage("Enter a valid email to unlock the full report.");
    return;
  }

  setGuestSubmitting(true);
  const request = accountRequest();

  try {
    await fetch("/api/lead/capture", {
      method: "POST",
      signal: request.controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: guestEmail.trim(),
        address: result?.address,
        listing_price: result?.listing_price,
      }),
    });

    if (request.current()) setGuestUnlocked(true);
  } catch (error) {
    if (!request.current()) return;
    console.error(error);
    setMessage("Could not unlock the report. Try again.");
  } finally {
    request.finish();
    if (request.current()) setGuestSubmitting(false);
  }
}

 async function saveToPortfolio() {
  if (!isLoaded || saving) return;
  setMessage("");

  if (!result) return;

  if (!isSignedIn) {
    setMessage("Please sign in to save this property.");
    return;
  }

  setSaving(true);
  const request = accountRequest();

  try {
    const response = await fetch("/api/saved-properties", {
      method: "POST",
      signal: request.controller.signal,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        address: result.address,
        country: countryCode,
        ...parsePropertyLocationForCountry(result.address),

        price: result.listing_price,
        fairValue: countryCode === "US" ? readPriceEvidence(result).market ?? undefined : result.fair_value,
        estimatedRent: result.estimated_monthly_rent,

        brainScore: overallScore,
        recommendation: result.status,

        summary: [presentation?.notice, result.summary].filter(Boolean).join(" "),

imageUrl:
  result.image_url ??
  result.thumbnail ??
  result.photo_url ??
  null,

strengths: result.reasons ?? [],
risks: [],
      }),
    });

    const data = await response.json();
    if (!request.current()) return;

    if (!response.ok) {
      setMessage(data.error || "Could not save this property.");
      return;
    }

    setMessage("Property saved successfully.");
  } catch (error) {
    if (!request.current()) return;
    console.error(error);
    setMessage("Could not connect to the server.");
  } finally {
    request.finish();
    if (request.current()) setSaving(false);
  }
}

  async function generateReport() {
    if (!isLoaded || reportLoading) return;
    setMessage("");
    if (!result) return;
    if (!isSignedIn || !user?.id) return setMessage("Please sign in to generate an investment report.");

    setReportLoading(true);
    const request = accountRequest();

    try {
      const response = await fetch("/api/ask-ai/report", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: user.id, property: { ...result, country: countryCode }, investor_type: "Modern investor", is_pro: isPro }),
      });

      const data = await response.json();
      if (!request.current()) return;

      if (!response.ok) {
        setMessage(data.error || "Could not generate report.");
        setReportLoading(false);
        return;
      }

      if (data.report_id) {
        window.location.href = `/report/${data.report_id}`;
        return;
      }

      setMessage("Report generated.");
    } catch {
      if (request.current()) setMessage("Report generation failed.");
    } finally {
      request.finish();
      if (request.current()) setReportLoading(false);
    }
  }

  const overallScore = useMemo(
    () => Number(result?.overall_score ?? result?.deal_score ?? 0),
    [result]
  );
  const componentScores = readAnalysisScores(result);

  const grade = getGrade(overallScore);
  const priceEvidence = readPriceEvidence(result);
  const priceExpiry = (result as {
    price_evidence?: {current_listing?: {fresh_until?: unknown}}
  } | null)?.price_evidence?.current_listing?.fresh_until;

  useEffect(() => {
    if (!priceEvidence.listing?.fresh || typeof priceExpiry !== "string") return;
    const timer = setTimeout(
      () => refreshPriceEvidence(value => value + 1),
      Math.max(1, Date.parse(priceExpiry) - Date.now() + 1),
    );
    return () => clearTimeout(timer);
  }, [priceEvidence.listing?.fresh, priceExpiry]);

  const resultAction =
  result?.home_report?.recommendation_label ||
  (result?.status === "UNDERVALUED"
    ? "Consider Buying"
    : result?.status === "OVERPRICED"
      ? "Negotiate First"
      : result?.status || "Review Carefully");

const displayAddress = result
  ? result.address
      .replace(/\s+\uBBF8\uAD6D\s*$/i, "")
      .trim()
  : "";

const heroTitle = result
  ? displayAddress
  : "Property analysis";

const heroDescription = loading
  ? "Analyzing the selected property. Results will appear here when ready."
  : result
  ? `${resultAction} - ${overallScore}/100 investment score - ${priceEvidence.market === null
      ? "market value unavailable"
      : "estimated market value " + (priceEvidence.usesUSD
          ? priceUSD(priceEvidence.market)
          : moneyForCountry(priceEvidence.market))}.`
  : "Review property valuation, rental potential, and investment risk in one place.";

const resultLocation = result
  ? parsePropertyLocationForCountry(displayAddress)
  : {
      city: null,
      state: null,
    };

  return (
    <RealEstateAnalyzeShell>
      <main className="nestrova-analysis-v9 nestrova-v9f8-analysis nestrova-analysis-editorial relative min-h-screen overflow-hidden bg-[#0d1724] text-white">
      <div className="mx-auto w-full max-w-[1420px] px-5 py-6 md:px-8 md:py-8">
        <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
          <div className="rounded-[24px] border border-[#34475a]/70 bg-[#172636]/90 p-6 shadow-[0_18px_60px_rgba(0,0,0,0.16)] md:p-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#68d4c5]/20 bg-[#68d4c5]/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9fe7dc]">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.85)]" />
              Analyze
            </div>

            <h1 className="mt-5 max-w-4xl text-3xl font-semibold leading-[1.12] tracking-[-0.04em] md:text-[2.65rem]">
  {heroTitle}
</h1>

<p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
  {heroDescription}
</p>
{analysisSeconds !== null && (
  <p role="status" className="mt-2 text-xs text-[#a6c2d1]">
    Analysis API response: {analysisSeconds.toFixed(1)}s
  </p>
)}

{result ? (
  <div className="mt-6 flex flex-wrap items-center gap-3">
    <div
      className={`rounded-full border px-4 py-2 text-sm font-semibold ${getVerdictStyle(
        result.status,
      )}`}
    >
      {resultAction}
    </div>

    <div className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white/70">
      Grade {grade}
    </div>

    <div className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white/70">
      {overallScore}/100
    </div>
  </div>
) : null}

{result ? (
  <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
    <button
      onClick={generateReport}
      disabled={reportLoading}
      className="rounded-[14px] bg-white px-4 py-3 text-xs font-semibold text-black transition hover:bg-neutral-200 disabled:opacity-50 sm:rounded-full sm:px-6 sm:text-sm"
    >
      {reportLoading ? "Generating Report..." : "Generate AI Report"}
    </button>

    <button
      onClick={saveToPortfolio}
      disabled={saving}
      className="rounded-[14px] border border-white/10 bg-white/[0.06] px-4 py-3 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-50 sm:rounded-full sm:px-6 sm:text-sm"
    >
      {saving ? "Saving..." : "Save Property"}
    </button>
    <Link
  href="/saved"
  className="col-span-2 rounded-[14px] border border-cyan-400/20 bg-cyan-400/10 px-4 py-3 text-center text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/20 sm:col-span-1 sm:rounded-full sm:px-6 sm:text-sm"
>
  View Saved Deals
</Link>
  </div>
) : null}

            <div className={`nestrova-v10c-form-grid grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(10rem,0.55fr)_auto] ${result ? "mt-5" : "mt-8"}`}>
              <div className="min-w-0 md:col-span-2 2xl:col-span-1">
                <AddressAutocomplete
                  value={address}
                  onChange={setAddress}
                />
              </div>
              <input className={`min-w-0 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-sm font-semibold text-white outline-none placeholder:text-white/25 focus:border-white/25 md:min-w-[10rem] ${result ? "h-12" : "h-14"}`} aria-label="Listing price" inputMode="decimal" placeholder="Listing price" value={listingPrice} onChange={(e) => setListingPrice(e.target.value)} />
              <div className="nestrova-v10c-mobile-goal md:hidden">
  <label className="mb-2 block text-sm font-semibold text-white/70" htmlFor="nestrova-analysis-goal-mobile">
    What is your goal?
  </label>

  <select id="nestrova-analysis-goal-mobile"
    value={analysisGoal}
    onChange={(e) => setAnalysisGoal(e.target.value)}
    className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-white outline-none"
  >
    <option value="investment">Investment Property</option>
    <option value="primary_home">Primary Residence</option>
    <option value="comparison">Compare Homes</option>
    <option value="research">Just Researching</option>
  </select>
</div>
              <button onClick={analyzeProperty} disabled={loading || !isLoaded} className={`min-w-0 w-full rounded-2xl bg-emerald-300 px-5 text-sm font-bold text-black shadow-[0_18px_60px_rgba(110,231,183,0.12)] transition hover:-translate-y-0.5 hover:bg-emerald-200 disabled:cursor-not-allowed disabled:bg-white/[0.07] disabled:text-white/25 disabled:shadow-none disabled:hover:translate-y-0 ${result ? "h-12" : "h-14"}`}>
                {loading ? "Analyzing..." : "Analyze"}
              </button>
            </div>

<div className={result ? "mt-4 hidden md:block" : "mt-6 hidden md:block"}>
  <label className="mb-2 block text-sm font-semibold text-white/70" htmlFor="nestrova-analysis-goal-desktop">
    What is your goal?
  </label>

  <select id="nestrova-analysis-goal-desktop"
    value={analysisGoal}
    onChange={(e) => setAnalysisGoal(e.target.value)}
    className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-white outline-none"
  >
    <option value="investment">Investment Property</option>
    <option value="primary_home">Primary Residence</option>
    <option value="comparison">Compare Homes</option>
    <option value="research">Just Researching</option>
  </select>
</div>

            {message && <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.07] p-4 text-sm text-white/70">{message}</div>}
            {presentation?.notice && (
              <p role="note" className="mt-4 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/90">
                {presentation.notice}
              </p>
            )}
          </div>

          <aside
  aria-label="Membership and analysis access"
  className="min-w-0 self-start rounded-[24px] border border-[#34475a]/70 bg-[#172636]/95 p-5 md:p-6"
>
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
        Nestrova membership
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-[-0.035em] text-white">
        Your access
      </h2>
    </div>

    <span className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
      isPro
        ? "border-[#68d4c5]/30 bg-[#68d4c5]/[0.08] text-[#9ce8dc]"
        : "border-white/15 bg-white/[0.04] text-slate-300"
    }`}>
      {isPro ? "Pro active" : "Free plan"}
    </span>
  </div>

  <p className="mt-4 text-base font-medium text-slate-100">
    {isPro
      ? isAllAccess
        ? "Nestrova AI Pro · All Access"
        : "Real Estate Pro"
      : "Nestrova Free"}
  </p>

  {result && (
    <p className="mt-2 text-sm text-slate-300">
      Property grade {grade} · Investment score {overallScore}/100
    </p>
  )}

  <div className="mt-6 grid grid-cols-2 gap-3">
    <div className={`min-w-0 rounded-xl border p-4 ${
      !isPro
        ? "border-[#68d4c5]/35 bg-[#68d4c5]/[0.07]"
        : "border-white/10 bg-[#101e2c]"
    }`}>
      <p className="text-sm font-semibold text-white">Free</p>
      <p className="mt-2 text-xs leading-5 text-slate-300">
        Up to 5 property analyses per month
      </p>
      {!isPro && (
        <p className="mt-3 text-xs font-medium text-[#9ce8dc]">
          Current plan
        </p>
      )}
    </div>

    <div className={`min-w-0 rounded-xl border p-4 ${
      isPro
        ? "border-[#68d4c5]/35 bg-[#68d4c5]/[0.07]"
        : "border-white/10 bg-[#101e2c]"
    }`}>
      <p className="text-sm font-semibold text-white">Pro</p>
      <p className="mt-2 text-xs leading-5 text-slate-300">
        Unlimited property analyses
      </p>
      {isPro && (
        <p className="mt-3 text-xs font-medium text-[#9ce8dc]">
          Current plan
        </p>
      )}
    </div>
  </div>

  <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
    <span className="text-xs text-slate-400">
      Monthly analysis allowance
    </span>
    <span className="text-right text-sm font-semibold text-white">
      {isPro
        ? "Unlimited"
        : typeof usageRemaining === "number" && usageRemaining >= 0
          ? `${usageRemaining} remaining`
          : "Checking usage"}
    </span>
  </div>

  <Link
    href={isPro ? "/settings/billing" : "/pricing#plans"}
    className="mt-5 inline-flex w-full items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/[0.09]"
  >
    {isPro ? "Manage membership" : "Explore Pro"}
  </Link>
</aside>
        </section>

        {loading && <section className="mt-8 grid gap-4">{[1,2,3].map((item) => <div key={item} className="animate-pulse rounded-[34px] border border-white/10 bg-white/[0.055] p-6"><div className="h-5 w-48 rounded-full bg-white/10" /><div className="mt-5 h-8 w-2/3 rounded-full bg-white/10" /><div className="mt-6 grid gap-4 md:grid-cols-5">{[1,2,3,4,5].map((metric) => <div key={metric} className="h-16 rounded-2xl bg-white/10" />)}</div></div>)}</section>}

        {result && (
          <>
            <section className="mt-8">
              <section
  aria-label="Property overview"
  className="mt-6 rounded-[22px] border border-[#34475a]/65 bg-[#172636]/90 p-5 sm:p-7"
>
  <div className="flex flex-wrap items-start justify-between gap-4">
    <div className="min-w-0 flex-1">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#78d9cc]">
        Property overview
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-[-0.035em] text-white sm:text-2xl">
        Investment snapshot
      </h2>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        AI-generated estimates, not a verified live listing.
      </p>
    </div>
    <div className="shrink-0 rounded-xl border border-[#68d4c5]/25 bg-[#68d4c5]/[0.08] px-4 py-2 text-sm font-semibold text-[#9ce7da]">
      Score {overallScore}/100
    </div>
  </div>

  <dl className="mt-5 grid gap-3 sm:grid-cols-2">
    <PropertyPriceDetailsV11 result={result} formatPrice={moneyForCountry} />
    <div className="min-w-0 rounded-xl border border-white/10 bg-[#101e2c] p-4">
      <dt className="text-xs text-slate-400">Estimated monthly rent</dt>
      <dd className="mt-2 break-words text-lg font-semibold text-white">
        {moneyForCountry(result.estimated_monthly_rent)}
      </dd>
    </div>
    <div className="min-w-0 rounded-xl border border-white/10 bg-[#101e2c] p-4">
      <dt className="text-xs text-slate-400">Estimated monthly cash flow</dt>
      <dd className="mt-2 break-words text-lg font-semibold text-white">
        {moneyForCountry(result.estimated_monthly_cash_flow)}
      </dd>
    </div>
  </dl>
  {countryCode === "US" && <LocalMarketContext address={result.address} className="mt-4" />}
</section>
            </section>

            <section className="mt-6">
              <PriceValueComparison
                result={result}
                formatPrice={moneyForCountry}
              />
            </section>


            <section className="mt-6">
              <h3 className="mb-4 text-lg font-semibold text-white">
                Property Location
              </h3>

              <PropertyMap address={result.address} />
            </section>
            {result.comparables?.length ? (
              <>
                <section className="mt-8">
                  <ComparableProperties
                    comparables={result.comparables}
                    priceLabel={comparablePriceLabel(result)}
                  />
                </section>

                <section className="mt-6">
                  <AIHeadToHead
                    priceLabel={priceEvidence.listing
                      ? priceEvidence.listing.fresh ? "Observed asking price" : "Last observed asking price"
                      : "Analysis input price"}
                    comparablePriceLabel={comparablePriceLabel(result)}
                    current={{
                      address: result.address,
                      listingPrice:
                        priceEvidence.listing?.amount ?? priceEvidence.input,
                      fairValue:
                        priceEvidence.market,
                      bedrooms:
                        result.bedrooms,
                      bathrooms:
                        result.bathrooms,
                      squareFootage:
                        result.square_footage,
                      yearBuilt:
                        result.year_built,
                    }}
                    bestComparable={
                      rankedComparables(result.comparables)[0]
                    }
                  />
                </section>
              </>
            ) : null}

            <section className="mt-8 grid gap-6">
              {(() => {
  const action =
    result.home_report?.recommended_action ||
    (result.status === "UNDERVALUED"
      ? "CONSIDER_BUYING"
      : result.status === "OVERPRICED"
        ? "NEGOTIATE"
        : "REVIEW");

  const label =
    result.home_report?.recommendation_label ||
    (action === "BUY"
      ? "Strong Buy"
      : action === "CONSIDER_BUYING"
        ? "Consider Buying"
        : action === "NEGOTIATE"
          ? "Only at a Better Price"
          : action === "PASS"
            ? "Consider Other Homes"
            : "Review Carefully");

  const thesis =
    result.home_report?.investment_thesis ||
    result.summary ||
    "Review the price, monthly ownership costs, and property condition before making a decision.";

  const strengths =
    result.home_report?.key_strengths?.length
      ? result.home_report.key_strengths
      : result.reasons?.slice(0, 3) || [];

  const risks =
    result.home_report?.key_risks?.length
      ? result.home_report.key_risks
      : [
          "Confirm the property condition with a professional inspection.",
          "Review taxes, insurance, HOA fees, and closing costs.",
        ];

  const recommendationStyle =
    action === "BUY"
      ? "border-emerald-400/25 bg-emerald-400/[0.09] text-emerald-200"
      : action === "CONSIDER_BUYING"
        ? "border-cyan-400/25 bg-cyan-400/[0.09] text-cyan-200"
        : action === "NEGOTIATE"
          ? "border-amber-400/25 bg-amber-400/[0.09] text-amber-200"
          : action === "PASS"
            ? "border-red-400/25 bg-red-400/[0.09] text-red-200"
            : "border-white/15 bg-white/[0.07] text-white";

  return (
    <div className="rounded-[44px] border border-white/10 bg-gradient-to-br from-white/[0.09] to-white/[0.035] p-6 shadow-[0_40px_140px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:p-8">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white/35">
            Nestrova Recommendation
          </p>

          <div
            className={`mt-4 inline-flex rounded-full border px-4 py-2 text-sm font-semibold ${recommendationStyle}`}
          >
            {label}
          </div>

          <h2 className="mt-5 text-3xl font-semibold tracking-[-0.04em] md:text-4xl">
            Should you buy this home?
          </h2>

          <p className="mt-4 max-w-3xl text-base leading-7 text-white/60">
            {thesis}
          </p>
        </div>


      </div>

      <div className="mt-7 grid gap-5 lg:grid-cols-2">
        <div className="rounded-[28px] border border-emerald-400/15 bg-emerald-400/[0.055] p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
            Why it may be a good fit
          </p>

          <div className="mt-4 grid gap-3">
            {strengths.length > 0 ? (
              strengths.map((strength) => (
                <div
                  key={strength}
                  className="flex gap-3 text-sm leading-6 text-white/65"
                >
                  <span className="text-emerald-300">&rarr;</span>
                  <span>{strength}</span>
                </div>
              ))
            ) : (
              <p className="text-sm leading-6 text-white/50">
                Review the detailed scores below for this home&apos;s strongest
                features.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-[28px] border border-amber-400/15 bg-amber-400/[0.055] p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
            Things to check
          </p>

          <div className="mt-4 grid gap-3">
            {risks.map((risk) => (
              <div
                key={risk}
                className="flex gap-3 text-sm leading-6 text-white/65"
              >
                <span className="text-amber-300">!</span>
                <span>{risk}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
})()}
            <div className="rounded-[44px] border border-white/10 bg-white/[0.06] p-6 shadow-[0_40px_140px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:p-8">
              <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white/35">Executive Decision</p>
                  <h2 className="mt-2 text-5xl font-semibold tracking-[-0.06em]">{result.status}</h2>
                  <p className="mt-4 max-w-4xl text-sm leading-6 text-white/55">{result.summary}</p>
                </div>
                <div
                  className={`flex shrink-0 items-center gap-3 rounded-[18px] border px-4 py-3 ${getVerdictStyle(
                    result.status,
                  )}`}
                >
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[0.16em] opacity-65">
                      Investment Grade
                    </p>

                    <p className="mt-1 text-2xl font-black tracking-[-0.05em]">
                      {grade}
                    </p>
                  </div>

                  <div className="h-8 w-px bg-current opacity-20" />

                  <p className="text-sm font-bold">
                    {overallScore}/100
                  </p>
                </div>
              </div>

              <div className={result ? "mt-4" : "mt-6"}>
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-200/60">
                      Investment Score Dashboard
                    </p>

                    <h3 className="mt-2 break-words text-2xl font-black tracking-[-0.045em] [overflow-wrap:anywhere]">
                      How this opportunity scores.
                    </h3>
                  </div>

                  <p className="max-w-xl text-sm leading-6 text-white/35">
                    A visual breakdown of deal quality, market outlook,
                    neighborhood strength, and the combined score.
                  </p>
                </div>

                <div className="mt-5 grid auto-rows-fr gap-4 sm:grid-cols-2 2xl:grid-cols-4">
                  {componentScores.deal !== null && (<ScoreProgressCard
                    title="Deal Score"
                    value={componentScores.deal}
                    tone="emerald"
                    icon={
                      <GaugeIcon className="h-5 w-5" />
                    }
                    description="Property deal assessment"
                  />)}

                  {componentScores.forecast !== null && (<ScoreProgressCard
                    title="Forecast"
                    value={componentScores.forecast}
                    tone="cyan"
                    icon={
                      <TrendUpIcon className="h-5 w-5" />
                    }
                    description={
                      result.forecast_outlook ||
                      "Future market outlook"
                    }
                  />)}

                  {componentScores.neighborhood !== null && (<ScoreProgressCard
                    title="Neighborhood"
                    value={
                      componentScores.neighborhood
                    }
                    tone="amber"
                    icon={
                      <LocationIcon className="h-5 w-5" />
                    }
                    description={
                      result.neighborhood_grade
                        ? `Neighborhood grade ${result.neighborhood_grade}`
                        : "Local market quality"
                    }
                  />)}

                  {componentScores.combined !== null && (<ScoreProgressCard
                    title="Combined score"
                    value={
                      componentScores.combined
                    }
                    tone="violet"
                    icon={
                      <BrainIcon className="h-5 w-5" />
                    }
                    description="Average of deal, forecast and neighborhood scores"
                  />)}
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <button onClick={saveToPortfolio} disabled={saving} className="rounded-full bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-neutral-200 disabled:bg-white/30">
                  {saving ? "Saving..." : "Save to Portfolio"}
                </button>
                <button onClick={generateReport} disabled={reportLoading} className="rounded-full border border-white/10 bg-white/[0.06] px-5 py-3 text-sm font-semibold text-white/65 transition hover:bg-white/10 hover:text-white">
                  {reportLoading ? "Generating..." : "Generate AI Report"}
                </button>
                {!isPro && <a href="/pricing" className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-5 py-3 text-center text-sm font-semibold text-emerald-300 transition hover:bg-emerald-400/15">Upgrade for More Analyses</a>}
              </div>
            </div>

              {result.home_report && (
  <div className="mt-8 rounded-[40px] border border-violet-400/20 bg-gradient-to-br from-violet-500/10 via-indigo-500/5 to-cyan-500/10 p-8 backdrop-blur-2xl">
    <div className="flex flex-col gap-6 lg:flex-row lg:justify-between">
      <div className="flex-1">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-300">
          Nestrova Executive Brief
        </p>

        <h3 className="mt-3 text-3xl font-semibold">
          {result.home_report.recommendation_label ??
            result.home_report.recommended_action ??
            "AI Recommendation"}
        </h3>

        <p className="mt-5 max-w-3xl leading-8 text-white/70">
          {result.home_report.investment_thesis ??
            result.summary ??
            "Nestrova analyzed this property using valuation, rental demand, financing assumptions and local market conditions."}
        </p>
      </div>

    </div>

    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <div className="rounded-3xl border border-emerald-400/20 bg-emerald-400/10 p-6">
        <p className="text-xs uppercase tracking-[0.2em] text-emerald-300">
          Top Strengths
        </p>

        <div className="mt-4 space-y-3">
          {(result.home_report.key_strengths ?? []).map((item) => (
            <div key={item} className="flex gap-3 text-sm text-white/80">
              <span className="text-emerald-300">&rarr;</span>
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-3xl border border-amber-400/20 bg-amber-400/10 p-6">
        <p className="text-xs uppercase tracking-[0.2em] text-amber-300">
          Primary Risks
        </p>

        <div className="mt-4 space-y-3">
          {(result.home_report.key_risks ?? []).map((item) => (
            <div key={item} className="flex gap-3 text-sm text-white/80">
              <span className="text-amber-300">!</span>
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
)}

{countryCode==="US" && <FiveYearForecast key={result.address} home={result} />}
<FloatingAIAssistant
  propertyContext={{
    address: result.address,
    year_built: result.year_built,
    analysis_schema_version: result.analysis_schema_version,
    evidence_notice: result.evidence_notice,
    listing_price: result.listing_price,
    fair_value: countryCode === "US" ? priceEvidence.market ?? undefined : result.fair_value,
    fair_value_low: countryCode === "US" ? priceEvidence.range?.[0] : result.fair_value_low,
    fair_value_high: countryCode === "US" ? priceEvidence.range?.[1] : result.fair_value_high,
    discount_percent: presentation?.priceLimited ? undefined : result.discount_percent,
    estimated_monthly_rent: result.estimated_monthly_rent,
    gross_rent_yield: result.gross_rent_yield,
    estimated_monthly_cash_flow:
      result.estimated_monthly_cash_flow,
    deal_score: result.deal_score,
    overall_score: result.overall_score,
    confidence_score: result.confidence_score,
    status: result.status,
    summary: result.summary,
    reasons: result.reasons,
    forecast_score: result.forecast_score,
    forecast_outlook: result.forecast_outlook,
    forecast_reasons: result.forecast_reasons,
    expected_appreciation: result.expected_appreciation,
    neighborhood_score: result.neighborhood_score,
    neighborhood_grade: result.neighborhood_grade,
    neighborhood_reasons: result.neighborhood_reasons,
    negotiation: result.negotiation,
    financing: {
      down_payment: result.down_payment,
      loan_amount: result.loan_amount,
      monthly_mortgage: result.monthly_mortgage,
      monthly_property_tax: result.monthly_property_tax,
      monthly_insurance: result.monthly_insurance,
      monthly_maintenance: result.monthly_maintenance,
    },
    home_report: result.home_report,
  }}
/>

            <div className="relative overflow-hidden rounded-[38px] border border-cyan-400/20 bg-cyan-400/[0.05] p-6 backdrop-blur-2xl">
  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-cyan-300">
    {presentation?.priceLimited ? "Illustrative Offer Scenarios" : "AI Negotiation"}
  </p>

  {presentation?.offerUnavailable ? (
    <p className="mt-4 text-sm leading-6 text-white/75">
      {result.negotiation?.strategy || "Offer targets are unavailable until price evidence is verified."}
    </p>
  ) : (<>
  <div
    className={
      isGuestResult && !guestUnlocked
        ? "pointer-events-none select-none blur-md"
        : ""
    }
  >
    <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-xs text-white/40">{presentation?.priceLimited ? "Scenario Offer" : "Suggested Offer"}</p>
        <p className="mt-2 text-2xl font-semibold">
          {moneyForCountry(result.negotiation?.suggested_offer)}
        </p>
      </div>

      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-xs text-white/40">{presentation?.priceLimited ? "Scenario Target" : "Target Offer"}</p>
        <p className="mt-2 text-2xl font-semibold">
          {moneyForCountry(result.negotiation?.recommended_target)}
        </p>
      </div>

      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-xs text-white/40">{presentation?.priceLimited ? "Scenario Upper Bound" : "Maximum Offer"}</p>
        <p className="mt-2 text-2xl font-semibold">
          {moneyForCountry(result.negotiation?.maximum_offer)}
        </p>
      </div>

      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-xs text-white/40">{presentation?.priceLimited ? "Modeled Price Difference" : "Potential Savings"}</p>
        <p className="mt-2 text-2xl font-semibold text-emerald-300">
          {moneyForCountry(result.negotiation?.estimated_savings)}
        </p>
      </div>
    </div>
    <p className="mt-4 text-xs leading-5 text-white/50">
      {presentation?.priceLimited
        ? "Scenario values are illustrative, not verified offer recommendations or promised savings. Confirm recent comparable sales."
        : negotiationSavingsBasis(result)
        ? "Potential savings compares the analysis input price with the target offer, with a minimum of zero. Values are rounded and transaction costs are excluded."
        : "The calculation basis for the reported savings is unavailable. Compare the offers with the analysis input price before making a decision."}
    </p>

    <div className="mt-6 rounded-2xl border border-white/10 bg-black/20 p-4 text-sm leading-7 text-white/65">
      {result.negotiation?.strategy}
    </div>
  </div>

  {isGuestResult && !guestUnlocked && (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/55 px-6 text-center backdrop-blur-sm">
      <p className="text-sm font-semibold text-white">
        Unlock your negotiation strategy and offer range for free.
      </p>

      <div className="flex w-full max-w-sm flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={guestEmail}
          onChange={(event) => setGuestEmail(event.target.value)}
          placeholder="you@email.com"
          className="w-full rounded-full border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none"
        />
        <button
          type="button"
          onClick={unlockGuestResult}
          disabled={guestSubmitting}
          className="whitespace-nowrap rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-neutral-200 disabled:opacity-50"
        >
          {guestSubmitting ? "Unlocking..." : "Unlock Free"}
        </button>
      </div>
    </div>
  )}
  </>)}
</div>

            <div className="grid min-w-0 gap-6 xl:grid-cols-3">
              <div className="flex min-w-0 flex-col rounded-[32px] border border-cyan-300/15 bg-cyan-300/[0.055] p-6 backdrop-blur-2xl">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-200/60">
                      Forecast Outlook
                    </p>

                    <h3 className="mt-3 break-words text-2xl font-black tracking-[-0.045em] [overflow-wrap:anywhere]">
                      {result.forecast_outlook ||
                        "Outlook unavailable"}
                    </h3>
                  </div>

                  <div className="shrink-0 rounded-[16px] border border-cyan-300/15 bg-cyan-300/10 px-4 py-3 text-right">
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-200/45">
                      Annual score assumption
                    </p>

                    <p className="mt-1 text-xl font-black text-cyan-100">
                      {Number.isFinite(result.expected_appreciation) ? result.expected_appreciation!.toFixed(1)+"%" : "Unavailable"}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex-1 space-y-3">
                  {(result.forecast_reasons ?? []).length >
                  0 ? (
                    (result.forecast_reasons ?? []).map(
                      (reason) => (
                        <div
                          key={reason}
                          className="flex min-w-0 gap-3 rounded-[18px] border border-white/10 bg-black/20 p-4 text-sm leading-6 text-white/58"
                        >
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" />

                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                            {reason}
                          </span>
                        </div>
                      ),
                    )
                  ) : (
                    <p className="rounded-[18px] border border-dashed border-white/10 bg-black/15 p-4 text-sm leading-6 text-white/35">
                      Forecast reasoning will appear when
                      sufficient market data is available.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex min-w-0 flex-col rounded-[32px] border border-amber-300/15 bg-amber-300/[0.05] p-6 backdrop-blur-2xl">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-200/60">
                      Neighborhood Profile
                    </p>

                    <h3 className="mt-3 break-words text-2xl font-black tracking-[-0.045em] [overflow-wrap:anywhere]">
                      {result.neighborhood_grade ||
                        "Neighborhood Profile"}
                    </h3>
                  </div>

                  <span className="shrink-0 rounded-full border border-amber-300/15 bg-amber-300/10 px-3 py-2 text-xs font-bold text-amber-100">
                    Area Intelligence
                  </span>
                </div>

                <div className="mt-6 flex-1 space-y-3">
                  {(result.neighborhood_reasons ?? [])
                    .length > 0 ? (
                    (
                      result.neighborhood_reasons ?? []
                    ).map((reason) => (
                      <div
                        key={reason}
                        className="flex min-w-0 gap-3 rounded-[18px] border border-white/10 bg-black/20 p-4 text-sm leading-6 text-white/58"
                      >
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />

                        <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                          {reason}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="rounded-[18px] border border-dashed border-white/10 bg-black/15 p-4 text-sm leading-6 text-white/35">
                      Neighborhood details will appear when
                      local data is available.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex min-w-0 flex-col rounded-[32px] border border-violet-300/15 bg-violet-300/[0.05] p-6 backdrop-blur-2xl">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-violet-200/60">
                    Financing
                  </p>

                  <h3 className="mt-3 text-2xl font-black tracking-[-0.045em]">
                    Monthly Ownership Stack
                  </h3>
                </div>

                <div className="mt-6 grid flex-1 gap-3">
                  {[
                    [
                      "Down Payment",
                      moneyForCountry(result.down_payment),
                    ],
                    [
                      "Loan Amount",
                      moneyForCountry(result.loan_amount),
                    ],
                    [
                      "Mortgage",
                      `${moneyForCountry(
                        result.monthly_mortgage,
                      )}/mo`,
                    ],
                    [
                      "Property Tax",
                      `${moneyForCountry(
                        result.monthly_property_tax,
                      )}/mo`,
                    ],
                    [
                      "Insurance",
                      `${moneyForCountry(
                        result.monthly_insurance,
                      )}/mo`,
                    ],
                    [
                      "Maintenance",
                      `${moneyForCountry(
                        result.monthly_maintenance,
                      )}/mo`,
                    ],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="flex min-w-0 items-center justify-between gap-4 rounded-[17px] border border-white/10 bg-black/20 px-4 py-3"
                    >
                      <span className="min-w-0 truncate text-sm text-white/38">
                        {label}
                      </span>

                      <span className="shrink-0 text-sm font-bold text-white/75">
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-[38px] border border-white/10 bg-white/[0.055] p-6 backdrop-blur-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white/35">Why this score?</p>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {(result.reasons || []).map((reason) => (
                  <div key={reason} className="rounded-[24px] border border-white/10 bg-black/20 p-4 text-sm text-white/60">{reason}</div>
                ))}
              </div>
            </div>
          </section>

          </>
        )}
      </div>
      {showUpgradeModal && (
  <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-5 backdrop-blur-md">
    <div className="relative w-full max-w-lg overflow-hidden rounded-[36px] border border-white/10 bg-[#111]/95 p-8 shadow-[0_40px_160px_rgba(0,0,0,0.75)]">
      <div className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />

      <div className="relative">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-emerald-300/70">
          {guestRequiresSignup ? "Free Preview Used" : "Free Plan Limit"}
        </p>

        <h2 className="mt-4 text-4xl font-semibold tracking-[-0.05em] text-white">
          {guestRequiresSignup
            ? "You've used your free preview analysis."
            : "Monthly analysis limit reached."}
        </h2>

        <p className="mt-4 text-sm leading-7 text-white/50">
          {guestRequiresSignup
            ? "Sign up free to get 3 property analyses every month, or go Pro for up to 100 per month."
            : "The Free plan includes 3 property analyses per month. Upgrade to Nestrova Pro for up to 100 monthly analyses and advanced investment tools."}
        </p>

        <div className="mt-7 grid gap-3 rounded-[26px] border border-white/10 bg-black/25 p-5 text-sm text-white/60">
          {guestRequiresSignup ? (
            <>
              <p>3 free property analyses every month</p>
              <p>Save and compare properties</p>
              <p>Full negotiation &amp; offer strategy on every report</p>
            </>
          ) : (
            <>
              <p>100 property analyses per month</p>
              <p>AI investment reports</p>
              <p>Advanced comparison and portfolio tools</p>
              <p>Advanced investment intelligence</p>
            </>
          )}
        </div>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          {guestRequiresSignup ? (
            <SignInButton mode="modal">
              <button className="flex-1 rounded-full bg-white px-6 py-4 text-center text-sm font-semibold text-black transition hover:bg-neutral-200">
                Sign Up Free
              </button>
            </SignInButton>
          ) : (
            <a
              href="/pricing"
              className="flex-1 rounded-full bg-white px-6 py-4 text-center text-sm font-semibold text-black transition hover:bg-neutral-200"
            >
              Upgrade to Pro
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowUpgradeModal(false)}
            className="flex-1 rounded-full border border-white/10 bg-white/[0.06] px-6 py-4 text-sm font-semibold text-white/65 transition hover:bg-white/10 hover:text-white"
          >
            Not Now
          </button>
        </div>
      </div>
    </div>
  </div>
)}
      </main>
    </RealEstateAnalyzeShell>
  );
}
