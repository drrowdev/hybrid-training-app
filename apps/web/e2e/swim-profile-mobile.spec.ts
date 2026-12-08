import { test, expect, type Page } from "@playwright/test";

/** The swimming settings on a phone: nothing runs off the side and every control meets the touch floor. Fixture-driven (`/dev/swim-profile-preview`). */

const PREVIEW = "/dev/swim-profile-preview";
const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("@mobile swimming settings", () => {
  test("does not scroll sideways, and every chip and field meets the 44px touch floor", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(page.getByTestId("swim-profile")).toBeVisible();
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    for (const control of await page.getByTestId("swim-profile").locator("button, input, select").all()) {
      await control.scrollIntoViewIfNeeded();
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
  });

  test("the pool's own length field fits the width", async ({ page }) => {
    await page.goto(PREVIEW);
    const pool = page.getByTestId("swim-profile-pool");
    await expect(async () => { await pool.getByRole("button", { name: "Other" }).click(); await expect(pool.getByLabel("Length")).toBeVisible({ timeout: 1_000 }); }).toPass({ timeout: 15_000 });
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    const box = (await pool.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});
