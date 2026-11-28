import { defaultPlan as unsetPlan, type Plan } from "../lib/model";

export const defaultPlan: Plan = {
  ...unsetPlan,
  start: { label: "Boulder, Colorado", coordinates: [-105.27055, 40.015] },
};


export async function chooseStart(page: import("@playwright/test").Page, coordinates = "40.015, -105.27055") {
  const search = page.getByRole("textbox", { name: "Starting location" });
  await search.fill(coordinates);
  await search.press("Enter");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
}
