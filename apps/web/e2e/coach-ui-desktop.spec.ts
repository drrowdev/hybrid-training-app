import { test, expect } from "@playwright/test";

/** The coach page on a desktop: the season beside the conversation, the composer under the conversation, and the Coach tab in the top bar. Fixture-driven, like the mobile spec. */

const PREVIEW = "/dev/coach-preview";

test.describe("@desktop coach page", () => {
  test("the season sits beside the conversation and stays in view while it scrolls", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    await expect(page.getByTestId("coach-note")).toBeVisible();

    // The shell's layout styles can land a moment after the markup, so measure until they hold.
    await expect(async () => {
      const thread = (await page.getByTestId("coach-thread").boundingBox())!;
      const season = (await page.getByTestId("coach-season").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      expect(season.x).toBeGreaterThanOrEqual(thread.x + thread.width);
      expect(composer.x + composer.width).toBeLessThanOrEqual(thread.x + thread.width + 1);
    }).toPass({ timeout: 5_000 });
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect(async () => {
      const moved = (await page.getByTestId("coach-season").boundingBox())!;
      expect(moved.y).toBeGreaterThanOrEqual(0);
      expect(moved.y).toBeLessThan(140);
    }).toPass({ timeout: 5_000 });
  });

  test("the Coach tab sits between Programs and Stats in the top bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const tabs = page.getByRole("navigation", { name: "Primary" }).getByRole("link");
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(2)).toHaveAttribute("data-testid", "topnav-tab-coach");
  });
});
