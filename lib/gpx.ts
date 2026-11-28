import { activities, crowDistance, defaultPlan, positionSchema, type Geometry, type Point, type Route } from "./model";

export const GPX_MAX_BYTES = 2_500_000;

function xml(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/[<>&"']/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]!);
}

export function exportGpx(route: Route) {
  const name = xml(route.name);
  const activity = route.source === "openrouteservice" ? `\n    <type>${xml(activities[route.plan.activity].label)}</type>` : "";
  const segments = route.geometry.map(segment => `    <trkseg>\n${segment.map(([lon, lat, elevation]) =>
    `      <trkpt lat="${lat}" lon="${lon}">${elevation === undefined ? "" : `<ele>${elevation}</ele>`}</trkpt>`).join("\n")}\n    </trkseg>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Wayform" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${name}</name></metadata>\n  <trk>\n    <name>${name}</name>${activity}\n${segments}\n  </trk>\n</gpx>\n`;
}

function elements(parent: Element, name: string) {
  return Array.from(parent.children).filter(child => child.localName === name && child.namespaceURI === parent.namespaceURI);
}

export function importGpx(contents: string, fileName: string, parser = new DOMParser()): Route {
  if (new TextEncoder().encode(contents).byteLength > GPX_MAX_BYTES) throw new Error("Choose a GPX file smaller than 2.5 MB.");
  if (/<!DOCTYPE|<!ENTITY/i.test(contents)) throw new Error("GPX files with XML declarations for document types or entities are unsupported.");
  const doc = parser.parseFromString(contents, "application/xml");
  const root = doc.documentElement;
  if (doc.getElementsByTagName("parsererror").length || root.localName !== "gpx" || (root.namespaceURI && !/^http:\/\/www\.topografix\.com\/GPX\/1\/[01]$/.test(root.namespaceURI))) {
    throw new Error("This file is invalid GPX. Export it again from its source.");
  }
  const tracks = elements(root, "trk");
  const routes = elements(root, "rte");
  const geometry: Geometry = [];
  let count = 0;
  const numeric = (value: string | null | undefined) => value?.trim() ? Number(value) : NaN;
  const addSegment = (nodes: Element[]) => {
    const points: Point[] = nodes.map(node => {
      if (++count > 20000) throw new Error("This GPX exceeds the 20,000-point import limit.");
      const parsed = positionSchema.safeParse([numeric(node.getAttribute("lon")), numeric(node.getAttribute("lat"))]);
      if (!parsed.success) throw new Error("This GPX contains an invalid coordinate.");
      const elevation = numeric(elements(node, "ele")[0]?.textContent);
      return Number.isFinite(elevation) && Math.abs(elevation) <= 15000 ? [...parsed.data, elevation] : parsed.data;
    });
    if (points.length > 1) geometry.push(points);
  };
  for (const track of tracks) for (const segment of elements(track, "trkseg")) addSegment(elements(segment, "trkpt"));
  // A GPX route list has sparse control points rather than a recorded track.
  if (!geometry.length && routes.length) throw new Error("This file contains route waypoints. Export a GPX track to import its full path.");
  if (!geometry.length) throw new Error("This GPX needs at least two track points in one segment.");
  let meters = 0;
  let ascent = 0;
  let descent = 0;
  let completeElevation = true;
  for (const segment of geometry) for (let index = 1; index < segment.length; index++) {
    const previous = segment[index - 1];
    const next = segment[index];
    meters += crowDistance(previous, next);
    if (previous[2] === undefined || next[2] === undefined) completeElevation = false;
    else {
      ascent += Math.max(next[2] - previous[2], 0);
      descent += Math.max(previous[2] - next[2], 0);
    }
  }
  if (meters < 1) throw new Error("This GPX does not contain a moving track.");
  const name = (elements(tracks[0], "name")[0]?.textContent?.trim() || fileName.replace(/\.gpx$/i, "") || "Imported track").slice(0, 120);
  const start = { label: "Imported start", coordinates: [geometry[0][0][0], geometry[0][0][1]] as [number, number] };
  const finish = geometry.at(-1)!.at(-1)!;
  const closes = crowDistance(start.coordinates, finish) < 35;
  return {
    id: crypto.randomUUID(), name, source: "gpx", created: new Date().toISOString(),
    plan: {
      ...defaultPlan, start, end: closes ? null : { label: "Imported finish", coordinates: [finish[0], finish[1]] },
      shape: closes ? "loop" : "point", km: Math.min(closes ? 100 : 200, Math.max(0.2, meters / 1000)),
    },
    geometry, shape: "import", meters, seconds: null, transportEstimate: null,
    ascent: completeElevation ? ascent : null, descent: completeElevation ? descent : null,
    surfaces: [], score: null, confidence: null, factors: [],
    limitations: ["Imported from your file. Surface, public access and activity restrictions are unverified.",
      ...(!completeElevation ? ["The track is missing elevation for one or more points."] : [])],
  };
}

export function routeFile(route: Route) {
  const filename = route.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "wayform-route";
  return new File([exportGpx(route)], `${filename}.gpx`, { type: "application/gpx+xml" });
}

export function downloadRoute(route: Route) {
  const file = routeFile(route);
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
