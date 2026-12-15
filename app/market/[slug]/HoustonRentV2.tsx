"use client"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"

const usd=new Intl.NumberFormat("en-US",{
  style:"currency",currency:"USD",minimumFractionDigits:0
})

type Tracker={
  nestrovaTrack?:(event:string,data:Record<string,string>)=>unknown
}

export default function HoustonRentV2({price,rent}:{
  price:number,rent:number
}){
  const [result,set]=useState<string[]>([])
  const [message,notify]=useState("")

  const url="https://nestrovaai.com/market/houston?utm_source=share&utm_medium=referral&utm_campaign=houston_rent_v2#houston-rent"

  const sent=useRef(new Set<string>())
  const flow=useRef("")

  const track=useCallback((step:string)=>{
    try{
      const send=(window as Tracker).nestrovaTrack

      if(!send || sent.current.has(step) ||
        location.hostname!=="nestrovaai.com") return

      const q=new URLSearchParams(location.search)

      if(q.get("utm_source")==="internal_qa") return

      const shared=q.get("utm_campaign")==="houston_rent_v2"
        && q.get("utm_source")==="share"

      const google=/^https:\/\/(www\.)?google\.com\//i.test(document.referrer)

      const source=shared?"share":google?"google_referrer":"other"

      if(!flow.current) flow.current=crypto.randomUUID()

      sent.current.add(step)

      Promise.resolve(send("houston_"+step,{
        flow_id:flow.current,source,version:"v2"
      })).catch(()=>{})
    }catch{}
  },[])

  useEffect(()=>{
    track("calc_view")
    const timer=setTimeout(()=>track("calc_view"),400)
    return ()=>clearTimeout(timer)
  },[track])

  return <section
    id="houston-rent"
    aria-labelledby="rent-title"
    className="my-7 rounded-3xl bg-slate-950 p-5 text-left text-white sm:p-7">

    <p className="text-xs font-bold tracking-widest text-teal-300">
      FREE TOOL / HOUSTON, TX
    </p>

    <h2 id="rent-title"
      className="mt-2 text-2xl font-bold tracking-tight">
      Houston rental income calculator
    </h2>

    <p className="mt-2 text-sm leading-6 text-slate-300">
      Try your own numbers. The starting values are illustrative.
      No account required.
    </p>

    <form
      className="mt-5 grid gap-4 sm:grid-cols-3"
      onInput={()=>set([])}
      onSubmit={e=>{
        e.preventDefault()

        const [p,m,v]=Array.from(
          e.currentTarget.querySelectorAll("input"),
          i=>i.valueAsNumber
        )

        if(![p,m,v].every(Number.isFinite) ||
          p<=0 || m<0 || v<0 || v>100) return

        const gross=m*12
        const adjusted=gross*(100-v)/100
        const yieldPct=(x:number)=>(100*x/p).toFixed(2)+"%"

        set([
          usd.format(gross),
          usd.format(adjusted),
          yieldPct(gross),
          yieldPct(adjusted)
        ])

        track("calc_done")
      }}>

      {["Purchase price ($)","Monthly rent ($)","Vacancy (%)"]
        .map((label,i)=>
          <label key={label}
            className="min-w-0 text-sm font-medium text-slate-200">
            {label}
            <input
              type="number"
              required
              step="0.01"
              min={i===0?0.01:0}
              max={[1e10,1e8,100][i]}
              defaultValue={[price,rent,5][i]}
              inputMode="decimal"
              className="mt-2 block w-full rounded-xl border border-slate-600 bg-slate-900 p-3 text-base text-white focus:outline-2 focus:outline-teal-300"/>
          </label>
        )}

      <button type="submit"
        className="rounded-xl bg-teal-300 px-5 py-3 font-semibold text-slate-950 hover:bg-teal-200 sm:col-span-3">
        Calculate rental income
      </button>
    </form>

    <div role="status" aria-live="polite">
      {result.length>0 && <div className="mt-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          {[
            "Annual gross rent",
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
    </p>
  </section>
}
