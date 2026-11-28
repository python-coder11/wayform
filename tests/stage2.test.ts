import assert from "node:assert/strict";
import { test } from "node:test";
import { crowDistance, distanceRange, planSchema, type Plan, type Point, type Route } from "../lib/model";
import { defaultPlan } from "./fixtures";
import { analyze, generateRoutes, makeAttempts, parseFeatures } from "../lib/routing";
import { allocateWorkout, coverage, materialGroups, workoutMeters } from "../lib/route-intelligence";
import { interpretRoute } from "../lib/route-language";
import { defaults, learnedDefaults } from "../lib/storage";
import { refine, refinementCandidates } from "../lib/refinements";
import { parseExploreFeatures } from "../lib/explore";

const start = defaultPlan.start.coordinates;
const a: Point[] = [[...start, 1600], [-105.26, 40.016, 1610], [-105.25, 40.02, 1620], [-105.267, 40.03, 1700], [...start, 1600]];
const b: Point[] = [[...start, 1600], [-105.281, 40.012, 1610], [-105.29, 40.0, 1650], [-105.27, 40.002, 1605], [...start, 1600]];

const provider = (line: Point[], properties: object = {}) => ({ features: [{
  geometry: { type: "LineString", coordinates: line },
  properties: { summary: { distance: 6000, duration: 3000, ascent: 100 }, extras: {
    surface: { summary: [{ value: 3, distance: 4200 }, { value: 0, distance: 1800 }], values: [[0, 3, 3], [3, 4, 0]] },
    waytype: { summary: [{ value: 6, distance: 3600 }, { value: 3, distance: 2400 }] },
    traildifficulty: { summary: [{ value: 1, distance: 1000 }, { value: 0, distance: 5000 }] },
  }, segments: [{ steps: [{ type: 11, distance: 500 }, { type: 1, distance: 500, way_points: [2, 3] }, { type: 10, distance: 0 }] }], ...properties },
}] });

test("language requests show concrete structured values without inventing a location", () => {
  const description = interpretRoute("Find me a five-mile loop with mostly paved paths and minimal elevation.", defaultPlan);
  assert.equal(description.plan.km, 8.047);
  assert.equal(description.plan.hill, "As flat as possible");
  assert.deepEqual(description.plan.priorities?.surface, { group: "paved", percent: 70, level: "preferred" });
  assert.equal(description.plan.start, defaultPlan.start);

  const workout = interpretRoute("A run with a one-mile warm-up, a continuous two-mile section and a cooldown.", defaultPlan);
  assert.deepEqual(workout.plan.workout?.parts.map(part => part.kind), ["Warm-up", "Workout"]);
  assert.match(workout.notes.join(" "), /distance of your cooldown/);
  assert.equal(planSchema.safeParse(interpretRoute("Create a wheelchair accessible scenic walk through parks.", defaultPlan).plan).success, false);
  assert.equal(interpretRoute("Find a gravel cycling route with rolling terrain.", defaultPlan).plan.activity, "gravel");
});

test("required measurable preferences reject scarce, unknown and mismatched evidence", () => {
  const route = parseFeatures(provider(a), "loop", "foot-hiking")[0];
  assert.deepEqual(route.difficulty, [{ scale: "OSM SAC hiking scale", level: "Hiking" }]);
  assert.equal(coverage(route.surfaces, materialGroups.paved, route.meters).match, .7);
  const strict: Plan = { ...defaultPlan, priorities: { surface: { group: "paved", percent: 80, level: "required" } } };
  assert.equal(analyze(route, strict, 0.03), null);
  assert.ok(analyze(route, { ...strict, priorities: { surface: { group: "paved", percent: 70, level: "required" } } }, 0.03));
  assert.equal(analyze(route, { ...strict, priorities: { corridor: { group: "cycling paths", percent: 70, level: "required" } } }, 0.03), null);
  assert.equal(analyze(route, { ...strict, priorities: { repeat: { percent: 5, level: "required" } } }, 0.06), null);

  const incomplete = parseFeatures(provider(a.map(point => [point[0], point[1]]), {
    summary: { distance: 6000, duration: 3000 }, extras: {}, segments: [],
  }), "loop")[0];
  const evidence = analyze(incomplete, { ...strict, priorities: { surface: { group: "paved", percent: 70, level: "preferred" } } }, 0.03)!;
  assert.equal(evidence.factors.some(factor => factor.label === "Surface distribution"), false);
  assert.equal(evidence.confidence, "limited");
  assert.equal(analyze(incomplete, { ...strict, priorities: { gradient: "required" }, maxGrade: 5 }, 0.03), null);
});

