import { crowDistance, destination, type Point, type Route } from "./model";
import { indexedGrades, workoutColors } from "./route-intelligence";

export const routeColors = ["#007e72", "#7542bb", "#ac472b", "#255fb1"];
export const mapModes = { standard: "Route", gradient: "Gradient", surface: "Surface", workout: "Workout", direction: "Direction", repeat: "Repeated sections" } as const;
export type RouteMode = keyof typeof mapModes;
type Span = { geometry: Point[]; color: string; label: string };
const unknown = "#748185";
const grades: Record<string, string> = { "Uphill >5%": "#a34428", "Downhill >5%": "#356fa6", "Gentler grade": "#357452", "Grade unknown": unknown };
function surfaceColor(name: string) {
  if (/paved|asphalt|concrete|stones|cobble/i.test(name) && !/unpaved/i.test(name)) return { color: "#35679c", label: "Paved" };
  if (/gravel/i.test(name)) return { color: "#97652a", label: "Gravel" };
  if (name !== "Unknown") return { color: "#5a7851", label: "Other mapped surface" };
  return { color: unknown, label: "Unknown" };
}
const key = ([lon, lat]: Point) => `${Math.round(lon * 100000)},${Math.round(lat * 100000)}`;
export function routeSpans(route: Route, mode: RouteMode): Span[] {
  const points = route.geometry[0];
  if (mode === "workout") return route.workoutSections?.map(part => ({ geometry: part.geometry, color: workoutColors[part.kind], label: part.kind })) ?? [];
  if (mode === "surface") return (route.surfaceSections ?? []).map(section => ({ geometry: points.slice(section.from, section.to + 1), ...surfaceColor(section.label) }));
  if (mode === "gradient") return route.geometry.flatMap(segment => indexedGrades(segment).map(section => ({ geometry: segment.slice(section.from, section.to + 1), color: grades[section.label], label: section.label })));
  if (mode === "repeat") {
    const edges = new Map<string, { count: number; points: Point[] }>();
    for (const line of route.geometry) for (let index = 1; index < line.length; index++) {
      const ends = [key(line[index - 1]), key(line[index])];
      const edge = ends.sort().join(":");
      const prior = edges.get(edge);
      edges.set(edge, prior ? { ...prior, count: prior.count + 1 } : { count: 1, points: [line[index - 1], line[index]] });
    }
    return [...edges.values()].filter(edge => edge.count > 1).map(edge => ({ geometry: edge.points, color: "#b6542f", label: "Repeated mapped edge" }));
  }
  if (mode === "direction") {
    const arrows: Span[] = [];
    const step = Math.max(450, route.meters / 22);
    let since = step;
    for (const line of route.geometry) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      since += crowDistance(a, b);
      if (since < step || crowDistance(a, b) < 6) continue;
      const bearing = Math.atan2((((b[0] - a[0] + 540) % 360) - 180) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI;
      const size = Math.min(120, Math.max(18, route.meters / 160));
      arrows.push({ geometry: [destination([b[0], b[1]], size, bearing + 146), b, destination([b[0], b[1]], size, bearing - 146)], color: "#154f37", label: "Direction of travel" });
      since = 0;
    }
    return arrows;
  }
  return [];
}
