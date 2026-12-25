"use client";
import { listingPriceText } from "@/lib/real-estate/price-evidence-display";
import PropertyEvidenceDetailsV11 from "@/components/real-estate/PropertyEvidenceDetailsV11";
import { parseListingLocation } from "@/lib/real-estate/listing-location";
import { PROPERTY_TYPES, parseListingFilters, describeListingFilters, type ListingFilters } from "@/lib/real-estate/listing-filters";


import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { SignInButton, useUser } from "@/components/auth/ClerkCompat";
import RealEstateAreaMapV9, { type SearchBounds } from "@/components/real-estate/RealEstateAreaMapV9";
import NestrovaRealEstateSEO from "@/components/seo/NestrovaRealEstateSEO";

type Deal = {
  address: string;
  city?: string;
  state?: string;
  latitude?: number | null;
  longitude?: number | null;
  property_type?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  square_footage?: number | null;
  year_built?: number | null;
  price_evidence?: unknown;
  listing_price?: number | null;
  fair_value?: number | null;
  estimated_monthly_rent?: number | null;
  estimated_monthly_cash_flow?: number | null;
  gross_rent_yield?: number | null;
  deal_score?: number | null;
  status?: string | null;
};

type SearchResponse = {
  pagination?: PageInfo;
  mode?: string;
  deals?: Deal[];
  detail?: string;
  count?: number;
  total_analyzed?: number;
};

type PageInfo = {
  offset: number;
  page_size: number;
  provider_count: number;
  next_offset: number | null;
  end_reason: "page_cap" | "provider_end" | null;
};

type BrowseQuery = {
  city: string;
  state: string;
  max_price: number;
  mode: "browse";
  limit: number;
  map_bounds?: SearchBounds;
  zip_code?: string;
  property_address?: string;
  listing_filters?: ListingFilters;
};

function checkedPage(payload: SearchResponse, offset: number, expected?: number): PageInfo {
  const p = payload.pagination;
  if (!p || p.offset !== offset || ![10,25].includes(p.page_size) ||
      (expected !== undefined && p.page_size !== expected) ||
      offset < 0 || offset % p.page_size || offset > 3*p.page_size ||
      !Number.isSafeInteger(p.provider_count) || p.provider_count < 0 || p.provider_count > p.page_size ||
      !Array.isArray(payload.deals) || payload.deals.length > p.provider_count) {
    throw new Error("Invalid listing page. Start a new search.");
  }

  const full = p.provider_count === p.page_size;
  const capped = full && offset >= 3*p.page_size;

  if (p.next_offset !== (full && !capped ? offset+p.page_size : null) ||
      p.end_reason !== (capped ? "page_cap" : full ? null : "provider_end")) {
    throw new Error("Invalid pagination response.");
  }

  return p;
}

function mergeListings(previous: Deal[], incoming: Deal[]): Deal[] {
  const addresses = new Set<string>();
  const ids = new Set<string>();
  const result: Deal[] = [];

  for (const row of [...previous, ...incoming]) {
    if (!row || typeof row.address !== "string") continue;

    const address = row.address.trim().toLowerCase().replace(/\s+/g, " ");
    const evidence = row.price_evidence as {current_listing?: {provider_property_id?: unknown}} | null | undefined;
    const rawId = evidence?.current_listing?.provider_property_id;
    const id = typeof rawId === "string" ? rawId.trim() : "";

    if (!address || addresses.has(address) || (id && ids.has(id))) continue;

    addresses.add(address);
    if (id) ids.add(id);
    result.push(row);
  }

  return result;
}

type Phase = "idle" | "loading" | "results" | "error" | "signin";

function filterListings(rows: Deal[], type: string, beds: number, baths: number, sqft: number) {
  return rows.filter((r) => (!type || r.property_type === type)
    && (!beds || (typeof r.bedrooms === "number" && r.bedrooms >= beds))
    && (!baths || (typeof r.bathrooms === "number" && r.bathrooms >= baths))
    && (!sqft || (typeof r.square_footage === "number" && r.square_footage >= sqft)));
}

function sortListings(rows: Deal[], sort: string) {
  if (sort === "default") return rows;

  return [...rows].sort((a, b) => {
    const x = a.listing_price, y = b.listing_price;

    const validX = typeof x === "number" && Number.isFinite(x) && x > 0;
    const validY = typeof y === "number" && Number.isFinite(y) && y > 0;
    if (!validX) return validY ? 1 : 0;
    if (!validY) return -1;

    return sort === "asc" ? x - y : y - x;
  });
}

