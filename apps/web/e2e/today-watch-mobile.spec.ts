import { test, expect, type Page } from "@playwright/test";

/**
 * Today on a phone: the Garmin status and the week's watch rows fit the screen and can be read without scrolling sideways. Driven against the `/dev/today-preview` fixture, which needs no database, auth or model, so it runs
 * anywhere.
 */

const PREVIEW = "/dev/today-preview";

async function open(page: Page, query: string) {
  await page.goto(`${PREVIEW}?${query}`);
  await expect(page.getByTestId("today-eyebrow")).toBeVisible();
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("@mobile Today with the Garmin status and the watch's workouts", () => {
  for (const garmin of ["ok", "warn"] as const) {
    test(`fits a phone with the ${garmin === "ok" ? "synced" : "failing"} status and every watch row`, async ({ page }) => {
      await open(page, `week=full&garmin=${garmin}`);
      const status = page.getByTestId("today-garmin-status");
      await expect(status).toBeVisible();
      const viewport = page.viewportSize()!;
      const line = (await status.boundingBox())!;
      expect(line.x).toBeGreaterThanOrEqual(0);
      expect(line.x + line.width).toBeLessThanOrEqual(viewport.width);
      expect(await overflow(page)).toBeLessThanOrEqual(0);

      const watch = page.getByTestId("today-week-watch");
      await expect(watch).toHaveCount(6);
      for (let index = 0; index < 6; index++) {
        const row = watch.nth(index);
        await row.scrollIntoViewIfNeeded();
        const box = (await row.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test("keeps a day with only a watch workout out of the rest rows and the current day marked", async ({ page }) => {
    await open(page, "week=full&garmin=ok");
    const week = page.getByTestId("today-week-strip");
    await expect(week.locator("li", { hasText: "Wed" })).not.toContainText("Rest");
    await expect(week.locator('li[aria-current="date"]')).toHaveCount(1);
  });

  test("lists the watch's workouts in the schedule's week without overflowing", async ({ page }) => {
    await page.goto(`${PREVIEW}?view=week`);
    await expect(page.getByTestId("week-watch").first()).toBeVisible();
    await expect(page.getByTestId("week-watch")).toHaveCount(6);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});
