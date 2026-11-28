import { randomUUID } from "node:crypto";
import { z } from "zod";
import { activities, crowDistance, destination, distanceRange, type Factor, type IndexedSection, type Plan, type Point, type Position, type Route, type Surface } from "./model";
import { allocateWorkout, coverage, infrastructure, materialGroups } from "./route-intelligence";
import { ServiceError } from "./server";

const providerPoint = z.union([
  z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number()]),
  z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
]);
const feature = z.object({
  geometry: z.object({ type: z.literal("LineString"), coordinates: z.array(providerPoint).min(2).max(50000) }),
  properties: z.object({
    summary: z.object({
      distance: z.number().positive(), duration: z.number().nonnegative(),
      ascent: z.number().nonnegative().optional(), descent: z.number().nonnegative().optional(),
    }),
    ascent: z.number().nonnegative().optional(),
    descent: z.number().nonnegative().optional(),
    extras: z.record(z.string(), z.object({
      values: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative(), z.number()])).optional().catch(undefined),
      summary: z.array(z.object({ value: z.number(), distance: z.number().nonnegative() })).optional(),
    })).optional(),
    warnings: z.array(z.object({ code: z.number(), message: z.string() })).optional(),
    segments: z.array(z.object({ steps: z.array(z.object({ type: z.number(), distance: z.number().nonnegative(), way_points: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional() })).optional() })).optional(),
  }),
});

type Candidate = {
  points: Point[];
  shape: Route["shape"];
  meters: number;
  seconds: number;
  ascent: number | null;
  descent: number | null;
  surfaces: Surface[];
  ways: Surface[];
  turns: number | null;
  turnIndices: number[] | null;
  surfaceSections: IndexedSection[];
  difficulty: Route["trailDifficulty"];
  limitations: string[];
};

const surfaceNames = ["Unknown", "Paved (unspecified)", "Unpaved (unspecified)", "Asphalt", "Concrete", "Cobblestone", "Metal", "Wood", "Compacted gravel", "Fine gravel", "Gravel", "Dirt", "Ground", "Ice", "Paving stones", "Sand", "Woodchips", "Grass", "Grass pavers"];
const wayNames = ["Unknown", "State road", "Road", "Street", "Path", "Track", "Cycleway", "Footway", "Steps", "Ferry", "Construction"];

function measuredGain(points: Point[]): { ascent: number | null; descent: number | null } {
  if (points.some(point => point[2] === undefined)) return { ascent: null, descent: null };
  let ascent = 0;
  let descent = 0;
  for (let index = 1; index < points.length; index++) {
    const delta = points[index][2]! - points[index - 1][2]!;
    ascent += Math.max(delta, 0);
    descent += Math.max(-delta, 0);
  }
  return { ascent, descent };
}

function extras(entries: { value: number; distance: number }[] | undefined, names: string[]): Surface[] {
  return (entries ?? []).filter(value => value.distance > 0.5).map(value => ({
    name: names[value.value] ?? "Unknown", meters: value.distance,
  }));
}

