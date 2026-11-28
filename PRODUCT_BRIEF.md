# Wayform unified product brief

Build and maintain Wayform, a map-first app for running, walking, hiking, road cycling, gravel riding, and mountain biking. Improve the existing application, route engine, and Railway service in place. The app should feel like an outdoor planning tool that rewards exploration. The map, the choices that change the route, and the route itself should be the most prominent elements.

## Experience

- Open on a neutral world map when there is no chosen location. Let the user search, select on the map, opt in to current location, or reuse a clearly labeled recent or saved start. Never request location automatically. A previous placeholder must not become a chosen location during migration.
- Use one coherent planner. Quick entry jumps into route choices with remembered defaults. The guided path helps users choose start, activity, distance or duration, shape, and details while the map stays in context. Keep advanced controls, natural-language interpretation, and the workout builder accessible within the same plan.
- Use clear interaction states, restrained typography, consistent icons, and sufficient contrast. Let direct controls, map feedback, and compact summaries do more work than explanatory copy. Support keyboard navigation, reduced motion, mobile safe areas, and dark mode. Preserve input and map context when moving back.
- Give results visual priority. Draw distinct route lines with matching trace previews and elevation profiles. Let users select alternatives on the map, compare distance, time, climb, surface, repetition, match, and evidence quality, then save, export, or refine a route. Keep detailed analysis and attribution accessible.

## Planning and routing

- Use live, activity-specific OpenStreetMap-backed routing. Never fabricate geographic evidence or quietly drop a required preference. Support loops, out-and-back, point-to-point, and supported multi-lobe or flexible shapes. Allow preferred heading, required waypoints, avoidance areas, and routes around a chosen map feature.
- Accept distance or duration targets, elevation gain and gradient limits, surface and way-type distribution, repetition, and optional contextual preferences. Keep measured, estimated, and unknown evidence distinct. Enforce known access restrictions. Explain conflicts and let the user choose what to change.
- Generate diverse candidates within bounded request and timeout budgets. Retry weak candidate sets when budget permits, deduplicate similar geometry, and rank by a documented activity-sensitive score. Report confidence independently of match. Scenic, accessible, low-interruption, and technical terrain claims require supporting data.
- Fit an existing workout to route segments. Honor the entered warm-up, workout, recovery, and cooldown distances or durations. Use the user's planning speed when converting minutes. Show mapped surface, elevation, and navigation evidence where available. Do not prescribe workout intensity or volume.
- Let the user interpret a written request locally, inspect the structured settings, and apply them before generating. Let users refine route distance, terrain, repetition, heading, waypoints, and exclusions with real routing. Keep the original after failed refinements and support undo and redo for successful ones.

## Map, context, and route memory

- Provide outdoor and dark styles, mapped trails, parks, and cycling layers, interactive waypoints, distance markers, route direction, gradient, surface, workout, and repeated-section views. Enable terrain, topographic, or satellite styles only with appropriately licensed, configured sources. Preserve map attribution.
- Use Explore for available parks, paths, trailheads, water, amenities, and viewpoints. Show the provenance of time-sensitive data. Forecasts may help plan an outing. Verify closures and public access independently of assumptions about the route.
- Keep starts, saved routes, collections, notes, completion, favorites, ratings, presets, and learned preferences private by default. Make learning opt-in, inspectable, and resettable. Preserve existing saved routes across updates. Provide an installable app shell and access to stored route information offline where supported.
- Export real route geometry and available elevation in GPX. Support manual device transfer with clear instructions. Add direct device sync only through approved vendor access and physical-device testing.

## Delivery and acceptance

- Keep changes in GitHub. Use the existing production Railway service and keep its public URL. Keep provider credentials server-side and purchase no additional services without approval.
- Verify the production build and test desktop, small mobile, dark mode, reduced motion, and offline saved routes. Test fresh and migrated storage, denied location, search, map selection, rerouting, failed constraints, refinement, comparison, route persistence, and GPX.
- Verify real routes across multiple terrain and activity cases. Inspect the live deployment and logs. Report what shipped and what still needs geographic coverage, licensed sources, or device authorization.

The original Stage 1 specification and Stage 2 scoring methods remain reference material. [Stage 1 specification](PRODUCT_SPEC.md) · [Stage 2 technical notes](STAGE_2.md)
