import { expect, test } from "@playwright/test";
import { chooseStart, defaultPlan } from "./fixtures";

test("fresh and legacy accounts require a real start before routing", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/routes", async route => { requests++; await route.fulfill({ json: { routes: [] } }); });
  await page.addInitScript(plan => {
    if (!localStorage.getItem("wayform-v1")) localStorage.setItem("wayform-v1", JSON.stringify({ version: 1, preferred: plan }));
  }, defaultPlan);
  await page.goto("/");
  await expect(page.getByRole("heading", {name:"Where to?"})).toBeVisible();
  await expect(page.getByText("World map", {exact:true})).toBeVisible();
  await expect(page.getByText("Boulder, Colorado")).toHaveCount(0);
  await page.getByRole("button", {name:"Plan a route",exact:true}).click();
  await page.getByRole("button", {name:"Route",exact:true}).click();
  await page.getByRole("button", {name:"Find routes",exact:true}).click();
  await expect(page.getByRole("alert").filter({hasText:"Choose a starting point"})).toBeVisible();
  expect(requests).toBe(0);
});

test("select, reload, and clear a user-chosen planning location", async ({ page }) => {
  await page.goto("/");
  await chooseStart(page, "33.45, -112.07");
  await expect(page.locator(".picked-start strong")).toHaveText("33.45000, -112.07000");
  await page.reload();
  await expect(page.locator(".picked-start strong")).toHaveText("33.45000, -112.07000");
  await page.getByRole("button", {name:"Clear starting point"}).click();
  await expect(page.getByRole("textbox", {name:"Starting location"})).toBeVisible();
  await page.reload();
  await expect(page.getByText("World map", {exact:true})).toBeVisible();
  await expect(page.locator(".picked-start strong")).toHaveCount(0);
});

test("location permission is requested only after tapping and denial leaves search available", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.removeItem("location-requested");
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: (_: unknown, failure: () => void) => {
      sessionStorage.setItem("location-requested", "yes");
      failure();
    }}, configurable: true });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", {name:"Where to?"})).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("location-requested"))).toBeNull();
  await page.locator(".start-picker").getByRole("button", {name:"Use my location", exact:true}).click();
  expect(await page.evaluate(() => sessionStorage.getItem("location-requested"))).toBe("yes");
  await expect(page.getByRole("status").filter({hasText:"Location unavailable"})).toBeVisible();
  await chooseStart(page);
  await expect(page.locator(".picked-start strong")).toHaveText("40.01500, -105.27055");
});

test("point-to-point validation returns to the finish and supports editing choices", async ({ page }) => {
  let posted: unknown;
  await page.route("**/api/routes", async route => { posted = route.request().postDataJSON(); await route.fulfill({ json: { routes: [] } }); });
  await page.goto("/");
  await chooseStart(page);
  await page.getByRole("button", {name:"Quick plan"}).click();
  await page.getByRole("button", {name:"Point to point",exact:true}).click();
  await page.getByRole("button", {name:"More options"}).click();
  await page.getByRole("button", {name:"Find routes"}).click();
  await expect(page.getByRole("heading", {name:"Give it a shape."})).toBeVisible();
  await expect(page.getByRole("alert").filter({hasText:"Choose a finish"})).toBeVisible();
  expect(posted).toBeUndefined();
  const finish = page.getByRole("textbox", {name:"Finish location"});
  await finish.fill("40.025, -105.27");
  await finish.press("Enter");
  await finish.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByRole("button", {name:"Find routes"}).click();
  await expect(page.getByRole("alert").filter({hasText:"No route met these settings"})).toBeVisible();
  expect(posted).toMatchObject({shape:"point", end:{coordinates:[-105.27,40.025]}});
});

test("narrow layout and dark mode preserve the visible route controls", async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({width: 900,height: 760});
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await chooseStart(page);
  await page.getByRole("button", {name:"Quick plan"}).click();
  await page.getByRole("button", {name:"Plan by duration"}).click();
  await page.getByRole("button", {name:"45 min",exact:true}).click();
  await expect(page.getByRole("spinbutton", {name:"Estimated duration"})).toHaveValue("45");
  await expect(page.getByRole("button", {name:"Find routes"})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test("map picking zooms in before committing a start and keeps it in the planner", async ({ page, isMobile }) => {
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({ json: {
    version: 8, sources: {}, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    layers: [{ id: "backdrop", type: "background", paint: { "background-color": "#dae8dc" } }],
  } }));
  await page.goto("/");
  await page.getByRole("button", {name:"Plan a route",exact:true}).click();
  await page.getByRole("button", {name:"Pick on map",exact:true}).click();
  const map = page.locator(".maplibregl-canvas");
  await expect(page.getByRole("button", {name:"Zoom in"})).toBeVisible();
  await expect(page.getByText("Zoom in to pick a point", {exact:true})).toBeVisible();
  const select = () => isMobile ? map.tap() : map.click();
  await select();
  await page.waitForTimeout(500);
  await expect(page.getByText("Zoom in to pick a point", {exact:true})).toBeVisible();
  await select();
  await expect(page.locator(".map-pick").getByText("Choose a start", {exact:true})).toBeVisible();
  await select();
  await expect(page.getByRole("heading", {name:"How are you getting out?"})).toBeVisible();
  await expect(page.locator(".workbench-start")).toHaveText(/-?\d+\.\d+, -?\d+\.\d+/);
});
