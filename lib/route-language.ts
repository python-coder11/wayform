import { activities, changeActivity, KM_PER_MILE, type Activity, type DraftPlan, type Workout } from "./model";

const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const quantity = "(\\d+(?:\\.\\d+)?|" + Object.keys(numbers).join("|") + ")";
const measure = quantity + "(?:[ -])(miles?|mi|kilomet(?:er|re)s?|km|minutes?|mins?|hours?|hrs?)\\b";

export function interpretRoute(prompt: string, original: DraftPlan) {
  const text = prompt.toLowerCase().replaceAll(/\s+/g, " ").trim();
  let plan = { ...original };
  const changes: string[] = [];
  const notes: string[] = [];
  const detect: [RegExp, Activity][] = [[/mountain bik|\bmtb\b/, "mtb"], [/gravel (cycl|rid|bik)/, "gravel"], [/\b(cycl\w*|bik\w*|ride)\b/, "road"], [/\bhik\w*\b/, "hike"], [/\bwalk\w*\b/, "walk"], [/\b(run\w*|jog\w*|tempo|workout)\b/, "run"]];
  const activity = detect.find(([pattern]) => pattern.test(text))?.[1];
  if (activity) {
    if (activity !== plan.activity) plan = changeActivity(plan, activity);
    changes.push(activities[activity].label);
  }
  if (/\b(loop|round.trip)\b/.test(text)) { plan.shape = "loop"; changes.push("Loop"); }
  if (/out.and.back/.test(text)) { plan.shape = "return"; changes.push("Out and back"); }
  if (/figure.eight|figure.?8/.test(text)) { plan.shape = "eight"; changes.push("Figure eight"); }
  if (/point.to.point/.test(text)) { plan.shape = "point"; changes.push("Point to point"); if (!plan.end) notes.push("Choose a finish in the builder."); }
  if (/\b(flat|minimal elevation|low elevation|little climb)/.test(text)) { plan.hill = "As flat as possible"; changes.push("Prefer flatter terrain"); }
  else if (/\brolling\b/.test(text)) { plan.hill = "Rolling terrain"; changes.push("Rolling terrain"); }
  else if (/\b(hilly|climbs)\b/.test(text)) { plan.hill = "Hilly terrain"; changes.push("Hilly terrain"); }
  const surface = /\b(?:unpaved|gravel|dirt trails?)\b/.test(text) ? "unpaved" : /\b(?:paved|asphalt)\b/.test(text) ? "paved" : null;
  if (surface) {
    const explicit = /\b(?:only|must be|require[ds]?)\b/.test(text);
    const percent = explicit ? 100 : /mostly/.test(text) ? 70 : 50;
    plan.priorities = { ...plan.priorities, surface: { group: surface, percent, level: explicit ? "required" : "preferred" } };
    changes.push(`${explicit ? "Require" : "Prefer"} ${percent}% ${surface}`);
  }
  if (/\bparks?\b/.test(text)) { plan.environment = [...new Set([...plan.environment, "Parks and green spaces" as const])]; changes.push("Prefer parks"); }
  if (/\b(waterfront\w*|near water)\b/.test(text)) { plan.environment = [...new Set([...plan.environment, "Waterfronts" as const])]; changes.push("Prefer waterfronts"); }
  if (/\bscenic\b/.test(text)) { plan.quality = [...new Set([...plan.quality, "Scenic surroundings" as const])]; changes.push("Prefer scenery"); }
  if (/\b(wheelchair|step.free|accessible|accessibility)\b/.test(text)) {
    plan.priorities = { ...plan.priorities, accessibility: "required" };
    changes.push("Accessibility required");
    notes.push("Wayform cannot verify accessibility, so this request needs review before routing.");
  }
  const found = [...text.matchAll(new RegExp(measure, "g"))];
  const toAmount = (value: string, unit: string) => {
    const amount = numbers[value] ?? Number(value);
    if (/^mi(?:les?)?$/.test(unit)) return { amount: Math.round(amount * KM_PER_MILE * 1000) / 1000, unit: "km" as const };
    if (/^(?:min|hour|hr)/.test(unit)) return { amount: amount * (/^(?:hour|hr)/.test(unit) ? 60 : 1), unit: "min" as const };
    return { amount, unit: "km" as const };
  };
  const parts: { at: number; part: Workout["parts"][number] }[] = [];
  let routeMeasure = false;
  for (const match of found) {
    const candidate = toAmount(match[1], match[2]);
    const after = text.slice(match.index! + match[0].length).match(/^[- ]+(warm[ -]?up|cool[ -]?down|recovery|(?:continuous |steady |climbing )?(?:workout|section|interval))/)?.[1];
    const before = text.slice(0, match.index).match(/(warm[ -]?up|cool[ -]?down|recovery|continuous|workout segment|interval)\s*(?:of|for|:)?\s*$/)?.[1];
    const label = after ?? before;
    if (label) {
      const kind = /^warm/.test(label) ? "Warm-up" : /^cool/.test(label) ? "Cooldown" : /^recovery/.test(label) ? "Recovery" : "Workout";
      parts.push({ at: match.index!, part: { ...candidate, kind, ...(kind === "Workout" ? { goal: /climb/.test(label) ? "climb" : /steady/.test(label) ? "steady surface" : "continuity" } : {}) } });
      continue;
    }
    if (routeMeasure) { notes.push(`Review the additional distance or duration “${match[0]}”.`); continue; }
    routeMeasure = true;
    plan.km = candidate.unit === "km" ? candidate.amount : candidate.amount * activities[plan.activity].kmh / 60;
    plan.minKm = undefined; plan.maxKm = undefined;
    changes.push(`Target ${candidate.amount} ${candidate.unit === "min" ? "minutes (estimated)" : "km"}`);
  }
  if (parts.length) {
    plan.workout = { parts: parts.sort((a, b) => a.at - b.at).map(item => item.part), kmh: original.workout?.kmh };
    changes.push(`${parts.length} workout component(s)`);
    if (!routeMeasure && plan.workout.parts.every(part => part.unit === "km")) {
      plan.km = Math.max(plan.km, plan.workout.parts.reduce((sum, part) => sum + part.amount, 0));
    }
    if (plan.workout.parts.some(part => part.unit === "min") && !plan.workout.kmh) notes.push("Enter your own planning speed for workout durations.");
  }
  if (/warm[ -]?up/.test(text) && !parts.some(item => item.part.kind === "Warm-up")) notes.push("Enter the duration or distance of your warm-up.");
  if (/cool[ -]?down/.test(text) && !parts.some(item => item.part.kind === "Cooldown")) notes.push("Enter the duration or distance of your cooldown.");
  if (/\b(avoid|include|via|through|starting at|near)\b/.test(text)) notes.push("Confirm places, waypoints, and avoid areas on the map. Text does not change your starting point.");
  if (/\b(must|required|only|no hills|no crossings)\b/.test(text) && !surface && plan.priorities?.accessibility !== "required") notes.push("Confirm any mandatory constraints in Advanced Builder.");
  return { plan, changes, notes };
}
