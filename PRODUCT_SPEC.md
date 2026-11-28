# WAYFORM — Initial Product Development Specification

## 1. Product vision

Build a premium, intelligent, multisport route planning web application called **Wayform**.

Wayform should generate highly personalized routes based on what the user wants to experience, rather than requiring them to manually draw routes or choose from existing routes.

The central product promise is:

**Your activity. Your preferences. Your perfect route.**

The application should support:

- Running
- Walking
- Hiking
- Road cycling
- Gravel cycling
- Mountain biking

The long-term goal is to create an intelligent alternative to traditional route builders such as Garmin Connect, Strava, Komoot and AllTrails.

Do not simply recreate these applications. Prioritize automatic route generation, deep personalization, intelligent recommendations, transparency and an exceptional mobile experience.

## 2. Development requirements

Build a fully functional, production-ready web application that can be deployed through Railway and maintained through GitHub.

This must not be a static mockup, landing page or demonstration with fabricated routes.

All core functionality must work using real geographic data.

Use the following technology stack unless there is a compelling technical reason to change it:

- Next.js
- TypeScript
- Tailwind CSS
- MapLibre GL JS
- OpenStreetMap geographic data
- GraphHopper or openrouteservice for routing
- Recharts for elevation profiles and analytics
- Local storage for initial preferences and saved routes
- Railway for deployment
- GitHub for version control

Evaluate routing providers before selecting one. Consider supported activity profiles, round-trip generation, elevation information, surface information, API limits, licensing and costs.

Keep infrastructure lightweight enough to operate on a small Railway Hobby budget.

## 3. Design philosophy

Create a premium outdoor technology brand with a distinctive visual identity.

The application should feel like a combination of a modern outdoor navigation product, a high-end fitness application and an intelligent planning tool.

Design requirements:

- Mobile-first interface.
- Excellent desktop and tablet layouts.
- Sophisticated typography.
- Restrained use of color.
- Deep forest green, charcoal, warm white and subtle natural accents.
- High-quality map presentation.
- Purposeful animations and transitions.
- Clear visual hierarchy.
- Accessible controls and readable contrast.
- Consistent spacing and component design.
- Support light and dark modes.

Avoid generic AI-generated dashboard designs, excessive gradients, unnecessary cards, oversized headings and clutter.

Maps should be the primary visual experience wherever appropriate.

## 4. Main navigation

Create five primary destinations:

### Home

The central starting point for planning an activity.

### Create

The intelligent route generation wizard and advanced route builder.

### Explore

A map-based interface for discovering geographic areas and available paths.

### Library

Saved routes, recent routes and imported GPX files.

### Profile

Personal preferences, activity defaults, units, appearance and device integration settings.

On mobile, use a polished bottom navigation system. On desktop, use an appropriate navigation layout that maximizes map space.

## 5. Home screen

The home screen should immediately communicate what Wayform does.

Include:

- A prominent Create Route action.
- Current or selected planning location.
- Quick activity selection.
- Recently generated routes.
- Saved routes.
- Quick-start templates.
- An interactive map preview.
- Relevant local weather information only when a reliable data source is configured.

Quick-start templates should include:

- Easy run
- Steady run
- Long run
- Workout route
- Scenic walk
- Casual bike ride
- Road cycling
- Trail run
- Day hike
- Explore somewhere new

Templates should populate relevant preferences without preventing further customization.

## 6. Intelligent route creation wizard

This is the most important feature of the application.

Build a dynamic, polished, multi-step wizard that adapts its questions based on the selected activity.

Do not overwhelm users with every possible setting. Provide sensible defaults, optional advanced controls and the ability to skip nonessential questions.

### Step 1: Activity

Allow the user to select their activity and relevant subtype.

Running subtypes:

- Easy run
- Recovery run
- Steady run
- Tempo route
- Interval workout route
- Long run
- Trail run
- General run

Walking subtypes:

- Casual walk
- Scenic walk
- Urban exploration
- Nature walk

