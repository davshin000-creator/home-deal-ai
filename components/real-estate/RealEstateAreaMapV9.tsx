"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

import { readPriceEvidence, listingPriceText } from "@/lib/real-estate/price-evidence-display";

type MapListing = {
  address: string;
  listing_price?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  price_evidence?: unknown;
};

export type SearchBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

type Props = {
  location: string;
  selectedAddress?: string | null;
  listings?: MapListing[];
  onSelect?: (address: string) => void;
  viewport?: SearchBounds | null;
  searching?: boolean;
  searchRevision?: number;
  onSearchArea?: (area: SearchBounds) => void;
};

// NESTROVA_V11E6: group nearby screen positions without extra data calls.
function groupNearby<T extends { x: number; y: number }>(items: T[], world: number): T[][] {
  const groups: T[][] = [];

  for (const item of items) {
    const group = groups.find(([first]) => {
      const dx = Math.abs(item.x - first.x);

      return Math.min(dx, Math.abs(world - dx)) < 94
        && Math.abs(item.y - first.y) < 31;
    });

    if (group) group.push(item);
    else groups.push([item]);
  }

  return groups;
}

let loaderConfigured = false;

export default function RealEstateAreaMapV9({
  location,
  selectedAddress, listings, onSelect, viewport, searching, searchRevision, onSearchArea,
}: Props) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const cameraRef = useRef<{revision: number; center: google.maps.LatLngLiteral; zoom: number} | null>(null);
  const [areaNotice, setAreaNotice] = useState("");

  function searchVisibleArea() {
    const b = mapRef.current?.getBounds()?.toJSON();

    if (!b || !onSearchArea || searching) return;

    const { south, west, north, east } = b;

    const nearEquator = south*north > 0
      ? Math.min(Math.abs(south),Math.abs(north))
      : 0;

    const radius = 69.2 * Math.hypot(
      (north-south)/2,
      (east-west)/2 * Math.cos(nearEquator*Math.PI/180)
    );

    if (!(south >= -85 && north <= 85 && north > south && east > west)
        || !Number.isFinite(radius) || radius > 24.99) {
      setAreaNotice("Zoom in to a smaller area (up to 25-mile radius).");
      return;
    }

    setAreaNotice("");
    onSearchArea({ south, west, north, east });
  }
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  const selectedRef = useRef(selectedAddress);
  const pendingFocusRef = useRef<string | null>(null);
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (selectedRef.current !== selectedAddress) {
      pendingFocusRef.current = selectedAddress ?? null;
    }
    selectedRef.current = selectedAddress;
    syncRef.current?.();
  }, [selectedAddress]);

  const target = selectedAddress || location;
  const mapTarget = viewport ? "" : listings ? location : target;
  const legacySelected = listings ? null : selectedAddress;

  const { markerRows, missingLocations, missingPrices } = useMemo(() => {
    let missingLocations = 0, missingPrices = 0;
    const markerRows = (listings ?? []).flatMap((row) => {
      const p = readPriceEvidence(row).listing;
      const lat = row.latitude, lng = row.longitude;

      if (typeof lat !== "number" || typeof lng !== "number" ||
          !Number.isFinite(lat) || !Number.isFinite(lng) ||
          Math.abs(lat)>90 || Math.abs(lng)>180 ||
          (lat===0 && lng===0)) {
        missingLocations++;
        return [];
      }
      if (!p) {
        missingPrices++;
        return [];
      }

      const price = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        notation: "compact",
        maximumFractionDigits: 1
      }).format(p.amount);

      return [{
        address: row.address,
        position: { lat, lng },
        label: p.fresh ? price : `Last ${price}`,
        title: `${row.address} - ${listingPriceText(row)}`
      }];
    });
    return { markerRows, missingLocations, missingPrices };
  }, [listings]);

  const selectedUnmapped = Boolean(listings && selectedAddress &&
    !markerRows.some(row => row.address === selectedAddress));

  const externalTarget = viewport && !selectedAddress
    ? `${(viewport.south+viewport.north)/2},${(viewport.west+viewport.east)/2}`
    : target;

  const externalUrl = useMemo(
    () =>
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        externalTarget
      )}`,
    [externalTarget]
  );

  useEffect(() => {
    let cancelled = false;
    let timeoutId: number | undefined;
    let listener: google.maps.MapsEventListener | undefined;
    const markers: google.maps.Marker[] = [];
    const markerListeners: google.maps.MapsEventListener[] = [];
    const groupListeners: google.maps.MapsEventListener[] = [];

    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

    setStatus("loading");

    if (!apiKey) {
      setStatus("error");
      return;
    }

    async function initialize() {
      try {
        if (!loaderConfigured) {
          setOptions({ key: apiKey!, v: "weekly" });
          loaderConfigured = true;
        }

        const mapsLibrary =
          (await importLibrary("maps")) as google.maps.MapsLibrary;

        const geocodingLibrary =
          (await importLibrary("geocoding")) as google.maps.GeocodingLibrary;

        const { Geocoder } = geocodingLibrary;
        const geocoder = new Geocoder();

        // NESTROVA_V9E17_US_OVERVIEW
        // Show the US before search; geocode only a selected location.
        const previous = searchRevision !== undefined && cameraRef.current?.revision === searchRevision
          ? cameraRef.current : null;
        const geo = !previous && !markerRows.length && mapTarget.trim()
          ? await geocoder.geocode({ address: mapTarget })
          : null;

        const position = previous?.center ?? (viewport
          ? {
              lat: (viewport.south+viewport.north)/2,
              lng: (viewport.west+viewport.east)/2
            }
          : markerRows[0]?.position ?? (mapTarget.trim()
            ? geo?.results[0]?.geometry.location
            : { lat: 39.8283, lng: -98.5795 }));

        if (markerRows.length || legacySelected) {
          await importLibrary("marker");
        }

        if (!position) {
          throw new Error("Location could not be resolved.");
        }

        if (cancelled || !nodeRef.current) return;

        const map = new mapsLibrary.Map(nodeRef.current, {
          center: position,
          zoom: previous?.zoom ?? (markerRows.length ? 14 : legacySelected ? 15 : mapTarget.trim() ? 11 : 4),
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: "cooperative",
        });

        mapRef.current = map;

        if (viewport && !previous) map.fitBounds(viewport, 0);

        if (legacySelected) {
          markers.push(new google.maps.Marker({
            map, position, title: legacySelected
          }));
        }

        const bounds = new google.maps.LatLngBounds();
        markerRows.forEach((item) => bounds.extend(item.position));

        type Item = (typeof markerRows)[number];

        const displayed: {
          marker: google.maps.Marker;
          items: Item[];
          label: string;
        }[] = [];

        let lastZoom: number | undefined;

        function syncSelection() {
          for (const entry of displayed) {
            const active = entry.items.some(
              (item) => item.address === selectedRef.current
            );

            const w = Math.max(
              26,
              Math.min(44, entry.label.length * 3.5 + 8)
            );

            entry.marker.setIcon({
              path: `M ${-w+11} -11 H ${w-11} Q ${w} -11 ${w} 0 Q ${w} 11 ${w-11} 11 H ${-w+11} Q ${-w} 11 ${-w} 0 Q ${-w} -11 ${-w+11} -11 Z`,
              fillColor: active ? "#79e1d0" : "#123c38",
              fillOpacity: 1,
              strokeColor: active ? "#ffffff" : "#82cabb",
              strokeWeight: active ? 2 : 1,
              scale: 1,
              labelOrigin: new google.maps.Point(0, 0),
              anchor: new google.maps.Point(0, 0),
            });

            entry.marker.setLabel({
              text: entry.label,
              color: active ? "#102523" : "#ffffff",
              fontSize: "11px",
              fontWeight: "700"
            });

            entry.marker.setZIndex(active ? 10000 : 1);

            const pos = entry.marker.getPosition();
            const view = map.getBounds();

            if (active && pendingFocusRef.current === selectedRef.current && pos && view) {
              // Consume only after the new map can locate the selected marker.
              pendingFocusRef.current = null;
              if (!view.contains(pos)) map.panTo(pos);
            }
          }
        }

        syncRef.current = syncSelection;

        function paint() {
          const projection = map.getProjection();
          const zoom = map.getZoom();

          if (
            cancelled || !markerRows.length ||
            !projection || zoom === undefined
          ) return;

          if (lastZoom === zoom) {
            syncSelection();
            return;
          }

          const scale = 2 ** zoom;

          const points = markerRows.flatMap((item) => {
            const p = projection.fromLatLngToPoint(
              new google.maps.LatLng(item.position)
            );

            return p ? [{
              item,
              x: p.x * scale,
              y: p.y * scale
            }] : [];
          });

          if (points.length !== markerRows.length) return;

          lastZoom = zoom;

          groupListeners.splice(0).forEach((l) => l.remove());
          markers.splice(0).forEach((m) => m.setMap(null));
          displayed.length = 0;

          for (const group of groupNearby(points, 256 * scale)) {
            const items = group.map((p) => p.item);
            const first = items[0];

            const label = items.length === 1
              ? first.label
              : `${items.length} homes`;

            const marker = new google.maps.Marker({
              map,
              position: first.position,
              title: items.length === 1
                ? first.title
                : `${items.length} nearby listings. Click to zoom or cycle through homes.`,
              clickable: true,
            });

            markers.push(marker);
            displayed.push({ marker, items, label });

            groupListeners.push(
              marker.addListener("click", () => {
                const z = map.getZoom() ?? 14;

                const spread = items.some((r) =>
                  r.position.lat !== first.position.lat ||
                  r.position.lng !== first.position.lng
                );

                if (items.length > 1 && spread && z < 18) {
                  map.panTo(first.position);
                  map.setZoom(Math.min(18, z + 2));
                } else {
                  const i = items.findIndex(
                    (r) => r.address === selectedRef.current
                  );

                  onSelect?.(
                    items[(i + 1) % items.length].address
                  );
                }
              })
            );
          }

          syncSelection();
        }

        if (markerRows.length) {
          markerListeners.push(
            map.addListener("idle", paint)
          );

          if (!previous && !viewport && markerRows.length > 1 && markerRows.some(
            (item) =>
              item.position.lat !== markerRows[0].position.lat ||
              item.position.lng !== markerRows[0].position.lng
          )) {
            map.fitBounds(bounds, 48);

            markerListeners.push(
              google.maps.event.addListenerOnce(map, "idle", () => {
                if ((map.getZoom() ?? 0) > 16) map.setZoom(16);
              })
            );
          }

          paint();
        }

        timeoutId = window.setTimeout(() => {
          if (!cancelled) setStatus("error");
        }, 15000);

        listener = map.addListener("tilesloaded", () => {
          if (cancelled) return;
          paint();
          if (timeoutId !== undefined) {
            window.clearTimeout(timeoutId);
          }
          setStatus("ready");
        });
      } catch {
        if (!cancelled) setStatus("error");
      }
    }

    void initialize();

    return () => {
      cancelled = true;
      listener?.remove();
      markerListeners.forEach((l) => l.remove());
      groupListeners.forEach((l) => l.remove());
      syncRef.current = null;
      const center = mapRef.current?.getCenter();
      const zoom = mapRef.current?.getZoom();

      if (searchRevision !== undefined && center && zoom !== undefined && (markerRows.length > 0 || viewport)) {
        cameraRef.current = {revision: searchRevision, center: center.toJSON(), zoom};
      }

      mapRef.current = null;
      markers.forEach((m) => m.setMap(null));
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [mapTarget, legacySelected, markerRows, onSelect, viewport, searchRevision]);

  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-white/10 bg-[#121d29]">
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">Property map</p>
          <p className="mt-1 truncate text-xs text-slate-400">{target || "United States overview"}</p>
        </div>
        {target.trim() && (!viewport || selectedAddress) ? (
        <a
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs font-medium text-[#79dbcd] hover:text-white"
        >
          Open in Maps ↗
        </a>
        ) : null}
      </div>

      {onSearchArea && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
          <button
            type="button"
            onClick={searchVisibleArea}
            disabled={searching || status !== "ready"}
            className="rounded-lg bg-[#70d6c6] px-4 py-2 text-xs font-semibold text-[#102523] disabled:opacity-50"
          >
            {searching ? "Searching..." : "Search this area"}
          </button>

          <span className="text-[11px] text-slate-400">
            Move or zoom, then search.
          </span>

          {areaNotice && (
            <p role="status" className="w-full text-xs text-amber-200">
              {areaNotice}
            </p>
          )}
        </div>
      )}

      <div className="relative min-h-[340px] flex-1 bg-[#1c2935] sm:min-h-[420px]">
        <div
          ref={nodeRef}
          role="region"
          aria-label={`Interactive Google map of ${target || "United States"}`}
          className="absolute inset-0 h-full w-full"
        />

        {status !== "ready" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#17232f]/95 px-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#69cfbf]/10 text-2xl text-[#7cdbce]">
              ◇
            </span>
            <p className="text-sm font-semibold text-white">
              {status === "loading"
                ? (target.trim() ? "Loading neighborhood map" : "Loading US map")
                : "Map preview is unavailable"}
            </p>
            <p className="max-w-xs text-xs leading-6 text-slate-400">
              {status === "loading"
                ? (target.trim() ? "Finding the selected area." : "Preparing the US overview.")
                : "Check Maps API permissions or explore this location in Google Maps."}
            </p>
            {status === "error" && Boolean(target.trim()) && (
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#111c27]"
              >
                View location in Google Maps
              </a>
            )}
          </div>
        )}
      </div>

      <div className="px-5 py-3 text-[11px] leading-5 text-slate-400">
        <p>{listings ? `${markerRows.length} of ${listings.length} matching listings ${status === "ready" ? "mapped" : "available to map"}. Nearby homes are grouped; click to zoom. Limited search results, not all homes in view.` : "Geographic context. Map locations do not establish verified listings."}</p>
        {missingLocations > 0 && <p>{missingLocations} without usable locations.</p>}
        {missingPrices > 0 && <p>{missingPrices} with locations but without verified asking prices.</p>}
        {selectedUnmapped && <p role="status" className="text-amber-200">Selected property is not shown on this map.</p>}
      </div>
    </section>
  );
}
