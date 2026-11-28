import { z } from "zod";

export const activities = {
  run: { label: "Running", short: "Run", profile: "foot-walking", kmh: 9, distance: 6, types: ["Easy run", "Recovery run", "Steady run", "Tempo route", "Progression run", "Interval workout route", "Hill workout", "Long run", "Trail run", "General run"] },
  walk: { label: "Walking", short: "Walk", profile: "foot-walking", kmh: 4.7, distance: 4, types: ["Casual walk", "Scenic walk", "Urban exploration", "Nature walk"] },
  hike: { label: "Hiking", short: "Hike", profile: "foot-hiking", kmh: 3.8, distance: 10, types: ["Short hike", "Day hike", "Scenic hike", "General hike"] },
  road: { label: "Road cycling", short: "Road", profile: "cycling-road", kmh: 23, distance: 30, types: ["Road cycling", "Casual cycling"] },
  gravel: { label: "Gravel cycling", short: "Gravel", profile: "cycling-regular", kmh: 17, distance: 25, types: ["Gravel cycling"] },
  mtb: { label: "Mountain biking", short: "MTB", profile: "cycling-mountain", kmh: 12, distance: 15, types: ["Mountain biking"] },
} as const;

export const shapes = { loop: "Loop", return: "Out and back", point: "Point to point", eight: "Figure eight", flexible: "Flexible" } as const;
export const surfaces = ["Paved paths", "Roads", "Sidewalks", "Gravel", "Dirt trails", "Forest paths", "Mixed terrain"] as const;
export const environments = ["Parks and green spaces", "Waterfronts", "Wooded areas", "Residential neighborhoods", "Urban areas", "Open landscapes", "Scenic viewpoints"] as const;
export const hills = ["As flat as possible", "Mostly flat", "Rolling terrain", "Hilly terrain", "Sustained climbs", "Custom gain range"] as const;
export const qualities = ["Scenic surroundings", "Minimal road crossings", "Lower traffic exposure", "Continuous paths", "Fewer interruptions", "Minimal repetition", "Exploring unfamiliar areas", "Known amenities", "Shade", "Lighting", "Simpler navigation", "Popular paths"] as const;

export const importanceLevels = ["none", "preferred", "required"] as const;
export const workoutKinds = ["Warm-up", "Workout", "Recovery", "Cooldown"] as const;
export const surfaceGroups = ["paved", "unpaved"] as const;
export const corridorGroups = ["quiet streets", "cycling paths", "trails", "pedestrian paths"] as const;
const preference = z.enum(importanceLevels);
const finite = z.number().finite();
export const positionSchema = z.tuple([finite.min(-180).max(180), finite.min(-90).max(90)]);
export const placeSchema = z.object({ label: z.string().trim().min(1).max(180), coordinates: positionSchema });
export const activitySchema = z.enum(["run", "walk", "hike", "road", "gravel", "mtb"]);
const shapeSchema = z.enum(["loop", "return", "point", "eight", "flexible"]);
const distance = finite.min(0.2).max(200);
const gain = finite.min(0).max(15000);

const planFields = z.object({
  activity: activitySchema,
  subtype: z.string().max(60),
  start: placeSchema,
  end: placeSchema.nullable(),
  km: distance,
  tolerance: finite.min(5).max(50),
  minKm: distance.optional(),
  maxKm: distance.optional(),
  shape: shapeSchema,
  heading: z.number().int().min(0).max(359).nullable(),
  waypoints: z.array(placeSchema).max(4),
  avoid: z.array(z.object({ place: placeSchema, radius: finite.min(100).max(1500) })).max(3),
  surface: z.array(z.enum(surfaces)).max(surfaces.length),
  environment: z.array(z.enum(environments)).max(environments.length),
  hill: z.enum(hills),
  minGain: gain.optional(),
  maxGain: gain.optional(),
  maxGrade: finite.min(1).max(60).optional(),
  quality: z.array(z.enum(qualities)).max(qualities.length),
  strictDistance: z.boolean(),
  strictGain: z.boolean(),
  strictGrade: z.boolean(),
  priorities: z.object({
    distance: preference.optional(),
    elevation: preference.optional(),
    gradient: preference.optional(),
    surface: z.object({
      level: preference, group: z.enum(surfaceGroups), percent: finite.min(1).max(100),
    }).optional(),
    repeat: z.object({ level: preference, percent: finite.min(0).max(100) }).optional(),
    corridor: z.object({ level: preference, group: z.enum(corridorGroups), percent: finite.min(1).max(100) }).optional(),
    navigation: preference.optional(),
    accessibility: preference.optional(),
  }).optional(),
  workout: z.object({
    kmh: finite.min(1).max(35).optional(),
    parts: z.array(z.object({
      kind: z.enum(workoutKinds), amount: finite.min(0.01).max(180), unit: z.enum(["km", "min"]),
      goal: z.enum(["continuity", "steady surface", "climb"]).optional(),
    })).min(1).max(12),
  }).optional(),
  variation: z.number().int().min(0).max(99).optional(),
});

