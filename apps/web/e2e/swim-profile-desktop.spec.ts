import { test, expect, type Page } from "@playwright/test";

/** The swimming settings on a desktop: each fact its own card, saved as it is changed, and what cannot be saved says so and puts the choice back. Fixture-driven (`/dev/swim-profile-preview`): it writes nothing. */

const PREVIEW = "/dev/swim-profile-preview";

/** Run `act` until `done` holds: a click that lands before the page hydrates is swallowed, and these clicks are safe to repeat. */
async function until(act: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await act();
    await done();
  }).toPass({ timeout: 15_000 });
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(window.sessionStorage.getItem("swim-profile-preview-saved") ?? "[]"));
const card = (page: Page, name: string) => page.getByTestId(`swim-profile-${name}`);
const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("@desktop swimming settings", () => {
  test("shows each fact with what it is and when it was given, and what was never given as not set", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(card(page, "pool")).toContainText("25 m");
    await expect(card(page, "strokes")).toContainText("Freestyle, Backstroke");
    await expect(card(page, "equipment")).toContainText("Kickboard, Pull buoy");
    await expect(card(page, "experience")).toContainText("Regular swimmer");
    await expect(card(page, "distance")).toContainText("400 m");
    await expect(card(page, "pool")).toContainText("Given 4 Dec");
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    await page.goto(`${PREVIEW}?state=empty`);
    for (const name of ["pool", "strokes", "equipment", "experience", "distance"]) await expect(page.getByTestId(`swim-profile-${name}-value`)).toHaveText("Not set");
  });

  test("a pool is chosen by name or typed, and saves only that fact", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => card(page, "pool").getByRole("button", { name: "50 m" }).click(), async () => expect(await saved(page)).toEqual([{ pool: { length: "50", unit: "m" } }]));
    await expect(page.getByTestId("swim-profile-pool-value")).toHaveText("50 m");
    await card(page, "pool").getByRole("button", { name: "Other" }).click();
    await expect(card(page, "pool").getByRole("button", { name: "Save" })).toBeDisabled();
    await card(page, "pool").getByLabel("Length").fill("33 1/3");
    await card(page, "pool").getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await saved(page)).at(-1)).toEqual({ pool: { length: "33 1/3", unit: "m" } });
  });

  test("strokes and kit are toggled one at a time, in the order the app names them, and none is none", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => card(page, "equipment").getByRole("button", { name: "Fins" }).click(), async () => expect(await saved(page)).toEqual([{ equipment: ["kickboard", "pull_buoy", "fins"] }]));
    for (const piece of ["Kickboard", "Pull buoy", "Fins"]) await card(page, "equipment").getByRole("button", { name: piece }).click();
    await expect.poll(async () => (await saved(page)).at(-1)).toEqual({ equipment: [] });
    await expect(page.getByTestId("swim-profile-equipment-value")).toHaveText("None");
    await card(page, "strokes").getByRole("button", { name: "Butterfly" }).click();
    await expect.poll(async () => (await saved(page)).at(-1)).toEqual({ strokes: ["freestyle", "backstroke", "butterfly"] });
  });

  test("experience is chosen, and the distance is saved when it is left, a whole number of metres or nothing", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => card(page, "experience").getByRole("button", { name: "Experienced" }).click(), async () => expect(await saved(page)).toEqual([{ experience: "trained" }]));
    const input = card(page, "distance").getByLabel("Metres");
    await input.fill("800");
    await input.blur();
    await expect.poll(async () => (await saved(page)).at(-1)).toEqual({ comfortableMetres: 800 });
    await input.fill("");
    await input.blur();
    await expect.poll(async () => (await saved(page)).at(-1)).toEqual({ comfortableMetres: null });
    await expect(page.getByTestId("swim-profile-distance-value")).toHaveText("Not set");
  });

  test("a save that fails says so in words and puts the choice back", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=fail`);
    await until(() => card(page, "pool").getByRole("button", { name: "50 m" }).click(), () => expect(page.getByTestId("swim-profile-error")).toHaveText("Swimming details can't be saved yet.", { timeout: 1_000 }));
    await expect(page.getByTestId("swim-profile-pool-value")).toHaveText("25 m");
    expect(await saved(page)).toEqual([]);
  });
});