export function parseFeatures(data: unknown, shape: Route["shape"], profile?: string): Candidate[] {
  const response = z.object({ features: z.array(z.unknown()).max(8) }).safeParse(data);
  if (!response.success) throw new ServiceError("The routing provider returned an unreadable response.", 502);
  return response.data.features.flatMap(raw => {
    const parsed = feature.safeParse(raw);
    if (!parsed.success) return [];
    const { geometry, properties } = parsed.data;
    // ORS warning 1 flags a route traversing ways with access restrictions.
    if (properties.warnings?.some(warning => warning.code === 1 || warning.code === 3)) return [];
    const ways = extras(properties.extras?.waytype?.summary, wayNames);
    if (ways.some(way => way.name === "Construction") || properties.extras?.waytype?.values?.some(([, , value]) => value === 10)) return [];
    const gain = measuredGain(geometry.coordinates);
    const steps = properties.segments?.flatMap(segment => segment.steps ?? []);
    const maneuvers = steps?.filter(step => step.type !== 10 && step.type !== 11);
    const surfaceSections = (properties.extras?.surface?.values ?? [])
      .filter(([from, to]) => from < to && to < geometry.coordinates.length)
      .map(([from, to, value]) => ({ from, to, label: surfaceNames[value] ?? "Unknown" }));
    const scale = profile === "cycling-mountain" ? "OSM MTB technical scale" : profile === "foot-hiking" ? "OSM SAC hiking scale" : null;
    const ratings = profile === "cycling-mountain" ? ["0", "1", "2", "3", "4", "5", "6"] :
      ["Hiking", "Mountain hiking", "Demanding mountain hiking", "Alpine hiking", "Demanding alpine hiking", "Difficult alpine hiking"];
    const recorded = (properties.extras?.traildifficulty?.summary ?? []).flatMap(entry => entry.distance > 0.5 && ratings[entry.value - 1] ? [ratings[entry.value - 1]] : []);
    return [{
      points: geometry.coordinates, shape,
      meters: properties.summary.distance, seconds: properties.summary.duration,
      ascent: properties.ascent ?? properties.summary.ascent ?? gain.ascent,
      descent: properties.descent ?? properties.summary.descent ?? gain.descent,
      surfaces: extras(properties.extras?.surface?.summary, surfaceNames),
      ways,
      turns: steps?.length ? maneuvers?.length ?? 0 : null,
      turnIndices: steps?.length && maneuvers?.every(step => step.way_points) ? maneuvers.map(step => step.way_points![0]) : null,
      surfaceSections, difficulty: scale && recorded.length ? [...new Set(recorded)].map(level => ({ scale, level })) : undefined,
      limitations: (properties.warnings ?? []).map(warning => warning.message),
    }];
  });
}

export function visitGrid(points: Point[]) {
  const visited = new Set<string>();
  let total = 0;
  let repeated = 0;
  let previous = "";
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const length = crowDistance(start, end);
    const intervals = Math.max(1, Math.ceil(length / 20));
    if (intervals > 5000) continue;
    let last = "";
    const lonDelta = ((end[0] - start[0] + 540) % 360) - 180;
    for (let part = 0; part <= intervals; part++) {
      const lat = start[1] + (end[1] - start[1]) * part / intervals;
      const lon = ((start[0] + lonDelta * part / intervals + 540) % 360) - 180;
      const key = `${Math.round(lat * 4400)}:${Math.round(lon * 4400 * Math.cos(lat * Math.PI / 180))}`;
      if (key === last || (part === 0 && index > 1)) continue;
      last = key;
      // Adjacent samples in the same cell are one visit.
      if (key === previous) continue;
      previous = key;
      total++;
      if (visited.has(key)) repeated++;
      visited.add(key);
    }
  }
  return { visited, repeat: total ? repeated / total : 0 };
}

export function overlap(a: Set<string>, b: Set<string>) {
  const smaller = a.size < b.size ? a : b;
  const larger = a.size < b.size ? b : a;
  if (!smaller.size) return 0;
  let shared = 0;
  for (const key of smaller) if (larger.has(key)) shared++;
  return shared / smaller.size;
}

export function maxGrade(points: Point[]) {
  if (points.some(point => point[2] === undefined)) return null;
  let max = 0;
  let eligible = false;
  let end = 1;
  let length = 0;
  for (let start = 0; start < points.length - 1; start++) {
    while (end < points.length && length < 40) {
      length += crowDistance(points[end - 1], points[end]);
      end++;
    }
    if (length >= 40 && length <= 100) {
      eligible = true;
      max = Math.max(max, Math.abs(points[end - 1][2]! - points[start][2]!) / length * 100);
    }
    length -= crowDistance(points[start], points[start + 1]);
  }
  return eligible ? max : null;
}

const compatibleSurfaces: Partial<Record<Plan["surface"][number], string[]>> = {
  "Paved paths": ["Paved (unspecified)", "Asphalt", "Concrete", "Paving stones", "Cobblestone"],
  Gravel: ["Compacted gravel", "Fine gravel", "Gravel"],
  "Dirt trails": ["Dirt", "Ground"],
};
const hillTargets: Partial<Record<Plan["hill"], [number, number]>> = {
  "As flat as possible": [0, 5], "Mostly flat": [0, 15], "Rolling terrain": [12, 32],
  "Hilly terrain": [25, 65], "Sustained climbs": [45, 120],
};
const activityWeights = {
  run: { distance: 5, repeat: 3, terrain: 2, surface: 3, navigation: 2 },
  walk: { distance: 3, repeat: 1, terrain: 3, surface: 2, navigation: 3 },
  hike: { distance: 3, repeat: 2, terrain: 5, surface: 3, navigation: 2 },
  road: { distance: 4, repeat: 2, terrain: 3, surface: 5, navigation: 2 },
  gravel: { distance: 4, repeat: 2, terrain: 3, surface: 5, navigation: 2 },
  mtb: { distance: 3, repeat: 2, terrain: 4, surface: 5, navigation: 2 },
};
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const deviation = (value: number, min: number, max: number) => Math.max(min - value, value - max, 0);

