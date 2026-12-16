"use client"
import Link from "next/link"
import {useCallback,useEffect,useRef,useState} from "react"

const usd=(n:number)=>n.toLocaleString("en-US",{style:"currency",currency:"USD",minimumFractionDigits:Number.isInteger(n)?0:2})
const rentals:Record<string,string>={houston:"rental income",sacramento:"break-even rent",austin:"rental ROI"}
type City={city:string,slug:string,medianPrice:number}

export default function PriceGapUS({city}:{city?:City}){
  const area=city?.slug||"us", rental=rentals[area]
  const [result,set]=useState("")
  const box=useRef<HTMLElement>(null)
  const flow=useRef(""), seen=useRef(new Set<string>())

  const track=useCallback((step:string)=>{
    try{
      const send=(window as {nestrovaTrack?:(e:string,p:Record<string,string>)=>unknown}).nestrovaTrack
      const src=new URLSearchParams(location.search).get("utm_source")||""
      if(!send||location.hostname!=="nestrovaai.com"||src==="internal_qa"||seen.current.has(step))return
      const source=/^(youtube|instagram|tiktok|facebook|reddit)$/.test(src)?src:
        /^https:\/\/(www\.)?google\.com\//i.test(document.referrer)?"google_referrer":"other"
      flow.current ||= crypto.randomUUID()
      seen.current.add(step)
      Promise.resolve(send("price_gap_"+step,{area,flow_id:flow.current,source})).catch(()=>{})
    }catch{}
  },[area])

  useEffect(()=>{
    const el=box.current
    if(!el)return
    if(!window.IntersectionObserver){track("view");return}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting))track("view")
    })
    observer.observe(el)
    return ()=>observer.disconnect()
  },[track])

  return <section ref={box} id="us-price-gap" aria-labelledby="gap-title"
    className="my-8 scroll-mt-24 rounded-3xl border border-slate-700 bg-slate-950 p-5 text-left text-white sm:p-8">
    <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Price check / {city?.city||"United States"}</p>
    <h2 id="gap-title" className="mt-2 text-2xl font-bold tracking-tight">Asking price vs. nearby sales</h2>
    <p className="mt-2 text-sm leading-6 text-slate-300">Use one to three recent sales of similar homes in the same neighborhood. Match size and condition. No account needed.</p>
    <form className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4" onInput={()=>set("")} onSubmit={e=>{
      e.preventDefault()
      const values=Array.from(e.currentTarget.querySelectorAll("input"),i=>i.value.trim())
      if(!values[0]||!values[1])return set("Enter positive prices for the listing and the first sale.")
      const [ask,...sales]=values.filter(Boolean).map(s=>/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)?Number(s.replace(/[$,]/g,"")):NaN)
      if(!sales.length||![ask,...sales].every(n=>n>0&&n<=1e10))return set("Enter positive whole-dollar amounts up to $10 billion.")
      sales.sort((a,b)=>a-b)
      const mid=sales.length===2?(sales[0]+sales[1])/2:sales[Math.floor(sales.length/2)]
      const d=ask-mid, pct=Math.abs(d)*100/mid
      const label=sales.length===1?"Sale price":sales.length===2?"Midpoint":"Median sale price"
      set(label+" "+usd(mid)+". "+(d===0?"The asking price matches.":"Asking price is "+usd(Math.abs(d))+" ("+(pct<0.01?"<0.01":pct.toFixed(2))+"%) "+(d>0?"higher.":"lower.")))
      track("view")
      track("done")
    }}>
      {["Asking price ($)","Sale 1 ($)","Sale 2 (optional)","Sale 3 (optional)"].map((label,i)=>
        <label key={label} className="min-w-0 text-sm font-medium text-slate-200">{label}
          <input required={i<2} inputMode="numeric" autoComplete="off" placeholder={["500,000","465,000","475,000","485,000"][i]}
            className="mt-2 block w-full min-w-0 rounded-xl border border-slate-600 bg-slate-900 px-2 py-3 text-base sm:px-3 text-white placeholder:text-slate-400 focus:outline-2 focus:outline-teal-300"/>
        </label>)}
      <button type="submit" className="mt-1 rounded-xl bg-teal-300 px-6 py-3 font-semibold text-slate-950 hover:bg-teal-200 col-span-full">Compare prices</button>
    </form>
    <p role="status" className="mt-4 text-lg font-semibold text-teal-200">{result}</p>
    <p className="text-sm leading-6 text-slate-300">{result?"Check differences in condition, size and sale date.":city?
      "For scale, 1% of the "+city.city+" reference price shown here is "+usd(city.medianPrice/100)+". Use individual sales for your comparison.":
      "Example prices of $465k, $475k and $485k put a $500k listing $25,000 (5.26%) above the median."}
      {" "}We compare with one sale, the midpoint of two or the median of three. This is a price comparison only.</p>
    <nav aria-label="More property tools" className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-teal-200 underline underline-offset-4">
      <Link prefetch={false} href="/analyze" onClick={()=>track("analyze")}>Analyze a property by address</Link>
      {city?<Link prefetch={false} href={"/market/"+area+(rental?"#"+area+"-rent":"")} onClick={()=>track("market")}>
        {city.city} {rental?rental+" calculator":"market overview"}</Link>:
        <Link prefetch={false} href="/how-much-should-i-offer-on-a-house">Review offer factors</Link>}
    </nav>
  </section>
}