function checkPlan(plan: Omit<z.infer<typeof planFields>, "start"> & { start: Place | null }, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (!(activities[plan.activity].types as readonly string[]).includes(plan.subtype)) issue("subtype", "Choose a subtype for this activity.");
  if (plan.shape === "point" && !plan.end) issue("end", "Choose a finish for a point-to-point route.");
  if (plan.shape === "point" && plan.end && plan.start && crowDistance(plan.start.coordinates, plan.end.coordinates) < 30) issue("end", "Choose a finish separate from your start.");
  const [minKm, maxKm] = distanceRange(plan);
  if (minKm > maxKm) issue("maxKm", "The effective distance range is inverted. Adjust the minimum, maximum, or tolerance.");
  if (plan.minGain !== undefined && plan.maxGain !== undefined && plan.minGain > plan.maxGain) issue("maxGain", "Maximum gain must be at least the minimum gain.");
  if (plan.hill === "Custom gain range" && plan.minGain === undefined && plan.maxGain === undefined) issue("hill", "Enter a minimum or maximum elevation gain.");
  if (plan.strictGain && (plan.hill !== "Custom gain range" || (plan.minGain === undefined && plan.maxGain === undefined))) issue("strictGain", "Set a custom gain range before requiring it.");
  if (plan.strictGrade && plan.maxGrade === undefined) issue("maxGrade", "Enter a maximum gradient before requiring it.");
  if (plan.shape === "eight" && plan.waypoints.length) issue("waypoints", "Figure-eight generation supports a shared start and two lobes without extra waypoints.");
  if (plan.priorities?.accessibility === "required") issue("priorities", "The routing source cannot verify accessibility. Choose an accessible route from a trusted local source, or remove the requirement.");
  if (plan.priorities?.navigation === "required") issue("priorities", "Set a measurable constraint such as maximum repetition to make it required. Navigation simplicity is an estimate.");
  if (plan.priorities?.gradient === "required" && plan.maxGrade === undefined) issue("maxGrade", "Enter a maximum gradient to make it required.");
  if (plan.priorities?.elevation === "required" && (plan.hill !== "Custom gain range" || (plan.minGain === undefined && plan.maxGain === undefined))) issue("hill", "Set a custom gain range to make it required.");
  if (plan.workout) {
    if (plan.workout.parts.some(part => part.unit === "min") && plan.workout.kmh === undefined) issue("workout", "Enter your own planning speed to convert workout minutes to distance.");
    const total = plan.workout.parts.reduce((sum, part) => sum + (part.unit === "km" ? part.amount : part.amount * (plan.workout!.kmh ?? 0) / 60), 0);
    if (total > maxKm) issue("workout", "The workout components exceed the maximum route distance. Increase the route distance or revise the components.");
  }
  if (plan.shape !== "point" && plan.km > 100) issue("km", "Choose 100 km or less for automatic routes.");
}
export const planSchema = planFields.superRefine(checkPlan);
export const draftPlanSchema = planFields.extend({ start: placeSchema.nullable() }).superRefine(checkPlan);

export type Position = z.infer<typeof positionSchema>;
export type Place = z.infer<typeof placeSchema>;
export type Activity = z.infer<typeof activitySchema>;
export type Plan = z.infer<typeof planSchema>;
export type DraftPlan = z.infer<typeof draftPlanSchema>;
export function distanceRange(plan: Pick<Plan, "km" | "minKm" | "maxKm" | "tolerance">): [number, number] {
  return [plan.minKm ?? plan.km * (1 - plan.tolerance / 100), plan.maxKm ?? plan.km * (1 + plan.tolerance / 100)];
}
export type Point = [number, number] | [number, number, number];
export type Geometry = Point[][];

