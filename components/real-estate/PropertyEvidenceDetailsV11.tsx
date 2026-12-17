"use client";
import PriceCheck from "@/components/real-estate/PriceCheckV12F";
import LocalMarketContext from "@/components/real-estate/LocalMarketContextV12P";
import { useEffect, useRef, useState } from "react";
import { parseListingLocation } from "@/lib/real-estate/listing-location";

type Property = {
  address: string;
  year_built?: number | null;
  square_footage?: number | null;
  price_evidence?: unknown;
};

type HistoryRow = {
  date: string;
  price: number;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function positive(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isFinite(value) && value > 0;
}

function listingEvidence(value: unknown) {
  const listing = record(record(value)?.current_listing);

  if (
    !listing ||
    listing.source !== "RentCast sale listings" ||
    listing.currency !== "USD" ||
    typeof listing.provider_property_id !== "string" ||
    !listing.provider_property_id.trim()
  ) return null;

  return listing;
}

function validDay(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) return false;

  const timestamp = Date.parse(value + "T00:00:00Z");

  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value &&
    value <= new Date().toISOString().slice(0, 10);
}

function readListingHistory(value: unknown): HistoryRow[] {
  const raw = listingEvidence(value)?.listing_history;

  if (!Array.isArray(raw)) return [];

  const dates = new Map<string, number | null>();

  for (const item of raw) {

    const row = record(item);
    const date = row?.listing_date;
    const price = row?.last_known_asking_price;

    if (!validDay(date) || !positive(price)) continue;

    if (!dates.has(date)) {
      dates.set(date, price);
    } else if (dates.get(date) !== price) {
      // Do not select an arbitrary price for conflicting entries.
      dates.set(date, null);
    }
  }

  const result: HistoryRow[] = [];

  for (const [date, price] of dates) {
    if (positive(price)) result.push({date, price});
  }

  return result
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);
}

function askingPerSqft(value: unknown, sqft: unknown): number | null {
  const amount = listingEvidence(value)?.amount;

  if (!positive(amount) || !positive(sqft)) return null;

  const result = amount / sqft;

  return positive(result) ? result : null;
}

function usd(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(value);
}

type PropertyFact = [label: string, value: string];

