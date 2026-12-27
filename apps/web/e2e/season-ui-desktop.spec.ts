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

  test("a later block shows its range and priorities, not individual weekly prescriptions", async ({ page }) => {
    await page.goto(PREVIEW);
    const cycles = page.getByTestId("season-cycles");
    await until(() => cycles.getByRole("button", { name: /Week of 4 Jan/ }).click(), () => expect(cycles.getByTestId("block-summary")).toContainText("Build 2", { timeout: 1_000 }));
    await expect(cycles.getByTestId("block-summary")).toContainText("Building");
    await cycles.getByTestId("open-block").click();
    await expect(cycles.getByTestId("block-grid")).toHaveCount(0);
    await expect(cycles.getByTestId("block-summary")).toContainText(/\d+.*–.*\d+ h/);
    // A later block and an earlier one are a step away.
    await cycles.getByRole("button", { name: "Later block" }).click();
    await expect(cycles).toContainText("Build 3");
    await cycles.getByRole("button", { name: "Earlier block" }).click();
    await cycles.getByRole("button", { name: "Earlier block" }).click();
    await expect(cycles.getByTestId("block-grid")).toBeVisible();
    await expect(cycles.locator('[data-testid="block-grid"] tbody tr')).not.toHaveCount(0);
    await cycles.getByRole("button", { name: /Open week of 28 Dec/ }).click();
    await expect(cycles.getByTestId("week-plain")).toContainText("The days are set when the week starts.");
    // The week in progress has its days, with who sets what is not the coach's.
    await cycles.getByTestId("zoom-season").click();
    await cycles.getByRole("button", { name: /Week of 7 Jun/ }).click();
    await cycles.getByTestId("zoom-week").click();
    await expect(cycles.getByTestId("block-summary")).toBeVisible();
    await expect(cycles.getByTestId("block-summary")).not.toContainText(/\d+ (min|h)\b/);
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

  test("the Coach page links to it from the Coach view's season", async ({ page }) => {
    await page.goto("/dev/coach-preview?state=ready");
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(async () => { await page.getByTestId("coach-overview").click(); }, () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await dialog.getByRole("tab", { name: "Season" }).click();
    await expect(dialog.getByTestId("coach-season-link")).toHaveAttribute("href", "/app/coach/season");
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

  /** What a form sent, once the page has said it was saved: the fixture keeps it and writes nothing. */
  const sentBy = async (page: Page) => {
    await expect(page.getByTestId("change-report")).toContainText("Saved", { timeout: 10_000 });
    return page.evaluate(() => JSON.parse(window.sessionStorage.getItem("season-preview-change") ?? "null"));
  };
  const saved = (page: Page) => expect(page.getByTestId("change-report")).toContainText("Saved", { timeout: 1_000 });
  const details = (page: Page) => page.getByTestId("season-details");

  test("the pool is changed with a form, which stays shut until asked for and saves only a length", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(details(page).getByRole("form", { name: "Pool" })).toHaveCount(0);
    await until(() => details(page).getByRole("button", { name: "Change pool" }).click(), () => expect(details(page).getByRole("form", { name: "Pool" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Pool" });
    await expect(form.getByRole("button", { name: "25 m" })).toHaveAttribute("aria-pressed", "true");
    await form.getByRole("button", { name: "Other" }).click();
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Metres").fill("33.3");
    await form.getByLabel("From, if not today").fill("2027-01-04");
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "pool", lengthM: 33.3, from: "2027-01-04" }]);
  });

  test("the weekly time is set in hours, kept inside what the coach takes, and taken away with no limit", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add weekly time" }).click(), () => expect(details(page).getByRole("form", { name: "Weekly time" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Weekly time" });
    for (const hours of ["0", "0.01", "41", ""]) {
      await form.getByLabel("Hours a week").fill(hours);
      await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    }
    await form.getByLabel("Hours a week").fill("2");
    await expect(form.getByRole("button", { name: "Save" })).toBeEnabled();
    await form.getByLabel("Hours a week").fill("8.5");
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "weekly-hours", hours: 8.5 }]);
  });

  test("a race is added with a name and a date, its type and priority only when chosen, and a race is removed with one tap", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a race" }).click(), () => expect(details(page).getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Race" });
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Name").fill("Sprint triathlon");
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Date").fill("2027-06-13");
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "Sprint triathlon", date: "2027-06-13" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a race" }).click(), () => expect(details(page).getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
    const again = details(page).getByRole("form", { name: "Race" });
    await again.getByLabel("Name").fill("Half marathon");
    await again.getByLabel("Date").fill("2027-05-02");
    await again.getByRole("button", { name: "Other" }).click();
    await again.getByRole("button", { name: "B", exact: true }).click();
    await again.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "Half marathon", date: "2027-05-02", eventKind: "general", priority: "B" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Remove HYROX Open" }).click(), () => saved(page));
    expect(await sentBy(page)).toEqual([{ kind: "remove-event", date: "2027-04-16" }]);
  });

  test("a triathlon needs its distance, a custom course its three lengths, and its finish time is sent only when it is given", async ({ page }) => {
    const open = async () => {
      await page.goto(PREVIEW);
      await until(() => details(page).getByRole("button", { name: "Add a race" }).click(), () => expect(details(page).getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
      const form = details(page).getByRole("form", { name: "Race" });
      await form.getByLabel("Name").fill("Aix");
      await form.getByLabel("Date").fill("2027-06-06");
      await form.getByRole("button", { name: "Triathlon" }).click();
      return form;
    };
    const form = await open();
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByRole("button", { name: "Half (70.3)" }).click();
    await expect(form.getByLabel("Swim, in metres")).toHaveCount(0);
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "Aix", date: "2027-06-06", eventKind: "triathlon", triathlon: { distance: "half" } }]);

    const timed = await open();
    await timed.getByRole("button", { name: "Olympic" }).click();
    await timed.getByLabel("Finish time in hours, if you know it").fill("2.5");
    await timed.getByRole("button", { name: "A", exact: true }).click();
    await timed.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "Aix", date: "2027-06-06", eventKind: "triathlon", priority: "A", triathlon: { distance: "olympic" }, expectedHours: 2.5 }]);

    const custom = await open();
    await custom.getByRole("button", { name: "Custom" }).click();
    await expect(custom.getByRole("button", { name: "Save" })).toBeDisabled();
    await custom.getByLabel("Swim, in metres").fill("600");
    await custom.getByLabel("Ride, in km").fill("30");
    await expect(custom.getByRole("button", { name: "Save" })).toBeDisabled();
    await custom.getByLabel("Run, in km").fill("6");
    await custom.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "Aix", date: "2027-06-06", eventKind: "triathlon", triathlon: { distance: "custom", swimM: 600, bikeKm: 30, runKm: 6 } }]);
  });

  test("a triathlon on the list shows its distance and its three lengths, and a goal says it is one", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(page.getByTestId("race-race-3")).toContainText("Aix triathlon");
    await expect(page.getByTestId("race-race-3")).toContainText("Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run");
    await expect(page.getByTestId("race-race-3")).toContainText("Priority B");
    await expect(page.getByTestId("race-race-2")).not.toContainText("km swim");
    await expect(page.getByTestId("race-race-1")).toContainText("70.3 fitness");
    await expect(page.getByTestId("race-race-1")).toContainText("Goal");
    await expect(page.getByTestId("race-race-1")).not.toContainText("Priority");
  });

  test("a goal with no race is sent with its day and no priority or finish time, and a triathlon goal still needs its distance", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a race" }).click(), () => expect(details(page).getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Race" });
    await form.getByRole("button", { name: "Goal, no race" }).click();
    await form.getByLabel("Name").fill("70.3 fitness");
    await form.getByLabel("Ready by").fill("2027-03-28");
    await form.getByRole("button", { name: "Triathlon" }).click();
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByRole("button", { name: "Half (70.3)" }).click();
    await expect(form.getByLabel("Finish time in hours, if you know it")).toHaveCount(0);
    await expect(form.getByRole("group", { name: "Priority" })).toHaveCount(0);
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "add-event", name: "70.3 fitness", date: "2027-03-28", eventKind: "triathlon", goal: true, triathlon: { distance: "half" } }]);
  });

  test("a goal with no race becomes a race: the goal goes, and the kind and the course carry over to the race's name and day", async ({ page }) => {
    await page.goto(PREVIEW);
    await expect(page.getByTestId("race-race-2").getByRole("button", { name: "Set race day" })).toHaveCount(0);
    await until(() => page.getByTestId("race-race-1").getByRole("button", { name: "Set race day" }).click(), () => expect(details(page).getByRole("form", { name: "Set race day" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Set race day" });
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Name").fill("Aix");
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Race day").fill("2027-06-06");
    await form.getByRole("button", { name: "B", exact: true }).click();
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([
      { kind: "remove-event", date: "2027-03-28" },
      { kind: "add-event", name: "Aix", date: "2027-06-06", eventKind: "triathlon", priority: "B", triathlon: { distance: "half" } },
    ]);
  });

  test("days away are added for all training or one sport, cannot end before they start, and are taken back with one tap", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add days away" }).click(), () => expect(details(page).getByRole("form", { name: "Days away" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Days away" });
    await form.getByLabel("From").fill("2027-02-10");
    await expect(form.getByLabel("Until")).toHaveValue("2027-02-10");
    await form.getByLabel("Until").fill("2027-02-05");
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Until").fill("2027-02-14");
    await form.getByLabel("What").selectOption("swim");
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "unavailable", from: "2027-02-10", until: "2027-02-14", modality: "swim" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Remove away: 24 Dec – 31 Dec" }).click(), () => saved(page));
    expect(await sentBy(page)).toEqual([{ kind: "clear-unavailable", from: "2026-12-24", until: "2026-12-31" }]);
  });

  test("a day away they gave is changed by giving up the old days and taking the new, and a session limit is changed or added the same way", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Change away: 24 Dec – 31 Dec" }).click(), () => expect(details(page).getByRole("form", { name: "Days away" })).toBeVisible({ timeout: 1_000 }));
    const away = details(page).getByRole("form", { name: "Days away" });
    await expect(away.getByRole("button", { name: "Save" })).toBeDisabled();
    await away.getByLabel("Until").fill("2027-01-03");
    await away.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "clear-unavailable", from: "2026-12-24", until: "2026-12-31" }, { kind: "unavailable", from: "2026-12-24", until: "2027-01-03" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change session length/ }).click(), () => expect(details(page).getByRole("form", { name: "Session length" })).toBeVisible({ timeout: 1_000 }));
    const change = details(page).getByRole("form", { name: "Session length" });
    await expect(change.getByLabel("Up to, in minutes")).toHaveValue("60");
    await change.getByRole("button", { name: "Fri", exact: true }).click();
    await change.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([
      { kind: "clear-limit", modality: "run", days: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
      { kind: "session-limit", modality: "run", maxMinutes: 60, days: ["Mon", "Tue", "Wed", "Thu"] },
    ]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a session limit" }).click(), () => expect(details(page).getByRole("form", { name: "Session length" })).toBeVisible({ timeout: 1_000 }));
    const add = details(page).getByRole("form", { name: "Session length" });
    await add.getByLabel("Up to, in minutes").fill("90");
    await expect(add.getByRole("button", { name: "Save" })).toBeDisabled();
    await add.getByLabel("Session").selectOption("bike");
    await add.getByRole("button", { name: "Sat", exact: true }).click();
    await add.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "session-limit", modality: "bike", maxMinutes: 90, days: ["Sat"] }]);
  });

  test("a session limit can be made temporary without leaving its recurring limit in place", async ({ page }) => {
    await page.goto(PREVIEW);
    const form = details(page).getByRole("form", { name: "Session length" });
    await until(() => details(page).getByRole("button", { name: /Change session length/ }).click(), () => expect(form).toBeVisible({ timeout: 1_000 }));
    const save = form.getByRole("button", { name: "Save" });
    await form.getByLabel("From").fill("2027-02-15");
    await form.getByLabel("Until").fill("2027-02-01");
    await expect(save).toBeDisabled();
    await form.getByLabel("Until").fill("2027-02-28");
    await save.click();
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    expect(await sentBy(page)).toEqual([
      { kind: "clear-limit", modality: "run", days },
      { kind: "session-limit", modality: "run", maxMinutes: 60, days, from: "2027-02-15", until: "2027-02-28" },
    ]);
  });

  test("changing who plans running keeps the chosen days and roles without the previous provider", async ({ page }) => {
    await page.goto(PREVIEW);
    const runs = details(page).getByRole("form", { name: "Runs" });
    await until(() => details(page).getByRole("button", { name: /Change runs/ }).click(), () => expect(runs).toBeVisible({ timeout: 1_000 }));
    await runs.getByRole("button", { name: "Coach", exact: true }).click();
    await expect(runs.getByRole("textbox")).toHaveCount(0);
    await runs.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "run-schedule", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }] }]);
  });

  test("the runs and the regular sessions in their week are changed or taken away, and a class is moved by giving up the old one", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change runs/ }).click(), () => expect(details(page).getByRole("form", { name: "Runs" })).toBeVisible({ timeout: 1_000 }));
    const runs = details(page).getByRole("form", { name: "Runs" });
    await expect(runs.getByLabel("Wed")).toHaveValue("quality");
    await runs.getByRole("button", { name: "Wed", exact: true }).click();
    await runs.getByRole("button", { name: "Tue", exact: true }).click();
    await runs.getByLabel("Tue").selectOption("quality");
    await runs.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "run-schedule", days: [{ day: "Tue", kind: "quality" }, { day: "Sat", kind: "long" }], source: "Runna" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Remove runs/ }).click(), () => saved(page));
    expect(await sentBy(page)).toEqual([{ kind: "clear-run-schedule" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change classes/ }).click(), () => expect(details(page).getByRole("form", { name: "Regular session" })).toBeVisible({ timeout: 1_000 }));
    const session = details(page).getByRole("form", { name: "Regular session" });
    await expect(session.getByRole("button", { name: "Same every week" })).toHaveAttribute("aria-pressed", "true");
    await session.getByLabel("Minutes a week").fill("60");
    await session.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "commitment", modality: "mobility", minutesPerWeek: 60, what: "gymnastics class, Wednesday evening", held: true }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change gymnastics/ }).click(), () => expect(details(page).getByRole("form", { name: "Class" })).toBeVisible({ timeout: 1_000 }));
    const lesson = details(page).getByRole("form", { name: "Class" });
    await lesson.getByRole("button", { name: "Thu", exact: true }).click();
    await lesson.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([
      { kind: "clear-class", name: "gymnastics", weekday: "Wed" },
      { kind: "class", name: "gymnastics", weekday: "Thu", from: "17:00", to: "23:00", sport: "indoor_cardio" },
    ]);
  });

  test("what they want of a sport, an injury, who they are and a note are each changed or taken away, and a thing they cannot do is allowed again", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change swimming/ }).click(), () => expect(details(page).getByRole("form", { name: "Sport" })).toBeVisible({ timeout: 1_000 }));
    const stance = details(page).getByRole("form", { name: "Sport" });
    await stance.getByRole("button", { name: "Pause" }).click();
    await stance.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "focus", modality: "swim", stance: "pause", until: "2027-03-01" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change left knee strain/ }).click(), () => expect(details(page).getByRole("form", { name: "Injury" })).toBeVisible({ timeout: 1_000 }));
    const injury = details(page).getByRole("form", { name: "Injury" });
    await expect(injury.getByRole("button", { name: "Save" })).toBeDisabled();
    await injury.getByRole("button", { name: "Mild" }).click();
    await injury.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "injury-change", id: "1", severity: "mild", area: "left knee strain" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Healed left knee strain/ }).click(), () => saved(page));
    expect(await sentBy(page)).toEqual([{ kind: "injury-resolved", id: "1", area: "left knee strain" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Change basics/ }).click(), () => expect(details(page).getByRole("form", { name: "About you" })).toBeVisible({ timeout: 1_000 }));
    const you = details(page).getByRole("form", { name: "About you" });
    await expect(you.getByRole("button", { name: "Save" })).toBeDisabled();
    await you.getByLabel("Height, in cm").fill("90");
    await expect(you.getByRole("button", { name: "Save" })).toBeDisabled();
    await you.getByLabel("Height, in cm").fill("183");
    await you.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "athlete", heightCm: 183 }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a note" }).click(), () => expect(details(page).getByRole("form", { name: "Note" })).toBeVisible({ timeout: 1_000 }));
    const note = details(page).getByRole("form", { name: "Note" });
    await expect(note.getByRole("button", { name: "Save" })).toBeDisabled();
    await note.getByLabel("Note").fill("Away most Fridays");
    await note.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "note", text: "Away most Fridays" }]);

    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: /Remove overhead pressing/ }).click(), () => saved(page));
    expect(await sentBy(page)).toEqual([{ kind: "clear-avoid", label: "overhead pressing" }]);
  });

  test("how they swim is changed with one form that sends only what was changed, and keeps at least one stroke", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Change strokes" }).click(), () => expect(details(page).getByRole("form", { name: "Swimming" })).toBeVisible({ timeout: 1_000 }));
    const form = details(page).getByRole("form", { name: "Swimming" });
    const pressed = (name: string) => form.getByRole("button", { name, exact: true });
    await expect(pressed("Freestyle")).toHaveAttribute("aria-pressed", "true");
    await expect(pressed("Butterfly")).toHaveAttribute("aria-pressed", "false");
    await expect(pressed("Kickboard")).toHaveAttribute("aria-pressed", "true");
    await expect(form.getByLabel("Without stopping, in metres")).toHaveValue("400");
    // Nothing changed, nothing to save.
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await pressed("Freestyle").click();
    await pressed("Backstroke").click();
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await pressed("Freestyle").click();
    await pressed("Butterfly").click();
    await pressed("None").click();
    await pressed("Regular swimmer").click();
    await form.getByLabel("Without stopping, in metres").fill("1.5");
    await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
    await form.getByLabel("Without stopping, in metres").fill("1200");
    await form.getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "swim-facts", strokes: ["freestyle", "butterfly"], equipment: [], experience: "regular", comfortableMetres: 1200 }]);

    // A detail they did not touch is not sent.
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add level" }).click(), () => expect(details(page).getByRole("form", { name: "Swimming" })).toBeVisible({ timeout: 1_000 }));
    await details(page).getByRole("form", { name: "Swimming" }).getByRole("button", { name: "Experienced", exact: true }).click();
    await details(page).getByRole("form", { name: "Swimming" }).getByRole("button", { name: "Save" }).click();
    expect(await sentBy(page)).toEqual([{ kind: "swim-facts", experience: "trained" }]);
  });

  test("cancelling puts a form away, and with the coach off there is nothing to change", async ({ page }) => {
    await page.goto(PREVIEW);
    await until(() => details(page).getByRole("button", { name: "Add a race" }).click(), () => expect(details(page).getByRole("form", { name: "Race" })).toBeVisible({ timeout: 1_000 }));
    await details(page).getByRole("form", { name: "Race" }).getByRole("button", { name: "Cancel" }).click();
    await expect(details(page).getByRole("form", { name: "Race" })).toHaveCount(0);
    await page.goto(`${PREVIEW}?state=empty`);
    await expect(details(page).getByRole("button", { name: "Add a race" })).toHaveCount(0);
    await expect(details(page).getByRole("button", { name: /^Change|^Remove/ })).toHaveCount(0);
  });
});
