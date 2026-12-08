import { test, expect, type Page } from "@playwright/test";

/** The season page on a desktop: what the athlete is training for, the season at three distances, and what the coach works from. Fixture-driven (`/dev/season-preview`), so it needs no database, auth or model. */

const PREVIEW = "/dev/season-preview";

/** Run `act` until `done` holds: a click that lands before the page hydrates is swallowed, and these clicks are safe to repeat. */
async function until(act: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await act();
    await done();
  }).toPass({ timeout: 15_000 });
}

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("@desktop season page", () => {
  test("has what they said, the block they are in, a column for each week and what the coach works from, with nothing running off the side", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(page.getByTestId("season-page")).toBeVisible();
    await expect(page.getByTestId("season-focus")).toContainText("HYROX first until April");
    await expect(page.getByTestId("season-focus")).toContainText("Now: Build 1");
    await expect(page.getByTestId("season-chart").getByRole("button")).toHaveCount(31);
    await expect(page.getByTestId("season-details")).toContainText("HYROX Open");
    // What was never told says so, with what is used instead; what was told says when.
    await expect(page.getByTestId("detail-weekly")).toContainText("Not told");
    await expect(page.getByTestId("detail-weekly")).toContainText("Planned at 8 h");
    await expect(page.getByTestId("detail-pool")).toContainText("You told it · 4 Dec");
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  });

  test("the details sit beside the season, and the field to tell the coach is under it", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(async () => {
      const main = (await page.getByTestId("season-cycles").boundingBox())!;
      const details = (await page.getByTestId("season-details").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      expect(details.x).toBeGreaterThanOrEqual(main.x + main.width);
      expect(composer.x + composer.width).toBeLessThanOrEqual(main.x + main.width + 1);
    }).toPass({ timeout: 5_000 });
    await expect(page.getByLabel("Message to your coach")).toHaveAttribute("placeholder", "Tell the coach what to change");
  });

  test("picking a week picks its block, which opens to its weeks by sport with what rises marked, and a week opens to its days", async ({ page }) => {
    await page.goto(PREVIEW);
    const cycles = page.getByTestId("season-cycles");
    await until(() => cycles.getByRole("button", { name: /Week of 4 Jan/ }).click(), () => expect(cycles.getByTestId("block-summary")).toContainText("Build 2", { timeout: 1_000 }));
    await expect(cycles.getByTestId("block-summary")).toContainText("Building");
    await cycles.getByTestId("open-block").click();
    await expect(cycles.getByTestId("block-grid")).toBeVisible();
    await expect(cycles.locator('[data-testid="block-grid"] tr[data-raised="true"]')).not.toHaveCount(0);
    await expect(cycles.locator('[data-testid="block-grid"] tbody tr')).not.toHaveCount(0);
    // A later block and an earlier one are a step away.
    await cycles.getByRole("button", { name: "Later block" }).click();
    await expect(cycles).toContainText("Build 3");
    await cycles.getByRole("button", { name: "Earlier block" }).click();
    await cycles.getByRole("button", { name: /Open week of 11 Jan/ }).click();
    await expect(cycles.getByTestId("week-plain")).toContainText("The days are set when the week starts.");
    // The week in progress has its days, with who sets what is not the coach's.
    await cycles.getByTestId("zoom-season").click();
    await cycles.getByRole("button", { name: /Week of 7 Dec/ }).click();
    await cycles.getByTestId("zoom-week").click();
    await expect(cycles.getByTestId("week-days").locator("li")).toHaveCount(7);
    await expect(cycles.getByTestId("week-days")).toContainText("Quality run");
    await expect(cycles.getByTestId("week-days")).toContainText("Runna");
  });

  test("writing to the coach sends it to the conversation, where the coach answers", async ({ page }) => {
    await page.goto(PREVIEW);
    const field = page.getByLabel("Message to your coach");
    await expect(field).toBeVisible();
    await until(async () => { await field.fill("I want to start training for triathlon"); await field.press("Enter"); }, () => expect(page).toHaveURL(/coach-preview/, { timeout: 2_000 }));
  });

  test("with the coach off the field is off, and a week with no layout says so", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=empty`);
    await expect(page.getByLabel("Message to your coach")).toBeDisabled();
    await expect(page.getByTestId("season-focus")).toContainText("Now:");
    await expect(page.getByTestId("season-focus")).not.toContainText("You said");
    const cycles = page.getByTestId("season-cycles");
    await until(async () => { await cycles.getByTestId("zoom-week").click(); }, () => expect(cycles.getByTestId("week-plain")).toContainText("No days are planned for this week yet.", { timeout: 1_000 }));
  });

  test("the Coach page links to it from the season", async ({ page }) => {
    await page.goto("/dev/coach-preview?state=ready");
    await expect(page.getByTestId("coach-season-link")).toHaveAttribute("href", "/app/coach/season");
  });

  test("lists each sport with what they asked of it and what the plan does, and marks one the plan does not build", async ({ page }) => {
    await page.goto(PREVIEW);
    const sports = page.getByTestId("season-sports");
    await expect(sports.locator("li")).toHaveCount(5);
    await expect(sports.locator('li[data-stance="build"]')).toContainText("Swimming");
    await expect(sports.locator('li[data-stance="build"]')).toContainText("Build");
    await expect(sports.locator('li[data-stance="none"]').first()).not.toContainText("Build");
    await expect(sports.locator('li[data-misses="true"]')).toHaveCount(0);
    await page.goto(`${PREVIEW}?state=unmet`);
    await expect(page.getByTestId("season-sports").locator('li[data-misses="true"]')).toContainText("Stays at 45 min a week");
    await expect(page.getByTestId("season-sports").locator('li[data-stance="pause"]')).toContainText("None planned");
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  });
});
