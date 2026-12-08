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