function PropertyFacts({ title, rows }: { title: string; rows: PropertyFact[] }) {
  if (!rows.length) return null;

  return (
    <div>
      <h3 className="mb-3 text-xs font-semibold text-slate-200">{title}</h3>
      <dl className="grid grid-cols-2 gap-2">
        {rows.map(([label, value], i) => (
          <div
            key={label}
            className={
              "min-w-0 rounded-xl border border-white/10 bg-[#14212d] p-3" +
              (i === rows.length - 1 && rows.length % 2 === 1 ? " col-span-2" : "")
            }
          >
            <dt className="text-[11px] text-slate-400">{label}</dt>
            <dd className="mt-1 break-words text-sm font-semibold tabular-nums text-white">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function constructionYear(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) &&
    value >= 1600 && value <= 2100;
}

function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function recordFacts(value: unknown): PropertyFact[] {
  const facts = record(value);
  const rows: PropertyFact[] = [];
  if (!facts) return rows;

  const tax = record(facts.annual_tax);
  if (tax && nonnegative(tax.amount)) {
    const year = typeof tax.year === "number" && Number.isInteger(tax.year)
      ? " (" + tax.year + ")" : "";
    rows.push(["Annual property tax" + year, usd(tax.amount)]);
  }
  if (nonnegative(facts.hoa_monthly)) {
    rows.push(["Monthly HOA fee", usd(facts.hoa_monthly)]);
  }
  if (positive(facts.lot_sqft)) {
    rows.push(["Lot size", facts.lot_sqft.toLocaleString("en-US") + " sqft"]);
  }
  if (constructionYear(facts.year_built)) {
    rows.push(["Recorded year built", String(facts.year_built)]);
  }
  return rows;
}

function PropertyRecordHistory({
  address,
  propertyId
}: {
  address: string;
  propertyId: string | null;
}) {

  const [result,setResult] =
    useState<Record<string,unknown> | null>(null);

  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");

  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => active.current?.abort();
  }, []);

  const place = parseListingLocation(address);

  const canonical = place?.kind === "address"
    ? place.property_address
    : null;

  async function load(mode:"cached" | "full") {

    if (!canonical || !propertyId || active.current) return;

    const controller = new AbortController();

    active.current = controller;
    setBusy(true);
    setError("");

    try {

      const response = await fetch("/api/property-records",{
        method:"POST",
        credentials:"same-origin",
        headers:{"Content-Type":"application/json"},
        signal:controller.signal,
        body:JSON.stringify({
          address:canonical,
          property_id:propertyId,
          mode
        })
      });

      const payload = record(await response.json());

      if (controller.signal.aborted) return;

      if (!response.ok) {
        throw new Error(
          typeof payload?.detail === "string"
            ? payload.detail
            : "Unable to load property records."
        );
      }

      if (
        !payload ||
        payload.address !== canonical ||
        payload.property_id !== propertyId ||
        !["record","cached_sale","missing"].includes(
          String(payload.kind)
        )
      ) {
        throw new Error("Property record identity mismatch.");
      }

      setResult(payload);

    } catch (err) {

      if (!controller.signal.aborted) {
        setError(
          err instanceof Error
            ? err.message
            : "Property records unavailable."
        );
      }

    } finally {

      if (active.current === controller) {
        active.current = null;

        if (!controller.signal.aborted) {
          setBusy(false);
        }
      }
    }
  }

  const history = Array.isArray(result?.sale_history)
    ? result.sale_history.flatMap(item => {

        const row = record(item);
        const date = row?.date;
        const amount = row?.amount;

        return validDay(date) && positive(amount)
          ? [{date,amount}]
          : [];

      }).slice(0,20)
    : [];

  const full = result?.kind === "record";
  const facts = full ? recordFacts(result?.facts) : [];
  const cached = result?.cache_status === "hit";
  const usage = result?.usage_charged === true
    ? "1 search used"
    : result?.usage_charged === false ? "No search used" : "";
  const status = cached ? "Cached response"
    : full ? "New lookup"
    : result?.reason === "cache_miss" ? "No cached record"
    : result?.reason === "not_found" ? "No matching record" : "";

  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-200">
          Recorded sale history
        </h3>
        <div role="status" aria-live="polite" aria-atomic="true">
          {result && !busy && !error && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {status && (
                <span className={cached
                  ? "rounded-full bg-[#173b39] px-2.5 py-1 font-semibold text-[#96ede0]"
                  : "rounded-full bg-[#20313e] px-2.5 py-1 font-semibold text-slate-200"
                }>
                  {status}
                </span>
              )}
              {usage && <span className="text-slate-300">{usage}</span>}
            </div>
          )}
        </div>
      </div>

      {(!full || history.length > 0) && (
        <p className="text-[11px] leading-5 text-slate-400">
          Completed sales appear here as county records become available.
        </p>
      )}

      {history.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#14212d] p-3">

          <p className="text-[11px] text-slate-400">
            Most recent recorded sale
          </p>

          <p className="mt-1 text-xl font-semibold text-white">
            {usd(history[0].amount)}
          </p>

          <p className="mt-1 text-xs text-slate-400">
            {history[0].date}
          </p>

          <div className="mt-3 max-h-52 overflow-y-auto border-t border-white/10">

            {history.map(row => (
              <div
                key={row.date}
                className="flex justify-between gap-3 border-b border-white/5 py-3 text-xs"
              >
                <span className="text-slate-400">{row.date}</span>
                <span className="font-semibold text-white">
                  {usd(row.amount)}
                </span>
              </div>
            ))}

          </div>

        </div>
      )}

      {result?.kind === "cached_sale" && (
        <p className="text-[11px] leading-5 text-slate-400">
          RentCast valuation records include one saved sale. Retrieval date unknown.
        </p>
      )}

      {result?.kind === "missing" && !busy && !error && (
        <p className="text-xs leading-5 text-slate-300">
          {result.reason === "not_found"
            ? "RentCast could not match this property."
            : "Load property records to check for sales and other details."}
        </p>
      )}

      {full && history.length === 0 && (
        <p className="text-xs leading-5 text-slate-300">
          {facts.length > 0
            ? "No recorded sale prices were available for this property."
            : "No recorded sale prices or additional property details were available for this address."}
        </p>
      )}

      {result?.conflicting_sale_dates_omitted === true && (
        <p className="text-xs text-amber-200">
          Conflicting sale entries were omitted.
        </p>
      )}

      {full && (
        <>
          <PropertyFacts title="Additional property records" rows={facts} />
          <p className="text-[11px] leading-5 text-slate-400">
            RentCast property records
            {typeof result?.fetched_at === "string"
              ? " · Retrieved " + result.fetched_at.slice(0, 10)
              : ""}
          </p>
        </>
      )}

      {!full && canonical && propertyId && (
        <div className="flex flex-wrap gap-2">

          {!result && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void load("cached")}
              className="rounded-lg border border-[#70d6c6]/30 px-3 py-2 text-xs font-semibold text-[#83dfd0] disabled:opacity-50"
            >
              Check cached records
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void load("full")}
            className="rounded-lg bg-[#70d6c6] px-3 py-2 text-xs font-semibold text-[#102523] disabled:opacity-50"
          >
            Load property records
          </button>

        </div>
      )}

      {!full && canonical && propertyId && (
        <p className="text-[10px] leading-5 text-slate-400">
          Checking the cache is free. A new lookup may use one search.
        </p>
      )}

      {(!canonical || !propertyId) && (
        <p className="text-xs text-slate-400">
          A complete address and property identifier are required.
        </p>
      )}

      {busy && (
        <p role="status" className="text-xs text-slate-400">
          Loading property records...
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}

    </div>
  );
}


