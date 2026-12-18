import { readPriceEvidence, priceUSD } from "@/lib/real-estate/price-evidence-display";

type PriceValueComparisonProps = {
  result: unknown;
  formatPrice: (value: number) => string;
  className?: string;
};

function percent(value: number | null) {
  return value === null ? "Not available" : `${value.toFixed(1)}%`;
}

export default function PriceValueComparison({
  result,
  formatPrice,
  className = "",
}: PriceValueComparisonProps) {
  const p = readPriceEvidence(result);
  const listing = p.listing?.amount ?? p.input;
  const fair = p.market;
  const priceLabel = p.listing
    ? p.listing.fresh ? "Observed asking price" : "Last observed asking price"
    : "Analysis input price";
  const money = (value: number | null) => value === null
    ? "Not available" : p.usesUSD ? priceUSD(value) : formatPrice(value);
  const maximumValue = Math.max(listing ?? 0, fair ?? 0, 1);
  const listingWidth = listing !== null && fair !== null ? 100 * (listing / maximumValue) : null;
  const fairWidth = listing !== null && fair !== null ? 100 * (fair / maximumValue) : null;
  const valueGap = listing !== null && fair !== null ? fair - listing : null;
  const gapPercent = valueGap !== null && listing !== null ? 100 * valueGap / listing : null;
  const positive = valueGap !== null && valueGap > 0;
  const neutral = valueGap === null || valueGap === 0;
  const gapColor = neutral ? "text-white/75" : positive ? "text-emerald-200" : "text-amber-100";

  return (
    <article
      className={[
        "relative min-w-0 overflow-hidden",
        "rounded-[30px] border border-white/10",
        "bg-[linear-gradient(145deg,rgba(255,255,255,0.06),rgba(255,255,255,0.025))]",
        "p-6 shadow-[0_30px_90px_rgba(0,0,0,0.28)]",
        "md:p-7",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-cyan-300/[0.08] blur-3xl" />

      <div className="relative">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-200/60">
              Price Intelligence
            </p>

            <h3 className="mt-3 break-words text-3xl font-black tracking-[-0.05em] [overflow-wrap:anywhere]">
              {priceLabel} vs estimated market value.
            </h3>

            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/38">
              The difference is the estimate minus the {priceLabel.toLowerCase()}. The percentage uses that price as its baseline.
            </p>
          </div>

          <div
            className={[
              "shrink-0 rounded-[18px] border px-4 py-3 text-right",
              neutral ? "border-white/10 bg-white/5" : positive
                ? "border-emerald-300/20 bg-emerald-300/10"
                : "border-amber-300/20 bg-amber-300/10",
            ].join(" ")}
          >
            <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-white/35">
              Value Gap
            </p>

            <p
              className={[
                "mt-1 text-2xl font-black tracking-[-0.04em]",
                gapColor,
              ].join(" ")}
            >
              {positive ? "+" : ""}
              {money(valueGap)}
            </p>

            <p className="mt-1 text-xs font-semibold text-white/38">
              {gapPercent !== null && gapPercent > 0 ? "+" : ""}
              {percent(gapPercent)}
            </p>
          </div>
        </div>

        <div className="mt-8 space-y-6">
          <div>
            <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/30">
                  {priceLabel}
                </p>

                <p className="mt-2 break-words text-2xl font-black text-white [overflow-wrap:anywhere]">
                  {money(listing)}
                </p>
              </div>

              <span className="text-xs font-semibold text-white/40 sm:max-w-[50%] sm:text-right">
                {p.listing
                  ? "RentCast - last seen " + p.listing.lastSeen + (p.listing.fresh ? "" : " - refresh required")
                  : "Active listing price not independently verified."}
              </span>
            </div>

            {listingWidth !== null && <div className="mt-3 h-4 overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-white/55 transition-[width] duration-1000 ease-out"
                style={{
                  width: `${listingWidth}%`,
                }}
              />
            </div>}
          </div>

          <div>
            <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200/55">
                  Estimated market value
                </p>

                <p className="mt-2 break-words text-2xl font-black text-cyan-100 [overflow-wrap:anywhere]">
                  {money(fair)}
                </p>
              </div>

              <span className="text-xs font-semibold text-cyan-200/60 sm:max-w-[50%] sm:text-right">
                {p.marketSource}. Not a recorded sale price.
              </span>
            </div>

            {fairWidth !== null && <div className="mt-3 h-4 overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-cyan-300 shadow-[0_0_28px_rgba(103,232,249,0.45)] transition-[width] duration-1000 ease-out"
                style={{
                  width: `${fairWidth}%`,
                }}
              />
            </div>}
          </div>
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-3">
          <div className="rounded-[18px] border border-white/10 bg-black/20 p-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-white/28">
              Position
            </p>

            <p
              className={[
                "mt-2 text-sm font-bold",
                gapColor,
              ].join(" ")}
            >
              {valueGap === null ? "Comparison unavailable"
                : valueGap === 0 ? "Equal to estimated market value"
                : positive ? "Below estimated market value" : "Above estimated market value"}
            </p>
          </div>

          <div className="rounded-[18px] border border-white/10 bg-black/20 p-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-white/28">
              Difference
            </p>

            <p className="mt-2 text-sm font-bold text-white/75">
              {money(valueGap === null ? null : Math.abs(valueGap))}
            </p>
          </div>

          <div className="rounded-[18px] border border-white/10 bg-black/20 p-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-white/28">
              Relative Gap
            </p>

            <p className="mt-2 text-sm font-bold text-white/75">
              {percent(gapPercent === null ? null : Math.abs(gapPercent))}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