Cycling subtypes:

- Road cycling
- Gravel cycling
- Mountain biking
- Casual cycling

Hiking subtypes:

- Short hike
- Day hike
- Scenic hike
- General hike

Activity selection should influence routing constraints and subsequent questions.

### Step 2: Starting location

Support:

- Current location with explicit permission.
- Address or place search.
- Selecting a point on the map.
- Previously used locations.
- Saved starting locations.

Never require location permission if the user prefers manual selection.

### Step 3: Distance and duration

Allow users to plan by:

- Target distance.
- Estimated activity duration.
- Minimum and maximum distance.
- Preferred distance tolerance.

Support miles and kilometers.

Provide convenient presets, sliders and precise numeric inputs.

Duration estimates must be labeled as estimates and use reasonable activity-specific assumptions.

### Step 4: Route structure

Support:

- Loop.
- Out and back.
- Point to point.
- Figure eight, when feasible.
- Flexible route shape.

Include visual representations of each route structure.

Additional preferences:

- Minimize repeated segments.
- Prefer a particular initial direction.
- Include specific waypoints.
- Avoid selected geographic areas.

### Step 5: Surface and environment

Allow users to prioritize:

- Paved paths.
- Roads.
- Sidewalks.
- Gravel.
- Dirt trails.
- Forest paths.
- Mixed terrain.

Include environmental preferences such as:

- Parks and green spaces.
- Waterfronts.
- Wooded areas.
- Residential neighborhoods.
- Urban areas.
- Open landscapes.
- Scenic viewpoints.

Only claim a surface or environmental characteristic when supported by available geographic data. Clearly identify unknown information.

### Step 6: Elevation

Support:

- As flat as possible.
- Mostly flat.
- Rolling terrain.
- Hilly terrain.
- Sustained climbs.
- Custom elevation gain range.

Include optional maximum gradient preferences.

Display illustrative elevation profiles to help users understand each option.

### Step 7: Route quality preferences

Allow users to prioritize:

- Scenic surroundings.
- Minimal road crossings.
- Lower traffic exposure.
- Continuous paths.
- Fewer interruptions.
- Minimal repeated segments.
- Exploring unfamiliar areas.
- Known amenities.
- Available shade information.
- Known lighting information.
- Simpler navigation.
- Popular paths, when legitimate popularity data is available.

Distinguish between mandatory requirements and flexible preferences.

Public access, activity restrictions and known closures must be enforced as constraints rather than treated as optional preferences.

### Step 8: Review and generate

Present a clear summary of the selected preferences.

Allow users to modify any section before generating.

Include a prominent Generate Routes button.

Show meaningful generation progress and handle slow API responses gracefully.

## 7. Real route generation engine

Implement a genuine route generation system using geographic routing APIs.

Never fabricate coordinates, trails, elevation measurements or route statistics.

Generate multiple distinct candidate routes where possible.

For loop generation:

1. Identify the requested start location.
2. Generate candidate routes using supported round-trip routing capabilities or valid waypoint strategies.
3. Vary directions, waypoint placement and route characteristics.
4. Evaluate distance accuracy.
5. Analyze available route attributes.
6. Reject invalid or clearly unsuitable routes.
7. Remove near-duplicate candidates.
8. Score the remaining routes.
9. Return the best distinct alternatives.

Use activity-specific routing profiles.

Routes must follow actual routable geographic networks.

If a provider cannot satisfy all requirements, explain the limitations rather than pretending the generated route is a perfect match.

Avoid excessive API requests. Implement caching, reasonable request limits and efficient candidate generation.

## 8. Personalized route scoring

Create a transparent, deterministic scoring system.

Potential scoring factors:

- Distance accuracy.
- Surface compatibility.
- Elevation compatibility.
- Route shape compatibility.
- Repeated segment percentage.
- Path continuity.
- Road crossing frequency, where measurable.
- Environmental preferences.
- Navigation complexity.
- Waypoint satisfaction.
- Available amenities.

