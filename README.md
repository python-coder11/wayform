# Wayform

Wayform plans real running, walking, hiking, road, gravel, and mountain-bike routes. Choose a starting point, set preferences, compare routed options, and export a GPX track. The unified product brief is in [PRODUCT_BRIEF.md](PRODUCT_BRIEF.md). The original product specification is preserved in [PRODUCT_SPEC.md](PRODUCT_SPEC.md). See [Stage 2](STAGE_2.md) for the current planning modes, scoring methodology, map layers, and integration limits.

## Start locally

Use Node.js 22 or later and npm. Node.js 24 LTS is the version used for this release.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You can view the map, search places, plan, and import GPX tracks before configuring a routing key.

### Get an openrouteservice key

1. Create or sign in to your [HeiGIT account](https://account.heigit.org/). Confirm your email if prompted.
2. Open the [account dashboard](https://account.heigit.org/dashboard). If you are starting at the [HeiGIT Playground](https://playground.heigit.org/), use its account menu to open the dashboard.
3. Under **API keys**, request a **Standard** key with access to openrouteservice. The Standard plan is free within the published limits. Check the provider’s [plans and terms](https://account.heigit.org/info/plans) for your intended use and usage limits before going public.
4. Copy the generated key into `.env.local` as `ORS_API_KEY=your_key`. Restart the server. On Railway, add the same variable to the Wayform service and redeploy.
5. Open **Create → Review → Generate routes** to confirm the key works. Choose a starting point by searching, selecting on the map, or explicitly sharing your current location. The app calls [HeiGIT’s current Directions API](https://api.heigit.org/openrouteservice/v2/directions) on the server with the key in the Authorization header.

Keep the key out of commits, browser code, and `NEXT_PUBLIC_*` variables. `GET /api/config` reports only whether the variable is set. It does not validate a key.

### Maps and place search

- **OpenFreeMap** serves OSM-based vector styles over HTTPS. The Outdoors, Minimal, and Night options use Liberty, Positron, and Dark. No key is required. Style attribution stays on the map. Review the [usage and attribution instructions](https://openfreemap.org/quick_start/) before public deployment.
- **Photon** serves OpenStreetMap place search through a server-side proxy. The default public instance is intended for moderate, explicitly submitted searches and can throttle usage. Set `PHOTON_API_URL` to the `/api/` endpoint of another Photon instance if you need dedicated capacity. There is no default search credential. Coordinate input in `latitude, longitude` form works locally. [Photon usage policy](https://github.com/komoot/photon#public-api)
- Geolocation is optional and requires HTTPS or localhost. Search, coordinate input, and map selection are available without granting permission.

## Railway deployment

1. In Railway, choose **New Project → Deploy from GitHub repo** and connect this repository. For a review deployment, select the PR branch in the service’s source settings. For production, select the merged base branch.
2. In the service’s **Variables** tab, set `ORS_API_KEY`. Set `PHOTON_API_URL` only if you have a different Photon endpoint. Railway supplies `PORT`.
3. Deploy. [railway.toml](railway.toml) uses Railpack, builds with `npm run build`, starts Next.js on `0.0.0.0`, and checks `/api/health`. The health check verifies that the server responds independently of the external providers.
4. In **Settings → Networking → Public Networking**, generate a domain. Open it over HTTPS and test a place search, map tiles, and a real route. Verify the generated route’s distance, elevation, and GPX before sharing the deployment.

Wayform runs as one Node service and needs no database, volume, or self-hosted route engine. Check Railway’s current plan costs in your account before enabling a deployment. No service was provisioned for this implementation.

## Provider decision

| Criterion | openrouteservice | GraphHopper |
| --- | --- | --- |
| Activity profiles | Foot walking and hiking, road, general cycling, and MTB. Wayform maps running to walking or hiking and gravel to general cycling. | Foot, hike, road, MTB, and other cycling profiles. Profile availability and customization depend on the plan. |
| Candidate generation | Native round trips with seeded variation, supported point-to-point alternatives, and avoid polygons. | Round-trip and alternative routing, plus custom routing models subject to plan and request support. |
| Data | OSM-backed routes, elevation geometry, ascent/descent, and surface/way-type extras when available. | OSM-backed routes, elevation and path details such as surface and road class. |
| Quota, licensing, and cost | Free Standard hosted plan with API quotas and usage terms. The routing engine is open source. | Free evaluation tier and paid commercial tiers with request credits and plan-specific access. The routing engine is open source. |

Wayform uses openrouteservice because the hosted profiles, round trips, and avoid polygons cover the main planning flows with one key and one backend. Request the free Standard plan and confirm its conditions before operating it publicly. See [HeiGIT API restrictions](https://openrouteservice.org/restrictions/), [Directions documentation](https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/), and [GraphHopper pricing](https://www.graphhopper.com/pricing/).

OpenFreeMap provides a hosted vector basemap with attribution and no token. A public OpenStreetMap raster tile endpoint has a separate usage policy and is unsuitable as an assumed production tile CDN.

## Routing and scoring

- Each plan starts with up to four provider requests and may use two more bounded attempts when the first set is weak. Native loop seeds vary length and intermediate point count. Loops with waypoints or a preferred direction use network-routed control points. Out-and-back requests route both legs through the provider, and point-to-point routing uses provider alternatives where eligible. Figure eights combine two already-routed lobes when they join and have little overlap.
- Wayform verifies that the route starts and ends as expected, includes required waypoints within the snap tolerance, and stays clear of avoid areas. It excludes provider-flagged access restrictions, construction ways reported by the provider, skipped segments, and unsuitable return shapes. Mandatory distance, elevation gain, and gradient settings filter candidates before ranking. A route is excluded if a required elevation metric cannot be measured.
- Distance and profile-based estimates come from the provider where applicable. Running and casual cycling use pace-based estimates. The elevation profile plots the reported samples, and total ascent/descent use provider totals when supplied or the cumulative change across complete samples.
- The match score is a weighted average of measured factors. Distance has a weight of 4, and selected surface materials and custom elevation can carry up to 4 each. Initial direction, waypoints, navigation simplicity, and repetition contribute when relevant. Surface confidence adjusts for incomplete classification. Unavailable factors are listed separately and omitted from the score. The match is relative to the user’s plan, and confidence describes data coverage.
- Repetition and near-duplicates are estimated from visits to roughly 25 m cells. Alternatives sharing at least 78% of the smaller set of visited cells are removed. Maneuver density supports navigation simplicity. Gradient uses measurable 40–100 m elevation windows, and sustained climbs are currently represented by ascent density.
- Routing has a 16-second provider timeout, five-minute bounded in-process caching, concurrent-request coalescing, client throttling, and a shared rolling budget of 28 upstream requests per minute and 1,800 per day. Place search has a separate timeout, cache, and budget. Limits reset with the process and are per Railway instance. Use a single replica with the free provider plan.
- Preferences, saved and recent routes, and starting locations are stored in versioned browser storage. Place searches go to Photon. Coordinates and routing constraints go to openrouteservice when you generate. Map tile requests reveal the viewed area to OpenFreeMap. GPX sharing exports a file using the device’s share sheet when supported. Wayform provides no public route URL.

## Testing

```sh
npm test
npm run build
npm run typecheck
npx playwright install chromium
npm run test:e2e
```

Playwright starts the production server on port 3456. It runs the same flows at desktop and iPhone 15 viewport sizes. To use an installed Chromium binary, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

To check authenticated routing after configuring the key, use the local app or send a real test plan to the same production endpoint:

```sh
node --import tsx --input-type=module -e '
  import { defaultPlan } from "./lib/model.ts";
  const response = await fetch("http://localhost:3000/api/routes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...defaultPlan, start: { label: "Boulder test point", coordinates: [-105.27055, 40.015] } }),
  });
  const result = await response.json();
  if (!response.ok || !result.routes?.length) throw new Error(result.error || "No route returned");
  console.table(result.routes.map(({ meters, ascent, score, shape }) => ({ meters, ascent, score, shape })));
'
```

Automated tests cover request validation, candidate selection, access and construction exclusions, distance and elevation constraints, missing data, rate limits, GPX, mobile navigation, the local library, comparison, and editing. Provider response fixtures exercise success and failure paths. The production build and start were verified locally with live OpenFreeMap tiles and live Photon place search. Production has a live routing key. Physical iPhone testing and transfer to a Garmin watch remain to be verified.

## Known limitations and next priorities

- Coverage, snapping, and available alternatives depend on the provider’s routing graph. The app cannot guarantee a route is open, safe, or accessible. Check current conditions and access before heading out.
- Hosted routing data cannot reliably confirm scenery, parks along the route, sidewalks, lighting, actual traffic, shade, amenities, popularity, or current trail closures. The app exposes these gaps. US National Weather Service hourly forecasts are available for planned start times in supported areas.
- Figure-eight generation is best effort and supports no extra waypoints. Reversing is offered for generated point-to-point routes and recalculates through the provider. Imported tracks retain separate GPX segments. Waypoint-only GPX files need to be exported as full tracks before import.
- Garmin integration uses manual GPX import through the steps under **Profile → Devices**. Future work includes optional official Courses API access, stronger environment data coverage, and field-testing with activity profiles, iPhone Safari, and compatible watches.
