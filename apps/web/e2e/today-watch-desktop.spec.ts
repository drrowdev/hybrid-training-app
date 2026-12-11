import { test, expect, type Page } from "@playwright/test";

/**
 * Today's header and week on a desktop: the line that says how the Garmin sync stands, and the watch's workouts listed in the week beside the ones the athlete planned and logged. Driven against the `/dev/today-preview`
 * fixture, which needs no database, auth or model, so it runs anywhere.
 */

const PREVIEW = "/dev/today-preview";

async function open(page: Page, query: string) {
  await page.goto(`${PREVIEW}?${query}`);
  await expect(page.getByTestId("today-eyebrow")).toBeVisible();
}

test.describe("@desktop Today's Garmin status", () => {
  test("is one plain line beside the date when the last sync went through", async ({ page }) => {
    await open(page, "week=full&garmin=ok");
    const status = page.getByTestId("today-garmin-status");
    await expect(status).toHaveText("Garmin synced 13:04");
    await expect(status).toHaveAttribute("data-tone", "ok");
    // Not a card, not a control: no box of its own, nothing to press.
    await expect(status.locator("a, button")).toHaveCount(0);
    const box = await status.evaluate((element) => {
      const style = getComputedStyle(element);
      return { border: style.borderTopWidth, background: style.backgroundColor, shadow: style.boxShadow };
    });
    expect(box).toEqual({ border: "0px", background: "rgba(0, 0, 0, 0)", shadow: "none" });
    const [date, line] = [await page.getByTestId("today-eyebrow").boundingBox(), await status.boundingBox()];
    expect(Math.abs(date!.y - line!.y)).toBeLessThan(12);
    expect(line!.x).toBeGreaterThan(date!.x + date!.width);
  });

  test("says since when Garmin has not synced, in the warning colour, when the last run failed", async ({ page }) => {
    await open(page, "week=full&garmin=warn");
    const status = page.getByTestId("today-garmin-status");
    await expect(status).toHaveText(/^Garmin hasn't synced since \d{1,2} \w+$/);
    await expect(status).toHaveAttribute("data-tone", "warn");
    const ok = await (async () => { await open(page, "week=full&garmin=ok"); return page.getByTestId("today-garmin-status").evaluate((element) => getComputedStyle(element).color); })();
    await open(page, "week=full&garmin=warn");
    expect(await page.getByTestId("today-garmin-status").evaluate((element) => getComputedStyle(element).color)).not.toBe(ok);
  });

  test("is not there when there is nothing to say", async ({ page }) => {
    await open(page, "week=full");
    await expect(page.getByTestId("today-garmin-status")).toHaveCount(0);
  });
});

test.describe("@desktop Today's week", () => {
  test("lists the watch's workouts on their days beside the planned and logged ones, and only the planned ones open", async ({ page }) => {
    await open(page, "week=full&garmin=ok");
    const week = page.getByTestId("today-week-strip");
    const watch = week.getByTestId("today-week-watch");
    await expect(watch).toHaveCount(6);
    await expect(watch.filter({ hasText: "Gymnastics" })).toContainText("60 min");
    await expect(watch.first()).toContainText("42 min");
    await expect(watch.locator("a")).toHaveCount(0);
    // A day with only a watch workout is not a rest day; a day with nothing still is.
    const wednesday = week.locator("li", { hasText: "Wed" });
    await expect(wednesday).toContainText("Gymnastics");
    await expect(wednesday).not.toContainText("Rest");
    // The planned and logged rows are still there, once, and still open.
    await expect(week.getByRole("link", { name: /Open Upper A, Monday/ })).toHaveAttribute("href", "/app/sessions/upper-done");
    await expect(week.getByRole("link", { name: /Open Quick strength/ })).toHaveAttribute("href", "/app/sessions/quick");
    await expect(week.getByText("Quick strength", { exact: true })).toHaveCount(1);
    // One that is begun is in progress and has no check; the current day is still marked.
    const going = week.locator("a", { hasText: "Mobility" });
    await expect(going).toContainText("In progress");
    await expect(going).not.toContainText("Completed");
    await expect(week.locator('li[aria-current="date"]')).toContainText("Today");
    await expect(week.locator('li[aria-current="date"]')).toContainText("30 min");
  });

  test("lists the same workouts in the schedule's week", async ({ page }) => {
    await page.goto(`${PREVIEW}?view=week`);
    const watch = page.getByTestId("week-watch");
    await expect(watch.first()).toBeVisible();
    await expect(watch).toHaveCount(6);
    await expect(watch.filter({ hasText: "Cycling" })).toContainText("95 min");
    await expect(watch.filter({ hasText: "Cycling" })).toContainText("Completed");
    await expect(watch.locator("a")).toHaveCount(0);
    await expect(page.getByText("Gymnastics", { exact: true })).toHaveCount(1);
    await expect(page.getByText("No workout scheduled")).toHaveCount(0);
  });
});