Assign dynamic weights based on the user's selected activity and preferences.

For example, a route intended for a steady run may prioritize continuity and fewer interruptions, while a scenic walk may prioritize parks and environmental characteristics.

Do not invent scores for unavailable data.

When information is missing, identify the missing factors, adjust scoring appropriately and communicate confidence in the recommendation.

Provide a detailed explanation of why each route was recommended.

## 9. Route results experience

After generation, display up to three to five genuinely distinct routes when sufficient candidates are available.

Possible recommendation labels:

- Best overall match.
- Closest distance match.
- Most scenic.
- Flattest option.
- Best path continuity.
- Most adventurous.

Only use labels that can be justified by the available data.

Each route should display:

- Interactive map.
- Total distance.
- Estimated duration.
- Elevation gain and loss, when available.
- Elevation profile.
- Surface breakdown, when available.
- Personalized match score.
- Known limitations.
- Explanation of recommendation.
- Route shape.
- Start and finish locations.

Allow users to switch between routes directly on the map.

Make comparison fast, intuitive and visually appealing.

## 10. Interactive route editor

Allow users to refine a generated route without restarting the wizard.

Support:

- Changing distance preferences.
- Adding waypoints.
- Removing optional waypoints.
- Reversing eligible routes.
- Changing start or finish locations.
- Avoiding specific areas.
- Regenerating alternatives.
- Adjusting terrain preferences.
- Adjusting elevation preferences.
- Switching between map styles.

Route modifications must trigger actual routing calculations.

Do not allow straight-line connections to masquerade as valid routed paths.

## 11. Route detail screen

Create a dedicated route detail experience.

Include:

- Large interactive map.
- Start and finish markers.
- Distance markers.
- Elevation profile.
- Route statistics.
- Available surface information.
- Personalized recommendation breakdown.
- Known access or data limitations.
- Save route.
- Rename route.
- Duplicate route.
- Edit route.
- Export GPX.
- Share route.

Where supported, interacting with the elevation chart should highlight the corresponding location on the map.

## 12. Garmin and watch integration

Design the application with future wearable integration in mind.

For the initial release, implement valid GPX file generation and export.

GPX exports must contain the actual generated route geometry and available elevation information.

Provide clear instructions for importing routes into Garmin Connect and transferring them to compatible watches.

Create a device integration settings screen that can accommodate future integrations.

Do not claim that automatic Garmin synchronization works unless an authorized integration has actually been implemented and tested.

Official Garmin Courses API integration should be considered a future enhancement requiring appropriate access and approval.

Do not request Garmin account passwords or implement unauthorized account access.

## 13. Route library

Implement a functional route library.

Users should be able to:

- Save routes.
- Rename routes.
- Delete routes.
- Duplicate routes.
- Import GPX files.
- View recent routes.
- Filter by activity.
- Sort by distance, date or elevation.
- Reopen and edit saved routes.

Use local storage initially to avoid unnecessary infrastructure.

Clearly explain that local routes are stored on the current device until account synchronization is implemented.

Design the data architecture so cloud synchronization can be added later.

## 14. Personalization

Remember user preferences locally.

Include:

- Preferred activities.
- Preferred units.
- Typical route distances.
- Surface preferences.
- Elevation preferences.
- Route shape preferences.
- Map appearance.
- Saved starting locations.

Provide a Quick Generate mode that uses remembered preferences.

Users should be able to reset or delete their stored information.

Precise locations and route histories must remain private by default.

## 15. Maps and geographic data

The map experience must be polished and functional.

Include:

- Zooming and panning.
- Location search.
- Current location control.
- Route overlays.
- Waypoint markers.
- Distance markers.
- Fullscreen map mode.
- Automatic route fitting.
- Appropriate map attribution.
- Supported map styles.

Respect map provider usage policies, attribution requirements and rate limits.

Do not assume that public OpenStreetMap tile servers are an unlimited production hosting service.

