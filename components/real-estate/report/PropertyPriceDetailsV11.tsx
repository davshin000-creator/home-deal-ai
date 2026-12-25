"use client";
import PriceCheck from "@/components/real-estate/PriceCheckV12F";

import {
  readPriceEvidence,
  priceUSD
} from "@/lib/real-estate/price-evidence-display";

const tile =
  "min-w-0 rounded-xl border border-white/10 bg-[#101e2c] p-4";

export default function PropertyPriceDetailsV11({
  result,
  formatPrice
}:{
  result:unknown;
  formatPrice:(value:number)=>string;
}) {
  const p=readPriceEvidence(result);

  const display=(v:number|null,usesUSD:boolean)=>
    v===null ? "Not available" :
    usesUSD ? priceUSD(v) : formatPrice(v);

  return (
    <>
      <PriceCheck row={result}>
      {current=><>
      <div className={tile}>
        <dt className="text-xs text-slate-400">
          {current.listing
            ? current.listing.fresh
              ? "Observed asking price"
              : "Last observed asking price"
            : "Analysis input price"}
        </dt>
        <dd className="mt-2 break-words text-lg font-semibold text-white">
          {display(current.listing?.amount ?? current.input,current.usesUSD)}
        </dd>
        <dd className="mt-2 text-xs leading-5 text-slate-400">
          {current.listing
            ? "RentCast - last seen " + current.listing.lastSeen +
              (current.listing.fresh ? "" : " - refresh required")
            : "Active listing price not independently verified."}
        </dd>
      </div>

      <div className={tile}>
        <dt className="text-xs text-slate-400">
          Estimated market value
        </dt>
        <dd className="mt-2 break-words text-lg font-semibold text-white">
          {display(current.market,current.usesUSD)}
        </dd>
        {current.range && (
          <dd className="mt-2 text-xs text-slate-300">
            Estimated range: {priceUSD(current.range[0])} - {priceUSD(current.range[1])}
          </dd>
        )}
        <dd className="mt-2 text-xs leading-5 text-slate-400">
          {current.marketSource}. An estimate is not a recorded sale price.
        </dd>
      </div>
      </>}
      </PriceCheck>
      <div className={tile}>
        <dt className="text-xs text-slate-400">Last recorded sale</dt>
        <dd className="mt-2 break-words text-lg font-semibold text-white">
          {p.sale ? priceUSD(p.sale.amount) : "Not available"}
        </dd>
        <dd className="mt-2 text-xs leading-5 text-slate-400">
          {p.sale
            ? p.sale.date + " - RentCast property record"
            : "No recorded sale could be verified from this response."}
        </dd>
      </div>

      {p.history.length>0 && (
        <div className={tile+" sm:col-span-2"}>
          <dt className="text-sm font-medium text-white">
            Listing history
          </dt>
          <dd className="mt-3">
            {p.history.map((h,i)=>(
              <div
                key={h.date+"-"+i}
                className="flex flex-wrap justify-between gap-2 border-b border-white/10 py-2 text-xs text-slate-300"
              >
                <span>{h.date} - Last known asking price</span>
                <span>{priceUSD(h.amount)}</span>
              </div>
            ))}
            <p className="mt-3 text-xs text-slate-400">
              Historical listing prices are not confirmed sale prices.
            </p>
          </dd>
        </div>
      )}
    </>
  );
}