function listingFacts(deal: Deal) {
  return [
    deal.property_type,
    typeof deal.bedrooms === "number" ? `${deal.bedrooms} beds` : null,
    typeof deal.bathrooms === "number" ? `${deal.bathrooms} baths` : null,
    typeof deal.square_footage === "number" ? `${deal.square_footage.toLocaleString("en-US")} sqft` : null,
  ].filter(Boolean).join(" · ") || "Property details unavailable";
}

function ListingCardPrice({ deal }: { deal: Deal }) {
  const full = listingPriceText(deal);
  const split = full.indexOf(" (");
  return (
    <div className="min-w-0">
      <p className="text-xl font-semibold tracking-tight text-white">
        {split < 0 ? full : full.slice(0, split)}
      </p>
      {split >= 0 && <p className="mt-1 text-[11px] text-slate-400">{full.slice(split + 1)}</p>}
    </div>
  );
}

// NESTROVA_V9F4B_LINK
// Automatically start only when a positive price is available.
function propertyAnalysisHref(deal: Deal): string {
  const params = new URLSearchParams({
    address: deal.address,
    country: "US",
  });

  const price = deal.listing_price;

  if (
    typeof price === "number" &&
    Number.isFinite(price) &&
    price > 0
  ) {
    params.set("price", String(price));
    params.set("autostart", "1");
  }

  return `/analyze?${params.toString()}`;
}

function trackExploreV16(
  eventName: string,
  signedIn: boolean,
  metadata: Record<string, string | number> = {}
) {
  let sessionId: string | undefined;

  try {
    sessionId = sessionStorage.getItem("nestrova_v16_session") || undefined;

    if (!sessionId) {
      sessionId = crypto.randomUUID();
      sessionStorage.setItem("nestrova_v16_session", sessionId);
    }
  } catch {}

  void fetch("/api/analytics/event", {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event_name: eventName,
      page_path: window.location.pathname === "/" ? "/" : "/real-estate",
      metadata: {
        actor: signedIn ? "member" : "guest",
        ...(sessionId ? { session_id: sessionId } : {}),
        ...metadata
      }
    })
  }).catch(() => {});
}