Choose a suitable map tile provider and document its configuration.

## 16. Reliability and responsible routing

The application must handle real-world geographic uncertainty.

Implement:

- Clear API error messages.
- Empty results states.
- Invalid location handling.
- Unavailable routing profiles.
- Rate limit handling.
- Missing elevation information.
- Missing surface information.
- Unreachable waypoints.
- Routes that cannot satisfy the requested distance.
- Known access restrictions.
- Known trail closures when supported by data.

Never guarantee that a route is safe, open or accessible based solely on map data.

Display appropriate limitations and encourage users to verify local conditions and access restrictions.

Do not silently relax mandatory constraints.

## 17. Performance and hosting

Optimize for Railway Hobby.

Requirements:

- Minimize unnecessary backend services.
- Avoid running a self-hosted geographic routing engine initially.
- Use server-side API requests for protected API credentials.
- Cache appropriate responses.
- Implement API request limits.
- Minimize unnecessary map reloads.
- Optimize mobile performance.
- Avoid excessive background processing.
- Keep dependencies manageable.
- Do not provision paid external services without approval.

The application must have working production build and start commands.

Bind the server to the appropriate Railway PORT environment variable and network interface.

## 18. Security and privacy

Implement appropriate security from the beginning.

- Store private API credentials in environment variables.
- Never expose secret keys in frontend code.
- Validate API requests and user inputs.
- Rate-limit expensive routing operations.
- Protect precise location information.
- Avoid collecting unnecessary personal data.
- Do not publicly expose saved routes by default.
- Validate imported GPX files.
- Do not commit credentials to GitHub.

## 19. First-release priorities

The first release must deliver the following working features:

1. Polished home screen.
2. Functional multisport route creation wizard.
3. Real location search.
4. Interactive geographic map.
5. Real route generation.
6. Multiple route alternatives when available.
7. Distance and elevation analysis.
8. Transparent route recommendation scoring.
9. Basic route editing.
10. Local route saving.
11. GPX export.
12. Garmin import instructions.
13. Responsive mobile and desktop interfaces.
14. Railway-compatible deployment.

Do not prioritize accounts, subscriptions, social features, artificial intelligence chatbots or automatic watch synchronization over the core routing experience.

## 20. Development workflow

Begin by inspecting the existing repository, if one exists.

Then:

1. Evaluate the routing and map provider options.
2. Establish the application architecture.
3. Build the geographic routing foundation.
4. Implement the route creation wizard.
5. Connect the wizard to real route generation.
6. Implement route results and scoring.
7. Build route editing and the route library.
8. Implement GPX export.
9. Refine the complete visual experience.
10. Test the application thoroughly.
11. Prepare Railway deployment configuration.

Do not stop after generating a plan or designing the interface. Proceed with implementation.

If external API credentials are required, implement the integration and clearly document the exact credentials needed.

Never substitute fake successful results for an unavailable API.

## 21. Acceptance criteria

Before considering the initial release complete, verify that:

- A user can select a real starting location.
- A user can generate an actual route from their preferences.
- Routes follow real geographic paths.
- Route statistics correspond to generated route data.
- Available alternatives are meaningfully different.
- The scoring system is explainable.
- Missing geographic information is identified.
- Users can save and reopen routes.
- Users can export valid GPX files.
- The interface works on an iPhone.
- The interface works on desktop.
- The production build succeeds.
- No private credentials are exposed.
- Errors are handled gracefully.
- The application is deployable to Railway.

## 22. Final deliverables

Provide:

- Complete application source code.
- Organized project structure.
- README with setup and deployment instructions.
- Example environment variable configuration.
- Documentation of external API requirements.
- Explanation of routing and scoring methodology.
- Testing results.
- Known limitations.
- Railway deployment instructions.
- Recommended next development priorities.

Build Wayform as a legitimate outdoor technology product with a functional core, distinctive identity and strong foundation for future development.

Prioritize actual functionality, thoughtful engineering and exceptional usability over superficial feature count.