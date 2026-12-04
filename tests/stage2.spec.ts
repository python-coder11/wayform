import { expect, test } from "@playwright/test";
import { type Route } from "../lib/model";
import { chooseStart, defaultPlan } from "./fixtures";

const route = (id: string, name: string, km: number): Route => ({
  id, name, source: "openrouteservice", created: new Date().toISOString(), shape: "loop",
  plan: { ...defaultPlan, km }, meters: km * 1000, seconds: 2500, transportEstimate: "activity pace", ascent: 38, descent: 38,
  geometry: [[[-105.27055,40.015,1600],[-105.26,40.02,1638],[-105.25,40.015,1610],[-105.27055,40.015,1600]]],
  surfaces: [{name:"Asphalt", meters:4000}], surfaceSections: [{from:0,to:2,label:"Asphalt"}],
  score: 90, dataConfidence: 80, confidence: "moderate", factors: [], limitations: ["Some surface tags are missing."],
  repeatPercent: 8, categories: ["Closest distance"],
});

test("quick generate and advanced language preview use one route request flow", async ({ page }) => {
  const requests: unknown[] = [];
  await page.route("**/api/routes", async intercepted => {
    requests.push(intercepted.request().postDataJSON());
    await intercepted.fulfill({ json: { routes: [route("first", "Quick loop", 6), route("second", "Ridge loop", 7)] } });
  });
  await page.goto("/");
  await chooseStart(page);
  await page.getByRole("button", { name: "Quick plan" }).click();
  await expect(page.getByRole("heading", { name: "Give it a shape." })).toBeVisible();
  await page.getByRole("button", { name: "Plan by duration", exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Estimated duration" })).toHaveValue("40");
  await page.getByRole("button", { name: "More options", exact: true }).click();
  await page.getByText("Describe your route", { exact: true }).click();
  await page.getByRole("textbox", { name: "Route request" }).fill("A seven-mile loop with mostly paved paths and minimal elevation");
  await page.getByRole("button", { name: "Interpret request", exact: true }).click();
  await expect(page.getByText("Prefer 70% paved", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole("button", { name: "Use these preferences", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Make it yours." })).toBeVisible();
  await page.getByRole("button", { name: "Find routes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a route" })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ km: 11.265, shape: "loop", priorities: { surface: { group: "paved", level: "preferred" } } });
});

test("comparison, failed refinement, undo and redo preserve the original route", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/routes", async intercepted => {
    requests++;
    const routes = requests === 1 ? [route("first", "Original loop", 6), route("second", "Ridge loop", 7)] :
      requests === 2 ? [] : [route("third", "Longer loop", 6.6)];
    await intercepted.fulfill({ json: { routes, suggestions: routes.length ? undefined : ["Try a different start."] } });
  });
  await page.goto("/");
  await chooseStart(page);
  await page.getByRole("button", { name: "Quick plan" }).click();
  await page.getByRole("button", { name: "Find routes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Original loop" })).toBeVisible();
  await page.getByText("Compare side by side", { exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByText("Refine this route", { exact: true }).click();
  await page.getByRole("button", { name: "Slightly shorter" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Try a different start." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Original loop" })).toBeVisible();
  await page.getByRole("button", { name: "Slightly longer" }).click();
  await expect(page.getByRole("heading", { name: "Longer loop" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Original loop" })).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Longer loop" })).toBeVisible();
});

test("saved notes and route metadata reopen offline from the installable shell", async ({ page, context, request, isMobile }) => {
  const saved = { ...route("cached", "Offline loop", 5), memory: { favorite: true, collection: "Weekend", notes: "Start by the bridge", completed: true, rating: 5 } };
  await page.addInitScript(value => {
    if (!localStorage.getItem("wayform-v1")) localStorage.setItem("wayform-v1", JSON.stringify({ version: 1, saved: [value] }));
  }, saved);
  const response = await request.get("/manifest.webmanifest");
  expect(await response.json()).toMatchObject({ name: "Wayform", display: "standalone" });
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBeTruthy();
  const nav = page.getByRole("navigation", { name: isMobile ? "Mobile navigation" : "Primary navigation" });
  await nav.getByRole("button", { name: "Library" }).click();
  await page.getByRole("button", { name: "Favorites only" }).click();
  await expect(page.getByRole("button", { name: /Offline loop/ }).first()).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: /Offline loop/ }).first().click();
  await page.getByText("Private route notes", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Private notes" })).toHaveValue("Start by the bridge");
});
