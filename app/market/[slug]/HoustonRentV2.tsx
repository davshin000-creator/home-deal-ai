"use client"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"

const usd=new Intl.NumberFormat("en-US",{
  style:"currency",currency:"USD",minimumFractionDigits:0
})

type Tracker={
  nestrovaTrack?:(event:string,data:Record<string,string>)=>unknown
}

export default function HoustonRentV2({price,rent,slug}:{slug:string,
  price:number,rent:number
}){
  const [result,set]=useState<string[]>([])
  const [message,notify]=useState("")

  const city=slug.charAt(0).toUpperCase()+slug.slice(1)
  const austin=slug==="austin", extra=slug!=="houston"
  const campaign=slug+"_rent_v2"
  const url="https://nestrovaai.com/market/"+slug+"?utm_source=share&utm_medium=referral&utm_campaign="+campaign+"#"+slug+"-rent"

  const sent=useRef(new Set<string>())
  const flow=useRef("")

  const track=useCallback((step:string)=>{
    try{
      const send=(window as Tracker).nestrovaTrack

      if(!send || sent.current.has(step) ||
        location.hostname!=="nestrovaai.com") return

      const q=new URLSearchParams(location.search)

      if(q.get("utm_source")==="internal_qa") return

      const shared=q.get("utm_campaign")===campaign
        && q.get("utm_source")==="share"

      const google=/^https:\/\/(www\.)?google\.com\//i.test(document.referrer)

      const source=shared?"share":google?"google_referrer":"other"

      if(!flow.current) flow.current=crypto.randomUUID()

      sent.current.add(step)

      Promise.resolve(send(slug+"_"+step,{
        flow_id:flow.current,source,version:"v2"
      })).catch(()=>{})
    }catch{}
  },[slug,campaign])

  useEffect(()=>{
    track("calc_view")
    const timer=setTimeout(()=>track("calc_view"),400)
    const lower=(e:MouseEvent)=>{
      const a=e.target instanceof Element && e.target.closest('a[href="/analyze"]')
      if(a && location.pathname==="/market/"+slug && !a.closest("#"+slug+"-rent")) track("market_analyze_click")
    }
    document.addEventListener("click",lower,true)
    return ()=>{clearTimeout(timer);document.removeEventListener("click",lower,true)}
  },[track,slug])

  return <section
    id={slug+"-rent"}
    aria-labelledby="rent-title"
    className="my-7 rounded-3xl bg-slate-950 p-5 text-left text-white sm:p-7">

    <p className="text-xs font-bold tracking-widest text-teal-300">
      FREE TOOL / {city.toUpperCase()}, {slug==="sacramento"?"CA":"TX"}
    </p>

    <h2 id="rent-title"
      className="mt-2 text-2xl font-bold tracking-tight">
      {city} {austin?"rental ROI calculator":extra?"break-even rent calculator":"rental income calculator"}
    </h2>

    <p className="mt-2 text-sm leading-6 text-slate-300">
      Try your own numbers. The starting values are illustrative.
      No account required.
      {extra && " Count mortgage payments, property taxes, insurance, upkeep and fees once. Leave vacancy out of costs."}
      {austin && " Cash invested includes your down payment, closing costs and initial repairs."}
    </p>

    <form
      className="mt-5 grid gap-4 sm:grid-cols-6"
      onInput={()=>set([])}
      onSubmit={e=>{
        e.preventDefault()

        const [p,m,v,cost=0,cash=1]=Array.from(
          e.currentTarget.querySelectorAll("input"),
          i=>i.valueAsNumber
        )

        if(![p,m,v,cost,cash].every(Number.isFinite) ||
          cash<=0 || cost<0 || p<=0 || m<0 || v<0 || v>100) return

        const gross=m*12
        const adjusted=gross*(100-v)/100
        const yieldPct=(x:number)=>(100*x/p).toFixed(2)+"%"

        const net=adjusted/12-cost
        const metric=austin?(net*12/cash*100).toFixed(2)+"%":
          cost===0?"$0":v===100?"No finite rent":usd.format(cost*100/(100-v))
        set([...(extra?[metric,net.toLocaleString('en-US',{style:'currency',currency:'USD'})]:[]),
          usd.format(gross),
          usd.format(adjusted),
          yieldPct(gross),
          yieldPct(adjusted)
        ])

        track("calc_done")
      }}>

      {["Purchase price ($)","Monthly rent ($)","Vacancy (%)",...(extra?["Total monthly costs ($)"]:[]),...(austin?["Cash invested ($)"]:[])]
        .map((label,i)=>
          <label key={label}
            className={"min-w-0 text-sm font-medium text-slate-200 "+(i>=3||slug==="sacramento"?"sm:col-span-3":"sm:col-span-2")}>
            {label}
            <input
              type="number"
              required
              step="0.01"
              min={i===0||i===4?0.01:0}
              max={[1e10,1e8,100,1e8,1e10][i]}
              defaultValue={[price,rent,5,2000,100000][i]}
              inputMode="decimal"
              className="mt-2 block w-full rounded-xl border border-slate-600 bg-slate-900 p-3 text-base text-white focus:outline-2 focus:outline-teal-300"/>
          </label>
        )}

      <button type="submit"
        className="rounded-xl bg-teal-300 px-5 py-3 font-semibold text-slate-950 hover:bg-teal-200 sm:col-span-full">
        Calculate rental income
      </button>
    </form>

    <div role="status" aria-live="polite">
      {result.length>0 && <div className="mt-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          {[
            ...(extra?[austin?"Annual cash-on-cash return":"Break-even monthly rent","Monthly cash flow"]:[]),"Annual gross rent",
            "Annual rent after vacancy",
            "Gross yield",
            "Yield after vacancy"
          ].map((label,i)=>
            <div key={label}
              className="rounded-xl bg-slate-900 p-4">
              <dt className="text-sm text-slate-300">
                {label}
              </dt>
              <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-teal-200">
                {result[i]}
              </dd>
            </div>
          )}
        </dl>

        <Link
          href="/analyze"
          prefetch={false}
          onClick={()=>track("analyze_click")}
          className="mt-4 inline-block py-2 font-semibold text-teal-200 underline underline-offset-4">
          Analyze a property by address
        </Link>
      </div>}
    </div>

    <button
      type="button"
      className="mt-3 py-2 text-sm font-semibold text-slate-200 underline underline-offset-4"
      onClick={async()=>{
        try{
          await navigator.clipboard.writeText(url)
          notify("Link copied without your numbers.")
          track("link_copy")
        }catch{notify(url)}
      }}>
      Copy calculator link
    </button>

    <div role="status" className="break-all text-sm text-teal-200">
      {message}
    </div>

    <p className="mt-3 text-xs leading-5 text-slate-300">
      Annual rent equals monthly rent times 12.
      Vacancy reduces collected rent. Yields use the purchase
      price and exclude operating costs, taxes and financing.
      {extra && " Monthly cash flow subtracts the costs you enter from rent after vacancy."}
      {extra && (austin?" Cash-on-cash return is annual pre-tax cash flow divided by cash invested. It excludes changes in property value.":" Break-even rent covers those costs at your vacancy rate.")}
    </p>
  </section>
}
