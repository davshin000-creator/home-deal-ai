import { comparisonMessage, priceComparisonForRow } from "@/lib/real-estate/price-comparison-evidence";
import { priceUSD } from "@/lib/real-estate/price-evidence-display";

type PriceValueComparisonProps = {
  result: unknown;
  formatPrice: (value: number) => string;
  className?: string;
};

export default function PriceValueComparison({
  result,
  formatPrice,
  className = "",
}: PriceValueComparisonProps) {
  const { evidence: p, price, estimate, range, gap, reason } = priceComparisonForRow(result);
  const money = (value: number | null) => value === null
    ? "Not available" : p.usesUSD ? priceUSD(value) : formatPrice(value);
  const askLabel = p.listing?.fresh ? "Observed asking price"
    : p.listing ? "Last observed asking price" : "Analysis input";
  const estimateStatus = estimate === null ? "Unavailable"
    : p.marketValuationDate ? "Dated estimate" : "Valuation date unavailable";
  const signed = (value: number) => (value > 0 ? "+" : "") + money(value);
  const signedPercent = (value: number) =>
    (value > 0 ? "+" : "") + value.toFixed(1) + "%";

  return (
    <article className={"min-w-0 rounded-2xl border border-white/10 bg-[#101e2c] p-5 sm:p-6 " + className}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Price evidence</h3>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
            Listing observations, recorded sales and estimates are different kinds of price evidence.
          </p>
        </div>
        <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200">
          {gap ? "Dated comparison" : "Reference only"}
        </span>
      </div>

      <dl className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-3">
          <dt className="text-xs font-medium text-slate-400">{askLabel}</dt>
          <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-white">{money(price)}</dd>
          <dd className="mt-1 text-xs leading-5 text-slate-400">
            {p.listing ? "RentCast listings · last seen " + p.listing.lastSeen +
              (p.listing.fresh ? "" : " · refresh needed") : "Active asking price unverified"}
          </dd>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-3">
          <dt className="text-xs font-medium text-slate-400">Estimated market value</dt>
          <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-white">{money(estimate)}</dd>
          <dd className="mt-1 text-xs leading-5 text-slate-400">{p.marketSource}</dd>
          {range && <dd className="mt-1 break-words text-xs text-slate-300">{money(range[0])} – {money(range[1])}</dd>}
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-3">
          <dt className="text-xs font-medium text-slate-400">Last verified sale record</dt>
          <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-white">{money(p.sale?.amount ?? null)}</dd>
          <dd className="mt-1 text-xs leading-5 text-slate-400">
            {p.sale ? "RentCast property record · " + p.sale.date : "No verified sale in this response"}
          </dd>
        </div>
      </dl>

      <div className="mt-4 rounded-xl border border-[#31514f] bg-[#102329] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-white">Current-market price gap</h4>
          <span className="text-sm font-semibold tabular-nums text-[#98eadc]">
            {gap ? signed(gap.amount) + " (" + signedPercent(gap.percent) + ")" : "Not verified"}
          </span>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-300">{comparisonMessage(reason)}</p>
        {!gap && estimate !== null && !p.marketValuationDate && reason !== "valuation_date_unavailable" &&
          <p className="mt-1 text-xs leading-5 text-slate-400">{estimateStatus}. A saved analysis date is not a valuation date.</p>}
        <p className="mt-2 border-t border-white/10 pt-2 text-xs leading-5 text-slate-400">
          An estimate is not an appraisal, a recorded sale, or a recommendation to buy or sell.
        </p>
      </div>
    </article>
  );
}