test("workout allocation preserves requested volume and keeps missing evidence unknown", () => {
  const workout: NonNullable<Plan["workout"]> = { kmh: 12, parts: [
    { kind: "Warm-up", amount: 5, unit: "min" },
    { kind: "Workout", amount: 2, unit: "km", goal: "steady surface" },
    { kind: "Cooldown", amount: 1.25, unit: "km" },
  ] };
  assert.equal(workoutMeters(workout), 4250);
  const planned = allocateWorkout(a, 6000, workout, [{ from: 0, to: 3, label: "Asphalt" }], [2]);
  assert.deepEqual(planned?.sections.map(part => part.meters), [1000, 2000, 1250]);
  assert.equal(planned?.sections[1].surface, "Asphalt");
  assert.ok(planned?.sections[1].gain !== null);
  assert.equal(allocateWorkout(a, 2500, workout, [], null), null);
  assert.equal(allocateWorkout(a, 6000, workout, [], null)?.sections[1].suitability, null);
  assert.equal(planSchema.safeParse({ ...defaultPlan, workout: { parts: workout.parts } }).success, false);
});

test("adaptive routing buys at most two attempts and never relaxes mandatory preferences", async t => {
  let calls = 0;
  const plan: Plan = { ...defaultPlan, priorities: { surface: { group: "paved", percent: 65, level: "required" } } };
  t.mock.method(globalThis, "fetch", async () => Response.json(provider(++calls > 4 ? b : a)));
  let additional = 0;
  const found = await generateRoutes(plan, makeAttempts(plan), "test-key", amount => (additional += amount) <= 2);
  assert.equal(calls, 6);
  assert.equal(additional, 2);
  assert.equal(found.length, 2);
  assert.ok(found.every(route => route.plan.priorities === plan.priorities));
  const rejected: Plan = { ...plan, priorities: { surface: { group: "paved", percent: 90, level: "required" } } };
  const none = await generateRoutes(rejected, makeAttempts(rejected), "test-key", () => false);
  assert.equal(none.length, 0);
});

test("unreachable required waypoints cannot be replaced by near the start candidates", async t => {
  const plan: Plan = { ...defaultPlan, waypoints: [{ label: "Distant waypoint", coordinates: [-105, 39.8] }] };
  t.mock.method(globalThis, "fetch", async () => Response.json(provider(a)));
  assert.deepEqual(await generateRoutes(plan, makeAttempts(plan), "test-key", () => true), []);
});

test("refinements keep required distances and screen out the same path", () => {
  const route = analyze(parseFeatures(provider(a), "loop")[0], { ...defaultPlan, strictDistance: true }, 0.02)!;
  const longer = refine(route, "longer");
  assert.deepEqual(distanceRange(longer), distanceRange(route.plan));
  const alternate = analyze(parseFeatures(provider(b), "loop")[0], defaultPlan, 0.02)!;
  assert.deepEqual(refinementCandidates(route, [route, alternate], "distinct"), [alternate]);
});

test("local learning uses distinct rated routes and respects the reset cutoff", () => {
  const make = (line: Point[]) => ({ ...analyze(parseFeatures(provider(line), "loop")[0], { ...defaultPlan, hill: "Rolling terrain", surface: ["Paved paths"] }, 0.02)!,
    memory: { completed: true, rating: 5, ratedAt: "2026-11-01" } } as Route);
  const first = make(a);
  const second = make(b);
  assert.equal(learnedDefaults({ ...defaults, saved: [first, { ...first, id: "copy" }] }, "run").hill, undefined);
  const inferred = learnedDefaults({ ...defaults, saved: [first, second] }, "run");
  assert.deepEqual(inferred, { shape: "loop", hill: "Rolling terrain", surface: ["Paved paths"] });
  assert.deepEqual(learnedDefaults({ ...defaults, saved: [first, second], learnSince: "2026-11-02" }, "run"), {});
});

test("Explore tags mapped features and filters opposed public access", () => {
  const features = parseExploreFeatures([
    { type: "node", id: 1, lon: start[0], lat: start[1], tags: { amenity: "drinking_water" } },
    { type: "way", id: 2, center: { lon: start[0], lat: start[1] }, tags: { leisure: "park", access: "private" } },
    { type: "way", id: 3, center: { lon: start[0] + .005, lat: start[1] }, tags: { highway: "path", name: "Creek Greenway" } },
  ], start);
  assert.deepEqual(features.map(feature => feature.kind), ["Drinking water", "Greenway"]);
  assert.ok(crowDistance(features[0].place.coordinates, start) < 1);
});
