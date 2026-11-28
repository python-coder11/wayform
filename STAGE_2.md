# Wayform Stage 2

All three planners use `POST /api/routes`. Quick Generate uses saved defaults and asks for activity, start, and distance or duration. Personalized Route remembers the last successful plan per activity. Advanced Builder opens on a map and exposes required and preferred constraints, typed waypoint and avoidance editing, and a workout builder. The on-device language parser previews recognized settings and asks the user to confirm places, waypoint and avoid requests. It does not call an AI service.

## Candidate generation

Each request starts with one to four openrouteservice calls. Profiles remain activity-specific. Loop seeds and synthetic corridor waypoints change the search area, and eligible point-to-point requests use provider alternatives. If the first pass lacks two viable, distinct candidates, the server can spend up to two more calls on different headings, seeds, routing weights, or waypoint configurations. The global rolling upstream budgets remain 28 calls per minute and 1,800 per day per instance. The server coalesces identical in-flight plans, caches successful results for five minutes, and applies a 16-second timeout to each upstream call. Canceling removes the browser’s pending result. Shared upstream jobs finish within the provider timeout and can serve an identical request.

Provider access and skip warnings, reported construction, incompatible shape, missing required waypoints, avoidance areas, and failed required constraints exclude candidates before ranking. Required percentages use the full route as a denominator, so unknown surfaces and classifications never count as matches. Gradient and repetition limits use the stated sampling methods. Workout lengths must fit on the route, with time-based components converted only using the user’s own planning speed. Unavailable accessibility evidence cannot pass a required constraint. A failed plan keeps the original route where applicable and returns specific settings to review.

## Scoring

A match score is a weighted average of applicable 0–100 factors. An entirely unmeasurable factor is omitted and its gap is reported.

| Activity | Distance | Repetition | Elevation | Surface | Navigation |
| --- | ---: | ---: | ---: | ---: | ---: |
| Running | 5 | 3 | 2 | 3 | 2 |
| Walking | 3 | 1 | 3 | 2 | 3 |
| Hiking | 3 | 2 | 5 | 3 | 2 |
| Road and gravel cycling | 4 | 2 | 3 | 5 | 2 |
| Mountain biking | 3 | 2 | 4 | 5 | 2 |

Distance relates error to 55% of the target (350 m minimum). Elevation fit compares ascent per km against the selected terrain band or total gain against a custom range. Gradient uses sampled 40–100 m windows. Repetition estimates revisits to roughly 25 m geographic cells. Navigation uses maneuvers per km, with no claim that maneuvers equal road crossings. Surface fit counts verified matching meters over the entire route. Explicit surface/way-type thresholds compare verified share against the requested share. These preferences and repetition thresholds override the corresponding default ranking weight. Workout geography has weight 6 when applicable. Navigation suitability, surface consistency, and climbing use the indexed maneuvers, mapped surface coverage, or signed elevation along each user-defined workout component.

Mapped and estimated factors are labeled. Data confidence is separate from match. It starts with a weighted coverage score (25% base geometry, 30% elevation samples, 30% classified surface, 15% available maneuver totals) and is reduced for requested evidence gaps. The interface groups confidence into high (85–100%), moderate (65–84%), and limited (below 65%). Confidence describes available evidence and never certifies conditions or access.

Candidates sharing at least 78% of the smaller sampled footprint are treated as near-duplicates. The map and comparison table keep up to four alternatives. Categories such as lowest climb and best surface match only appear when there is a measured basis. Anchor-based first-half refinements require at least 80% overlap of sampled first-half cells and a change in the second half. Individual sections may still move. Undo and redo restore in-session route snapshots.

## Data, maps, and devices

- Explore uses visible OSM features from the OpenFreeMap style first, with a bounded Overpass query when the map has no matching visible feature data. Public Overpass instances are best-effort. A configured `OVERPASS_API_URL` can point to an authorized compatible endpoint. Waypoints from area features are approximate and must snap to the routing graph. Check public access and amenities locally.
- Conditions use the US National Weather Service hourly API and show the source, forecast time, and update time. Coverage is limited to the US. The picker uses the device’s timezone. Conditions describe the starting area, and the app does not verify current trail closures.
- The map supports mapped cycling, trails and parks overlays with compatible basemap styles. Route-specific visualizations include gradient, reported surfaces, workout segments, direction and repeated edges. Repeated edge highlighting uses shared mapped edges and can differ from the approximate grid-based route score. Configure licensed build-time `NEXT_PUBLIC_TOPO_STYLE_URL`, `NEXT_PUBLIC_SATELLITE_STYLE_URL`, or a MapLibre-compatible Mapbox-encoded raster DEM at `NEXT_PUBLIC_TERRAIN_TILEJSON` to enable those options. The providers must include appropriate attribution. None is required for the regular map.
- Route collections, notes, completion, ratings, presets, and learning stay on the device. Learning is opt-in and uses agreement among at least two distinct routes explicitly rated four stars or higher. Reset keeps the ratings but excludes existing ratings from future learning. Profile preferences remain editable. Cache Storage holds the app shell for installed and offline use. Saved route data lives in browser storage. Offline routing, location search, forecasts and map navigation require a connection.
- GPX exports use the routed geometry and available elevations and include an activity type for generated routes. Wayform offers manual instructions for Garmin, COROS, Suunto, Wahoo, and compatible Apple Watch apps. Import behavior varies by vendor and physical watch. Garmin lists Courses in its [Connect Developer Program](https://developer.garmin.com/gc-developer-program/overview/). Direct device synchronization would require authorized vendor access, OAuth where applicable, and testing with real devices.

## Verification

Run `npm test`, `npm run build`, `npm run typecheck`, and `npm run test:e2e`. The browser suite tests the production build with desktop Chromium and an iPhone 15 viewport. Deployment uses the existing Railway service and domain, with the server-side `ORS_API_KEY` already configured.

Next development priorities are to validate routes against local closure and accessibility sources, measure forecast coverage outside the US, test route transfers on physical devices, and improve exact partial-route preservation and waypoint snapping in sparse trail networks.