export type Surface = { name: string; meters: number };
export type Workout = NonNullable<Plan["workout"]>;
export type IndexedSection = { from: number; to: number; label: string };
export type WorkoutSection = {
  kind: typeof workoutKinds[number]; geometry: Point[]; meters: number; gain: number | null; loss: number | null;
  surface: string | null; maneuvers: number | null; suitability: number | null; goal?: Workout["parts"][number]["goal"];
};
export type Factor = { label: string; score: number; weight: number; detail: string; evidence?: "measured" | "estimated" };
export type Route = {
  id: string;
  name: string;
  source: "openrouteservice" | "gpx";
  created: string;
  plan: Plan;
  shape: Plan["shape"] | "import";
  geometry: Geometry;
  meters: number;
  seconds: number | null;
  transportEstimate: "activity pace" | "routing data" | null;
  ascent: number | null;
  descent: number | null;
  surfaces: Surface[];
  score: number | null;
  confidence: "high" | "moderate" | "limited" | null;
  factors: Factor[];
  limitations: string[];
  recommendation?: string;
  repeatPercent?: number;
  maneuvers?: number | null;
  surfaceSections?: IndexedSection[];
  trailDifficulty?: { scale: string; level: string }[];
  workoutSections?: WorkoutSection[];
  dataConfidence?: number;
  categories?: string[];
  memory?: { favorite?: boolean; collection?: string; notes?: string; completed?: boolean; rating?: number; ratedAt?: string };
};
export const defaultPlan: DraftPlan = {
  activity: "run", subtype: "Easy run", start: null, end: null, km: 6, tolerance: 15,
  shape: "loop", heading: null, waypoints: [], avoid: [], surface: [], environment: [],
  hill: "Mostly flat", quality: [], strictDistance: false, strictGain: false, strictGrade: false,
};

export function changeActivity<T extends DraftPlan>(plan: T, activity: Activity): T {
  const info = activities[activity];
  return { ...plan, activity, subtype: info.types[0], km: info.distance, minKm: undefined, maxKm: undefined, workout: undefined };
}

export const templates: { name: string; description: string; activity: Activity; subtype: string; km: number; hill?: Plan["hill"]; surface?: Plan["surface"]; environment?: Plan["environment"]; shape?: Plan["shape"]; quality?: Plan["quality"] }[] = [
  { name: "Easy run", description: "A relaxed loop at your own pace", activity: "run", subtype: "Easy run", km: 5 },
  { name: "Scenic walk", description: "Make time for the view", activity: "walk", subtype: "Scenic walk", km: 4, environment: ["Parks and green spaces", "Waterfronts"] },
  { name: "Day hike", description: "Spend a little longer outside", activity: "hike", subtype: "Day hike", km: 12, hill: "Rolling terrain", surface: ["Dirt trails"] },
  { name: "Steady run", description: "Find a continuous rhythm", activity: "run", subtype: "Steady run", km: 8, quality: ["Continuous paths", "Fewer interruptions"] },
  { name: "Long run", description: "Settle into a longer effort", activity: "run", subtype: "Long run", km: 16 },
  { name: "Workout route", description: "Space for structured efforts", activity: "run", subtype: "Interval workout route", km: 7, quality: ["Continuous paths"] },
  { name: "Casual bike ride", description: "An easy spin close to home", activity: "road", subtype: "Casual cycling", km: 12 },
  { name: "Road cycling", description: "A paved ride with room to roll", activity: "road", subtype: "Road cycling", km: 35, surface: ["Roads", "Paved paths"] },
  { name: "Trail run", description: "Take your run off pavement", activity: "run", subtype: "Trail run", km: 9, hill: "Rolling terrain", surface: ["Dirt trails", "Gravel"] },
  { name: "Explore somewhere new", description: "Leave the shape open", activity: "walk", subtype: "Urban exploration", km: 5, shape: "flexible", quality: ["Exploring unfamiliar areas"] },
];

export const KM_PER_MILE = 1.609344;
export type Units = "km" | "mi";
export const inUnits = (km: number, units: Units) => units === "mi" ? km / KM_PER_MILE : km;
export const inKm = (value: number, units: Units) => units === "mi" ? value * KM_PER_MILE : value;
export const formatDistance = (meters: number, units: Units) => `${inUnits(meters / 1000, units).toFixed(1)} ${units}`;
export const formatHeight = (meters: number | null, units: Units) => meters === null ? "—" : units === "mi" ? `${Math.round(meters * 3.28084)} ft` : `${Math.round(meters)} m`;
export function formatTime(seconds: number | null) {
  if (seconds === null) return "—";
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function crowDistance(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const haversine = Math.sin((b[1] - a[1]) * rad / 2) ** 2
    + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function destination(start: Position, meters: number, bearing: number): Position {
  const rad = Math.PI / 180;
  const distance = meters / 6371000;
  const latitude = start[1] * rad;
  const longitude = start[0] * rad;
  const angle = bearing * rad;
  const lat = Math.asin(Math.sin(latitude) * Math.cos(distance) + Math.cos(latitude) * Math.sin(distance) * Math.cos(angle));
  const lon = longitude + Math.atan2(Math.sin(angle) * Math.sin(distance) * Math.cos(latitude), Math.cos(distance) - Math.sin(latitude) * Math.sin(lat));
  return [((lon / rad + 540) % 360) - 180, lat / rad];
}

export function elevationSamples(geometry: Geometry) {
  let meters = 0;
  return geometry.flatMap(segment => segment.map((point, index) => {
    if (index) meters += crowDistance(segment[index - 1], point);
    return { meters, elevation: point[2] ?? null, point };
  }));
}
