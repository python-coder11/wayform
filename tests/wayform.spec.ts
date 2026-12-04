import { expect, test, type Page } from "@playwright/test";
import { type Route } from "../lib/model";
import { chooseStart, defaultPlan } from "./fixtures";

const track = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Wayform test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Foothills test track</name><trkseg>
  <trkpt lat="40.015" lon="-105.27055"><ele>1600</ele></trkpt>
  <trkpt lat="40.016" lon="-105.268"><ele>1608</ele></trkpt>
  </trkseg><trkseg>
  <trkpt lat="40.024" lon="-105.268"><ele>1630</ele></trkpt>
  <trkpt lat="40.025" lon="-105.265"><ele>1626</ele></trkpt>
  </trkseg></trk>
</gpx>`;

function navigation(page: Page, mobile: boolean) {
  return page.getByRole("navigation", { name: mobile ? "Mobile navigation" : "Primary navigation" });
}

test("home opens a tailored multisport plan and offers manual location input", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Where to?" })).toBeVisible();
  await expect(navigation(page, isMobile).getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: /Scenic walk/ }).click();
  await chooseStart(page, "40.02, -105.28");
  await expect(page.getByRole("heading", { name: "How are you getting out?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Scenic walk", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.locator(".picked-start").getByText("40.02000, -105.28000", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save start" }).click();
  await expect(page.getByText("Starting location saved on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByText("Surface and surroundings", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Parks and green spaces", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("configured endpoint status and bad requests use structured errors", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(await health.json()).toEqual({ status: "ok" });
  const config = await request.get("/api/config");
  const configured = (await config.json()).routingConfigured;
  expect(typeof configured).toBe("boolean");
  const malformed = await request.post("/api/routes", { data: { shape: "invalid" } });
  expect(malformed.status()).toBe(400);
  const unsupported = await request.post("/api/places", { data: { query: "x" } });
  expect(unsupported.status()).toBe(400);
  if (!configured) {
    const missing = await request.post("/api/routes", { data: defaultPlan });
    expect(missing.status()).toBe(503);
    expect((await missing.json()).error).toContain("ORS_API_KEY");
  }
});

test("GPX import preserves disjoint tracks and library changes across reload", async ({ page, isMobile }) => {
  await page.goto("/");
  await navigation(page, isMobile).getByRole("button", { name: "Library" }).click();
  await page.getByLabel("Import GPX file").setInputFiles({ name: "test.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(track) });
  await expect(page.getByRole("heading", { name: "Foothills test track" })).toBeVisible();
  await expect(page.getByText("8 m", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByRole("textbox", { name: "Route name" }).fill("My foothills track");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { name: "My foothills track" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export GPX" }).click();
  expect((await download).suggestedFilename()).toBe("my-foothills-track.gpx");
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My foothills track copy" })).toBeVisible();
  await navigation(page, isMobile).getByRole("button", { name: "Library" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /My foothills track copy .*GPX track/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete My foothills track copy" }).click();
  await page.getByRole("button", { name: "Remove route", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete My foothills track copy" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete My foothills track", exact: true })).toBeVisible();
});

test("results UI compares, saves and reopens an alternative for real recalculation", async ({ page }) => {
  const makeFixtureRoute = (index: number): Route => ({
    id: `test-alternative-${index}`, source: "openrouteservice", name: `Fixture route ${index}`, created: new Date().toISOString(),
    shape: "loop", plan: defaultPlan, geometry: [[[-105.27055, 40.015, 1600], [-105.26, 40.02 + index / 200, 1630], [-105.25, 40.015, 1620], [-105.27055, 40.015, 1600]]],
    seconds: 2500, transportEstimate: "activity pace", meters: index === 1 ? 5950 : 6400, ascent: 30, descent: 30,
    surfaces: [{ name: "Gravel", meters: 3200 }], score: index === 1 ? 90 : 83, confidence: "moderate",
    factors: [{ label: "Distance fit", score: 92, weight: 4, detail: "Within the range" }], limitations: ["Surface coverage is incomplete."],
    recommendation: index === 1 ? "Best overall match" : undefined,
  });
  let posted = 0;
  // This fixture drives only the comparison UI. Provider requests are tested separately.
  await page.route("**/api/routes", async request => {
    posted++;
    await request.fulfill({ json: { routes: [makeFixtureRoute(1), makeFixtureRoute(2)] } });
  });
  await page.goto("/");
  await chooseStart(page);
  await page.getByRole("button", { name: "Quick plan" }).click();
  await page.getByRole("button", { name: "Find routes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a route" })).toBeVisible();
  await page.getByRole("button", { name: /Route 2/ }).click();
  await expect(page.getByRole("heading", { name: "Fixture route 2" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Plan a route" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Fixture route 2" })).toBeVisible();
  await page.getByText("Conditions and data", { exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Surface coverage is incomplete." })).toBeVisible();
  await page.getByRole("button", { name: "Save route", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Edit route", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Give it a shape." })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Distance" }).fill("7");
  await page.getByRole("button", { name: "Update route", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a route" })).toBeVisible();
  expect(posted).toBe(2);
});
