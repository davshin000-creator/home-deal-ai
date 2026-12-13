export const PROPERTY_TYPES = [
  "Single Family", "Condo", "Townhouse", "Manufactured",
  "Multi-Family", "Apartment", "Land"
] as const;

export type ListingFilters = {
  min_price?: number;
  min_beds?: number;
  min_baths?: number;
  min_sqft?: number;
  min_year?: number;
  property_type?: string;
};

const RANGES: Record<string, [number, number, number]> = {
  min_price: [1, Number.MAX_SAFE_INTEGER, 1],
  min_beds: [1, 100, 1],
  min_baths: [0.5, 100, 0.5],
  min_sqft: [1, 1000000, 1],
  min_year: [1600, 2100, 1]
};

export function parseListingFilters(
  raw: unknown,
  maxPrice: number
): ListingFilters {

  if (!Number.isSafeInteger(maxPrice) || maxPrice < 0) {
    throw new Error("Enter a valid maximum price.");
  }

  if (raw === undefined) return {};

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid property search filters.");
  }

  const out: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(raw)) {

    if (key === "property_type") {

      if (
        typeof value !== "string" ||
        !PROPERTY_TYPES.includes(value as typeof PROPERTY_TYPES[number])
      ) throw new Error("Select a valid property type.");

      out[key] = value;
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(RANGES, key)) {
      throw new Error("Unsupported search filter.");
    }

    const [min, max, step] = RANGES[key];

    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < min || value > max ||
      !Number.isSafeInteger(value / step)
    ) throw new Error("Enter valid numeric search filters.");

    out[key] = value;
  }

  const filters = out as ListingFilters;

  if (filters.min_price !== undefined &&
      maxPrice > 0 && filters.min_price > maxPrice) {
    throw new Error("Minimum price cannot exceed maximum price.");
  }

  return filters;
}

export function sameListingFilters(
  actual: unknown,
  expected: ListingFilters
): boolean {

  if (!actual || typeof actual !== "object" || Array.isArray(actual)) {
    return false;
  }

  const a = actual as Record<string, unknown>;
  const b = Object.entries(expected);

  return Object.keys(a).length === b.length &&
    b.every(([key, value]) =>
      Object.prototype.hasOwnProperty.call(a, key) &&
      a[key] === value
    );
}

export function describeListingFilters(
  f: ListingFilters,
  max: number
): string {

  const usd = (n: number) => "$" + n.toLocaleString("en-US");

  return [
    f.min_price !== undefined ? "Min " + usd(f.min_price) : null,
    max > 0 ? "Max " + usd(max) : null,
    f.property_type,
    f.min_beds !== undefined ? `${f.min_beds}+ beds` : null,
    f.min_baths !== undefined ? `${f.min_baths}+ baths` : null,
    f.min_sqft !== undefined ? `${f.min_sqft.toLocaleString("en-US")}+ sqft` : null,
    f.min_year !== undefined ? `Built ${f.min_year} or later` : null
  ].filter(Boolean).join(" · ") || "Any price and property attributes";
}
