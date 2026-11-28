import { crowDistance, distanceRange, formatDistance, type Place, type Point, type Plan, type Route, type Units } from "./model";
import { sliceLine } from "./route-intelligence";

export const refinementActions = [
  ["shorter", "Slightly shorter"],
  ["longer", "Slightly longer"],
  ["flatter", "Find flatter terrain"],
  ["trails", "Prefer more trails"],
  ["repeat", "Reduce repetition"],
  ["heading", "Try another direction"],
  ["distinct", "Try another corridor"],
  ["half", "Keep the first half"],
] as const;
export type Refinement = typeof refinementActions[number][0];

export function refine(route: Route, action: Refinement): Plan {
  const plan = route.plan;
  const variation = ((plan.variation ?? 0) + 1) % 100;
  switch (action) {
    case "shorter":
    case "longer": {
      const factor = action === "shorter" ? 0.9 : 1.1;
      const required = plan.priorities?.distance === "required" || (plan.priorities?.distance === undefined && plan.strictDistance);
      const [minKm, maxKm] = distanceRange(plan);
      const target = Math.max(0.2, Math.min(plan.shape === "point" ? 200 : 100, route.meters / 1000 * factor));
      return { ...plan, variation, km: target, ...(required ? { minKm: Math.max(0.2, minKm), maxKm: Math.min(200, maxKm) } : {}) };
    }
    case "flatter": return plan.strictGain || plan.priorities?.elevation === "required" ?
      { ...plan, variation } : { ...plan, variation, hill: "As flat as possible" };
    case "trails": return plan.priorities?.corridor?.level === "required" ? { ...plan, variation } :
      { ...plan, variation, priorities: { ...plan.priorities, corridor: { group: "trails", percent: 70, level: "preferred" } } };
    case "repeat": return { ...plan, variation, quality: [...new Set([...plan.quality, "Minimal repetition" as const])], priorities: { ...plan.priorities,
      repeat: plan.priorities?.repeat?.level === "required" ? plan.priorities.repeat : { level: "preferred", percent: 8 },
    } };
    case "heading": return { ...plan, variation, heading: ((plan.heading ?? 0) + 90) % 360 };
    case "distinct": return { ...plan, variation };
    case "half": return { ...plan, variation };
  }
}

export function routePins(route: Route): Place[] {
  const points = route.geometry[0];
  if (route.geometry.length !== 1 || route.plan.shape === "eight" || route.plan.waypoints.length) return [];
  return [0.15, 0.3, 0.48].flatMap((fraction, index) => {
    const point = sliceLine(points, 0, fraction).at(-1);
    if (!point || crowDistance(points[0], point) < 30) return [];
    return [{ label: `First-half anchor ${index + 1}`, coordinates: [point[0], point[1]] }];
  });
}

export function surfaceSummary(route: Route, units: Units) {
  const entries = new Map<string, number>();
  for (const entry of route.surfaces) entries.set(entry.name, (entries.get(entry.name) ?? 0) + entry.meters);
  const sum = [...entries.values()].reduce((a, b) => a + b, 0);
  if (route.meters - sum > 1) entries.set("Unknown", (entries.get("Unknown") ?? 0) + route.meters - sum);
  return [...entries].sort((a, b) => b[1] - a[1]).map(([name, meters]) => `${name} · ${formatDistance(meters, units)}`).join(", ");
}


function sampledCells(points: Point[]) {
  const cells = new Set<string>();
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    const count = Math.min(500, Math.max(1, Math.ceil(crowDistance(a, b) / 20)));
    const dx = ((b[0] - a[0] + 540) % 360) - 180;
    for (let step = 0; step <= count; step++) {
      const lat = a[1] + (b[1] - a[1]) * step / count;
      const lon = ((a[0] + dx * step / count + 540) % 360) - 180;
      cells.add(`${Math.round(lat * 3500)}:${Math.round(lon * 3500 * Math.cos(lat * Math.PI / 180))}`);
    }
  }
  return cells;
}

export function refinementCandidates(original: Route, options: Route[], action: Refinement) {
  if (action !== "distinct" && action !== "half") return options;
  const originalLine = original.geometry[0];
  if (!originalLine?.length) return [];
  const a = sampledCells(action === "half" ? sliceLine(originalLine, 0, 0.5) : originalLine);
  const finalHalf = action === "half" ? sampledCells(sliceLine(originalLine, 0.5, 1)) : null;
  const count = (from: Set<string>, to: Set<string>) => [...from].filter(cell => to.has(cell)).length;
  return options.filter(route => {
    const line = route.geometry[0];
    if (!line?.length) return false;
    const b = sampledCells(line);
    if (action === "distinct") return count(a, b) / Math.max(1, Math.min(a.size, b.size)) < 0.78;
    const first = sampledCells(sliceLine(line, 0, 0.5));
    const last = sampledCells(sliceLine(line, 0.5, 1));
    return count(a, first) / Math.max(1, a.size) >= 0.8 && count(finalHalf!, last) / Math.max(1, Math.min(finalHalf!.size, last.size)) < 0.85;
  });
}
