import { crowDistance, planSchema, type Route } from "@/lib/model";
import { generateRoutes, makeAttempts } from "@/lib/routing";
import { errorResponse, fingerprint, limitClient, MemoryCache, readBody, rollingBudget, ServiceError } from "@/lib/server";

const results = new MemoryCache<Route[]>(32, 5 * 60_000);
const callers = new MemoryCache<number>(512, 60_000);
const allowMinute = rollingBudget(28, 60_000);
const allowDay = rollingBudget(1800, 24 * 60 * 60_000);
const pending = new Map<string, Promise<Route[]>>();

export async function POST(request: Request) {
  try {
    limitClient(request, callers, 8);
    const parsed = planSchema.safeParse(await readBody(request, 16000));
    if (!parsed.success) throw new ServiceError(parsed.error.issues[0].message, 400);
    const key = process.env.ORS_API_KEY?.trim();
    if (!key) throw new ServiceError("Route generation needs an openrouteservice key. Set ORS_API_KEY on the server using the README instructions.", 503);

    const plan = parsed.data;
    if (plan.avoid.some(area => [plan.start, ...(plan.shape === "point" && plan.end ? [plan.end] : []), ...plan.waypoints].some(place => {
      const delta = place.coordinates;
      const center = area.place.coordinates;
      return crowDistance(delta, center) < area.radius;
    }))) {
      throw new ServiceError("A required location falls inside an area to avoid. Move the location or change the avoid area.", 422);
    }

    const hash = fingerprint(plan);
    let routes = results.get(hash);
    if (!routes) {
      let work = pending.get(hash);
      if (!work) {
        const attempts = makeAttempts(plan);
        if (!allowMinute(attempts.length) || !allowDay(attempts.length)) {
          throw new ServiceError("Wayform reached its shared routing limit. Try again later.", 429);
        }
        work = generateRoutes(plan, attempts, key, count => allowMinute(count) && allowDay(count));
        pending.set(hash, work);
      }
      try {
        routes = await work;
        if (routes.length && !routes.some(route => route.limitations.includes("The routing provider could not evaluate every alternative."))) results.set(hash, routes);
      } finally {
        pending.delete(hash);
      }
    }
    const suggestions = [
      ...(plan.workout ? ["Try a longer route or shorten the workout geography to match your existing plan."] : []),
      ...(plan.waypoints.length ? ["Check that each required waypoint is on a routable path for this activity."] : []),
      ...(plan.avoid.length ? ["Check whether an avoid area blocks the only usable corridor."] : []),
      ...(Object.values(plan.priorities ?? {}).some(value => value === "required" || (typeof value === "object" && value.level === "required")) ? ["Review required limits. If a limit is flexible, change it to Preferred and retry."] : []),
      "Try a different start, route shape, or distance range.",
    ];
    return Response.json({ routes, ...(routes.length ? {} : { suggestions }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