export default function PropertyEvidenceDetailsV11({
  deal
}: {
  deal: Property;
}) {

  const history = readListingHistory(deal.price_evidence);
  const rawId = listingEvidence(deal.price_evidence)?.provider_property_id;
  const propertyId = typeof rawId === "string" ? rawId : null;

  const perSqft = askingPerSqft(
    deal.price_evidence,
    deal.square_footage
  );

  const overview: PropertyFact[] = [];
  if (constructionYear(deal.year_built)) {
    overview.push(["Year built", String(deal.year_built)]);
  }
  if (perSqft !== null) overview.push(["Asking price / sqft", usd(perSqft)]);

  return (
    <div className="my-4 space-y-4 border-t border-white/10 pt-4">
      <dl className="empty:hidden"><PriceCheck key={JSON.stringify([deal.address,propertyId])} row={deal} address={deal.address} /></dl>
      <LocalMarketContext address={deal.address} />
      <PropertyFacts title="Property overview" rows={overview} />

      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Listing price history
          </h3>
          <span className="text-[10px] text-[#7edfd1]">
            RentCast
          </span>
        </div>

        <p className="mt-1 text-[11px] leading-5 text-slate-400">
          Last known asking price for each listing date. Recorded sales appear separately below.
        </p>

        {history.length > 0 ? (
          <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#172632] text-slate-400">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Listed date
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Last known ask
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.map(row => (
                  <tr key={row.date} className="border-t border-white/10">
                    <td className="px-3 py-3 text-slate-300">
                      {row.date}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-white">
                      {usd(row.price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-2 rounded-xl border border-white/10 bg-[#14212d] p-3 text-xs leading-5 text-slate-400">
            No historical asking prices were returned for this listing.
          </div>
        )}
      </div>

      <PropertyRecordHistory
        key={JSON.stringify([deal.address, propertyId])}
        address={deal.address}
        propertyId={propertyId}
      />

    </div>
  );
}
