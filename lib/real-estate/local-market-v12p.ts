export type LocalMarketReady = {
  status: "ready";
  zip: string;
  period: string;
  sourceUpdated: string;
  activeListings: number;
  priceReducedListings: number;
  medianDaysOnMarket: number;
};

export type LocalMarketSnapshot = {
  period: string;
  sourceUpdated: string;
  updatedAt: number;
  rows: Record<string, [number, number, number]>;
};

const required = [
  "month_date_yyyymm", "postal_code", "active_listing_count",
  "price_reduced_count", "median_days_on_market", "quality_flag"
];

function* csvRows(text: string): Generator<string[]> {
  let row: string[] = [], value = "", quoted = false, closed = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ",") {
      row.push(value); value = ""; closed = false;
    } else if (c === "\n" || c === "\r") {
      row.push(value);
      if (row.length > 1 || row[0] !== "") yield row;
      row = []; value = ""; closed = false;
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else if (c === '"' && value === "" && !closed) {
      quoted = true;
    } else {
      if (closed || c === '"') throw new Error("INVALID_MARKET_CSV");
      value += c;
    }
  }
  if (quoted) throw new Error("INCOMPLETE_MARKET_CSV");
  if (row.length || value || closed) { row.push(value); yield row; }
}

function numeric(raw: string): number | null {
  const value = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseLocalMarketCsv(text: string, lastModified: string): LocalMarketSnapshot {
  const updatedAt = Date.parse(lastModified);
  if (!Number.isFinite(updatedAt)) throw new Error("MISSING_MARKET_DATE");
  const iterator = csvRows(text);
  const header = iterator.next().value as string[] | undefined;
  if (!header || new Set(header).size !== header.length || required.some(k => !header.includes(k)))
    throw new Error("INVALID_MARKET_HEADER");
  const index = required.map(k => header.indexOf(k));
  const rows: LocalMarketSnapshot["rows"] = {};
  const seen = new Map<string, string>(), conflicts = new Set<string>();
  let period = "";
  for (const row of iterator) {
    if (row.length !== header.length) throw new Error("INVALID_MARKET_ROW");
    const [month, rawZip, active, cuts, dom, quality] = index.map(i => row[i].trim());
    if (!/^\d{6}$/.test(month) || Number(month.slice(4)) < 1 || Number(month.slice(4)) > 12)
      throw new Error("INVALID_MARKET_PERIOD");
    if (period && period !== month) throw new Error("MIXED_MARKET_PERIODS");
    period = month;
    if (!/^\d{1,5}$/.test(rawZip)) continue;
    const zip = rawZip.padStart(5, "0");
    const values = [numeric(active), numeric(cuts), numeric(dom), numeric(quality)];
    const signature = JSON.stringify(values);
    if (seen.has(zip) && seen.get(zip) !== signature) { conflicts.add(zip); delete rows[zip]; }
    seen.set(zip, signature);
    if (conflicts.has(zip)) continue;
    const [a, c, d, flag] = values;
    if (a !== null && c !== null && d !== null && flag === 0 && a >= 0 && c >= 0 && d > 0)
      rows[zip] = [a, c, d];
  }
  if (!period || Object.keys(rows).length === 0) throw new Error("EMPTY_MARKET_DATA");
  return {
    period: period.slice(0, 4) + "-" + period.slice(4),
    sourceUpdated: new Date(updatedAt).toISOString().slice(0, 10),
    updatedAt,
    rows
  };
}

export function localMarketForZip(
  snapshot: LocalMarketSnapshot, zip: string, now: Date = new Date()
): LocalMarketReady | null {
  if (!/^\d{5}$/.test(zip) || !/^\d{4}-\d{2}$/.test(snapshot.period)) return null;
  const [year, month] = snapshot.period.split("-").map(Number);
  const age = now.getUTCFullYear() * 12 + now.getUTCMonth() - (year * 12 + month - 1);
  const periodEnd = Date.UTC(year, month, 1);
  if (month < 1 || month > 12 || age < 1 || age > 3 || !Number.isFinite(snapshot.updatedAt) ||
      snapshot.updatedAt > now.getTime() || snapshot.updatedAt < periodEnd) return null;
  const values = snapshot.rows[zip];
  if (!values || values.length !== 3 || !values.every(Number.isFinite) ||
      values[0] < 0 || values[1] < 0 || values[2] <= 0) return null;
  return {
    status: "ready", zip, period: snapshot.period, sourceUpdated: snapshot.sourceUpdated,
    activeListings: values[0], priceReducedListings: values[1], medianDaysOnMarket: values[2]
  };
}
