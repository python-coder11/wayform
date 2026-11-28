import { z } from "zod";
import { type Forecast } from "@/lib/conditions";
import { positionSchema } from "@/lib/model";
import { errorResponse, fingerprint, limitClient, MemoryCache, readBody, rollingBudget, ServiceError } from "@/lib/server";

const callers = new MemoryCache<number>(256, 60_000);
const cache = new MemoryCache<Forecast[]>(64, 15 * 60_000);
const budget = rollingBudget(12, 60_000);
const headers = { "User-Agent": "Wayform/0.2 (https://github.com/python-coder11/wayform)", Accept: "application/geo+json" };
const schema = z.object({ coordinates: positionSchema, at: z.iso.datetime({ offset: true }) });

export async function POST(request: Request) {
  try {
    limitClient(request, callers, 6);
    const parsed = schema.safeParse(await readBody(request, 400));
    if (!parsed.success) throw new ServiceError("Choose a valid starting location and time.", 400);
    const time = Date.parse(parsed.data.at);
    if (time < Date.now() - 3600000 || time > Date.now() + 6 * 86400000) throw new ServiceError("Choose a time within the next six days.", 400);
    const [lon, lat] = parsed.data.coordinates.map(value => value.toFixed(2));
    const key = fingerprint([lat, lon]);
    let forecasts = cache.get(key);
    if (!forecasts) {
      if (!budget()) throw new ServiceError("Forecast requests are busy. Try again in a minute.", 429);
      const signal = AbortSignal.timeout(7500);
      const requestForecast = (uri: string) => fetch(uri, { headers, signal, cache: "no-store" }).catch(() => null);
      const discovery = await requestForecast(`https://api.weather.gov/points/${lat},${lon}`);
      if (!discovery?.ok) throw new ServiceError(discovery?.status === 404 ? "NWS forecasts are available for US locations." : "The forecast is temporarily unavailable.", discovery?.status === 404 ? 404 : 502);
      const pointData = await discovery.json().catch(() => null);
      const hourly = pointData?.properties?.forecastHourly;
      if (typeof hourly !== "string" || !/^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]+\/\d+,\d+\/forecast\/hourly$/.test(hourly)) throw new ServiceError("An hourly forecast is unavailable here.", 502);
      const response = await requestForecast(hourly);
      if (!response?.ok) throw new ServiceError("The hourly forecast is temporarily unavailable.", 502);
      const data = await response.json().catch(() => null);
      if (!Array.isArray(data?.properties?.periods)) throw new ServiceError("The forecast provider returned an invalid response.", 502);
      const issued = data.properties.updateTime ?? data.properties.generatedAt ?? null;
      const loaded: Forecast[] = data.properties.periods.slice(0, 200).flatMap((period: Record<string, unknown>) => {
        if (typeof period.startTime !== "string" || typeof period.endTime !== "string") return [];
        const precipitation = period.probabilityOfPrecipitation as { value?: unknown } | null;
        return [{
          source: "US National Weather Service", issued: typeof issued === "string" ? issued : null,
          starts: period.startTime, ends: period.endTime, temperature: typeof period.temperature === "number" ? period.temperature : null,
          unit: typeof period.temperatureUnit === "string" ? period.temperatureUnit : "", wind: [period.windDirection, period.windSpeed].filter(value => typeof value === "string").join(" "),
          sky: typeof period.shortForecast === "string" ? period.shortForecast : "", daylight: typeof period.isDaytime === "boolean" ? period.isDaytime : null,
          precipitation: typeof precipitation?.value === "number" ? precipitation.value : null,
        }];
      });
      forecasts = loaded;
      cache.set(key, loaded);
    }
    const forecast = forecasts.find(period => Date.parse(period.starts) <= time && time < Date.parse(period.ends));
    if (!forecast) throw new ServiceError("No forecast is available for the selected hour.", 404);
    return Response.json({ forecast }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
