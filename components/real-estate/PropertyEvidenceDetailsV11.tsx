type Property = {
  address: string;
  year_built?: number | null;
  square_footage?: number | null;
  price_evidence?: unknown;
};

type HistoryRow = {
  date: string;
  price: number;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function positive(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isFinite(value) && value > 0;
}

function listingEvidence(value: unknown) {
  const listing = record(record(value)?.current_listing);

  if (
    !listing ||
    listing.source !== "RentCast sale listings" ||
    listing.currency !== "USD" ||
    typeof listing.provider_property_id !== "string" ||
    !listing.provider_property_id.trim()
  ) return null;

  return listing;
}

function validDay(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) return false;

  const timestamp = Date.parse(value + "T00:00:00Z");

  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value &&
    value <= new Date().toISOString().slice(0, 10);
}

function readListingHistory(value: unknown): HistoryRow[] {
  const raw = listingEvidence(value)?.listing_history;

  if (!Array.isArray(raw)) return [];

  const dates = new Map<string, number | null>();

  for (const item of raw) {

    const row = record(item);
    const date = row?.listing_date;
    const price = row?.last_known_asking_price;

    if (!validDay(date) || !positive(price)) continue;

    if (!dates.has(date)) {
      dates.set(date, price);
    } else if (dates.get(date) !== price) {
      // Do not select an arbitrary price for conflicting entries.
      dates.set(date, null);
    }
  }

  const result: HistoryRow[] = [];

  for (const [date, price] of dates) {
    if (positive(price)) result.push({date, price});
  }

  return result
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);
}

function askingPerSqft(value: unknown, sqft: unknown): number | null {
  const amount = listingEvidence(value)?.amount;

  if (!positive(amount) || !positive(sqft)) return null;

  const result = amount / sqft;

  return positive(result) ? result : null;
}

function usd(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(value);
}

export default function PropertyEvidenceDetailsV11({
  deal
}: {
  deal: Property;
}) {

  const history = readListingHistory(deal.price_evidence);

  const perSqft = askingPerSqft(
    deal.price_evidence,
    deal.square_footage
  );

  const year = deal.year_built;

  const built =
    typeof year === "number" &&
    Number.isInteger(year) &&
    year >= 1600 && year <= 2100
      ? String(year)
      : "Unavailable";

  return (
    <div className="my-4 space-y-4 border-t border-white/10 pt-4">

      <div>
        <h3 className="mb-3 text-xs font-semibold text-slate-200">
          Property overview
        </h3>

        <div className="grid grid-cols-2 gap-2">

          <div className="rounded-xl border border-white/10 bg-[#14212d] p-3">
            <p className="text-[11px] text-slate-400">Year built</p>
            <p className="mt-1 text-sm font-semibold text-white">{built}</p>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#14212d] p-3">
            <p className="text-[11px] text-slate-400">Asking price / sqft</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {perSqft === null ? "Unavailable" : usd(perSqft)}
            </p>
          </div>

        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Listing price history
          </h3>
          <span className="text-[10px] text-[#7edfd1]">
            RentCast
          </span>
        </div>

        <p className="mt-1 text-[11px] leading-5 text-slate-400">
          Last known asking prices by listing date.
          These are not completed sale prices.
        </p>

        {history.length > 0 ? (
          <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#172632] text-slate-400">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Listed date
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Last known ask
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.map(row => (
                  <tr key={row.date} className="border-t border-white/10">
                    <td className="px-3 py-3 text-slate-300">
                      {row.date}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-white">
                      {usd(row.price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-2 rounded-xl border border-white/10 bg-[#14212d] p-3 text-xs leading-5 text-slate-400">
            No historical asking prices were returned for this listing.
          </div>
        )}
      </div>

      <div className="border-t border-white/10 pt-3">
        <h3 className="text-xs font-semibold text-slate-200">
          Recorded sale history
        </h3>
        <p className="mt-1 text-[11px] leading-5 text-slate-400">
          Recorded transaction data has not been loaded.
          Listing prices are not used as a substitute.
        </p>
      </div>

    </div>
  );
}
