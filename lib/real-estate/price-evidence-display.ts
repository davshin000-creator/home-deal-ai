// V11B4: presentation only, never infer an active listing from an estimate.
type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};

const money = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

const stamp = (v: unknown): number =>
  typeof v === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)
    ? Date.parse(v) : NaN;

const day = (v: unknown, now: number): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(v + "T00:00:00Z");
  return Number.isFinite(t) && t <= now &&
    new Date(t).toISOString().slice(0,10) === v ? v : null;
};

const HOUR = 3600000;

export const priceUSD = (v: number | null) =>
  v === null ? "Not available" : new Intl.NumberFormat("en-US", {
    style:"currency",currency:"USD",maximumFractionDigits:0
  }).format(v);

export function readPriceEvidence(value: unknown, now = Date.now()) {
  const r = obj(value), e = obj(r.price_evidence), input = money(r.listing_price);

  const present = r.price_evidence !== undefined && r.price_evidence !== null;

  const valid = e.schema_version === 1 && e.currency === "USD" &&
    input !== null && money(e.analysis_input_price) === input;

  const l = obj(e.current_listing);
  const seen = stamp(l.last_seen_at);
  const observed = stamp(l.observed_at);
  const expiry = stamp(l.fresh_until);

  const listingValid = valid &&
    l.currency === "USD" &&
    l.source === "RentCast sale listings" &&
    l.status_at_observation === "Active" &&
    typeof l.provider_property_id === "string" &&
    !!l.provider_property_id.trim() &&
    money(l.amount) === input &&
    Number.isFinite(seen) &&
    Number.isFinite(observed) &&
    Number.isFinite(expiry) &&
    seen <= observed && observed <= now &&
    observed-seen <= 48*HOUR &&
    expiry >= observed &&
    expiry <= Math.min(seen+48*HOUR,observed+24*HOUR);

  const listing = listingValid ? {
    amount:input!,
    lastSeen:new Date(seen).toISOString().slice(0,10),
    fresh:now<expiry
  } : null;

  const matched = valid && e.identity === "exact_normalized_address";
  const m = obj(e.market_value);

  const verifiedValue = matched && m.source === "RentCast AVM"
    ? money(m.amount) : null;

  const market = present ? verifiedValue : money(r.fair_value);
  const low = money(m.low), high = money(m.high);

  const range = verifiedValue !== null && low !== null && high !== null &&
    low <= verifiedValue && verifiedValue <= high
    ? [low,high] as const : null;

  const s = obj(e.last_recorded_sale);
  const saleDate = day(s.date,now);
  const saleAmount = money(s.amount);

  const sale = matched && s.source === "RentCast subjectProperty" &&
    saleDate && saleAmount !== null
    ? {date:saleDate,amount:saleAmount} : null;

  const historyByDate = new Map<string, number | null>();
  if (listingValid && Array.isArray(l.listing_history)) {
    for (const item of l.listing_history) {
      const h=obj(item), d=day(h.listing_date,now);
      const p=money(h.last_known_asking_price);
      if (!d || p===null) continue;
      if (!historyByDate.has(d)) historyByDate.set(d,p);
      else if (historyByDate.get(d)!==p) historyByDate.set(d,null);
    }
  }
  const history = [...historyByDate].flatMap(([date,amount]) =>
    amount!==null ? [{date,amount}] : []
  ).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20);

  return {
    input,market,range,
    // Schema v1 does not transmit a provider-confirmed valuation date.
    // The listing observation or analysis creation date is not a substitute.
    marketValuationDate: null as string | null,
    marketSource: verifiedValue !== null
      ? "RentCast AVM - valuation date unavailable"
      : market !== null
        ? "Prior estimate - source date unverified"
        : "No supported estimate",
    listing,sale,history,usesUSD:valid
  };
}

export function listingPriceText(row: unknown, now = Date.now()): string {
  const p=readPriceEvidence(row,now);

  if (p.listing) return priceUSD(p.listing.amount) +
    (p.listing.fresh ? " (observed " : " (last observed ") +
    p.listing.lastSeen +
    (p.listing.fresh ? ")" : "; refresh needed)");

  return p.input===null
    ? "Not available"
    : priceUSD(p.input)+" (unverified)";
}

type AskGroup = {
  n:number;
  stats:{own:number;median:number;rank:number;tied:boolean;active:number}|null;
};

export function compareAsks(row:unknown, price:unknown):
  (AskGroup & {newConstruction?:AskGroup|null})|null {
  const h=obj(row), e=obj(h.price_evidence);
  const num=(x:unknown)=>typeof x==="number" && x>=0 && x<=1e12 ? x : NaN;
  const key=(x:unknown)=>typeof x==="string" ? x.toLowerCase().replace(/[^a-z0-9]/g,"") : "";
  const zip=typeof h.address==="string" && h.address.trim().match(/\b\d{5}$/)?.[0];
  const area=num(h.square_footage), type=h.property_type;
  if (!zip || !(area>=100 && area<=50000 && num(price)>0) ||
      !Array.isArray(h.comparables) || e.comparable_price_kind!=="listing_asking_price" ||
      e.identity!=="exact_normalized_address" || !readPriceEvidence(row).usesUSD ||
      typeof type!=="string" || !["Single Family","Condo","Townhouse","Manufactured"].includes(type))
    return null;

  const rows=h.comparables.map(obj);
  const exclude=(field:string)=>{
    const seen=new Set<string>(), bad=new Set(["",key(h.address),key(h.property_id),
      key(obj(e.current_listing).provider_property_id)]);
    for(const c of rows){
      const k=key(c[field]);
      if(seen.has(k)) bad.add(k);
      seen.add(k);
    }
    return bad;
  };
  const ids=exclude("id"), addresses=exclude("address");
  const unit=(p:number,a:number)=>Math.round(100*p/a)/100;
  const group=(listingType:"Standard"|"New Construction"):AskGroup=>{
    const matches=rows.filter(c=>{
      const a=num(c.square_footage), d=num(c.distance_miles);
      return !ids.has(key(c.id)) && !addresses.has(key(c.address)) &&
        c.zip_code===zip && c.property_type===type && c.listing_type===listingType &&
        (c.status==="Active" || c.status==="Inactive") && num(c.price)/a>=.01 &&
        d>0 && d<=2 && num(c.days_old)<=90 && a>=area*.75 && a<=area*1.25 &&
        Math.abs(num(c.bedrooms)-num(h.bedrooms))<=1 &&
        Math.abs(num(c.bathrooms)-num(h.bathrooms))<=1;
    });
    const values=matches.map(c=>num(c.price)/num(c.square_footage)).sort((a,b)=>a-b);
    const n=values.length, i=Math.floor(n/2);
    if(n<3) return {n,stats:null};
    const own=unit(num(price),area), median=unit(values[i]+values[n-1-i],2);
    const lower=values.filter(x=>unit(x,1)<own).length;
    const tied=values.some(x=>unit(x,1)===own);
    const active=matches.filter(c=>c.status==="Active").length;
    return {n,stats:{own,median,rank:lower+1,tied,active}};
  };
  const standard=group("Standard"), newConstruction=group("New Construction");
  return {...standard,newConstruction:newConstruction.n ? newConstruction : null};
}