export default function RealEstateWorkspaceV9() {
  const { isLoaded, isSignedIn, user } = useUser();
  const accountKey = isLoaded ? user?.id ?? "guest" : null;
  const accountRef = useRef<string | null>(accountKey);
  accountRef.current = accountKey;
  const previousAccountRef = useRef<string | null>(null);
  const [activeTab, setActiveTab] = useState<"explore" | "guide">("explore");

  const [locationQuery, setLocationQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("0");
  const [filterDraft, setFilterDraft] = useState<Record<string, string>>({});

  const [mapLocation, setMapLocation] = useState("");
  const [viewport, setViewport] = useState<SearchBounds | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [choice, setSelected] = useState<Deal | null>(null);
  const [propertyType, setPropertyType] = useState("");
  const [beds, setBeds] = useState(0);
  const [baths, setBaths] = useState(0);
  const [sqft, setSqft] = useState(0);
  const [sort, setSort] = useState("default");

  const types = useMemo(() => Array.from(new Set(deals.flatMap((r) => r.property_type ? [r.property_type] : []))).sort(), [deals]);

  const filtered = useMemo(() => filterListings(deals, propertyType, beds, baths, sqft), [deals, propertyType, beds, baths, sqft]);

  const visible = useMemo(() => sortListings(filtered, sort), [filtered, sort]);

  const selected = choice && filtered.includes(choice) ? choice : visible[0] ?? null;

  function resetFilters() {
    setPropertyType("");
    setBeds(0);
    setBaths(0);
    setSqft(0);
    setSort("default");
  }

  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = resultsRef.current;
    if (!list || !selected) return;

    const card = Array.from(
      list.querySelectorAll<HTMLElement>("[data-listing-address]")
    ).find((item) => item.dataset.listingAddress === selected.address);

    if (!card) return;

    const a = card.getBoundingClientRect();
    const b = list.getBoundingClientRect();

    if (a.top < b.top || a.bottom > b.bottom) {
      list.scrollTop += a.top - b.top - 8;
    }
  }, [selected, sort]);

  const selectAddress = useCallback((address: string) => {
    setSelected(filtered.find((deal) => deal.address === address) ?? null);
  }, [filtered]);

  // NESTROVA_V9F3_SAVE
  const [savedAddresses, setSavedAddresses] = useState<string[]>([]);
  const [savingAddress, setSavingAddress] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState("");
  const [searchSeconds, setSearchSeconds] = useState<number | null>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const saveRequestRef = useRef<AbortController | null>(null);
  const queryRef = useRef<BrowseQuery | null>(null);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreNotice, setMoreNotice] = useState("");
  const [searchRevision, setSearchRevision] = useState(0);

  useEffect(() => {
    return () => {
      requestRef.current?.abort();
      saveRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    const previous = previousAccountRef.current;
    previousAccountRef.current = accountKey;
    if (previous !== null && previous !== accountKey) {
      requestRef.current?.abort();
      requestRef.current = null;
      saveRequestRef.current?.abort();
      saveRequestRef.current = null;
      queryRef.current = null;
      setDeals([]);
      setSelected(null);
      setPageInfo(null);
      setMoreLoading(false);
      setMoreNotice("");
      setSavingAddress(null);
      setSaveNotice("");
      setSearchSeconds(null);
      setNotice("");
      setPhase("idle");
    }
  }, [isLoaded, accountKey]);

  useEffect(() => {
    setSavedAddresses([]);
    if (!isLoaded || !isSignedIn || !user?.id) return;
    const controller = new AbortController();
    const owner = accountKey;

    void (async () => {
      try {
        const response = await fetch("/api/saved-properties", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) return;

        const payload = (await response.json()) as {
          properties?: Array<{ address?: string | null }>;
        };

        if (!controller.signal.aborted && accountRef.current === owner && Array.isArray(payload.properties)) {
          setSavedAddresses(
            payload.properties
              .map((property) =>
                typeof property.address === "string"
                  ? property.address.trim().toLowerCase()
                  : ""
              )
              .filter(Boolean)
          );
        }
      } catch {
        // Saving remains available if the initial list fails to load.
      }
    })();

    return () => {
      controller.abort();
    };
  }, [isLoaded, isSignedIn, user?.id, accountKey]);

  async function saveDeal(deal: Deal) {
    if (!isLoaded) return;
    if (!isSignedIn || !user?.id) {
      trackExploreV16("re_signup_prompt_v16", false, { reason: "save_property" });
      setSaveNotice("Sign in to save this property.");
      return;
    }

    if (saveRequestRef.current) return;

    const key = deal.address.trim().toLowerCase();

    if (savedAddresses.includes(key)) {
      setSaveNotice("This property is already saved.");
      return;
    }

    setSavingAddress(deal.address);
    setSaveNotice("");
    const controller = new AbortController();
    const owner = accountRef.current;
    saveRequestRef.current = controller;
    const current = () => !controller.signal.aborted && accountRef.current === owner;

    try {
      const response = await fetch("/api/saved-properties", {
        method: "POST",
        signal: controller.signal,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: deal.address,
          city: deal.city ?? "",
          state: deal.state ?? "",
          price: deal.listing_price ?? null,
          fairValue: deal.fair_value ?? null,
          estimatedRent: deal.estimated_monthly_rent ?? null,
          brainScore: deal.deal_score ?? null,
          recommendation: deal.status ?? null,
          summary:
            "Saved sale listing. Detailed value analysis has not been requested.",
          strengths: [],
          risks: [],
        }),
      });

      const result = (await response.json().catch(() => null)) as
        | { success?: boolean; error?: string }
        | null;
      if (!current()) return;

      if (!response.ok || result?.success !== true) {
        throw new Error(
          result?.error ?? "Could not save this property."
        );
      }

      setSavedAddresses((previous) =>
        previous.includes(key) ? previous : [...previous, key]
      );
      setSaveNotice("Property saved. Open Saved to review it.");
    } catch (error) {
      if (!current()) return;
      setSaveNotice(
        error instanceof Error
          ? error.message
          : "Unable to save this property."
      );
    } finally {
      if (saveRequestRef.current === controller) {
        saveRequestRef.current = null;
        setSavingAddress(null);
      }
    }
  }

  async function search(event?: FormEvent<HTMLFormElement>, area?: SearchBounds) {
    event?.preventDefault();
    if (!isLoaded || requestRef.current || phase === "loading") return;
    const startedAt = performance.now();
    setSearchSeconds(null);

    const location = area ? null : parseListingLocation(locationQuery);

    if (!area && !location) {
      setNotice("Enter a city and state, five-digit ZIP code, or complete property address.");
      setPhase("error");
      return;
    }

    const budget = Number(maxPrice);

    if (!Number.isSafeInteger(budget) || budget < 0) {
      setNotice("Select a valid maximum price.");
      setPhase("error");
      return;
    }

    let filters: ListingFilters;

    try {
      const raw = Object.fromEntries(
        Object.entries(filterDraft)
          .filter(([, value]) => value !== "")
          .map(([key, value]) => [
            key, key === "property_type" ? value : Number(value)
          ])
      );

      filters = parseListingFilters(raw, budget);

    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invalid search filters.");
      setPhase("error");
      return;
    }

    queryRef.current = null;
    setPageInfo(null);
    setMoreNotice("");
    setSearchRevision(v => v + 1);
    setDeals([]);
    setSelected(null);
    resetFilters();
    setViewport(area ?? null);
    setMapLocation(area ? "Map area" : location!.mapTarget);
    setNotice("");

    if (!isSignedIn && (area || location?.property_address || Object.keys(filters).length > 0)) {
      setNotice("Sign in free for address, map-area, or advanced-filter searches.");
      trackExploreV16("re_signup_prompt_v16", false, { reason: "guest_search_scope" });
      setPhase("signin");
      return;
    }

    const query: BrowseQuery = {
      city: area ? "Map area" : location!.city,
      state: area ? "US" : location!.state,
      max_price: budget,
      ...(Object.keys(filters).length ? { listing_filters: filters } : {}),
      mode: "browse",
      ...(area ? {map_bounds: area} : {}),
      ...(location?.zip_code ? {zip_code: location.zip_code} : {}),
      ...(location?.property_address ? {property_address: location.property_address} : {}),
      limit: 25,
    };
    const controller = new AbortController();
    const owner = accountRef.current;
    requestRef.current = controller;
    setPhase("loading");

    trackExploreV16("re_search_started_v16", Boolean(isSignedIn), {
      scope: area ? "map" : location?.kind ?? "city"
    });

    try {
      const response = await fetch("/api/find-deals", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({...query, page_offset: 0}),
      });

      const payload = (await response.json()) as SearchResponse;

      if (controller.signal.aborted || accountRef.current !== owner) return;

      if (!response.ok) {
        setNotice(
          typeof payload.detail === "string"
            ? payload.detail
            : "Search is unavailable right now."
        );
        const signup = response.status === 401 ||
          (!isSignedIn && response.status === 429);

        trackExploreV16("re_search_failed_v16", Boolean(isSignedIn), {
          status: response.status
        });

        if (signup) {
          trackExploreV16("re_signup_prompt_v16", Boolean(isSignedIn), {
            reason: "search_response",
            status: response.status
          });
        }

        setPhase(signup ? "signin" : "error");
        return;
      }

      if (payload.mode !== "browse" || !Array.isArray(payload.deals)) {
        throw new Error("Search response did not include a result list.");
      }

      const page = checkedPage(payload, 0);
      const validDeals = mergeListings([], payload.deals);
      queryRef.current = query;
      setPageInfo(page);

      setDeals(validDeals);
      setSelected(validDeals[0] ?? null);
      setSearchSeconds((performance.now() - startedAt) / 1000);

      trackExploreV16("re_search_completed_v16", Boolean(isSignedIn), {
        result_count: validDeals.length,
        duration_ms: Math.round(performance.now() - startedAt)
      });

      setPhase("results");
    } catch (error) {
      if (controller.signal.aborted || accountRef.current !== owner) return;
      setNotice(
        error instanceof Error ? error.message : "Search connection failed."
      );
      trackExploreV16("re_search_failed_v16", Boolean(isSignedIn), {
        reason: "connection_or_response"
      });
      setPhase("error");
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }

  async function loadMore() {
    const query = queryRef.current;
    const offset = pageInfo?.next_offset;

    if (!query || !pageInfo || offset == null || requestRef.current || !isLoaded || !isSignedIn) return;

    const controller = new AbortController();
    const owner = accountRef.current;
    requestRef.current = controller;
    setMoreLoading(true);
    setMoreNotice("");

    try {
      const response = await fetch("/api/find-deals", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({...query, page_offset: offset, expected_page_size: pageInfo.page_size}),
      });

      const payload = await response.json() as SearchResponse;
      if (controller.signal.aborted || accountRef.current !== owner) return;

      if (!response.ok) throw new Error(typeof payload.detail === "string" ? payload.detail : "Unable to load more listings.");

      if (payload.mode !== "browse" || !Array.isArray(payload.deals)) throw new Error("Invalid listing response.");

      const page = checkedPage(payload, offset, pageInfo.page_size);
      const merged = mergeListings(deals, payload.deals);

      setDeals(merged);
      setPageInfo(page);
      setMoreNotice(`${merged.length-deals.length} additional unique listings loaded.`);

    } catch (error) {
      if (!controller.signal.aborted && accountRef.current === owner) setMoreNotice(error instanceof Error ? error.message : "Unable to load more listings.");
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setMoreLoading(false);
      }
    }
  }

  return (
    <section
      aria-labelledby="nestrova-property-workspace-title"
      className="nestrova-v10c-explore w-full overflow-hidden rounded-[28px] border border-white/10 bg-[#0d151f] text-white shadow-[0_20px_70px_rgba(0,0,0,0.18)]"
    >
      <div className="px-5 pb-8 pt-6 sm:px-8 sm:pt-8 lg:px-10">
        {!isSignedIn && (
          <div className="mb-9 flex items-center justify-between gap-4 border-b border-white/10 pb-5">
            <Link href="/" className="flex items-center gap-3">
              <Image
                src="/brand/nestrova-diagonal-icon.svg"
                alt="Nestrova"
                width={32}
                height={32}
              />
              <span className="text-base font-semibold tracking-tight">
                Nestrova
              </span>
            </Link>
            <nav className="flex items-center gap-5 text-xs font-medium text-slate-300">
              <Link href="/pricing" className="hover:text-white">
                Plans
              </Link>
              <SignInButton className="hover:text-white">
                Sign in
              </SignInButton>
            </nav>
          </div>
        )}

        <header className="nestrova-v10c-hero max-w-3xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7edfd1]">
            Real Estate Intelligence
          </p>
          <h1
            id="nestrova-property-workspace-title"
            className="mt-3 text-[clamp(2rem,3.5vw,3.2rem)] font-semibold leading-[1.13] tracking-[-0.05em]"
          >
            Find the right property.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-7 text-slate-400">
            Explore sale listings, compare properties, and check AI-estimated value.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Real Estate workspace"
          className="mt-8 flex flex-wrap gap-2 border-b border-white/10 pb-4"
        >
          <button
            id="nestrova-explore-tab"
            role="tab"
            type="button"
            aria-selected={activeTab === "explore"}
            aria-controls="nestrova-explore-panel"
            onClick={() => setActiveTab("explore")}
            className={`rounded-xl px-5 py-3 text-sm font-semibold transition ${
              activeTab === "explore"
                ? "bg-[#70d6c6] text-[#102523]"
                : "bg-white/[0.045] text-slate-400 hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            Explore Properties
          </button>

          <button
            id="nestrova-guide-tab"
            role="tab"
            type="button"
            aria-selected={activeTab === "guide"}
            aria-controls="nestrova-guide-panel"
            onClick={() => setActiveTab("guide")}
            className={`rounded-xl px-5 py-3 text-sm font-semibold transition ${
              activeTab === "guide"
                ? "bg-[#70d6c6] text-[#102523]"
                : "bg-white/[0.045] text-slate-400 hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            Guide
          </button>
        </div>

        <div
          id="nestrova-explore-panel"
          role="tabpanel"
          aria-labelledby="nestrova-explore-tab"
          hidden={activeTab !== "explore"}
          className={activeTab === "explore" ? "block" : "hidden"}
        >
        <form
          onSubmit={(event) => void search(event)}
          role="search"
          className="nestrova-v10c-search mt-8 grid gap-3 rounded-[20px] border border-white/10 bg-white/[0.035] p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,0.8fr)_auto] xl:items-end"
        >
          <label className="block min-w-0">
            <span className="mb-2 block text-xs font-medium text-slate-300">
              Location
            </span>
            <div className="relative">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-4 top-4 h-4 w-4 text-[#7edfd1]">
                <circle cx="11" cy="11" r="7" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                name="location"
                required
                value={locationQuery}
                onChange={(event) => setLocationQuery(event.target.value)}
                placeholder="City, ZIP code, or property address"
                maxLength={300}
                autoComplete="off"
                spellCheck={false}
                className="h-12 w-full rounded-xl border border-white/10 bg-[#101a25] pl-11 pr-4 text-sm text-white outline-none focus:border-[#6dd6c7]"
              />
            </div>
          </label>

          <label className="block min-w-0">
            <span className="mb-2 block text-xs font-medium text-slate-300">
              Maximum price
            </span>
            <input
              type="number"
              name="max_price"
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              value={maxPrice === "0" ? "" : maxPrice}
              placeholder="Any price"
              onChange={(event) => setMaxPrice(event.target.value)}
              className="h-12 w-full rounded-xl border border-white/10 bg-[#101a25] px-3 text-sm text-white outline-none focus:border-[#6dd6c7]"
            />
          </label>

          <button
            type="submit"
            disabled={!isLoaded || phase === "loading" || moreLoading}
            className="h-12 rounded-xl bg-[#6ed6c6] px-7 text-sm font-semibold text-[#102523] transition hover:bg-[#92e8dc] disabled:cursor-wait disabled:opacity-60"
          >
            {!isLoaded ? "Checking account..." : phase === "loading" ? "Searching..." : "Search"}
          </button>
          <details className="col-span-full rounded-xl border border-white/10 bg-[#101a25]">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#83dfd0]">
              Advanced filters
            </summary>

            <div className="grid gap-3 border-t border-white/10 p-4 sm:grid-cols-2 xl:grid-cols-3">

              {([
                ["min_price", "Minimum price ($)", 1, 9007199254740991, 1],
                ["min_beds", "Minimum bedrooms", 1, 100, 1],
                ["min_baths", "Minimum bathrooms", 0.5, 100, 0.5],
                ["min_sqft", "Minimum living area (sqft)", 1, 1000000, 1],
                ["min_year", "Year built or later", 1600, 2100, 1],
              ] as const).map(([key, label, min, max, step]) => (
                <label key={key} className="block min-w-0">
                  <span className="mb-2 block text-xs font-medium text-slate-300">{label}</span>
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={filterDraft[key] ?? ""}
                    placeholder="Any"
                    onChange={(event) => setFilterDraft(old => ({...old, [key]: event.target.value}))}
                    className="h-11 w-full rounded-xl border border-white/10 bg-[#172430] px-3 text-sm text-white outline-none focus:border-[#6dd6c7]"
                  />
                </label>
              ))}

              <label className="block min-w-0">
                <span className="mb-2 block text-xs font-medium text-slate-300">Property type</span>
                <select
                  value={filterDraft.property_type ?? ""}
                  onChange={(event) => setFilterDraft(old => ({...old, property_type: event.target.value}))}
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#172430] px-3 text-sm text-white"
                >
                  <option value="">All property types</option>
                  {PROPERTY_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>

              <div className="col-span-full flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={!isLoaded || phase === "loading" || moreLoading}
                  onClick={() => { setFilterDraft({}); setMaxPrice("0"); }}
                  className="text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50"
                >
                  Reset search filters
                </button>

                <button
                  type="submit"
                  disabled={!isLoaded || phase === "loading" || moreLoading}
                  className="rounded-xl bg-[#70d6c6] px-5 py-3 text-sm font-semibold text-[#102523] disabled:opacity-50"
                >
                  Search matching properties
                </button>
              </div>

              <p className="col-span-full text-xs leading-5 text-slate-400">
                Apply filters with Search or Search this area. Load more uses the last submitted criteria.
              </p>

            </div>
          </details>
        </form>
        {!isSignedIn && (
          <p data-price-sample="v1"
            className="mt-3 text-sm leading-6 text-slate-300">
            Try a limited city or ZIP preview when available, or{" "}
            <Link
              href="/is-this-house-overpriced"
              prefetch={false}
              className="font-semibold text-[#88efd5] underline underline-offset-4">
              see a sample price check
            </Link>{" "}without an account.
          </p>
        )}

        <p className="mt-3 text-xs text-slate-400">
          Search by city and state, ZIP code, or full street address. RentCast observed asking prices; not a complete or live MLS feed.
        </p>

        <details data-v16-trust="source-guide" className="mt-3 rounded-xl border border-white/10 bg-[#101a25] px-4 py-3 text-xs leading-6 text-slate-300">
          <summary className="cursor-pointer font-medium text-[#83dfd0]">
            How we report property prices
          </summary>

          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Asking price: the most recent supported listing observation, with its date when available.</li>
            <li>Estimated market value: a model estimate, not an appraisal or a confirmed sale.</li>
            <li>Recorded sales and comparable evidence are shown separately when the source supports them. Missing evidence is not replaced with invented figures.</li>
          </ul>
        </details>

        {phase === "results" && queryRef.current && (
          <div className="mt-3 rounded-lg border border-[#70d6c6]/15 bg-[#70d6c6]/5 px-4 py-3 text-xs text-slate-300">
            <span className="font-semibold text-[#83dfd0]">Applied search: </span>
            {describeListingFilters(
              queryRef.current.listing_filters ?? {},
              queryRef.current.max_price
            )}
          </div>
        )}

        <div className="nestrova-v10c-results-layout mt-8 grid min-w-0 gap-5 xl:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
          <section
            aria-label="Sale listing results"
            aria-live="polite"
            className="min-w-0 overflow-hidden rounded-[22px] border border-white/10 bg-[#121d29]"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">Properties for sale</h2>
                <p className="mt-1 text-xs text-slate-400">
                  {phase === "results"
                    ? `${visible.length} of ${deals.length} loaded listings${searchSeconds !== null ? ` · ${searchSeconds.toFixed(1)}s` : ""}`
                    : "Search results appear here"}
                </p>
              </div>
            </div>

            {phase === "results" && deals.length > 0 && (
              <div className="border-b border-white/10 p-4 text-xs">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-300">Filter loaded listings</span>
                  <button type="button" onClick={resetFilters} className="text-[#8ce3d6]">Reset</button>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <label>Property type
                    <select value={propertyType} onChange={(e) => setPropertyType(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#101a25] p-2 text-white">
                      <option value="">All types</option>
                      {types.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>

                  {([
                    ["Beds", beds, setBeds, [0,1,2,3,4,5]],
                    ["Baths", baths, setBaths, [0,1,2,3,4]],
                    ["Sqft", sqft, setSqft, [0,1000,1500,2000,3000,4000]],
                  ] as const).map(([label, value, setter, values]) => (
                    <label key={label}>{label}
                      <select value={value} onChange={(e) => setter(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-white/10 bg-[#101a25] p-2 text-white">
                        {values.map((v) => <option key={v} value={v}>{v === 0 ? "Any" : `${v.toLocaleString("en-US")}+`}</option>)}
                      </select>
                    </label>
                  ))}

                  <label>Sort
                    <select value={sort} onChange={(e) => setSort(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#101a25] p-2 text-white">
                      <option value="default">Default</option>
                      <option value="asc">Price: low to high</option>
                      <option value="desc">Price: high to low</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            {saveNotice && (
              <p
                role="status"
                className="border-b border-white/10 bg-[#152a36] px-5 py-3 text-xs text-[#b8e9e1]"
              >
                {saveNotice}
              </p>
            )}

            {phase === "idle" && (
              <div className="px-6 py-14 text-center text-sm leading-7 text-slate-400">
                Enter a city or zoom the map and choose Search this area.
              </div>
            )}

            {phase === "loading" && (
              <div className="px-6 py-14 text-center text-sm text-slate-300">
                Finding available sale listings...
              </div>
            )}

            {phase === "signin" && (
              <div className="px-6 py-10">
                <h3 className="font-semibold">Continue with your account</h3>
                <p className="mt-3 text-sm leading-7 text-slate-400">
                  {notice || "Sign in free to continue exploring properties."}
                </p>
                <SignInButton
                  className="mt-5 inline-flex rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#101820]"
                >
                  Sign in
                </SignInButton>
              </div>
            )}

            {phase === "error" && (
              <div className="px-6 py-10">
                <p className="text-sm font-semibold text-white">
                  Search could not be completed
                </p>
                <p className="mt-3 text-sm leading-7 text-slate-400">
                  {notice}
                </p>
                <Link href="/pricing" className="mt-4 inline-block text-xs text-[#86ded2]">
                  View plan details
                </Link>
              </div>
            )}

            {phase === "results" && deals.length === 0 && (
              <div className="px-6 py-12 text-center text-sm leading-7 text-slate-400">
                {queryRef.current?.property_address
                  ? "No matching recent active sale listing was returned. Check the full address, including unit and ZIP code."
                  : "No eligible recent listings were returned for this search."}
                {pageInfo?.next_offset != null
                  ? " Load the next page to continue."
                  : " Try another location or price range."}
              </div>
            )}

            {phase === "results" && deals.length > 0 && visible.length === 0 && (
              <p className="px-6 py-10 text-sm text-slate-400">
                No loaded listings match these filters. Reset filters or search again.
              </p>
            )}

            {phase === "results" && visible.length > 0 && (
              <div ref={resultsRef} className="max-h-[440px] space-y-2 overflow-y-auto p-3 [scrollbar-width:thin]">
                {visible.map((deal, index) => (
                  <div
                    key={`${deal.address}-${index}`}
                    data-listing-address={deal.address}
                    className="space-y-2"
                  >
                    <button
                      type="button"
                    onClick={() => setSelected(deal)}
                    aria-pressed={selected === deal}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      selected === deal
                        ? "border-[#67d3c3]/50 bg-[#67d3c3]/[0.09]"
                        : "border-white/[0.07] bg-white/[0.025] hover:bg-white/[0.06]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <ListingCardPrice deal={deal} />
                      <span className="shrink-0 text-[11px] font-medium text-[#8ce3d6]">For sale</span>
                    </div>
                    <p className="mt-3 break-words text-sm font-medium text-slate-100">{deal.address}</p>
                    <p className="mt-2 text-xs leading-5 text-slate-400">{listingFacts(deal)}</p>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 px-1 pb-1">
                    <button
                      type="button"
                      onClick={() => void saveDeal(deal)}
                      disabled={
                        savingAddress !== null ||
                        savedAddresses.includes(
                          deal.address.trim().toLowerCase()
                        )
                      }
                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[#68d4c5]/35 bg-[#68d4c5]/[0.08] px-3 text-xs font-semibold text-[#91e8db] transition hover:bg-[#68d4c5]/[0.16] disabled:cursor-default disabled:opacity-60"
                    >
                      {savingAddress === deal.address
                        ? "Saving..."
                        : savedAddresses.includes(
                            deal.address.trim().toLowerCase()
                          )
                          ? "Saved"
                          : "Save property"}
                    </button>

                    <Link
                      href={propertyAnalysisHref(deal)}
                      onClick={() => trackExploreV16("re_analysis_opened_v16", Boolean(isSignedIn))}
                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.07]"
                    >
                      Analyze property ↗
                    </Link>
                  </div>
                  </div>
                ))}
              </div>
            )}

            {phase === "results" && pageInfo && (
              <div className="space-y-2 border-t border-white/10 p-4 text-xs text-slate-400">
                {pageInfo.next_offset !== null ? (
                  <>
                    {isSignedIn ? <>
                      <button type="button" onClick={() => void loadMore()} disabled={moreLoading} className="w-full rounded-xl border border-[#70d6c6]/40 bg-[#70d6c6]/10 px-4 py-3 font-semibold text-[#91e8db] disabled:opacity-50">
                        {moreLoading ? "Loading..." : "Load more listings"}
                      </button>
                      <p>Each uncached page uses one search allowance. Filters apply to loaded listings.</p>
                    </> : <>
                      <SignInButton className="inline-flex rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#101820]">
                        Sign in free to see more listings
                      </SignInButton>
                      <p>Up to one guest preview per network each day, subject to availability.</p>
                    </>}
                  </>
                ) : <p>{pageInfo.end_reason === "page_cap" ? "Search page limit reached. Refine your search to explore more." : "End of returned provider pages for this query."}</p>}
                {moreNotice && <p role="status">{moreNotice}</p>}
              </div>
            )}

            {selected && phase === "results" && (
              <div className="border-t border-white/10 bg-[#0f1924] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7edfd1]">
                  Selected property
                </p>
                <h3 className="mt-2 text-sm font-semibold">{selected.address}</h3>

                <p className="mt-4 text-lg font-semibold">{listingPriceText(selected)}</p>
                <p className="mt-2 text-sm text-slate-300">{listingFacts(selected)}</p>
                <p className="mt-3 text-xs text-slate-400">
                  Detailed value and rent estimates are available on request.
                </p>

                <PropertyEvidenceDetailsV11 deal={selected} />
                <Link
                  href={propertyAnalysisHref(selected)}
                  onClick={() => trackExploreV16("re_analysis_opened_v16", Boolean(isSignedIn))}
                  className="mt-5 inline-flex items-center justify-center rounded-xl bg-[#68d4c5] px-5 py-3 text-sm font-semibold text-[#0d1724] transition hover:bg-[#91e6da]"
                >
                  Analyze selected property ↗
                </Link>
              </div>
            )}
          </section>

          <RealEstateAreaMapV9
            location={mapLocation}
            selectedAddress={selected?.address}
            listings={filtered}
            onSelect={selectAddress}
            viewport={viewport}
            searching={phase === "loading" || moreLoading}
            searchRevision={searchRevision}
            onSearchArea={(area) => void search(undefined, area)}
          />
        </div>

        <p className="mt-5 text-xs leading-6 text-slate-500">
          Estimates are informational and depend on available data and assumptions.
          Verify property details, current pricing, rents, and financing independently.
        </p>
        </div>

        <div
          id="nestrova-guide-panel"
          role="tabpanel"
          aria-labelledby="nestrova-guide-tab"
          hidden={activeTab !== "guide"}
          className={activeTab === "guide" ? "block" : "hidden"}
        >
          <NestrovaRealEstateSEO />
        </div>
      </div>
    </section>
  );
}
