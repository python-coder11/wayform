import assert from "node:assert/strict";
import { test } from "node:test";
import { crowDistance, destination, planSchema, type Plan, type Point, type Route } from "../lib/model";
import { defaultPlan } from "./fixtures";
import { analyze, crossesAvoidArea, generateRoutes, makeAttempts, maxGrade, overlap, parseFeatures, visitGrid } from "../lib/routing";
import { exportGpx } from "../lib/gpx";
import { MemoryCache, readBody, rollingBudget, ServiceError } from "../lib/server";

const start: Point = [-105.27055, 40.015, 1610];
const loop: Point[] = [start, [-105.259, 40.015, 1620], [-105.259, 40.002, 1640], [-105.27055, 40.002, 1615], start];
const east: Point[] = [start, [-105.260, 40.025, 1615], [-105.251, 40.016, 1630], [-105.259, 40.014, 1615], start];

function providerFixture(points: Point[], properties: Record<string, unknown> = {}) {
  return { features: [{ geometry: { type: "LineString", coordinates: points }, properties: {
    summary: { distance: 5900, duration: 4200 }, ascent: 30, descent: 30,
    segments: [{ steps: [{ type: 0, distance: 100 }, { type: 10, distance: 0 }] }],
    extras: { surface: { summary: [{ value: 10, distance: 5000 }, { value: 0, distance: 900 }] }, waytype: { summary: [{ value: 4, distance: 5900 }] } },
    ...properties,
  } }] };
}

test("validates point routes, distance bounds and mandatory preferences", () => {
  assert.equal(planSchema.safeParse(defaultPlan).success, true);
  assert.equal(planSchema.safeParse({ ...defaultPlan, shape: "point" }).success, false);
  assert.equal(planSchema.safeParse({ ...defaultPlan, minKm: 9 }).success, false);
  assert.equal(planSchema.safeParse({ ...defaultPlan, strictGrade: true }).success, false);
  assert.equal(planSchema.safeParse({ ...defaultPlan, strictGain: true }).success, false);
  assert.equal(planSchema.safeParse({ ...defaultPlan, shape: "eight", waypoints: [defaultPlan.start] }).success, false);
});

test("uses bounded real-provider strategies, alternative seeds and mandatory avoid polygons", () => {
  const attempts = makeAttempts({ ...defaultPlan, km: 100, avoid: [{ place: { label: "Area", coordinates: [-105.26, 40.01] }, radius: 400 }] });
  assert.equal(attempts.length, 4);
  assert.equal(new Set(attempts.map(attempt => attempt.body.options?.round_trip?.seed)).size, 4);
  for (const attempt of attempts) {
    assert.ok(attempt.body.options!.round_trip!.length <= 100000);
    const ring = attempt.body.options?.avoid_polygons?.coordinates[0][0];
    assert.deepEqual(ring?.[0], ring?.at(-1));
  }
  const endpoint = { label: "End", coordinates: [-105.26, 40.01] as [number, number] };
  assert.equal(makeAttempts({ ...defaultPlan, shape: "point", end: endpoint })[0].body.alternative_routes?.target_count, 3);
  const outAndBack = makeAttempts({ ...defaultPlan, shape: "return", waypoints: [endpoint] });
  assert.deepEqual(outAndBack[0].body.coordinates[1], outAndBack[0].body.coordinates.at(-2));
});

test("parses ORS elevation and extras, rejects access warnings and known construction", () => {
  const wanted = parseFeatures(providerFixture(loop), "loop")[0];
  assert.equal(wanted.ascent, 30);
  assert.equal(wanted.surfaces[0].name, "Gravel");
  assert.equal(wanted.ways[0].name, "Path");
  assert.equal(parseFeatures(providerFixture(loop, { warnings: [{ code: 1, message: "Restricted" }] }), "loop").length, 0);
  assert.equal(parseFeatures(providerFixture(loop, { extras: { waytype: { summary: [{ value: 10, distance: 10 }] } } }), "loop").length, 0);
  assert.equal(parseFeatures(providerFixture(loop, { ascent: undefined, descent: undefined }), "loop")[0].ascent, 30);
  assert.equal(parseFeatures(providerFixture(loop, { ascent: undefined, summary: { distance: 5900, duration: 4000, ascent: 27 } }), "loop")[0].ascent, 27);
});

