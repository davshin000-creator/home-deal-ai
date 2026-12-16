"use client";
import {useState} from "react";
import data from "@/data/fhfa-zip3-2025.json";
import {readPriceEvidence,priceUSD} from "@/lib/real-estate/price-evidence-display";

export default function FiveYearForecast({home}:{home:{
  address:string; property_type?:string|null; fair_value:number
}}){
  const [i,set]=useState(0);
  const zip=typeof home.address==="string" && home.address.trim().match(/,\s*[A-Z]{2}\s+(\d{3})\d{2}$/i)?.[1];
  const rows=zip && (data as Record<string,number[][]>)[zip];
  if(!rows || home.property_type!=="Single Family") return null;
  const e=readPriceEvidence(home);
  const base=e.range && e.range[0]<e.range[1] && e.market===home.fair_value && e.market>0 && e.market<=1e12 ? e.market : null;
  const [low,mid,high,down]=rows[i];
  const min=Math.min(low,0), span=Math.max(high,0)-min || 1;
  const at=(x:number)=>3+94*(x-min)/span+"%";
  return <section className="min-w-0 rounded-3xl border border-white/10 bg-[#102329] p-5 text-sm text-slate-200">
    <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">ZIP area {zip}xx &middot; Single-family homes</p>
    <h3 className="mt-2 text-xl font-bold text-white">Historical price scenarios</h3>
    <div className="my-4 flex gap-2">{[1,3,5].map((y,j)=>
      <button type="button" key={y} aria-pressed={i===j} onClick={()=>set(j)}
        className="flex-1 rounded-lg bg-white/10 py-2 font-semibold aria-pressed:bg-teal-300 aria-pressed:text-slate-950">
        {y} {y===1?"year":"years"}
      </button>)}</div>
    <p className="text-xs text-slate-300">{base?"If historical changes repeated from the "+priceUSD(base)+" RentCast estimate":"Regional changes only. A verified starting estimate is unavailable."}</p>
    <div aria-live="polite">
      <div className="my-4 grid gap-2 sm:grid-cols-3">{[low,mid,high].map((v,j)=>
        <div key={j} className="flex flex-wrap items-center justify-between gap-1 rounded-xl bg-white/5 p-3 sm:block">
          <div className="text-xs">{["10th percentile","Median","90th percentile"][j]}</div>
          <strong className="text-base text-teal-200">{v>0?"+":""}{(v/100).toFixed(1)}%</strong>
          {base && <div className="font-semibold text-white">{priceUSD(base*(1+v/10000))}</div>}
        </div>)}</div>
      <div aria-hidden="true" className="relative my-4 h-2 rounded-full bg-white/10">
        <div className="absolute h-full rounded-full bg-teal-300/70" style={{left:at(low),width:94*(high-low)/span+"%"}}/>
        <div className="absolute -top-1 h-4 w-px bg-slate-300" style={{left:at(0)}}/>
        <div className="absolute -top-1 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white bg-teal-900" style={{left:at(mid)}}/>
      </div>
      <p>Prices fell in {down} of 20 historical periods.</p>
    </div>
    <details className="mt-3 text-xs leading-5 text-slate-300">
      <summary className="cursor-pointer text-teal-200">Source and calculation</summary>
      <p>Each period ends in a different year from 2006 to 2025. Changes are cumulative. Longer periods overlap. The line marks zero and the dot marks the median. This experimental regional index can be revised. Future outcomes for this home may differ.</p>
      <a className="underline" href="https://www.fhfa.gov/data/house-price-index">FHFA ZIP3 annual all-transactions HPI (March 2026)</a>
    </details>
  </section>;
}
