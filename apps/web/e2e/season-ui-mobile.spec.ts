import { test, expect, type Page } from "@playwright/test";

/** The season page on a phone: nothing runs off the side, every control can be hit with a thumb, and the field to tell the coach stays above the tab bar. Fixture-driven (`/dev/season-preview`). */

const PREVIEW = "/dev/season-preview";

/** Run `act` until `done` holds: a tap that lands before the page hydrates is swallowed, and these taps are safe to repeat. */
async function until(act: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await act();
    await done();
  }).toPass({ timeout: 15_000 });
}

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("@mobile season page", () => {
  test("does not scroll sideways, and the zoom, the block and the week controls meet the 44px touch floor", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(page.getByTestId("season-page")).toBeVisible();
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    const cycles = page.getByTestId("season-cycles");
    for (const id of ["zoom-season", "zoom-block", "zoom-week", "open-block"]) {
      const button = cycles.getByTestId(id);
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())!.height, id).toBeGreaterThanOrEqual(43.5);
    }
    await until(() => cycles.getByTestId("zoom-block").click(), () => expect(cycles.getByTestId("block-grid")).toBeVisible({ timeout: 1_000 }));
    for (const button of await cycles.getByTestId("block-grid").getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
  });

  test("the days of the week in progress are a list a thumb can read, and nothing runs off the side", async ({ page }) => {
    await page.goto(PREVIEW);
    const cycles = page.getByTestId("season-cycles");
    await until(() => cycles.getByTestId("zoom-week").click(), () => expect(cycles.getByTestId("week-days")).toBeVisible({ timeout: 1_000 }));
    await expect(cycles.getByTestId("week-days").locator("li")).toHaveCount(7);
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
  });

  test("the sports list fits the width and its stance and plan stay readable", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=unmet`);
    const sports = page.getByTestId("season-sports");
    await expect(sports.locator("li")).toHaveCount(5);
    await expect(sports.locator('li[data-misses="true"]')).toContainText("Stays at 45 min a week");
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    for (const item of await sports.locator("li").all()) {
      const box = (await item.boundingBox())!;
      const page_ = page.viewportSize()!;
      expect(box.x + box.width).toBeLessThanOrEqual(page_.width);
    }
  });

  test("the forms open inside the card, fit the width and every control in them meets the touch floor", async ({ page }) => {
    await page.goto(PREVIEW);
    const details = page.getByTestId("season-details");
    for (const [open, form] of [["Change pool", "Pool"], ["Change strokes", "Swimming"], ["Add a race", "Race"], ["Add days away", "Days away"], ["Add a session limit", "Session length"], ["Change runs", "Runs"], ["Change mobility", "Regular session"], ["Change gymnastics", "Class"], ["Add a sport", "Sport"], ["Change basics", "About you"], ["Change left knee strain", "Injury"], ["Add a note", "Note"]] as const) {
      await page.goto(PREVIEW);
      const trigger = details.getByRole("button", { name: open });
      await trigger.scrollIntoViewIfNeeded();
      expect((await trigger.boundingBox())!.height, open).toBeGreaterThanOrEqual(43.5);
      await until(() => trigger.click(), () => expect(details.getByRole("form", { name: form })).toBeVisible({ timeout: 1_000 }));
      const frame = details.getByRole("form", { name: form });
      await frame.scrollIntoViewIfNeeded();
      for (const control of await frame.locator("button, input, select").all()) {
        if (!(await control.isVisible())) continue;
        expect((await control.boundingBox())!.height, `${form} control`).toBeGreaterThanOrEqual(43.5);
      }
      const box = (await frame.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    }
    // The row's own buttons meet it too.
    for (const name of ["Remove HYROX Open", "Remove away: 24 Dec – 31 Dec", "Change away: 24 Dec – 31 Dec", "Healed left knee strain", "Add weekly time"]) {
      const button = details.getByRole("button", { name });
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())!.height, name).toBeGreaterThanOrEqual(43.5);
    }
  });

  test("the race form for a triathlon, with a custom course, fits the width and every control in it meets the touch floor", async ({ page }) => {
    await page.goto(PREVIEW);
    const details = page.getByTestId("season-details");
    const trigger = details.getByRole("button", { name: "Add a race" });
    await trigger.scrollIntoViewIfNeeded();
    await until(() => trigger.click(), () => expect(details.getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
    const frame = details.getByRole("form", { name: "Race" });
    await frame.getByRole("button", { name: "Triathlon" }).click();
    await frame.getByRole("button", { name: "Custom" }).click();
    await frame.scrollIntoViewIfNeeded();
    for (const control of await frame.locator("button, input, select").all()) {
      if (!(await control.isVisible())) continue;
      expect((await control.boundingBox())!.height, "triathlon form control").toBeGreaterThanOrEqual(43.5);
    }
    const box = (await frame.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
  });

  test("the form that turns a goal into a race fits the width and every control in it, and the button that opens it, meets the touch floor", async ({ page }) => {
    await page.goto(PREVIEW);
    const details = page.getByTestId("season-details");
    const open = details.getByTestId("race-race-1").getByRole("button", { name: "Set race day" });
    await open.scrollIntoViewIfNeeded();
    expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await until(() => open.click(), () => expect(details.getByRole("form", { name: "Set race day" })).toBeVisible({ timeout: 1_000 }));
    const frame = details.getByRole("form", { name: "Set race day" });
    await frame.scrollIntoViewIfNeeded();
    for (const control of await frame.locator("button, input, select").all()) {
      if (!(await control.isVisible())) continue;
      expect((await control.boundingBox())!.height, "goal form control").toBeGreaterThanOrEqual(43.5);
    }
    const box = (await frame.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
  });

  test("the field to tell the coach sits above the tab bar", async ({ page }) => {
    await page.goto(PREVIEW);
    const composer = page.getByTestId("coach-composer");
    await expect(composer).toBeVisible();
    await expect(async () => {
      const box = (await composer.boundingBox())!;
      const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    }).toPass({ timeout: 5_000 });
  });
});
