import { draftPlanSchema, planSchema, placeSchema, defaultPlan, type Activity, type DraftPlan, type Place, type Plan, type Route, type Units } from "./model";

export type Appearance = "system" | "light" | "dark";
export type MapStyle = "outdoors" | "minimal" | "night" | "topographic" | "satellite";

export const STORAGE_KEY = "wayform-v1";
export type LocalData = {
  version: 1;
  units: Units;
  appearance: Appearance;
  mapStyle: MapStyle;
  preferred: DraftPlan;
  planningStart: Place | null;
  starts: Place[];
  recentPlaces: Place[];
  saved: Route[];
  recent: Route[];
  activityPlans: Partial<Record<Activity, Plan>>;
  presets: { id: string; name: string; plan: DraftPlan }[];
  learn: boolean;
  learnSince: string;
};
export const defaults: LocalData = {
  version: 1, units: "km", appearance: "system", mapStyle: "outdoors", preferred: defaultPlan, planningStart: null,
  starts: [], recentPlaces: [], saved: [], recent: [], activityPlans: {}, presets: [], learn: false, learnSince: "",
};

export function loadData(): LocalData {
  try {
    const item = localStorage.getItem(STORAGE_KEY);
    if (!item) return defaults;
    const data = JSON.parse(item) as Partial<LocalData> | null;
    if (data?.version !== 1) return defaults;
    const preferred = draftPlanSchema.safeParse(data.preferred);
    const explicitStart = placeSchema.safeParse(data.planningStart);
    const recentPlaces = Array.isArray(data.recentPlaces) ? data.recentPlaces : [];
    const savedStarts = Array.isArray(data.starts) ? data.starts : [];
    const migrateStart = (start: Place | null): Place | null => {
      if (!start || start.label !== "Boulder, Colorado" || start.coordinates[0] !== -105.27055 || start.coordinates[1] !== 40.015) return start;
      // Older releases wrote Boulder into preferences without asking. Keep it only with evidence of selection.
      return [...savedStarts, ...recentPlaces].some(place => place?.coordinates?.[0] === start.coordinates[0] && place.coordinates[1] === start.coordinates[1]) ? start : null;
    };
    const preferredStart = preferred.success ? migrateStart(preferred.data.start) : null;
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
      mapStyle: data.mapStyle && ["minimal", "night", "topographic", "satellite"].includes(data.mapStyle) ? data.mapStyle : "outdoors",
      preferred: preferred.success ? { ...preferred.data, start: preferredStart } : defaultPlan,
      planningStart: explicitStart.success ? explicitStart.data : data.planningStart === null ? null : preferredStart,
      starts: places(data.starts), recentPlaces: places(data.recentPlaces),
      saved: routes(data.saved), recent: routes(data.recent),
      activityPlans: data.activityPlans && typeof data.activityPlans === "object" ? Object.fromEntries(Object.entries(data.activityPlans).flatMap(([key, value]) => {
        const parsed = planSchema.safeParse(value);
        return parsed.success && parsed.data.activity === key ? [[key, parsed.data]] : [];
      })) : {},
      presets: Array.isArray(data.presets) ? data.presets.slice(0, 12).flatMap(preset => {
        const value = draftPlanSchema.safeParse(preset?.plan);
        return value.success && typeof preset?.name === "string" && typeof preset.id === "string" ?
          [{ id: preset.id, name: preset.name.slice(0, 60), plan: { ...value.data, start: migrateStart(value.data.start) } }] : [];
      }) : [],
      learn: data.learn === true,
      learnSince: typeof data.learnSince === "string" ? data.learnSince : "",
    };
  } catch {
    return defaults;
  }
}

export function rememberPlace(places: Place[], place: Place) {
  return [place, ...places.filter(value => value.coordinates.some((point, index) => point !== place.coordinates[index]))].slice(0, 8);
}


export function learnedDefaults(data: LocalData, activity: Activity): Partial<Plan> {
  const seen = new Set<string>();
  const positive = data.saved.filter(route => {
    const key = JSON.stringify(route.geometry);
    if (seen.has(key) || route.source !== "openrouteservice" || route.plan.activity !== activity || !route.memory?.completed || (route.memory.rating ?? 0) < 4 || (route.memory.ratedAt ?? "") < data.learnSince) return false;
    seen.add(key);
    return true;
  });
  const common = <T,>(values: T[]) => {
    const result = new Map<string, { count: number; value: T }>();
    for (const value of values) {
      const key = JSON.stringify(value);
      result.set(key, { value, count: (result.get(key)?.count ?? 0) + 1 });
    }
    return [...result.values()].sort((a, b) => b.count - a.count).find(item => item.count >= 2 && item.count > values.length / 2)?.value;
  };
  // Learn from explicitly rated plans. Start and finish, workouts, and mandatory rules stay user-controlled.
  const shape = common(positive.map(route => route.shape === "loop" || route.shape === "return" || route.shape === "flexible" ? route.shape : undefined));
  const hill = common(positive.map(route => route.plan.hill === "Custom gain range" ? undefined : route.plan.hill));
  const surface = common(positive.map(route => [...route.plan.surface].sort()));
  return { ...(shape ? { shape } : {}), ...(hill ? { hill } : {}), ...(surface?.length ? { surface } : {}) };
}