test("labels missing factors and removes routes violating strict measurable requirements", () => {
  const incomplete = parseFeatures(providerFixture(loop.map(point => [point[0], point[1]]), { ascent: undefined, descent: undefined, extras: {} }), "loop")[0];
  assert.equal(analyze(incomplete, { ...defaultPlan, hill: "Custom gain range", strictGain: true, maxGain: 50 }, 0), null);
  assert.equal(analyze(incomplete, { ...defaultPlan, minKm: 6, strictDistance: true }, 0), null);
  const route = analyze(incomplete, { ...defaultPlan, environment: ["Waterfronts"], quality: ["Lighting"] }, 0)!;
  assert.match(route.limitations.join(" "), /waterfronts.*lighting/);
  assert.equal(route.factors.some(factor => factor.label === "Elevation fit"), false);
  assert.equal(route.transportEstimate, "activity pace");
  assert.equal(maxGrade(loop), null);
});

test("measures geographic distance and overlap without adding hypothetical geometry", () => {
  const nearby = destination([-105.27, 40.01], 1200, 45);
  assert.ok(Math.abs(crowDistance([-105.27, 40.01], nearby) - 1200) < 0.01);
  const around = visitGrid(loop);
  assert.ok(around.repeat < 0.1);
  const outbound = destination([-105.27, 40.01], 1200, 90);
  const outAndBack = visitGrid([[-105.27, 40.01], outbound, [-105.27, 40.01]]);
  assert.ok(outAndBack.repeat > 0.4);
  assert.equal(overlap(around.visited, around.visited), 1);
  const avoid = { place: { label: "Avoid", coordinates: [-105.264, 40.015] as [number, number] }, radius: 100 };
  assert.equal(crossesAvoidArea(loop, avoid), true);
  assert.equal(crossesAvoidArea(loop, { ...avoid, place: { ...avoid.place, coordinates: [-105.26, 40.04] } }), false);
});

test("sorts and deduplicates distinct route alternatives through the provider adapter", async t => {
  let calls = 0;
  const routePlan: Plan = { ...defaultPlan, activity: "gravel", subtype: "Gravel cycling", surface: ["Gravel"] };
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://api.heigit.org/openrouteservice/v2/directions/cycling-regular/geojson");
    assert.equal(new Headers(options.headers).get("authorization"), "test-key");
    const body = JSON.parse(options.body as string);
    assert.ok(body.options.round_trip.seed);
    return Response.json(providerFixture(++calls === 4 ? east : loop));
  });
  const results = await generateRoutes(routePlan, makeAttempts(routePlan), "test-key");
  assert.equal(calls, 4);
  assert.equal(results.length, 2);
  assert.equal(results[0].recommendation, "Best overall match");
  assert.deepEqual(results[0].geometry[0], loop);
  assert.ok(results[0].factors.some(factor => factor.label === "Surface fit" && factor.score === 85));
});

test("provider failure is surfaced and does not result in fabricated candidates", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 429 }));
  await assert.rejects(generateRoutes(defaultPlan, makeAttempts(defaultPlan), "test-key"), (error: unknown) => error instanceof ServiceError && error.status === 429);
});

test("escapes GPX metadata and writes the exact track coordinates and available elevations", () => {
  const route = { name: 'River & <woods> "course"', geometry: [[start, [-104, 39]], [[-104.1, 39.1, 1700], [-104.2, 39.2, 1710]]] } as Route;
  const xml = exportGpx(route);
  assert.match(xml, /River &amp; &lt;woods&gt; &quot;course&quot;/);
  assert.match(xml, /<trkpt lat="40.015" lon="-105.27055"><ele>1610<\/ele><\/trkpt>/);
  assert.match(xml, /<trkpt lat="39" lon="-104"><\/trkpt>/);
  assert.equal(xml.match(/<trkseg>/g)?.length, 2);
});

test("caps request size and rolling budget and bounds in-memory storage", async () => {
  await assert.rejects(readBody(new Request("https://example.test", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"x":"large"}' }), 4), (error: unknown) => error instanceof ServiceError && error.status === 413);
  await assert.rejects(readBody(new Request("https://example.test", { method: "POST", body: "{}" }), 50), (error: unknown) => error instanceof ServiceError && error.status === 415);
  const budget = rollingBudget(4, 10000);
  assert.equal(budget(3), true);
  assert.equal(budget(2), false);
  assert.equal(budget(1), true);
  const cache = new MemoryCache<number>(2, 1000);
  cache.set("a", 1); cache.set("b", 2); cache.set("c", 3);
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("c"), 3);
});
