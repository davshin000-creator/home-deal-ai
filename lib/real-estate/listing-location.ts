export type ListingLocation = {
  kind: "city" | "zip" | "address";
  city: string;
  state: string;
  mapTarget: string;
  zip_code?: string;
  property_address?: string;
};

const STATES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ")
);

export function parseListingLocation(
  input: string
): ListingLocation | null {

  if (
    typeof input !== "string" ||
    input.length > 300 ||
    /[\u0000-\u001f\u007f|]/.test(input)
  ) return null;

  const value = input.trim().replace(/\s+/g, " ");

  if (/^[0-9]{5}$/.test(value)) {
    return {
      kind: "zip",
      city: "ZIP code",
      state: "US",
      zip_code: value,
      mapTarget: `${value}, USA`
    };
  }

  const full = /^([0-9][^,]+(?:,\s*[^,]+)*),\s*([^,]+),\s*([A-Za-z]{2})(?:\s*,\s*|\s+)([0-9]{5})$/.exec(value);

  if (full) {
    const streetParts = full[1].split(",").map(v => v.trim());
    const street = streetParts.join(", ");
    const city = full[2].trim();
    const state = full[3].toUpperCase();
    const zip = full[4];

    if (
      streetParts.some(v => !v) ||
      !/^[0-9]\S*\s+\S/.test(streetParts[0]) ||
      !city || city.length > 100 ||
      !STATES.has(state)
    ) return null;

    const address = `${street}, ${city}, ${state} ${zip}`;

    return {
      kind: "address",
      city: "Property address",
      state: "US",
      property_address: address,
      mapTarget: `${address}, USA`
    };
  }

  const match = /^([^,]+?)(?:,\s*|\s+)([A-Za-z]{2})$/.exec(value);

  if (match) {
    const city = match[1].trim();
    const state = match[2].toUpperCase();

    if (
      !city ||
      city.length > 100 ||
      /^[0-9]/.test(city) ||
      !STATES.has(state)
    ) return null;

    return {
      kind: "city",
      city,
      state,
      mapTarget: `${city}, ${state}, USA`
    };
  }

  return null;
}
