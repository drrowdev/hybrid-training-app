import { test, expect, type Page } from "@playwright/test";

/** The coach page on a desktop: the season beside the conversation, the composer under the conversation, and the Coach tab in the top bar. Fixture-driven, like the mobile spec. */

const PREVIEW = "/dev/coach-preview";

/** Run `act` until `done` holds: a click that lands before the page hydrates is swallowed, and these clicks are safe to repeat. */
async function until(act: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await act();
    await done();
  }).toPass({ timeout: 15_000 });
}

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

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

  test("a week says what Accept does with each session, and a warning opens to what it rests on", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week`);
    const card = page.getByTestId("coach-layout");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("coach-layout-verdict")).toContainText("355");
    await expect(card.locator('[data-testid="coach-layout-session-place"][data-place="schedule"]')).toHaveCount(4);
    await expect(card.locator('[data-testid="coach-layout-session-place"][data-place="card"]')).toHaveCount(3);
    // Accept is at the head of the card, above the days.
    const accept = (await card.getByTestId("coach-layout-accept").boundingBox())!;
    expect(accept.y).toBeLessThan((await card.getByTestId("coach-layout-day").first().boundingBox())!.y);

    const toggle = card.getByTestId("coach-layout-warning-toggle").first();
    const why = card.getByTestId("coach-layout-warning-why").first();
    await expect(why).toBeHidden();
    await until(() => toggle.click(), () => expect(why).toBeVisible({ timeout: 1_000 }));
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(why).toBeHidden();
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    await card.getByTestId("coach-layout-warnings-link").click();
    await expect(card.getByTestId("coach-layout-warnings")).toBeFocused();
  });

  test("a week accepted says where its sessions are, and links to the schedule", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-accepted`);
    const card = page.getByTestId("coach-layout");
    await expect(card).toHaveAttribute("data-status", "accepted");
    await expect(card.locator('[data-testid="coach-layout-session-place"][data-place="schedule"]')).toHaveCount(4);
    await expect(card.locator('[data-testid="coach-layout-session-place"][data-place="card"]')).toHaveCount(3);
    await expect(card.getByTestId("coach-layout-schedule-link")).toHaveAttribute("href", "/app/plan");
  });

  test("a swim plan says where each fact comes from, and opens a week, a swim, or everything", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim`);
    const card = page.getByTestId("coach-swim");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("coach-swim-fact")).toHaveCount(5);
    await expect(card.getByTestId("coach-swim-quote")).toHaveCount(2);
    await expect(card.getByTestId("coach-swim-quote").first()).toContainText("400 m without stopping");
    // An assumption is drawn differently from what the watch recorded and what they said, not only worded differently.
    await expect(async () => {
      const border = (basis: string) => card.locator(`[data-basis="${basis}"] > span`).nth(2).evaluate((tag) => getComputedStyle(tag).borderTopStyle);
      expect(await border("assumed")).toBe("dashed");
      expect(await border("record")).toBe("solid");
      expect(await border("stated")).toBe("solid");
    }).toPass({ timeout: 5_000 });

    // Only the first week's swims are in view, each closed.
    const swims = card.locator('[data-testid="coach-swim-day"]:visible');
    const lines = card.locator('[data-testid="coach-swim-lines"]:visible');
    await expect(swims).toHaveCount(2);
    await expect(lines).toHaveCount(0);

    const first = card.getByTestId("coach-swim-day-toggle").first();
    await until(() => first.click(), () => expect(lines).toHaveCount(1, { timeout: 1_000 }));
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(lines.locator("li")).toHaveCount(5);
    await first.click();
    await expect(lines).toHaveCount(0);

    await card.getByTestId("coach-swim-week-toggle").nth(1).click();
    await expect(swims).toHaveCount(4);
    await card.getByTestId("coach-swim-week-toggle").nth(1).click();
    await expect(swims).toHaveCount(2);

    const all = card.getByTestId("coach-swim-toggle-all");
    await all.click();
    await expect(swims).toHaveCount(12);
    await expect(lines).toHaveCount(12);
    await expect(async () => expect(await overflowOf(page)).toBeLessThanOrEqual(0)).toPass({ timeout: 5_000 });
    await all.click();
    await expect(swims).toHaveCount(2);
    await expect(lines).toHaveCount(0);
  });

  test("accepting a swim plan marks it accepted and keeps it in view; Not now declines it", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim`);
    const card = page.getByTestId("coach-swim");
    const accept = card.getByTestId("coach-swim-accept");
    await expect(accept).toBeVisible();
    await until(() => accept.click(), () => expect(card).toHaveAttribute("data-status", "accepted", { timeout: 2_500 }));
    await expect(card.getByTestId("coach-swim-accept")).toHaveCount(0);
    await expect(card.getByTestId("coach-swim-not-now")).toHaveCount(0);
    await expect(card.getByTestId("coach-swim-fact")).toHaveCount(5);
    await expect(card.getByTestId("coach-swim-week")).toHaveCount(6);

    await page.goto(`${PREVIEW}?state=swim`);
    const declined = page.getByTestId("coach-swim");
    await until(() => declined.getByTestId("coach-swim-not-now").click(), () => expect(declined).toHaveAttribute("data-status", "dismissed", { timeout: 1_000 }));
    await expect(declined.getByTestId("coach-swim-accept")).toHaveCount(0);
  });

  test("an accepted swim plan offers no Accept or Not now, only a way to remove it", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-accepted`);
    const card = page.getByTestId("coach-swim");
    await expect(card).toHaveAttribute("data-status", "accepted");
    await expect(card.getByRole("button", { name: /^(Accept|Not now)$/ })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Remove plan" })).toBeVisible();
  });

  test("Plan this week makes the week around the swim plan, shows the plan in the week, and lets the plan be opened", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=plan-swim`);
    await expect(page.getByTestId("coach-plan-swim")).toHaveCount(0);
    const button = page.getByTestId("coach-plan");
    await expect(button).toBeVisible();
    await expect(page.getByTestId("coach-layout")).toHaveCount(0);
    await until(() => button.click(), () => expect(button).toBeDisabled({ timeout: 1_000 }));
    await expect(page.getByTestId("coach-write")).toBeDisabled();
    const week = page.getByTestId("coach-layout");
    await expect(week).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId("coach-swim")).toHaveCount(0);
    await expect(week.locator('[data-testid="coach-layout-session"][data-modality="swim"]').first()).toContainText("Swim plan");
    const section = week.getByTestId("coach-layout-swim-plan");
    const toggle = section.getByTestId("coach-layout-swim-plan-toggle");
    await expect(section.getByTestId("coach-layout-swim-plan-summary")).toContainText("weeks");
    await expect(section.getByTestId("coach-layout-swim-plan-body")).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(section.getByTestId("coach-swim-fact")).toHaveCount(5);
    await expect(section.getByTestId("coach-swim-week")).toHaveCount(6);
    await expect(section.getByTestId("coach-swim-accept")).toHaveCount(0);
    await expect(page.getByTestId("coach-plan")).toHaveCount(0);
    await expect(page.getByTestId("coach-write")).toBeEnabled();
  });

  test("a watch swim is recorded with the effort chosen, and leaves the conversation; Not this swim does the same without recording", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-result`);
    const cards = page.getByTestId("coach-swim-result");
    await expect(cards).toHaveCount(2);
    const newest = cards.first();
    await expect(newest.getByTestId("coach-swim-result-planned")).toContainText("Planned");
    await expect(newest.locator('[data-testid^="coach-swim-effort-"]')).toHaveCount(10);
    await expect(newest.locator('[aria-pressed="true"]')).toHaveCount(0);

    const six = newest.getByTestId("coach-swim-effort-6");
    await until(() => six.click(), () => expect(six).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await newest.getByTestId("coach-swim-effort-8").click();
    await expect(newest.getByTestId("coach-swim-effort")).toHaveAttribute("data-value", "8");
    await expect(six).toHaveAttribute("aria-pressed", "false");
    await newest.getByTestId("coach-swim-effort-8").click();
    await expect(newest.getByTestId("coach-swim-effort")).toHaveAttribute("data-value", "");

    await newest.getByTestId("coach-swim-result-record").click();
    await expect(cards).toHaveCount(1, { timeout: 5_000 });
    await expect(page.getByTestId("coach-thread").getByText("Swim recorded.")).toBeVisible();

    await cards.first().getByTestId("coach-swim-result-skip").click();
    await expect(cards).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId("coach-thread").getByText("Swim recorded.")).toHaveCount(1);
  });

  test("the week's swims are given one effort, the recommendation for the week ahead follows, and applying it leaves the conversation; Not now and Keep as planned leave it without a change", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-effort`);
    const card = page.getByTestId("coach-swim-progression");
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute("data-kind", "effort");
    await expect(card.getByTestId("coach-swim-progression-swims").locator("li")).toHaveCount(3);
    await expect(card.locator('[data-testid^="coach-swim-progression-effort-"]')).toHaveCount(10);
    const save = card.getByTestId("coach-swim-progression-save");
    await expect(save).toBeDisabled();

    const five = card.getByTestId("coach-swim-progression-effort-5");
    await until(() => five.click(), () => expect(five).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await expect(save).toBeEnabled();
    await five.click();
    await expect(save).toBeDisabled();
    await five.click();
    await save.click();

    await expect(card).toHaveAttribute("data-kind", "proposal", { timeout: 5_000 });
    await expect(card.getByTestId("coach-swim-progression-verdict")).toContainText("Add to the week of");
    await expect(card.getByTestId("coach-swim-progression-fact")).toHaveCount(3);
    await expect(card.getByTestId("coach-swim-progression-changes").locator("li")).toHaveCount(3);
    await card.getByTestId("coach-swim-progression-apply").click();
    await expect(card).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId("coach-thread").getByText("Next week's swims updated.")).toBeVisible();

    await page.goto(`${PREVIEW}?state=swim-effort`);
    await until(() => page.getByTestId("coach-swim-progression-skip").click(), () => expect(card).toHaveCount(0, { timeout: 2_000 }));

    await page.goto(`${PREVIEW}?state=swim-progress`);
    await until(() => page.getByTestId("coach-swim-progression-keep").click(), () => expect(card).toHaveCount(0, { timeout: 2_000 }));
    await expect(page.getByTestId("coach-thread").getByText("Next week's swims updated.")).toHaveCount(0);
  });

  test("a week that stays as planned has one button, and no changes", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-hold`);
    const card = page.getByTestId("coach-swim-progression");
    await expect(card.getByTestId("coach-swim-progression-verdict")).toContainText("as planned");
    await expect(card.getByTestId("coach-swim-progression-changes")).toHaveCount(0);
    await expect(card.getByTestId("coach-swim-progression-keep")).toHaveCount(0);
    await until(() => card.getByTestId("coach-swim-progression-apply").click(), () => expect(card).toHaveCount(0, { timeout: 2_000 }));
  });

  test("what kind of week it is sits above the days: the kind of week, the event, the coach's words for the phase and its reasons for this week, and nothing else", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-why`);
    const why = page.getByTestId("coach-week-why");
    await expect(why).toBeVisible();
    await expect(why.getByTestId("coach-week-why-title")).toHaveText("Taper week");
    await expect(why.getByTestId("coach-week-why-event")).toHaveText("This week: HYROX Mens Doubles Open, Sun 6 Dec");
    await expect(why.getByTestId("coach-week-why-objective")).toContainText("station pace");
    await expect(why.getByTestId("coach-layout-reason")).toHaveCount(3);
    await expect(why.getByTestId("coach-layout-reason").first()).toContainText("race is on Sunday");
    await expect(page.getByTestId("coach-week-why-rows")).toHaveCount(0);
    await expect(page.getByTestId("coach-layout-reason")).toHaveCount(3);
    const a = (await why.boundingBox())!;
    const b = (await page.getByTestId("coach-layout-day").first().boundingBox())!;
    expect(a.y + a.height).toBeLessThanOrEqual(b.y + 0.5);
    await page.goto(`${PREVIEW}?state=week`);
    await expect(page.getByTestId("coach-layout")).toBeVisible();
    await expect(page.getByTestId("coach-week-why")).toHaveCount(0);
  });

  test("the block a week is one of is under its days and above its reasons: where the week is in it, its weeks by kind, what rises and its lifts", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-block`);
    const block = page.getByTestId("coach-layout-block");
    await expect(block).toBeVisible();
    await expect(block.getByTestId("coach-layout-block-position")).toHaveText("Week 1 of 4");
    await expect(block.getByTestId("coach-layout-block-weeks").locator("li")).toHaveText(["Build", "Build", "Build", "Lighter"]);
    await expect(block.locator('li[data-current="true"]')).toHaveCount(1);
    await expect(block.getByTestId("coach-layout-block-levers").locator("li")).toHaveCount(2);
    await expect(block.getByTestId("coach-layout-block-lifts")).toContainText("Bench press, High-bar back squat");
    const above = async (first: string, second: string) => {
      const a = (await page.locator(first).last().boundingBox())!;
      const b = (await page.locator(second).first().boundingBox())!;
      return a.y + a.height <= b.y + 0.5;
    };
    expect(await above('[data-testid="coach-layout-day"]', '[data-testid="coach-layout-block"]')).toBe(true);
    expect(await above('[data-testid="coach-layout-block"]', '[data-testid="coach-layout-reason"]')).toBe(true);
    await page.goto(`${PREVIEW}?state=week`);
    await expect(page.getByTestId("coach-layout")).toBeVisible();
    await expect(page.getByTestId("coach-layout-block")).toHaveCount(0);
  });

  test("a Garmin sync that has failed is a warning line in the conversation, with nothing running off the side", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=garmin`);
    const warning = page.locator('[data-tone="warn"]');
    await expect(warning).toHaveCount(1);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("Garmin");
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    await page.goto(`${PREVIEW}?state=ready`);
    await expect(page.getByTestId("coach-note")).toBeVisible();
    await expect(page.locator('[data-tone="warn"]')).toHaveCount(0);
  });

  test("the questions about how they swim are one form: nothing is sent until each has an answer, and sending takes the card away", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-ask`);
    const ask = page.getByTestId("coach-swim-ask");
    await expect(ask.getByTestId("coach-swim-field")).toHaveCount(4);
    const send = ask.getByTestId("coach-swim-send");
    await expect(send).toBeDisabled();
    const chip = (name: string) => ask.getByRole("button", { name, exact: true });
    await until(() => chip("Freestyle").click(), () => expect(chip("Freestyle")).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await ask.getByTestId("coach-swim-distance").fill("800");
    await chip("Kickboard").click();
    await chip("Fins").click();
    await chip("Trained").click();
    await expect(send).toBeEnabled();
    // None of the equipment takes the items out, and a form without equipment is not ready.
    await chip("None").click();
    await expect(chip("Fins")).toHaveAttribute("aria-pressed", "false");
    await expect(chip("Kickboard")).toHaveAttribute("aria-pressed", "false");
    await chip("None").click();
    await expect(chip("None")).toHaveAttribute("aria-pressed", "false");
    await expect(send).toBeDisabled();
    await chip("Pull buoy").click();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(ask).toHaveCount(0);
  });
});