export function analyze(candidate: Candidate, plan: Plan, repeat: number): Route | null {
  const target = plan.km * 1000;
  const priorities = plan.priorities;
  const weights = activityWeights[plan.activity];
  const surface = priorities?.surface;
  const corridor = priorities?.corridor;
  const repeatPreference = priorities?.repeat;
  const surfaceCoverage = surface && coverage(candidate.surfaces, materialGroups[surface.group], candidate.meters);
  const corridorCoverage = corridor && coverage(candidate.ways, infrastructure[corridor.group], candidate.meters);
  const workout = plan.workout && allocateWorkout(candidate.points, candidate.meters, plan.workout, candidate.surfaceSections, candidate.turnIndices);
  if (plan.workout && !workout) return null;
  if (surface?.level === "required" && surfaceCoverage!.match * 100 < surface.percent) return null;
  if (corridor?.level === "required" && corridorCoverage!.match * 100 < corridor.percent) return null;
  if (repeatPreference?.level === "required" && repeat * 100 > repeatPreference.percent) return null;
  const [minKm, maxKm] = distanceRange(plan);
  const min = minKm * 1000;
  const max = maxKm * 1000;
  const distanceMiss = deviation(candidate.meters, min, max);
  const grade = plan.maxGrade === undefined ? null : maxGrade(candidate.points);
  const gainMiss = candidate.ascent === null ? null : deviation(candidate.ascent, plan.minGain ?? 0, plan.maxGain ?? Infinity);
  if ((priorities?.distance === "required" || (priorities?.distance === undefined && plan.strictDistance)) && distanceMiss > 0) return null;
  if (candidate.shape !== "point" && distanceMiss > target * 0.55) return null;
  if ((priorities?.elevation === "required" || (priorities?.elevation === undefined && plan.strictGain)) && (gainMiss === null || gainMiss > 0)) return null;
  if ((priorities?.gradient === "required" || (priorities?.gradient === undefined && plan.strictGrade)) && (grade === null || grade > plan.maxGrade!)) return null;
  if (candidate.shape === "loop" && repeat > 0.52) return null;
  if (candidate.shape === "return" && repeat < 0.33) return null;
  if (candidate.shape === "eight" && repeat > 0.28) return null;

  const factors: Factor[] = [];
  const limitations = [...candidate.limitations];
  const missing = new Set<string>();
  const add = (label: string, value: number, weight: number, detail: string, evidence: Factor["evidence"] = "measured") => {
    factors.push({ label, score: Math.round(clamp(value) * 100), weight, detail, evidence });
  };

  if (priorities?.distance !== "none") add("Distance fit", 1 - Math.abs(candidate.meters - target) / Math.max(target * 0.55, 350),
    weights.distance, distanceMiss ? `${(distanceMiss / 1000).toFixed(1)} km outside your requested range` : "Within your requested distance range");
  if (repeatPreference?.level !== "none" && (plan.shape !== "return" || repeatPreference)) {
    const targetRepeat = (repeatPreference?.percent ?? 0) / 100;
    add("Segment repetition", 1 - Math.max(0, repeat - targetRepeat), repeatPreference || plan.quality.includes("Minimal repetition") ? 5 : weights.repeat,
      `About ${Math.round(repeat * 100)}% of sampled map cells were revisited`, "estimated");
  }
  if (surface && surface.level !== "none") {
    const known = surfaceCoverage!.known;
    if (known > 0) add("Surface distribution", surfaceCoverage!.match / (surface.percent / 100), 5,
      `${Math.round(surfaceCoverage!.match * 100)}% of the entire route has verified ${surface.group} surface`);
    else missing.add("requested surface distribution");
  }
  if (corridor && corridor.level !== "none") {
    if (corridorCoverage!.known > 0) add("Way type fit", corridorCoverage!.match / (corridor.percent / 100), 4,
      `${Math.round(corridorCoverage!.match * 100)}% mapped as ${corridor.group === "quiet streets" ? "local streets (traffic unknown)" : corridor.group}`);
    else missing.add("requested way types");
  }
  if (priorities?.accessibility === "preferred") missing.add("accessibility");
  if (workout) {
    if (workout.score !== null) add("Workout geography", workout.score / 100, 6, "Uses mapped terrain, surface or navigation evidence for the selected segments", "estimated");
    if (workout.sections.some(part => part.goal !== undefined && part.suitability === null)) missing.add("workout segment suitability for some sections");
    missing.add("workout road crossings and interruptions");
  }

  const gainTarget = hillTargets[plan.hill];
  if (candidate.ascent === null) missing.add("elevation gain and loss");
  else if (priorities?.elevation !== "none" && (gainTarget || gainMiss !== null)) {
    const perKm = candidate.ascent / (candidate.meters / 1000);
    const miss = gainTarget ? deviation(perKm, ...gainTarget) / 55 : (gainMiss ?? 0) / Math.max(35, candidate.ascent);
    add("Elevation fit", 1 - miss, plan.hill === "Custom gain range" ? 5 : weights.terrain, `${Math.round(candidate.ascent)} m total ascent`);
    if (plan.hill === "Sustained climbs") missing.add("sustained climb preference (the score uses overall climb density)");
  }
  if (plan.maxGrade !== undefined && priorities?.gradient !== "none") {
    if (grade === null) missing.add("maximum gradient");
    else add("Gradient fit", 1 - Math.max(0, grade - plan.maxGrade) / 20, 2, `Steepest measurable grade ${grade.toFixed(0)}% over 40–100 m`, "estimated");
  }
  const selected = new Set(plan.surface.flatMap(value => compatibleSurfaces[value] ?? []));
  if (!surface && !plan.surface.length && (plan.activity === "gravel" || plan.activity === "mtb" || plan.subtype === "Trail run")) {
    for (const value of [...compatibleSurfaces.Gravel!, ...compatibleSurfaces["Dirt trails"]!]) selected.add(value);
  }
  if (!surface && !plan.surface.length && plan.activity === "road") for (const name of materialGroups.paved) selected.add(name);
  const knownSurface = candidate.surfaces.filter(surface => surface.name !== "Unknown").reduce((sum, surface) => sum + surface.meters, 0);
  if (knownSurface < candidate.meters * 0.97) missing.add("surface coverage on some segments");
  if (selected.size && knownSurface > 0) {
    const matching = candidate.surfaces.filter(surface => selected.has(surface.name)).reduce((sum, surface) => sum + surface.meters, 0);
    const match = matching / candidate.meters;
    add("Surface fit", match, weights.surface, `${Math.round(match * 100)}% of the route has a preferred mapped material`);
  }
  if (plan.surface.includes("Roads") || plan.surface.includes("Sidewalks") || plan.surface.includes("Forest paths")) {
    const selectedWays = new Set(plan.surface.flatMap(surface => surface === "Roads" ? ["State road", "Road", "Street"] : []));
    const knownWays = candidate.ways.filter(way => way.name !== "Unknown").reduce((sum, way) => sum + way.meters, 0);
    if (selectedWays.size && knownWays) {
      const matching = candidate.ways.filter(way => selectedWays.has(way.name)).reduce((sum, way) => sum + way.meters, 0);
      add("Road preference", matching / knownWays, 2 * Math.min(1, knownWays / candidate.meters), `${Math.round(matching / knownWays * 100)}% of classified way types are roads`);
    }
    if (plan.surface.includes("Sidewalks")) missing.add("sidewalk coverage");
    if (plan.surface.includes("Forest paths")) missing.add("forest path coverage");
    if (plan.surface.includes("Roads") && !knownWays) missing.add("road classification");
  }
  if (plan.surface.includes("Paved paths")) missing.add("the paved preference measures material, so paved roads can count");
  if (plan.surface.includes("Mixed terrain") && knownSurface) {
    const kinds = new Set(candidate.surfaces.filter(value => value.name !== "Unknown" && value.meters / knownSurface > 0.1).map(value => value.name));
    add("Surface variety", Math.min(kinds.size / 3, 1), 2 * Math.min(1, knownSurface / candidate.meters), `${kinds.size} surface types each cover over 10% of classified distance`);
  }
  if (plan.environment.length) for (const value of plan.environment) missing.add(value.toLowerCase());
  const navigation = plan.quality.some(value => ["Simpler navigation", "Fewer interruptions", "Continuous paths"].includes(value)) || plan.subtype === "Steady run";
  if (priorities?.navigation !== "none" && (navigation || priorities?.navigation === "preferred" || plan.activity === "walk" || plan.subtype === "Progression run")) {
    if (candidate.turns === null) missing.add("maneuver density");
    else {
      const perKm = candidate.turns / (candidate.meters / 1000);
      add("Navigation simplicity", 1 - perKm / 10, plan.quality.includes("Simpler navigation") ? 4 : weights.navigation, `${perKm.toFixed(1)} routing maneuvers per km; crossings are unverified`, "estimated");
    }
  }
  for (const value of plan.quality) {
    if (!["Simpler navigation", "Minimal repetition"].includes(value)) missing.add(value.toLowerCase());
  }
  if (plan.waypoints.length) add("Waypoints", 1, 2, `${plan.waypoints.length} required waypoint(s) included within the snap radius`);
  if (plan.heading !== null) {
    const first = candidate.points[0];
    const initial = candidate.points.find(point => crowDistance(first, point) >= 35);
    if (!initial) missing.add("initial direction");
    else {
      const north = initial[1] - first[1];
      const east = (((initial[0] - first[0] + 540) % 360) - 180) * Math.cos(first[1] * Math.PI / 180);
      const heading = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
      const difference = Math.abs(((heading - plan.heading + 540) % 360) - 180);
      add("Initial direction", 1 - difference / 180, 2, `${Math.round(difference)}° from your requested heading`);
    }
  }
  if (missing.size) limitations.push(`Unverified or partially measured: ${[...missing].join(", ")}.`);

  const factorWeight = factors.reduce((sum, factor) => sum + factor.weight, 0);
  const score = factorWeight ? Math.round(factors.reduce((sum, factor) => sum + factor.score * factor.weight, 0) / factorWeight) : null;
  const elevationCoverage = candidate.points.filter(point => point[2] !== undefined).length / candidate.points.length;
  const dataConfidence = Math.round(100 * (0.25 + 0.3 * elevationCoverage + 0.3 * Math.min(1, knownSurface / candidate.meters) + 0.15 * Number(candidate.turns !== null)) * Math.max(0.55, 1 - 0.08 * missing.size));
  const pace = plan.subtype === "Recovery run" ? 8 : plan.subtype === "Tempo route" ? 11 : plan.subtype === "Trail run" ? 7 : activities[plan.activity].kmh;
  const activityTime = plan.activity === "run" || plan.subtype === "Casual cycling";
  return {
    id: randomUUID(), name: `${plan.subtype} · ${plan.start.label.split(",")[0]}`, source: "openrouteservice",
    created: new Date().toISOString(), plan, shape: candidate.shape, geometry: [candidate.points], meters: candidate.meters,
    seconds: activityTime ? candidate.meters / (pace * 1000) * 3600 : candidate.seconds,
    transportEstimate: activityTime ? "activity pace" : "routing data",
    ascent: candidate.ascent, descent: candidate.descent, surfaces: candidate.surfaces, factors, limitations, score,
    confidence: dataConfidence >= 85 ? "high" : dataConfidence >= 65 ? "moderate" : "limited",
    dataConfidence, repeatPercent: Math.round(repeat * 100), maneuvers: candidate.turns,
    surfaceSections: candidate.surfaceSections, trailDifficulty: candidate.difficulty, workoutSections: workout?.sections,
  };
}

