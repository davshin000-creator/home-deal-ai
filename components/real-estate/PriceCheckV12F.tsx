"use client";

import { type ReactNode, useEffect, useState } from "react";
import { readPriceEvidence } from "@/lib/real-estate/price-evidence-display";

type Saved = {
  range: [number,number];
  market: number;
  saved: string;
};

const usd = new Intl.NumberFormat("en-US",{
  style:"currency",
  currency:"USD",
  minimumFractionDigits:0,
  maximumFractionDigits:2
}).format;

export default function PriceCheck({
  row,address,children
}:{
  row:unknown;
  address?:string;
  children?:ReactNode;
}) {
  const [saved,setSaved] = useState<Saved|null>(null);
  const [,tick] = useState(0);

  const p = readPriceEvidence(row);
  const ask = p.listing?.fresh === true;

  const expiry = (row as {
    price_evidence?:{
      current_listing?:{fresh_until?:string}
    }
  })?.price_evidence?.current_listing?.fresh_until;

  const lookup = ask && !p.range ? address : undefined;

  useEffect(()=>{
    if (!ask || !expiry) return;

    const id = setTimeout(
      ()=>tick(n=>n+1),
      Math.max(1,Date.parse(expiry)-Date.now()+1)
    );

    return ()=>clearTimeout(id);
  },[ask,expiry]);

  useEffect(()=>{
    if (!lookup) return;

    const ctl = new AbortController();

    const id = setTimeout(async()=>{
      try {
        const r = await fetch("/api/saved-price-range",{
          method:"POST",
          signal:ctl.signal,
          cache:"no-store",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({address:lookup})
        });

        const data = r.ok ? await r.json() : null;

        if (!ctl.signal.aborted &&
            typeof data?.saved==="string")
          setSaved(data);

      } catch {}
    },350);

    return ()=>{
      clearTimeout(id);
      ctl.abort();
    };
  },[lookup]);

  const evidence = p.range ? p : lookup ? saved : null;
  const price = p.input;

  if (!price ||
      !evidence?.market ||
      !Array.isArray(evidence.range) ||
      (address !== undefined && !ask) ||
      (p.listing && !ask))
    return children ?? null;

  const [lo,hi] = evidence.range;
  const market = evidence.market;

  if (![lo,hi,price,market].every(
        x=>Number.isFinite(x) && x>=0.01 && x<=1e12
      ) ||
      !(lo<hi && lo<=market && market<=hi))
    return children ?? null;

  const state = price<lo
    ? "Below range"
    : price>hi
    ? "Above range"
    : "Within range";

  const min = Math.min(lo,price);
  const max = Math.max(hi,price);
  const at = (v:number)=>4+92*(v-min)/(max-min);

  const diff = Math.abs(price-market);
  const pct = 100*diff/market;

  const delta = diff===0
    ? "Matches"
    : usd(diff)+" ("+
      (pct<0.05?"<0.1":pct.toFixed(1))+
      "%) "+(price>market?"above":"below");

  return (
    <div className="col-span-full min-w-0 rounded-2xl border border-[#31514f] bg-[#102329] p-4 text-sm text-slate-200">

      <dt className="flex flex-wrap items-center justify-between gap-2 font-semibold text-white">
        Price check
        <span className="rounded-full bg-[#20403f] px-3 py-1 text-xs text-[#97ebda]">
          {state}
        </span>
      </dt>

      <dd className="mt-3 space-y-3 tabular-nums">

        <div className="flex flex-wrap items-center justify-between gap-1">
          <span>
            {ask?"Asking price":"Analysis input"}
          </span>
          <strong className="text-lg text-white">
            {usd(price)}
          </strong>
        </div>

        <div
          aria-hidden="true"
          className="relative h-2 rounded-full bg-[#30424b]"
        >
          <div
            className="absolute h-full rounded-full bg-[#64cabb]"
            style={{
              left:at(lo)+"%",
              width:(at(hi)-at(lo))+"%"
            }}
          />

          <div
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#102329]"
            style={{left:at(price)+"%"}}
          />
        </div>

        <div className="flex flex-wrap justify-between gap-1 text-xs text-[#98eadc]">
          <span>Estimated range</span>
          <span>{usd(lo)} &ndash; {usd(hi)}</span>
        </div>

        <p className="border-t border-white/10 pt-3 text-sm">
          {delta} the {usd(market)} estimate.
        </p>

        <p className="text-xs leading-5 text-slate-400">
          {ask
            ? "Listing observed "+p.listing?.lastSeen
            : "Active listing price unverified."}

          {lookup && saved && (
            <span className="block">
              Analysis saved {saved.saved} UTC
            </span>
          )}

          <span className="block">
            RentCast AVM &middot; Valuation date unavailable
          </span>
        </p>

      </dd>
    </div>
  );
}
