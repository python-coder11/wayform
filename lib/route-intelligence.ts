import { crowDistance, elevationSamples, type IndexedSection, type Point, type Surface, type Workout, type WorkoutSection } from "./model";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function workoutMeters(workout: Workout) {
  return workout.parts.reduce((total, part) => total + (part.unit === "km" ? part.amount * 1000 : part.amount * (workout.kmh ?? 0) * 1000 / 60), 0);
}

export const workoutColors = { "Warm-up": "#b67a29", Workout: "#724baf", Recovery: "#087f85", Cooldown: "#357452" };

export const materialGroups = {
  paved: ["Paved (unspecified)", "Asphalt", "Concrete", "Cobblestone", "Paving stones"],
  unpaved: ["Unpaved (unspecified)", "Compacted gravel", "Fine gravel", "Gravel", "Dirt", "Ground", "Sand", "Woodchips", "Grass"],
};
export const infrastructure = {
  "quiet streets": ["Street"],
  "cycling paths": ["Cycleway"],
  trails: ["Path", "Track"],
  "pedestrian paths": ["Footway"],
};

export function coverage(entries: Surface[], matches: readonly string[], meters: number) {
  const known = entries.reduce((sum, entry) => sum + (entry.name === "Unknown" ? 0 : entry.meters), 0);
  const match = entries.reduce((sum, entry) => sum + (matches.includes(entry.name) ? entry.meters : 0), 0);
  return { known: clamp(known / meters), match: clamp(match / meters) };
}

type Samples = ReturnType<typeof elevationSamples>;

function interpolate(samples: Samples, meters: number): { point: Point; index: number } {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].meters < meters) lo = mid + 1;
    else hi = mid;
  }
  const next = samples[lo];
  if (lo === 0 || next.meters <= meters) return { point: next.point, index: lo };
  const previous = samples[lo - 1];
  const fraction = (meters - previous.meters) / (next.meters - previous.meters);
  const [x, y, z] = previous.point;
  const [nx, ny, nz] = next.point;
  const dx = ((nx - x + 540) % 360) - 180;
  const position: Point = [((x + dx * fraction + 540) % 360) - 180, y + (ny - y) * fraction];
  if (z !== undefined && nz !== undefined) position.push(z + (nz - z) * fraction);
  return { point: position, index: lo };
}

export function sliceLine(points: Point[], fromFraction: number, toFraction: number): Point[] {
  const samples = elevationSamples([points]);
  const total = samples.at(-1)?.meters ?? 0;
  if (!total || toFraction <= fromFraction) return [];
  const start = interpolate(samples, clamp(fromFraction) * total);
  const end = interpolate(samples, clamp(toFraction) * total);
  return [start.point, ...points.slice(start.index, end.index), end.point];
}

export function allocateWorkout(points: Point[], meters: number, workout: Workout, surfaceSections: IndexedSection[], turns: number[] | null) {
  if (workoutMeters(workout) > meters + 0.5) return null;
  const samples = elevationSamples([points]);
  const geometryLength = samples.at(-1)?.meters ?? 0;
  if (!geometryLength) return null;
  const scale = geometryLength / meters;
  const remaining = Math.max(0, meters - workoutMeters(workout));
  // Try several offsets. The workout lengths and order remain fixed.
  return [0, remaining * 0.25, remaining / 2, remaining * 0.75, remaining].map(offset => {
    let cursor = offset;
    const sections: WorkoutSection[] = workout.parts.map(part => {
      const length = part.unit === "km" ? part.amount * 1000 : part.amount * (workout.kmh ?? 0) * 1000 / 60;
      const from = cursor * scale;
      const to = (cursor += length) * scale;
      const start = interpolate(samples, from);
      const end = interpolate(samples, to);
      const geometry = [start.point, ...points.slice(start.index, end.index), end.point];
      let gain = 0;
      let loss = 0;
      const hasElevation = geometry.every(point => point[2] !== undefined);
      if (hasElevation) {
        for (let i = 1; i < geometry.length; i++) {
          const change = geometry[i][2]! - geometry[i - 1][2]!;
          gain += Math.max(0, change);
          loss += Math.max(0, -change);
        }
      }
      const matches = new Map<string, number>();
      for (const section of surfaceSections) {
        if (section.label === "Unknown") continue;
        const amount = Math.min(to, samples[section.to]?.meters ?? 0) - Math.max(from, samples[section.from]?.meters ?? 0);
        if (amount > 0) matches.set(section.label, (matches.get(section.label) ?? 0) + amount);
      }
      const known = [...matches.values()].reduce((a, b) => a + b, 0);
      const primary = [...matches.entries()].sort((a, b) => b[1] - a[1])[0];
      const maneuvers = turns?.filter(index => (samples[index]?.meters ?? -1) >= from && (samples[index]?.meters ?? Infinity) < to).length ?? null;
      const goal = part.kind === "Workout" ? part.goal ?? "continuity" : undefined;
      let suitability: number | null = null;
      if (goal === "continuity" && maneuvers !== null) suitability = clamp(1 - maneuvers / Math.max(2, length / 150));
      if (goal === "steady surface" && known >= (to - from) * 0.8 && primary) suitability = clamp(primary[1] / (to - from));
      if (goal === "climb" && hasElevation) suitability = clamp(((gain - loss) / length) / 0.04);
      return {
        kind: part.kind, geometry, meters: length, gain: hasElevation ? gain : null, loss: hasElevation ? loss : null,
        surface: known >= (to - from) * 0.8 && primary ? primary[0] : null, maneuvers,
        suitability: suitability === null ? null : Math.round(suitability * 100), goal,
      };
    });
    const scored = sections.filter(part => part.suitability !== null);
    return { sections, score: scored.length ? scored.reduce((total, part) => total + part.suitability!, 0) / scored.length : null };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
}

export function indexedGrades(points: Point[]) {
  const result: IndexedSection[] = [];
  let from = 0;
  let meters = 0;
  for (let to = 1; to < points.length; to++) {
    meters += crowDistance(points[to - 1], points[to]);
    if (meters < 45 && to < points.length - 1) continue;
    const start = points[from][2];
    const end = points[to][2];
    const grade = start !== undefined && end !== undefined && meters > 0 ? (end - start) / meters * 100 : null;
    const label = grade === null ? "Grade unknown" : grade > 5 ? "Uphill >5%" : grade < -5 ? "Downhill >5%" : "Gentler grade";
    const previous = result.at(-1);
    if (previous?.label === label) previous.to = to;
    else result.push({ label, from, to });
    from = to; meters = 0;
  }
  return result;
}