type RequestBody = {
  coordinates: Position[];
  elevation: boolean;
  instructions: boolean;
  extra_info: string[];
  radiuses?: number[];
  preference?: "recommended" | "shortest";
  alternative_routes?: { target_count: number; share_factor: number; weight_factor: number };
  options?: {
    round_trip?: { length: number; points: number; seed: number };
    avoid_polygons?: { type: "MultiPolygon"; coordinates: Position[][][] };
  };
};

type Attempt = { body: RequestBody; shape: Route["shape"]; required: Position[] };
export function makeAttempts(plan: Plan): Attempt[] {
  const start = plan.start.coordinates;
  const via = plan.waypoints.map(place => place.coordinates);
  const meters = plan.km * 1000;
  const angle = plan.heading ?? (15 + (plan.variation ?? 0) * 71) % 360;
  const avoidPolygons = plan.avoid.map(area => {
    const ring = Array.from({ length: 20 }, (_, index) => destination(area.place.coordinates, area.radius, -index * 18));
    if (ring.some(point => Math.abs(point[0] - area.place.coordinates[0]) > 180)) {
      throw new ServiceError("Avoid areas that cross the date line are unsupported.", 422);
    }
    return [[...ring, ring[0]]];
  });
  const avoid: RequestBody["options"] = avoidPolygons.length ? {
    avoid_polygons: { type: "MultiPolygon", coordinates: avoidPolygons },
  } : undefined;
  const base = (coordinates: Position[]): RequestBody => ({
    coordinates, radiuses: coordinates.map(() => 250), elevation: true, instructions: true,
    extra_info: ["surface", "waytype", ...(plan.activity === "hike" || plan.activity === "mtb" || plan.subtype === "Trail run" ? ["traildifficulty"] : [])], ...(avoid ? { options: avoid } : {}),
  });
  const attempt = (coordinates: Position[], shape: Route["shape"], required: Position[], preference: RequestBody["preference"] = "recommended"): Attempt => ({
    body: { ...base(coordinates), preference }, shape, required,
  });

  if (plan.shape === "point") {
    const end = plan.end!.coordinates;
    const coordinates = [start, ...via, end];
    if (via.length) return [attempt(coordinates, "point", coordinates), attempt(coordinates, "point", coordinates, "shortest")];
    return [{
      body: { ...base(coordinates), ...(meters <= 100000 ? { alternative_routes: { target_count: 3, share_factor: 0.65, weight_factor: 1.6 } } : {}) },
      shape: "point", required: coordinates,
    }];
  }
  if (plan.shape === "eight") {
    // Two geographically separated lobes, each independently calculated by ORS.
    return [angle, angle + 180, angle + 70, angle + 250].map(heading => attempt([
      start, destination(start, meters * 0.123, heading - 29), destination(start, meters * 0.123, heading + 29), start,
    ], "eight", [start]));
  }
  const returnAttempt = (heading: number, scale: number) => {
    const lastVia = via.at(-1) ?? start;
    const viaMeters = [start, ...via].slice(1).reduce((sum, point, index) => sum + crowDistance(index ? via[index - 1] : start, point), 0);
    const turnaround = destination(lastVia, Math.max(150, meters * scale - viaMeters), heading);
    return attempt([start, ...via, turnaround, ...[...via].reverse(), start], "return", [start, ...via]);
  };
  if (plan.shape === "return") return [returnAttempt(angle, 0.38), returnAttempt(angle + 110, 0.40), returnAttempt(angle + 235, 0.34)];
  if (via.length || plan.heading !== null) {
    return [0, 100, 210].map(offset => {
      const heading = angle + offset;
      const finishSide = destination(start, meters * 0.21, heading + 77);
      return attempt([start, destination(start, meters * 0.21, heading), ...via, finishSide, start], "loop", [start, ...via]);
    });
  }
  const loops = (plan.shape === "flexible" ? [11, 38] : [11, 38, 79, 124]).map((seed, index): Attempt => ({
    body: { ...base([start]), options: { ...avoid, round_trip: { length: Math.min(100000, Math.round(meters * [1, 0.88, 1.12, 0.98][index])), points: 3 + index % 2, seed: seed + (plan.variation ?? 0) * 151 } } },
    shape: "loop", required: [start],
  }));
  return plan.shape === "flexible" ? [...loops, returnAttempt(angle + 135, 0.36), returnAttempt(angle + 230, 0.41)] : loops;
}

