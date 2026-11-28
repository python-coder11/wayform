import { z } from "zod";
import { parseExploreFeatures, type ExploreFeature } from "@/lib/explore";
import { positionSchema } from "@/lib/model";
import { errorResponse, fingerprint, limitClient, MemoryCache, readBody, rollingBudget, ServiceError } from "@/lib/server";

const cache = new MemoryCache<{ features: ExploreFeature[]; asOf: string | null }>(64, 20 * 60_000);
const callers = new MemoryCache<number>(256, 60_000);
const budget = rollingBudget(8, 60_000);
const inFlight = new Map<string, Promise<{ features: ExploreFeature[]; asOf: string | null }>>();
const schema = z.object({ coordinates: positionSchema });

export async function POST(request: Request) {
  try {
    limitClient(request, callers, 5);
    const input = schema.safeParse(await readBody(request, 350));
    if (!input.success) throw new ServiceError("Choose a valid map location.", 400);
    const [lon, lat] = input.data.coordinates.map(value => Number(value.toFixed(3))) as [number, number];
    const key = fingerprint([lon, lat]);
    const cached = cache.get(key);
    if (cached) return Response.json(cached, { headers: { "Cache-Control": "no-store" } });
    let work = inFlight.get(key);
    if (!work) {
      if (!budget()) throw new ServiceError("Explore is busy. Wait a minute and try again.", 429);
      const area = `(around:2600,${lat},${lon})`;
      const query = `[out:json][timeout:8];(
        nwr["leisure"="park"]${area};
        nwr["amenity"~"^(toilets|drinking_water)$"]${area};
        node["tourism"="viewpoint"]${area};
        node["highway"="trailhead"]${area};
        node["information"="trailhead"]${area};
        way["highway"~"^(cycleway|path|footway|track)$"]["name"]${area};
        way["highway"="cycleway"]${area};
        way["cycleway"~"^(track|lane)$"]${area};
      );out center 150;`;
      work = (async () => {
        const response = await fetch(process.env.OVERPASS_API_URL || "https://overpass.kumi.systems/api/interpreter", {
          method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(10000), cache: "no-store",
          headers: { "User-Agent": "Wayform/0.2 (https://github.com/python-coder11/wayform)" },
        }).catch(() => null);
        if (!response?.ok) throw new ServiceError("Mapped features are temporarily unavailable. You can still search for places on the map.", response?.status === 429 ? 429 : 502);
        const payload = await response.json().catch(() => null);
        if (!Array.isArray(payload?.elements)) throw new ServiceError("The map feature provider returned an invalid response.", 502);
        const value = { features: parseExploreFeatures(payload.elements.slice(0, 150), [lon, lat]), asOf: typeof payload.osm3s?.timestamp_osm_base === "string" ? payload.osm3s.timestamp_osm_base : null };
        cache.set(key, value);
        return value;
      })().finally(() => inFlight.delete(key));
      inFlight.set(key, work);
    }
    return Response.json(await work, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
