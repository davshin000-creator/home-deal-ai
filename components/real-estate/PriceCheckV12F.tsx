"use client";

import { type ReactNode, useEffect, useState } from "react";
import { compareAsks, readPriceEvidence } from "@/lib/real-estate/price-evidence-display";
import { comparePriceEvidence, comparisonMessage } from "@/lib/real-estate/price-comparison-evidence";

type Saved = {
  range: [number,number];
  market: number;
  saved: string;
  peers?: ReturnType<typeof compareAsks>;
};

type PeerGroup = Pick<NonNullable<ReturnType<typeof compareAsks>>,"n"|"stats">;

type LookupState = {
  request:string;
  status:"loading"|"empty"|"error";
} | {
  request:string;
  status:"ready";
  value:Saved;
};

function readSaved(value:unknown):Saved|null {
  if (!value || typeof value!=="object") return null;
  const d=value as Partial<Saved>;
  const valid=(x:unknown):x is number=>
    typeof x==="number" && Number.isFinite(x) && x>=0.01 && x<=1e12;
  if (!Array.isArray(d.range) || d.range.length!==2 ||
      !d.range.every(valid) || !valid(d.market) ||
      !(d.range[0]<d.range[1] && d.range[0]<=d.market && d.market<=d.range[1]) ||
      typeof d.saved!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.saved)) return null;
  const date=Date.parse(d.saved+"T00:00:00Z");
  const today=Date.parse(new Date().toISOString().slice(0,10)+"T00:00:00Z");
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==d.saved ||
      date>today || date<today-7*86400000) return null;

  const readGroup=(value:unknown):PeerGroup|null=>{
    if (!value || typeof value!=="object" || Array.isArray(value)) return null;
    const g=value as Partial<PeerGroup>, n=g.n, s=g.stats;
    if (typeof n!=="number" || !Number.isSafeInteger(n) || n<0) return null;
    if (s===null) return n<3 ? {n,stats:null} : null;
    if (!s || typeof s!=="object" || Array.isArray(s) || n<3 ||
        !valid(s.own) || !valid(s.median) ||
        !Number.isSafeInteger(s.rank) || s.rank<1 || s.rank>n+1 ||
        !Number.isSafeInteger(s.active) || s.active<0 || s.active>n ||
        typeof s.tied!=="boolean") return null;
    return {n,stats:{own:s.own,median:s.median,rank:s.rank,tied:s.tied,active:s.active}};
  };
  const standard=readGroup(d.peers);
  const peers=standard ? {...standard,newConstruction:readGroup(d.peers?.newConstruction)} : null;
  return {range:[d.range[0],d.range[1]],market:d.market,saved:d.saved,peers};
}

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
  children?:ReactNode|((evidence:ReturnType<typeof readPriceEvidence>)=>ReactNode);
}) {
  const [lookupState,setLookupState] = useState<LookupState|null>(null);
  const [retry,setRetry] = useState(0);
  const [,tick] = useState(0);

  const p = readPriceEvidence(row);
  const ask = p.listing?.fresh === true;

  const expiry = (row as {
    price_evidence?:{
      current_listing?:{fresh_until?:string}
    }
  })?.price_evidence?.current_listing?.fresh_until;

  const lookup = ask && !p.range ? address : undefined;
  const request = lookup && JSON.stringify({address:lookup,price:p.input});

  useEffect(()=>{
    if (!ask || !expiry) return;

    const id = setTimeout(
      ()=>tick(n=>n+1),
      Math.max(1,Date.parse(expiry)-Date.now()+1)
    );

    return ()=>clearTimeout(id);
  },[ask,expiry]);

  useEffect(()=>{
    if (!request) return;

    const ctl = new AbortController();

    const id = setTimeout(async()=>{
      if (ctl.signal.aborted) return;
      setLookupState({request,status:"loading"});
      try {
        const r = await fetch("/api/saved-price-range",{
          method:"POST",
          signal:ctl.signal,
          cache:"no-store",
          headers:{"Content-Type":"application/json"},
          body:request
        });

        if (!r.ok) throw Error("SAVED_ESTIMATE_UNAVAILABLE");
        const data:unknown = await r.json();
        if (ctl.signal.aborted) return;
        if (data===null) {
          setLookupState({request,status:"empty"});
          return;
        }
        const value=readSaved(data);
        if (!value) throw Error("SAVED_ESTIMATE_UNAVAILABLE");
        setLookupState({request,status:"ready",value});
      } catch {
        if (!ctl.signal.aborted) setLookupState({request,status:"error"});
      }
    },350);

    return ()=>{
      clearTimeout(id);
      ctl.abort();
    };
  },[request,retry]);

  const current=lookupState?.request===request ? lookupState : null;
  const saved=current?.status==="ready" ? current.value : null;
  const evidence = p.range ? p : saved;
  const price = p.input;
  const fallback=typeof children==="function" ? children(p) : children;
  const unavailable=fallback ?? (request || address !== undefined ? (
    <div className="col-span-full rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
      <dt className="font-semibold text-white">Price check</dt>
      <dd role="status" className="mt-2 text-xs leading-5 text-slate-400">
        {!ask ? (p.listing ? "The listing observation has expired. Search again to refresh the asking price."
          : "No independently verified active asking price is available.") :
          current?.status==="empty" ? "No recent saved estimate for this property. Open Analyze property to check available evidence." :
          current?.status==="error" ? "Saved estimate could not be loaded." :
          request ? "Checking saved price estimate..." : "No valid estimate range is available."}
      </dd>
      {ask && request && current?.status==="error" && (
        <dd className="mt-2">
          <button type="button" onClick={()=>{setLookupState({request,status:"loading"});setRetry(n=>n+1);}}
            className="text-xs font-semibold text-[#98eadc] underline underline-offset-4">
            Try again
          </button>
        </dd>
      )}
    </div>
  ) : null);

  if (!price ||
      !evidence?.market ||
      !Array.isArray(evidence.range) ||
      (address !== undefined && !ask) ||
      (p.listing && !ask))
    return unavailable;

  const [lo,hi] = evidence.range;
  const market = evidence.market;

  if (![lo,hi,price,market].every(
        x=>Number.isFinite(x) && x>=0.01 && x<=1e12
      ) ||
      !(lo<hi && lo<=market && market<=hi))
    return unavailable;

  const peers=p.range ? compareAsks(row,price) : saved?.peers;
  const comparisons=[
    {title:"Standard listing asks per sq ft",label:"standard listings",group:peers},
    {title:"New-construction asks per sq ft",label:"new-construction listings",group:peers?.newConstruction},
  ].flatMap(({title,label,group})=>group?.stats
    ? [{title,label,n:group.n,stats:group.stats}] : []);
  const comparison = comparePriceEvidence({
    price,
    askingState: p.listing ? ask ? "fresh" : "stale" : "unverified",
    estimate: market,
    range: [lo,hi],
    valuationDate: p.range ? p.marketValuationDate : null,
  });
  const state = comparison.reference?.position === "below" ? "Below reference range"
    : comparison.reference?.position === "above" ? "Above reference range" : "Within reference range";

  const min = Math.min(lo,price);
  const max = Math.max(hi,price);
  const at = (v:number)=>4+92*(v-min)/(max-min);
  const delta = comparison.gap
    ? (comparison.gap.amount > 0 ? "+" : "") + usd(comparison.gap.amount) + " (" +
      (comparison.gap.percent > 0 ? "+" : "") + comparison.gap.percent.toFixed(1) + "%)"
    : null;

  return (
    <div className="col-span-full min-w-0 rounded-2xl border border-[#31514f] bg-[#102329] p-4 text-sm text-slate-200">

      <dt className="flex flex-wrap items-center justify-between gap-2 font-semibold text-white">
        Price check
        <span className="rounded-full bg-[#20403f] px-3 py-1 text-xs text-[#97ebda]">
          {comparison.gap ? state : "Reference only"}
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
          <span>Reported estimate range</span>
          <span>{usd(lo)} &ndash; {usd(hi)}</span>
        </div>

        <p className="border-t border-white/10 pt-3 text-sm">
          {delta ? delta + " versus the dated " + usd(market) + " estimate."
            : "Reported estimate: " + usd(market) + ". " + state + "."}
          <span className="mt-1 block text-xs leading-5 text-slate-400">
            {comparisonMessage(comparison.reason)}
            {!comparison.gap && comparison.reason !== "valuation_date_unavailable" && !p.marketValuationDate
              ? " Valuation date unavailable; this is a reference only." : ""}
          </span>
        </p>

        <div className="space-y-2 rounded-xl bg-white/5 p-3 text-xs leading-5 text-slate-300">
          <div className="flex flex-wrap justify-between gap-1">
            <span>Range width</span>
            <strong className="text-white">{(100*(hi-lo)/market).toFixed(2)}% of estimate</strong>
          </div>
          {comparisons.length ? comparisons.map(({title,label,n,stats:s})=>{
            const gap=100*(s.own-s.median)/s.median;
            return <div key={title} className="border-t border-white/10 pt-2">
              <div className="flex flex-wrap justify-between gap-1 font-semibold text-sm text-white">
                <span>{title}</span>
                <span className="text-[#98eadc]">{gap===0 ? "At median" :
                  (Math.abs(gap)<0.05?"<0.1":Math.abs(gap).toFixed(1))+
                  (gap<0?"% below median":"% above median")}</span>
              </div>
              <p>{ask?"Asking price":"Analysis input"} {usd(s.own)} &middot; Median {usd(s.median)}</p>
              <p>{n} {label} &middot; {s.active} active at analysis</p>
              <p>{s.tied?"Tied for #":"Rank #"}{s.rank} of {n+1} &middot; Lowest first</p>
            </div>;
          }) : <>
            <p>{peers ? peers.n+" of 3 required standard comparable listings" : "Comparable asking prices unavailable"}</p>
            {peers?.newConstruction && <p>{peers.newConstruction.n} of 3 required new-construction comparable listings</p>}
          </>}
          <details>
            <summary className="cursor-pointer text-[#98eadc]">How to read this comparison</summary>
            <p className="mt-1">Range width is the high minus low estimate, divided by the estimated value. It is not a probability or an accuracy score. Accuracy against closed sales is unverified.</p>
            <p>The rank includes this home. We use asking prices from active or inactive listings last seen active within 90 days of the analysis. Matches are within 2 miles, in the same ZIP and of the same type, with floor area within 25% and a difference of up to one bedroom and one bathroom.</p>
            <p>Standard and new-construction listings are compared separately. Each group needs at least three matches. The labels describe the comparison listings.</p>
          </details>
        </div>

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
            RentCast AVM &middot; {p.range && p.marketValuationDate ? "Valuation date " + p.marketValuationDate : "Valuation date unavailable"}
          </span>
        </p>

      </dd>
    </div>
  );
}
