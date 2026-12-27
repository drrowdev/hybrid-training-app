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
  test("a short proposal sits next to the composer and the overview links directly to open questions", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=revision`);
    const card = page.getByTestId("coach-preview");
    const composer = page.getByTestId("coach-composer");
    await expect(async () => {
      const box = (await card.boundingBox())!;
      const input = (await composer.boundingBox())!;
      const gap = input.y - box.y - box.height;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(40);
      expect(box.x + box.width).toBeCloseTo(input.x + input.width, 0);
    }).toPass();
    await page.getByRole("button", { name: /questions waiting/ }).click();
    await expect(page.getByRole("tab", { name: /^Next/ })).toHaveAttribute("aria-selected", "true");
  });
  test("the Coach view sits beside the conversation and stays in view while it scrolls", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    await expect(page.getByTestId("coach-note")).toBeVisible();

    // The shell's layout styles can land a moment after the markup, so measure until they hold.
    await expect(async () => {
      const thread = (await page.getByTestId("coach-thread").boundingBox())!;
      const view = (await page.getByTestId("coach-overview").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      expect(view.x).toBeGreaterThanOrEqual(thread.x + thread.width);
      expect(composer.x + composer.width).toBeLessThanOrEqual(thread.x + thread.width + 1);
    }).toPass({ timeout: 5_000 });
    await page.getByTestId("coach-viewport").evaluate((node) => node.scrollTo(0, 0));
    await expect(async () => {
      const moved = (await page.getByTestId("coach-overview").boundingBox())!;
      expect(moved.y).toBeGreaterThanOrEqual(0);
      expect(moved.y).toBeLessThan(140);
    }).toPass({ timeout: 5_000 });
  });

  test("the Coach view opens from its card in four sections, names the week of a bar when it is pointed at, and Escape puts it away", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const card = page.getByTestId("coach-overview");
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(() => card.click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await expect(dialog.getByRole("tab")).toHaveText([/^Now$/, /^Next\s*2$/, /^Season$/, /^About you$/]);
    await expect(dialog.getByRole("tab", { name: "Now" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog).toContainText("Behind on HYROX and cycling");
    // Sessions are counted: no minutes anywhere in the section.
    await expect(dialog.getByRole("tabpanel", { name: "Now" })).not.toContainText(/\bmin\b|minutes/i);

    const lifting = dialog.locator('[role="img"][aria-label^="16 Nov"]').first();
    await lifting.scrollIntoViewIfNeeded();
    // A scroll puts the tip away, so the bar is pointed at again once the page has settled.
    await until(async () => { await page.mouse.move(0, 0); await lifting.hover(); }, () => expect(dialog.getByRole("tooltip")).toContainText("16 Nov – 22 Nov", { timeout: 1_000 }));
    await expect(dialog.getByRole("tooltip")).toContainText("sets");

    for (const name of ["Next", "Season", "About you"]) {
      await dialog.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
      await expect(dialog.getByRole("tab", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-selected", "true");
    }
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
  });

  test("overview questions open the shared composer with the question in context", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await dialog.getByRole("tab", { name: /^Next/ }).click();
    const question = dialog.getByTestId("overview-question").first();
    const prompt = await question.locator("p").first().innerText();
    await question.getByRole("button", { name: "Answer in chat" }).click();
    await expect(dialog).toBeHidden();
    const field = page.getByLabel("Message to your coach");
    await expect(field).toBeFocused();
    await expect(page.getByTestId("coach-page").getByText(prompt, { exact: true }).last()).toBeVisible();
    await field.fill("A one-off, it was a good week.");
    await field.press("Enter");
    await expect(page.getByTestId("coach-thread").getByText("A one-off, it was a good week.")).toBeVisible();
  });

  test("an event's date and priority are changed in place, and what is sent replaces the event and keeps what the athlete told of it", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await dialog.getByRole("tab", { name: "Season" }).click();
    await dialog.getByRole("button", { name: "Edit HYROX Doubles" }).click();
    const save = dialog.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await dialog.getByLabel("Date of HYROX Doubles").fill("2026-12-27");
    await dialog.getByRole("group", { name: "Priority" }).getByRole("button", { name: "A" }).click();
    await save.click();
    // The change is saved where it was made: the dialog stays open, and says so.
    await expect(dialog.getByTestId("change-report")).toContainText("Saved");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Date of HYROX Doubles")).toHaveCount(0);
    const sent = await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("coach-preview-change") ?? "null"));
    expect(sent).toEqual([
      { kind: "remove-event", date: "2026-12-20" },
      { kind: "add-event", name: "HYROX Doubles", date: "2026-12-27", priority: "A", eventKind: "hyrox" },
    ]);
  });

  test("a detail is changed in About you without leaving it: the dialog stays open, says what was saved, and the change can be put back", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await dialog.getByRole("tab", { name: "About you" }).click();
    await dialog.getByRole("button", { name: "Change pool" }).click();
    const form = dialog.getByRole("form", { name: "Pool" });
    await form.getByRole("button", { name: "50 m" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    const report = dialog.getByTestId("change-report");
    await expect(report).toContainText("Saved");
    await expect(form).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("tab", { name: "About you" })).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("coach-preview-change") ?? "null"))).toEqual([{ kind: "pool", lengthM: 50 }]);
    await report.getByRole("button", { name: "Undo" }).click();
    await expect(report).toContainText("Undone");
    await expect(report.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await report.getByRole("button", { name: "Dismiss" }).click();
    await expect(report).toHaveCount(0);
  });

  test("with the watch out of reach the view says so, and a week it does not reach is not read as one of doing nothing", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=garmin`);
    const dialog = page.getByTestId("coach-overview-dialog");
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await expect(dialog).toContainText("As of 21 Nov");
    await expect(dialog).toContainText("Garmin hasn't synced since 21 Nov");
    await expect(dialog.getByRole("table", { name: /Sessions done of planned/ }).locator('[role="cell"][aria-label$="not in the record"]').first()).toBeVisible();
  });

  test("the Coach tab sits between Programs and Stats in the top bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=ready`);
    const tabs = page.getByRole("navigation", { name: "Primary" }).getByRole("link");
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(2)).toHaveAttribute("data-testid", "topnav-tab-coach");
  });

  test("a week has no figures at its head: Accept is above the days and any warnings are plain lines above them", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week`);
    const card = page.getByTestId("coach-layout");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("coach-layout-verdict")).toHaveCount(0);
    await expect(card.getByTestId("coach-layout-session-place")).toHaveCount(0);
    await expect(card).not.toContainText(/than planned|No warnings|No hard days|on your schedule|Not scheduled|Set elsewhere/);
    // Accept is at the head of the card, above the days.
    await expect(card.getByTestId("coach-layout-warning").first()).toBeVisible();
    await expect(card.getByTestId("coach-layout-accept")).toBeInViewport();
    const [accept, firstDay, warnings] = await Promise.all(["coach-layout-accept", "coach-layout-day", "coach-layout-warnings"]
      .map((id) => card.getByTestId(id).first().boundingBox()));
    expect(accept!.y).toBeLessThan(firstDay!.y);
    expect(warnings!.y + warnings!.height).toBeLessThanOrEqual(firstDay!.y + 0.5);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  });

  test("a week accepted links to the schedule and says nothing of where its sessions are", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-accepted`);
    const card = page.getByTestId("coach-layout");
    await expect(card).toHaveAttribute("data-status", "accepted");
    await expect(card.getByTestId("coach-layout-session-place")).toHaveCount(0);
    await expect(card.getByTestId("coach-layout-place")).toHaveCount(0);
    await expect(card.getByTestId("coach-layout-schedule-link")).toHaveAttribute("href", "/app/plan");
  });

  test("a swim plan says where each fact comes from, and opens a week, a swim, or everything", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim`);
    const card = page.getByTestId("coach-swim");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("coach-swim-fact")).toHaveCount(5);
    await expect(card.getByTestId("coach-swim-quote")).toHaveCount(4);
    await expect(card.getByTestId("coach-swim-quote").first()).toContainText("400 m without stopping");
    // What the watch recorded is drawn as a tag of its own, as is what they said.
    await expect(async () => {
      const border = (basis: string) => card.locator(`[data-basis="${basis}"] > span`).nth(2).evaluate((tag) => getComputedStyle(tag).borderTopStyle);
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
    await expect(lines.locator("li")).toHaveCount(4);
    await first.click();
    await expect(lines).toHaveCount(0);

    await card.getByTestId("coach-swim-week-toggle").nth(1).click();
    await expect(swims).toHaveCount(4);
    await card.getByTestId("coach-swim-week-toggle").nth(1).click();
    await expect(swims).toHaveCount(2);

    const all = card.getByTestId("coach-swim-toggle-all");
    await all.click();
    await expect(swims).toHaveCount(7);
    await expect(lines).toHaveCount(7);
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
    await expect(card.getByTestId("coach-swim-week")).toHaveCount(4);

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

  test("The roadmap week is planned around the swim plan, shown in the week, and can be opened", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=plan-swim`);
    await expect(page.getByTestId("coach-plan-swim")).toHaveCount(0);
    const button = page.getByTestId("coach-plan");
    await until(() => page.getByTestId("coach-actions").click(), () => expect(button).toBeVisible({ timeout: 1_000 }));
    await expect(page.getByTestId("coach-layout")).toHaveCount(0);
    await until(() => button.click(), () => expect(button).toBeDisabled({ timeout: 1_000 }));
    await expect(page.getByTestId("coach-write")).toHaveCount(0);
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
    await expect(section.getByTestId("coach-swim-week")).toHaveCount(4);
    await expect(section.getByTestId("coach-swim-accept")).toHaveCount(0);
    await expect(page.getByTestId("coach-plan")).toHaveCount(0);
    await expect(page.getByTestId("coach-actions")).toHaveCount(0);
  });

  test("an offer to write the swims again names both pools; writing them makes the week, which says what it replaces, and takes the offer away; Not now takes it away and makes nothing", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-offer`);
    const offer = page.getByTestId("coach-swim-offer");
    await expect(offer).toContainText("written for a 50 m pool");
    const write = offer.getByTestId("coach-swim-offer-write");
    await expect(write).toHaveText("Write the swims for 25 m");
    await until(() => write.click(), () => expect(offer).toHaveCount(0, { timeout: 1_000 }));
    const week = page.getByTestId("coach-layout");
    await expect(week).toBeVisible({ timeout: 8_000 });
    await expect(week.getByTestId("coach-swim-replaces")).toHaveText("Replaces your swim plan for a 50 m pool.");
    await expect(page.getByTestId("coach-swim-offer")).toHaveCount(0);

    await page.goto(`${PREVIEW}?state=swim-offer`);
    const again = page.getByTestId("coach-swim-offer");
    await until(() => again.getByTestId("coach-swim-offer-not-now").click(), () => expect(again).toHaveCount(0, { timeout: 1_000 }));
    await expect(page.getByTestId("coach-layout")).toHaveCount(0);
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

  test("a run or ride is rated with one tap that shows the effort on its row, the rest stay to be rated, and Not now puts them aside", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=effort`);
    const card = page.getByTestId("coach-effort");
    await expect(card).toHaveCount(1);
    const rows = card.getByTestId("coach-effort-row");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("Mon 23 Nov · Run · 48 min");
    await expect(card.locator('button[aria-label^="Effort "]')).toHaveCount(30);
    await expect(card.locator('[aria-pressed="true"]')).toHaveCount(0);

    // Ten chips of a row are in one line in a column this wide.
    const [one, ten] = await Promise.all([card.getByTestId("coach-effort-21000000103-1").boundingBox(), card.getByTestId("coach-effort-21000000103-10").boundingBox()]);
    expect(Math.abs(one!.y - ten!.y)).toBeLessThan(1);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    const seven = card.getByRole("button", { name: "Effort 7 for Monday's run" });
    await until(() => seven.click(), () => expect(card.getByTestId("coach-effort-saved")).toHaveCount(1, { timeout: 1_000 }));
    await expect(rows.first()).toHaveAttribute("data-saved", "7");
    await expect(rows.first().getByTestId("coach-effort-saved")).toHaveText("7");
    await expect(rows.first().locator("button")).toHaveCount(0);
    await expect(rows.nth(1).locator("button")).toHaveCount(10);
    await expect(card.getByTestId("coach-effort-skip")).toBeVisible();

    await card.getByRole("button", { name: "Effort 3 for Saturday's ride" }).click();
    await expect(card.getByTestId("coach-effort-saved")).toHaveCount(2);
    await card.getByTestId("coach-effort-skip").click();
    await expect(card).toHaveCount(0, { timeout: 5_000 });

    // With every row rated there is nothing to put aside.
    await page.goto(`${PREVIEW}?state=effort-one`);
    const single = page.getByTestId("coach-effort");
    await expect(single.getByTestId("coach-effort-row")).toHaveCount(1);
    const six = single.getByRole("button", { name: "Effort 6 for Monday's run" });
    await until(() => six.click(), () => expect(single.getByTestId("coach-effort-saved")).toHaveText("6", { timeout: 1_000 }));
    await expect(single.getByTestId("coach-effort-skip")).toHaveCount(0);
  });

  test("a week that stays as planned has one button, and no changes", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-hold`);
    const card = page.getByTestId("coach-swim-progression");
    await expect(card.getByTestId("coach-swim-progression-verdict")).toContainText("as planned");
    await expect(card.getByTestId("coach-swim-progression-changes")).toHaveCount(0);
    await expect(card.getByTestId("coach-swim-progression-keep")).toHaveCount(0);
    await until(() => card.getByTestId("coach-swim-progression-apply").click(), () => expect(card).toHaveCount(0, { timeout: 2_000 }));
  });

  test("what the week is for sits above the days: the event and the coach's reasons for this week, and nothing else", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-why`);
    const why = page.getByTestId("coach-week-why");
    await expect(why).toBeVisible();
    await expect(why.getByTestId("coach-week-why-title")).toHaveCount(0);
    await expect(why.getByTestId("coach-week-why-objective")).toHaveCount(0);
    await expect(why.getByTestId("coach-week-why-event")).toHaveText("HYROX Mens Doubles Open is this week, Sun 6 Dec");
    await expect(why.getByTestId("coach-layout-reason")).toHaveCount(3);
    await expect(why.getByTestId("coach-layout-reason").first()).toContainText("race is on Sunday");
    await expect(page.getByTestId("coach-week-why-rows")).toHaveCount(0);
    await expect(page.getByTestId("coach-layout-reason")).toHaveCount(3);
    await expect(why).toBeInViewport();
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
    const above = (first: string, second: string) => page.evaluate(([a, b]) => {
      const upper = [...document.querySelectorAll(a!)].at(-1)!.getBoundingClientRect();
      return upper.bottom <= document.querySelector(b!)!.getBoundingClientRect().top + 0.5;
    }, [first, second]);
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

  test("a question on a change has an Answer button that quotes it in the field, and a change that starts later is an outline", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=answer`);
    const card = page.getByTestId("coach-preview");
    await expect(card).toContainText("Outline, 5 Jul to 12 Sep");
    await expect(card.getByTestId("coach-week")).toHaveCount(0);
    await expect(card.getByTestId("coach-outline-band").first()).toBeVisible();
    await until(() => card.getByTestId("coach-preview-answer").click(),
      () => expect(page.getByTestId("coach-quote")).toContainText("Which days can you get to the pool?", { timeout: 1_000 }));
    await expect(page.getByPlaceholder("Your answer")).toBeFocused();
  });

  test("a change that reaches the next block shows it as bars and what lies after it as an outline", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=answer-near`);
    const card = page.getByTestId("coach-preview");
    await expect(card.getByTestId("coach-week")).toHaveCount(6);
    await expect(card).toContainText("Six weeks from");
    await expect(card.getByTestId("coach-outline")).toBeVisible();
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
