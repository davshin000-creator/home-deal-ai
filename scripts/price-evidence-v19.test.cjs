// Self-contained node/React rendering tests. No network, no real property records.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.resolve(__dirname, "..");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...args) {
  if (request.startsWith("@/")) request = path.join(root, request.slice(2));
  return originalResolve.call(this, request, parent, ...args);
};
for (const ext of [".ts", ".tsx"]) require.extensions[ext] = (mod, filename) => {
  const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020, esModuleInterop: true,
    },
  });
  mod._compile(compiled.outputText, filename);
};
const { readPriceEvidence, compareAsks } = require("../lib/real-estate/price-evidence-display.ts");
const { comparePriceEvidence, priceComparisonForRow } = require("../lib/real-estate/price-comparison-evidence.ts");
const PriceValueComparison = require("../components/real-estate/report/PriceValueComparison.tsx").default;
const PriceCheck = require("../components/real-estate/PriceCheckV12F.tsx").default;
const now = Date.parse("2026-12-30T06:00:00Z");
const fixture = {
  address: "Synthetic QA, Irvine, CA 92618", listing_price: 1568334, fair_value: 1523000,
  square_footage: 2600, bedrooms: 3, bathrooms: 2, property_type: "Single Family", property_id: "QA1",
  price_evidence: {
    schema_version: 1, currency: "USD", analysis_input_price: 1568334,
    identity: "exact_normalized_address", comparable_price_kind: "listing_asking_price",
    current_listing: {
      source: "RentCast sale listings", currency: "USD", status_at_observation: "Active",
      provider_property_id: "QA1", amount: 1568334,
      last_seen_at: "2026-12-29T22:00:00Z", observed_at: "2026-12-30T01:00:00Z", fresh_until: "2026-12-31T01:00:00Z",
    },
    market_value: {source: "RentCast AVM", amount: 1523000, low: 1450000, high: 1604000},
    last_recorded_sale: {source: "RentCast subjectProperty", date: "2020-01-15", amount: 850000},
  },
};
const input = {price: 1568334, askingState: "fresh", estimate: 1523000, range: [1450000,1604000], valuationDate: "2026-12-29"};
const c = (p = {}) => comparePriceEvidence({...input,...p},now);
test("current schema never invents a valuation date", () => {
  const r=priceComparisonForRow(fixture,now);
  assert.equal(r.evidence.marketValuationDate,null);assert.equal(r.reason,"valuation_date_unavailable");
  assert.equal(r.gap,null);assert.equal(r.reference.position,"within");
});
test("raw uncontracted valuation date is not inferred", () => {
  const row=structuredClone(fixture);row.price_evidence.market_value.valuation_date="2026-12-29";
  assert.equal(priceComparisonForRow(row,now).gap,null);
});
test("one canonical signed denominator if trusted dated estimate becomes available",()=>{
  const r=c();assert.equal(r.reason,"ready");assert.equal(r.gap.amount,45334);
  assert.equal(r.gap.percent.toFixed(1),"3.0");
  assert.equal(c({price:1500000}).gap.percent.toFixed(1),"-1.5");
  assert.equal(c({price:1523000}).gap.percent,0);
});
test("unverified and stale listing never produce numeric gap",()=>{
  assert.equal(c({askingState:"unverified"}).gap,null);
  assert.equal(c({askingState:"stale"}).reason,"asking_stale");
});
test("missing, old, future and invalid valuation dates are withheld",()=>{
  assert.equal(c({valuationDate:null}).reason,"valuation_date_unavailable");
  assert.equal(c({valuationDate:"2026-11-29"}).reason,"valuation_stale");
  assert.equal(c({valuationDate:"2026-11-30"}).reason,"ready");
  assert.equal(c({valuationDate:"2026-12-31"}).reason,"valuation_date_unavailable");
  assert.equal(c({valuationDate:"2026-02-30"}).reason,"valuation_date_unavailable");
});
test("invalid monetary values or ranges cannot produce numeric or reference gap",()=>{
  for (const p of [{price:NaN},{price:Infinity},{price:-1},{estimate:0},{range:[1,2]},{range:[1523000,1523000]},{range:[1600000,1400000]}]) assert.equal(c(p).gap,null);
});
test("reference positions are explicitly separate from current comparison",()=>{
  for(const [price,position] of [[1390000,"below"],[1568334,"within"],[1700000,"above"]]){
    const r=c({price,valuationDate:null});
    assert.equal(r.reference.position,position);assert.equal(r.gap,null);
  }
});
test("exact matched sale remains distinct from listing and AVM",()=>{
  const p=readPriceEvidence(fixture,now);
  assert.equal(p.sale.amount,850000);assert.equal(p.listing.amount,1568334);assert.equal(p.market,1523000);
});
test("wrong currency, input value and address identity are rejected",()=>{
  for(const key of ["currency","analysis_input_price","identity"]){
    const row=structuredClone(fixture);row.price_evidence[key]=key==="currency"?"EUR":key==="identity"?"mismatch":1;
    assert.equal(priceComparisonForRow(row,now).gap,null);
    if(key!=="identity") assert.equal(readPriceEvidence(row,now).listing,null);
    assert.equal(readPriceEvidence(row,now).market,null);
  }
});
test("expired listing becomes stale exactly at freshness cutoff",()=>{
  assert.equal(priceComparisonForRow(fixture,Date.parse("2026-12-31T01:00:00Z")).reason,"asking_stale");
});
test("legacy estimate retains prior source caveat and cannot become current gap",()=>{
  const r=priceComparisonForRow({listing_price:800000,fair_value:710000},now);
  assert.equal(r.evidence.market,710000);assert.match(r.evidence.marketSource,/source date unverified/);
  assert.equal(r.gap,null);assert.equal(r.range,null);
});
test("peer asking comparisons require matching price evidence schema",()=>{
  const row=structuredClone(fixture);
  row.comparables=Array.from({length:3},(_,i)=>({id:"C"+i,address:"Synthetic "+i,zip_code:"92618",
    property_type:"Single Family",listing_type:"Standard",status:"Active",price:1500000+i*10000,
    square_footage:2600,distance_miles:1,days_old:7,bedrooms:3,bathrooms:2}));
  assert.equal(compareAsks(row,row.listing_price).n,3);
  row.price_evidence.analysis_input_price=1;
  assert.equal(compareAsks(row,row.listing_price),null);
});
test("real React price evidence card renders source, value and unknown gap, not conflicting percentages",()=>{
  const row=structuredClone(fixture);
  // Manual analysis input — no active listing can be claimed.
  delete row.price_evidence.current_listing;
  const html=renderToStaticMarkup(React.createElement(PriceValueComparison,{result:row,formatPrice:x=>String(x)}));
  assert.match(html,/Price evidence/);assert.match(html,/Analysis input/);
  assert.match(html,/Not verified/);assert.match(html,/Valuation date unavailable/i);
  assert.match(html,/1,523,000/);assert.match(html,/850,000/);
  assert.doesNotMatch(html,/45,334|2\.9%|3\.0%/);
});
test("actual PriceCheck shows reference range, no precise gap, and source caveat in manual analysis",()=>{
  const row=structuredClone(fixture);delete row.price_evidence.current_listing;
  const html=renderToStaticMarkup(React.createElement(PriceCheck,{row}));
  assert.match(html,/Reference only/);assert.match(html,/Reported estimate range/);
  assert.match(html,/valuation date unavailable/i);assert.match(html,/Within reference range/);
  assert.doesNotMatch(html,/45,334|2\.9%|3\.0%/);
});

