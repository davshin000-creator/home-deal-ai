import { createSupabaseServerClient } from "@/lib/supabase/server";
import { compareAsks, readPriceEvidence } from "@/lib/real-estate/price-evidence-display";

const reply = (data: unknown = null, status = 200) =>
  Response.json(data, {
    status,
    headers:{"Cache-Control":"private, no-store"}
  });

export async function POST(req: Request) {
  try {
    const {address,price} = await req.json().catch(()=>null) ?? {};

    if (typeof address !== "string" ||
        !address.trim() || address.length > 400)
      return reply(null,400);

    const db = await createSupabaseServerClient();
    const {data:{user},error:authError} = await db.auth.getUser();

    if (authError || !user?.id) return reply();

    const now = Date.now(), since = now - 7*86400000;

    const {data:d,error} = await db.from("deal_history")
      .select("created_at,fair_value,listing_price,a:result_json->>address,e:result_json->price_evidence,square_footage:result_json->square_footage,bedrooms:result_json->bedrooms,bathrooms:result_json->bathrooms,property_type:result_json->property_type,property_id:result_json->property_id,comparables:result_json->comparables")
      .eq("user_id",user.id)
      .eq("address",address.trim())
      .gte("created_at",new Date(since).toISOString())
      .lte("created_at",new Date(now).toISOString())
      .order("created_at",{ascending:false})
      .limit(1)
      .maybeSingle();

    if (error) return reply(null,503);
    if (!d || d.a !== address.trim()) return reply();

    const time = Date.parse(d.created_at);

    const p = readPriceEvidence({
      listing_price:d.listing_price,
      price_evidence:d.e
    },now);

    if (!(since<=time && time<=now) ||
        !p.range || !p.market ||
        p.market !== d.fair_value ||
        p.range[0]>=p.range[1])
      return reply();

    return reply({
      range:p.range,
      market:p.market,
      peers:compareAsks({...d,address:d.a,price_evidence:d.e},price),
      saved:new Date(time).toISOString().slice(0,10)
    });

  } catch {
    return reply(null,503);
  }
}
