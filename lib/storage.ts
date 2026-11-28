import { planSchema, placeSchema, defaultPlan, type Place, type Plan, type Route, type Units } from "./model";

export type Appearance = "system" | "light" | "dark";
export type MapStyle = "outdoors" | "minimal" | "night";

export const STORAGE_KEY = "wayform-v1";
export type LocalData = {
  version: 1;
  units: Units;
  appearance: Appearance;
  mapStyle: MapStyle;
  preferred: Plan;
  starts: Place[];
  recentPlaces: Place[];
  saved: Route[];
  recent: Route[];
};
export const defaults: LocalData = {
  version: 1, units: "km", appearance: "system", mapStyle: "outdoors", preferred: defaultPlan,
  starts: [], recentPlaces: [], saved: [], recent: [],
};

export function loadData(): LocalData {
  try {
    const item = localStorage.getItem(STORAGE_KEY);
    if (!item) return defaults;
    const data = JSON.parse(item) as Partial<LocalData> | null;
    if (data?.version !== 1) return defaults;
    const preferred = planSchema.safeParse(data.preferred);
    const places = (values: unknown) => Array.isArray(values) ? values.slice(0, 12).flatMap(value => {
      const place = placeSchema.safeParse(value);
      return place.success ? [place.data] : [];
    }) : [];
    const routes = (values: unknown) => Array.isArray(values) ? values.filter((value): value is Route =>
      Boolean(value && typeof value.id === "string" && typeof value.name === "string" && Number.isFinite(value.meters) &&
        Array.isArray(value.geometry) && value.geometry.length && planSchema.safeParse(value.plan).success)) : [];
    return {
      ...defaults, units: data.units === "mi" ? "mi" : "km",
      appearance: data.appearance === "light" || data.appearance === "dark" ? data.appearance : "system",
      mapStyle: data.mapStyle === "minimal" || data.mapStyle === "night" ? data.mapStyle : "outdoors",
      preferred: preferred.success ? preferred.data : defaultPlan,
      starts: places(data.starts), recentPlaces: places(data.recentPlaces),
      saved: routes(data.saved), recent: routes(data.recent),
    };
  } catch {
    return defaults;
  }
}

export function rememberPlace(places: Place[], place: Place) {
  return [place, ...places.filter(value => value.coordinates.some((point, index) => point !== place.coordinates[index]))].slice(0, 8);
}