export function crossesAvoidArea(points: Point[], area: Plan["avoid"][number]) {
  const [lon, lat] = area.place.coordinates;
  const metersPerDegree = 111194.93;
  const xScale = Math.cos(lat * Math.PI / 180) * metersPerDegree;
  const xy = (point: Point) => [(((point[0] - lon + 540) % 360) - 180) * xScale, (point[1] - lat) * metersPerDegree];
  let [x, y] = xy(points[0]);
  for (let index = 1; index < points.length; index++) {
    const [nextX, nextY] = xy(points[index]);
    // A date-line jump in this projection is far from the local avoidance area.
    if (Math.abs(nextX - x) < 1000000) {
      const dx = nextX - x;
      const dy = nextY - y;
      const lengthSquared = dx * dx + dy * dy;
      const along = lengthSquared ? clamp((-x * dx - y * dy) / lengthSquared) : 0;
      if (Math.hypot(x + dx * along, y + dy * along) < area.radius) return true;
    }
    x = nextX;
    y = nextY;
  }
  return false;
}

async function callProvider(profile: string, request: Attempt, key: string) {
  let response: Response;
  try {
    response = await fetch(`https://api.heigit.org/openrouteservice/v2/directions/${profile}/geojson`, {
      method: "POST", headers: { Authorization: key, "Content-Type": "application/json", Accept: "application/geo+json" },
      body: JSON.stringify(request.body), signal: AbortSignal.timeout(16000), cache: "no-store",
    });
  } catch {
    throw new ServiceError("The routing provider did not respond in time. Try again.", 504);
  }
  if (response.status === 429) throw new ServiceError("The routing provider reached its request limit. Try later.", 429);
  if (response.status === 401 || response.status === 403) throw new ServiceError("The routing provider rejected the server key or profile. Check the openrouteservice configuration.", 503);
  if (response.status === 404) return [];
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: { code?: number } } | null;
    const code = data?.error?.code;
    // No routable segment, no route between points, or an exceeded provider routing limit.
    if (code === 2010 || code === 2009 || code === 2004) return [];
    throw new ServiceError("The routing provider could not process these settings. Try a shorter distance, fewer points, or another activity.", 502);
  }
  const data: unknown = await response.json().catch(() => null);
  return parseFeatures(data, request.shape, profile).filter(candidate =>
    request.required.every(place => candidate.points.some(point => crowDistance(place, point) <= 275))
    && crowDistance(candidate.points[0], request.required[0]) <= 275
    && (request.shape === "point" ? crowDistance(candidate.points.at(-1)!, request.required.at(-1)!) <= 275
      : crowDistance(candidate.points[0], candidate.points.at(-1)!) <= 25),
  );
}