const {prepareAnalysisPresentation} = require("../lib/real-estate/analysis-presentation.ts");
test("missing verified estimate cannot become a market verdict or offer target",()=>{
  const row=structuredClone(fixture);
  row.price_evidence.identity="mismatch";
  row.status="OVERPRICED";
  row.summary="The analysis input price is close to estimated market value. Construction year is unavailable.";
  row.reasons=["The analysis input price is above estimated market value."];
  row.estimated_monthly_cash_flow=-4500;
  row.deal_score=23;
  row.home_report={recommended_action:"BUY",recommendation_label:"Strong Buy",investment_thesis:"The current asking price is below market value."};
  row.negotiation={recommended_target:1400000,estimated_savings:168334,strategy:"The analysis input price is above the median asking price."};
  const prepared=prepareAnalysisPresentation(row,{now});
  assert.equal(prepared.priceLimited,true);
  assert.equal(prepared.noSupportedValue,true);
  assert.equal(prepared.offerUnavailable,true);
  assert.equal(prepared.result.status,"REVIEW PRICE EVIDENCE");
  assert.equal(prepared.result.deal_score,23);
  assert.equal(prepared.result.home_report.recommended_action,"REVIEW");
  assert.equal(prepared.result.negotiation.recommended_target,undefined);
  assert.equal(prepared.result.discount_percent,undefined);
  assert.match(prepared.result.summary,/No supported market estimate/);
  assert.match(prepared.result.summary,/cash flow.*negative/);
  assert.doesNotMatch(JSON.stringify([prepared.result.summary,prepared.result.home_report,prepared.result.negotiation]),/Strong Buy|close to estimated market value|above estimated market value|above the median asking price/);
  assert.equal(row.status,"OVERPRICED");
  assert.equal(row.negotiation.recommended_target,1400000);
});
test("undated matched estimate stays useful as a range without an actionable verdict",()=>{
  const p=prepareAnalysisPresentation({...fixture,status:"UNDERVALUED",deal_score:80,negotiation:{recommended_target:1500000, strategy:"Buy now"}},{now});
  assert.equal(p.priceLimited,true);assert.equal(p.noSupportedValue,false);assert.equal(p.offerUnavailable,false);
  assert.equal(p.result.negotiation.recommended_target,1500000);assert.match(p.result.negotiation.strategy,/Illustrative offer scenarios/);
  assert.match(p.result.summary,/within the reported estimate range/);
  assert.equal(readPriceEvidence(p.result,now).market,1523000);
  assert.equal(p.result.deal_score,80);
  assert.equal(p.result.status,"REVIEW PRICE EVIDENCE");
});
test("US evidence policy does not silently change non-US result",()=>{
  const row={listing_price:800000,fair_value:750000,status:"FAIR",summary:"Existing local analysis.",negotiation:{recommended_target:750000}};
  const p=prepareAnalysisPresentation(row,{country:"CA",now});
  assert.equal(p.priceLimited,false);
  assert.equal(p.result.status,"FAIR");
  assert.equal(p.result.negotiation.recommended_target,750000);
});
test("downloadable report uses the same unknown-gap policy and never renders a missing estimate as zero",()=>{
  const route=fs.readFileSync(path.join(root,"app/api/ask-ai/report/route.ts"),"utf8");
  const start=route.indexOf("function money("),end=route.indexOf("export async function POST(");
  assert.ok(start>=0 && end>start);
  // Evaluate only the actual pure HTML builder and its local formatting helpers.
  // No route authentication, database, OpenAI, or network calls are loaded.
  const js=ts.transpileModule(route.slice(start,end)+"\nmodule.exports=buildReportHtml;",{
    compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}
  }).outputText;
  const sandbox={module:{exports:{}},priceComparisonForRow};
  require("node:vm").runInNewContext(js,sandbox);
  const build=sandbox.module.exports;
  const invalid=structuredClone(fixture);
  invalid.price_evidence.identity="mismatch";
  const p=prepareAnalysisPresentation(invalid,{now}).result;
  const html=build({property:p,aiText:"Reference only",investorType:"QA",isPro:true});
  assert.match(html,/Current-market price gap\s*<\/div>\s*<div class="value">\s*Not verified/);
  assert.match(html,/Reported market estimate \(reference\)\s*<\/div>\s*<div class="value">\s*Not available/);
  assert.doesNotMatch(html,/Discount to Value/);
  const ref=build({property:fixture,aiText:"Reference only",investorType:"QA",isPro:false});
  assert.match(ref,/Current-market price gap\s*<\/div>\s*<div class="value">\s*Not verified/);
  assert.match(ref,/\$1,523,000/);
});
