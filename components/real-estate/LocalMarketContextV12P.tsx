"use client";

import { useEffect, useState } from "react";
import { parseListingLocation } from "@/lib/real-estate/listing-location";
import type { LocalMarketReady } from "@/lib/real-estate/local-market-v12p";

const sourceUrl = "https://www.realtor.com/research/data/";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const month = new Intl.DateTimeFormat("en-US", {
  month: "long", year: "numeric", timeZone: "UTC"
});
const day = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});

function zipForAddress(address: string): string | null {
  const place = parseListingLocation(address);
  if (place?.kind === "zip") return place.zip_code ?? null;
  return place?.kind === "address"
    ? place.property_address?.match(/\b([0-9]{5})$/)?.[1] ?? null
    : null;
}

function readMarket(value: unknown, zip: string): LocalMarketReady | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Partial<LocalMarketReady>;
  if (row.status !== "ready" || row.zip !== zip ||
      typeof row.period !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.period) ||
      typeof row.sourceUpdated !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.sourceUpdated)) return null;
  const updated = Date.parse(row.sourceUpdated + "T00:00:00Z");
  if (!Number.isFinite(updated) || new Date(updated).toISOString().slice(0, 10) !== row.sourceUpdated) return null;
  if (![row.activeListings, row.priceReducedListings, row.medianDaysOnMarket].every(
    v => typeof v === "number" && Number.isFinite(v) && v >= 0
  ) || !(row.medianDaysOnMarket! > 0)) return null;
  return row as LocalMarketReady;
}

export default function LocalMarketContextV12P({
  address,
  className = ""
}: {
  address: string;
  className?: string;
}) {
  const zip = zipForAddress(address);
  const [market, setMarket] = useState<LocalMarketReady | null>(null);

  useEffect(() => {
    if (!zip) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/local-market?zip=" + zip, {
          signal: controller.signal,
          credentials: "same-origin"
        });
        const data = response.ok ? readMarket(await response.json(), zip) : null;
        if (!controller.signal.aborted) setMarket(data);
      } catch {
        if (!controller.signal.aborted) setMarket(null);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [zip]);

  // Hide the previous ZIP synchronously, before its effect is cleaned up.
  if (!zip || market?.zip !== zip) return null;

  const period = month.format(new Date(market.period + "-01T00:00:00Z"));
  const updated = day.format(new Date(market.sourceUpdated + "T00:00:00Z"));
  const metrics = [
    ["Active listings", number.format(market.activeListings)],
    ["Listings with price reductions", number.format(market.priceReducedListings)],
    ["Median days on market", number.format(market.medianDaysOnMarket) + " days"]
  ];

  return (
    <section
      aria-label={"Local market for ZIP " + zip}
      className={"min-w-0 rounded-xl border border-[#31514f] bg-[#102329] p-4 " + className}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">Local market</h3>
        <span className="text-xs font-medium text-[#98eadc]">ZIP {zip}</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-300">
        {period} &middot; Monthly snapshot &middot; All home types
      </p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col rounded-lg bg-white/[0.04] p-3">
            <dt className="text-[11px] leading-5 text-slate-300">{label}</dt>
            <dd className="mt-auto break-words pt-1 text-lg font-semibold tabular-nums text-white">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[11px] leading-5 text-slate-400">
        Source: <a href={sourceUrl} target="_blank" rel="noopener noreferrer"
          className="text-[#98eadc] underline decoration-[#98eadc]/40 underline-offset-2 hover:text-white">
          Realtor.com Economic Research
        </a>
        <span className="block">Updated {updated}</span>
      </p>
    </section>
  );
}