export function makeFallbackAttempts(plan: Plan, initial: Attempt[]) {
  if (plan.shape === "eight") return [];
  if (plan.shape === "point") {
    const coordinates = initial[0].required;
    if (coordinates.length < 2) return [];
    const midpoint = destination(coordinates[0], Math.min(plan.km * 400, 4000), (plan.heading ?? 40) + 80);
    return [
      { ...initial[0], body: { ...initial[0].body, alternative_routes: undefined, preference: "shortest" as const } },
      ...(coordinates.length < 6 ? [{
        ...initial[0], body: { ...initial[0].body, alternative_routes: undefined, coordinates: [coordinates[0], midpoint, ...coordinates.slice(1)], radiuses: coordinates.concat(midpoint).map(() => 250) },
      }] : []),
    ].filter(attempt => !initial.some(entry => JSON.stringify(entry.body) === JSON.stringify(attempt.body)));
  }
  return makeAttempts({ ...plan, variation: ((plan.variation ?? 0) + 1) % 100, ...(plan.heading !== null ? { heading: (plan.heading + 52) % 360 } : {}) }).filter(attempt => !initial.some(entry => JSON.stringify(entry.body) === JSON.stringify(attempt.body))).slice(0, 2);
}

function mergeLobes(a: Candidate, b: Candidate): Candidate | null {
  if (crowDistance(a.points.at(-1)!, b.points[0]) > 2) return null;
  if (overlap(visitGrid(a.points).visited, visitGrid(b.points).visited) > 0.22) return null;
  return {
    ...a, points: [...a.points, ...b.points.slice(1)], meters: a.meters + b.meters, seconds: a.seconds + b.seconds,
    ascent: a.ascent === null || b.ascent === null ? null : a.ascent + b.ascent,
    descent: a.descent === null || b.descent === null ? null : a.descent + b.descent,
    turns: a.turns === null || b.turns === null ? null : a.turns + b.turns,
    turnIndices: a.turnIndices && b.turnIndices ? [...a.turnIndices, ...b.turnIndices.map(index => index + a.points.length - 1)] : null,
    surfaceSections: [...a.surfaceSections, ...b.surfaceSections.map(({from,to,label}) => ({from: from + a.points.length - 1, to: to + a.points.length - 1, label}))],
    difficulty: [...a.difficulty ?? [], ...b.difficulty ?? []].filter((item, index, values) => values.findIndex(other => other.level === item.level && other.scale === item.scale) === index),
    ways: [...a.ways, ...b.ways], surfaces: [...a.surfaces, ...b.surfaces],
    limitations: [...new Set([...a.limitations, ...b.limitations])],
  };
}

