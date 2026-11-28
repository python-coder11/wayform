import { z } from "zod";
import { placeSchema, positionSchema, type Place } from "@/lib/model";
import { errorResponse, fingerprint, limitClient, MemoryCache, readBody, rollingBudget, ServiceError } from "@/lib/server";

const querySchema = z.object({ query: z.string().trim().min(2).max(120) });
const photon = z.object({ features: z.array(z.object({
  geometry: z.object({ coordinates: positionSchema }),
  properties: z.object({
    name: z.string().optional(), street: z.string().optional(), housenumber: z.string().optional(),
    city: z.string().optional(), district: z.string().optional(), county: z.string().optional(),
    state: z.string().optional(), country: z.string().optional(),
  }),
})).max(30) });
const cache = new MemoryCache<Place[]>(120, 10 * 60_000);
const callers = new MemoryCache<number>(512, 60_000);
const allowShared = rollingBudget(36, 60_000);

export async function POST(request: Request) {
  try {
    limitClient(request, callers, 15);
    const parsed = querySchema.safeParse(await readBody(request, 1024));
    if (!parsed.success) throw new ServiceError("Enter a place or an address between 2 and 120 characters.", 400);
    const { query } = parsed.data;
    const hash = fingerprint(query.toLowerCase());
    let places = cache.get(hash);
    if (!places) {
      if (!allowShared()) throw new ServiceError("Place search is busy. Wait a minute and try again.", 429);
      const url = new URL(process.env.PHOTON_API_URL || "https://photon.komoot.io/api/");
      url.searchParams.set("q", query);
      url.searchParams.set("limit", "6");
      const response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "Wayform/0.1 (place search)" },
        cache: "no-store", signal: AbortSignal.timeout(6500),
      }).catch(() => null);
      if (response?.status === 429) throw new ServiceError("Place search is at its provider limit. Try again later or pick a point on the map.", 429);
      if (!response?.ok) throw new ServiceError("Place search is temporarily unavailable. You can still pick a point on the map.", 502);
      const payload = photon.safeParse(await response.json().catch(() => null));
      if (!payload.success) throw new ServiceError("The place provider returned an unreadable response.", 502);
      const seen = new Set<string>();
      places = payload.data.features.flatMap(({ geometry, properties }) => {
        const { name, street, housenumber, city, county, district, state, country } = properties;
        const primary = street && housenumber ? `${housenumber} ${street}` : name || street || district || city;
        if (!primary) return [];
        const label = [...new Set([primary, city || county, state, country].filter(Boolean))].slice(0, 4).join(", ").slice(0, 180);
        const place = placeSchema.safeParse({ label, coordinates: geometry.coordinates });
        const signature = `${label}:${geometry.coordinates.map(value => value.toFixed(4)).join(",")}`;
        if (!place.success || seen.has(signature)) return [];
        seen.add(signature);
        return [place.data];
      });
      cache.set(hash, places);
    }
    return Response.json({ places }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