export async function generateRoutes(plan: Plan, attempts: Attempt[], key: string, reserveFallback?: (requests: number) => boolean) {
  const profile = plan.subtype === "Casual cycling" ? "cycling-regular" : plan.subtype === "Trail run" ? "foot-hiking" : activities[plan.activity].profile;
  const responses = await Promise.allSettled(attempts.map(request => callProvider(profile, request, key)));
  const groups = responses.map(response => response.status === "fulfilled" ? response.value : []);
  const candidates = plan.shape === "eight"
    ? [0, 2].flatMap(index => {
      const a = groups[index]?.[0];
      const b = groups[index + 1]?.[0];
      const combined = a && b && mergeLobes(a, b);
      return combined ? [combined] : [];
    })
    : groups.flat();
  const rank = () => candidates.flatMap(candidate => {
    if (plan.avoid.some(area => crossesAvoidArea(candidate.points, area))) return [];
    const grid = visitGrid(candidate.points);
    const route = analyze(candidate, plan, grid.repeat);
    return route ? [{ route, grid: grid.visited }] : [];
  }).sort((a, b) => (b.route.score ?? -1) - (a.route.score ?? -1) || Math.abs(a.route.meters - plan.km * 1000) - Math.abs(b.route.meters - plan.km * 1000));

  let ranked = rank();
  const viable = ranked.filter(candidate => (candidate.route.score ?? 80) >= 68);
  const hasDiversity = viable.length >= 2 && viable.slice(1).some(candidate => overlap(viable[0].grid, candidate.grid) < 0.78);
  const fallback = reserveFallback && !hasDiversity && responses.some(response => response.status === "fulfilled") ? makeFallbackAttempts(plan, attempts) : [];
  if (fallback.length && reserveFallback?.(fallback.length)) {
    const next = await Promise.allSettled(fallback.map(attempt => callProvider(profile, attempt, key)));
    responses.push(...next);
    candidates.push(...next.flatMap(value => value.status === "fulfilled" ? value.value : []));
    ranked = rank();
  }
  if (!candidates.length) {
    const failed = responses.find(response => response.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  }
  const distinct: typeof ranked = [];
  for (const candidate of ranked) {
    if (!distinct.some(previous => overlap(previous.grid, candidate.grid) >= 0.78)) distinct.push(candidate);
  }
  const routes = distinct.slice(0, 4).map(({ route }) => route);
  if (routes.length) {
    routes[0].recommendation = "Best overall match";
    routes[0].categories = ["Best overall"];
  }
  const closest = [...routes].sort((a, b) => Math.abs(a.meters - plan.km * 1000) - Math.abs(b.meters - plan.km * 1000))[0];
  if (closest) {
    closest.categories = [...closest.categories ?? [], "Closest distance"];
    closest.recommendation ??= "Closest distance match";
  }
  const flattest = routes.filter(route => route.ascent !== null).sort((a, b) => a.ascent! - b.ascent!)[0];
  if (flattest && routes.every(route => route.ascent !== null)) {
    flattest.categories = [...flattest.categories ?? [], "Lowest climb"];
    flattest.recommendation ??= "Lowest total climb";
  }
  const bySurface = routes.flatMap(route => {
    const f = route.factors.find(value => ["Surface distribution", "Surface fit"].includes(value.label));
    return f ? [{ route, score: f.score }] : [];
  }).sort((a, b) => b.score - a.score);
  if (routes.length > 1 && routes.every(route => typeof route.maneuvers === "number")) {
    const [simplest, ...others] = [...routes].sort((a, b) => a.maneuvers! / a.meters - b.maneuvers! / b.meters);
    if (others.some(route => route.maneuvers! / route.meters > simplest.maneuvers! / simplest.meters)) {
      simplest.categories = [...simplest.categories ?? [], "Fewest maneuvers per distance"];
    }
  }
  if (bySurface.length > 1 && bySurface[0].score > bySurface.at(-1)!.score) {
    const route = bySurface[0].route;
    route.categories = [...route.categories ?? [], "Best surface match"];
  }
  if (responses.some(response => response.status === "rejected")) {
    for (const route of routes) route.limitations.push("The routing provider could not evaluate every alternative.");
  }
  return routes;
}
