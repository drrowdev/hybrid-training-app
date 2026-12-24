import { test, expect, type Page } from "@playwright/test";

/**
 * The coach page on a phone: what the athlete does there, and that it can be done with a thumb. Driven against the `/dev/coach-preview` fixture, which needs no
 * database, auth or model, so it runs anywhere.
 */

const PREVIEW = "/dev/coach-preview";

/** Run `act` until `done` holds: a tap that lands before the page hydrates is swallowed, and these taps are safe to repeat. */
async function until(act: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await act();
    await done();
  }).toPass({ timeout: 15_000 });
}

async function openReady(page: Page) {
  await page.goto(`${PREVIEW}?state=ready`);
  await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByTestId("coach-note")).toBeVisible();
}

test.describe("@mobile coach page", () => {
  test("a reply respects the reader’s position and stays above the composer when they return", async ({ page }) => {
    await openReady(page);
    const viewport = page.getByTestId("coach-viewport");
    const field = page.getByLabel("Message to your coach");
    await field.fill("I am travelling next week.");
    await field.press("Enter");
    await expect(page.getByRole("status", { name: "Writing" })).toBeVisible();
    await viewport.evaluate((node) => node.scrollTop = 0);
    const jump = page.getByTestId("coach-jump-latest");
    await expect(jump).toBeVisible();
    await expect(page.getByTestId("coach-preview")).toBeAttached();
    expect(await viewport.evaluate((node) => node.scrollTop)).toBe(0);
    await jump.tap();
    await expect(jump).toBeHidden();
    const bottom = await viewport.evaluate((node) => node.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual((await page.getByTestId("coach-composer").boundingBox())!.y);
    await expect(page.getByTestId("coach-apply")).toBeInViewport();
  });

  test("discussion and revision share one input and keep the proposal available", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=revision`);
    const card = page.getByTestId("coach-preview");
    const warning = card.locator('[data-tone="warn"]');
    await expect(warning).toHaveText([/swim/i]);
    await expect(warning).toBeVisible();
    await expect(card).not.toContainText("Friday’s ride takes the second pool slot.");
    await expect(card.getByTestId("coach-apply")).toBeVisible();
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await expect(card.locator("details")).toHaveCount(0);
    await card.getByRole("button", { name: "By week" }).click();
    await expect(card.locator("tbody")).toHaveCount(4);
    await card.getByRole("button", { name: "Show totals" }).click();
    await expect(card.locator("tbody")).toHaveCount(1);
    const discuss = card.getByRole("button", { name: "Discuss" });
    await discuss.tap();
    const field = page.getByTestId("coach-composer").getByRole("textbox");
    await expect(field).toBeFocused();
    await expect(page.getByTestId("coach-ask")).toHaveAttribute("aria-pressed", "true");
    await field.fill("Why Friday?");
    await field.press("Enter");
    const messages = page.getByTestId("coach-thread").locator(":scope > *");
    await expect(messages.last()).toContainText("Friday morning");
    await expect(messages.nth(-2)).toContainText("Why Friday?");
    await expect(messages.last()).toBeInViewport();
    await expect(card).toHaveAttribute("data-status", "open");
    await discuss.tap();
    await page.getByTestId("coach-request-changes").tap();
    await field.fill("Keep the longer swim.");
    await field.press("Enter");
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("coach-preview-revision"))).toContain("Keep the longer swim.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("a long proposal shows the scheduling conflict but keeps planner diagnostics out of details", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=long-revision`);
    const card = page.getByTestId("coach-preview");
    await expect(card.getByRole("table")).toBeInViewport();
    await expect(card.locator('[data-tone="warn"]')).toHaveText([/swim/i]);
    await expect(card).not.toContainText("Friday’s ride takes the second pool slot.");
    await expect(card.locator("details[open]")).toHaveCount(0);
    const details = card.locator("details");
    await expect(details).toHaveCount(4);
    await expect(card.locator("summary")).toContainText(["Training assessment", "Weekly decisions"]);
    for (const item of await details.all()) {
      const toggle = item.locator("summary");
      await toggle.press("Enter");
      await expect(item.locator("p").first()).toBeVisible();
      expect(await item.locator("p,li").count()).toBeGreaterThan(1);
      expect(await item.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await toggle.click();
    }
    await expect(card.getByTestId("coach-apply")).toBeEnabled();
  });

  test("a long assessment keeps the decision and question visible while its detail expands", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=long-review`);
    const sections = page.getByTestId("coach-page").locator("section:has(> h3)");
    await expect(sections.nth(0).locator("h3")).toHaveText("Recommendation");
    await expect(sections.nth(1).locator("h3")).toHaveText("Question");
    const detail = sections.locator("details").first();
    const toggle = detail.locator("summary");
    const list = detail.getByRole("list");
    await expect(toggle).toBeVisible();
    await expect(list).toBeHidden();
    await toggle.press("Enter");
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await toggle.click();
    await expect(list).toBeHidden();
  });

  test("the Coach tab sits between Programs and Stats, and the composer stays above the tab bar", async ({ page }) => {
    await openReady(page);
    const tabs = page.getByTestId("bottom-tabbar").locator("a");
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(2)).toHaveAttribute("data-testid", "bottomtab-coach");
    await expect(tabs.nth(2).getByTestId("coach-unread-dot")).toBeVisible();

    await expect(async () => {
      const composer = await page.getByTestId("coach-composer").boundingBox();
      const bar = await page.getByTestId("bottom-tabbar").boundingBox();
      expect(composer && bar && composer.y + composer.height <= bar.y).toBe(true);
    }).toPass({ timeout: 5_000 });
  });

  test("answers the weekly questions together without a separate note for each", async ({ page }) => {
    await openReady(page);
    const fields = page.getByTestId("coach-note").locator("textarea");
    await until(() => page.getByRole("button", { name: "Answer together" }).click(), () => expect(fields).toHaveCount(2, { timeout: 1000 }));
    await fields.nth(0).fill("A one-off appointment.");
    await fields.nth(1).fill("Normal hours next week.");
    expect(await page.evaluate(() => sessionStorage.getItem("coach-preview-answers"))).toBeNull();
    await page.getByRole("button", { name: "Send answers", exact: true }).click();
    await expect(fields).toHaveCount(0);
    const sent = await page.evaluate(() => JSON.parse(sessionStorage.getItem("coach-preview-answers")!));
    expect(sent.answers).toEqual([{ questionId: "q1", text: "A one-off appointment." }, { questionId: "q2", text: "Normal hours next week." }]);
    await expect(page.getByTestId("coach-preview")).toHaveCount(0);
  });

  test("keeps every check-in answer after a send failure", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=check-in-error`);
    const fields = page.getByTestId("coach-note").locator("textarea");
    await until(() => page.getByRole("button", { name: "Answer together" }).click(), () => expect(fields).toHaveCount(2, { timeout: 1000 }));
    await fields.nth(0).fill("A one-off appointment.");
    await fields.nth(1).fill("Normal hours next week.");
    await page.getByRole("button", { name: "Send answers", exact: true }).click();
    await expect(page.getByTestId("coach-note").getByRole("alert")).toBeVisible();
    await expect(fields.nth(0)).toHaveValue("A one-off appointment.");
    await expect(fields.nth(1)).toHaveValue("Normal hours next week.");
    await page.getByRole("button", { name: "Send answers", exact: true }).click();
    await expect(fields).toHaveCount(0);
  });

  test("retains the request and stale plan while a replacement is reviewed", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=stale-plan`);
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    const stale = page.getByTestId("coach-preview").filter({ has: page.getByRole("button", { name: "Review again" }) });
    await expect(stale).toBeVisible();
    await expect(stale.getByTestId("coach-apply")).toHaveCount(0);
    await page.getByRole("button", { name: "Review again" }).click();
    await expect(page.getByTestId("coach-preview")).toHaveCount(2);
    await expect(page.getByText("Build triathlon fitness after the spring race, with two strength sessions each week.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("coach-preview").filter({ hasText: "Proposed training plan" }).getByTestId("coach-apply")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("sends edits from the proposal card and shows a replacement to review", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=stale-plan`);
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    const stale = page.getByTestId("coach-preview").filter({ has: page.getByRole("button", { name: "Review again" }) });
    const update = stale.getByRole("button", { name: "Update proposal" });
    await expect(update).toBeDisabled();
    await stale.getByRole("textbox", { name: "Tell the coach what to change" }).fill("Make the first block eight weeks.");
    await update.click();
    const replacement = page.getByTestId("coach-preview").filter({ hasText: "Updated training plan" });
    await expect(replacement.getByTestId("coach-apply")).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("coach-preview-revision")!)))
      .toEqual({ proposalId: "stale-fitness", revision: "Make the first block eight weeks." });
    await expect(page.getByRole("button", { name: "Review again" })).toHaveCount(0);
  });

  test("an accepted change can still be undone", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=answer-near`);
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    const preview = page.getByTestId("coach-preview");
    await page.getByTestId("coach-apply").click();
    await expect(preview).toHaveAttribute("data-status", "applied");
    const undo = page.getByTestId("coach-undo");
    await expect(undo).toBeVisible();
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await undo.click();
    await expect(preview).toHaveAttribute("data-status", "undone");
  });

  test("a told workout can be changed before it is saved, with fields and buttons a thumb can hit", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=log`);
    const card = page.getByTestId("coach-log");
    await expect(card).toBeVisible();
    await until(
      () => page.getByTestId("coach-log-edit").click(),
      () => expect(page.getByTestId("coach-log-form")).toBeVisible({ timeout: 1_000 }),
    );
    await expect(page.getByTestId("coach-log-save")).toHaveCount(0);
    for (const control of [...(await page.getByTestId("coach-log-field").all()), ...(await card.getByRole("button").all()), page.getByTestId("coach-log-day")]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByRole("spinbutton", { name: /set 1, reps/ }).first().fill("8");
    await page.getByRole("button", { name: /^Remove Dumbbell walking lunge$/ }).click();
    await page.getByTestId("coach-log-done").click();
    await expect(page.getByTestId("coach-log-form")).toHaveCount(0);
    await expect(card).toContainText("8, 2 \u00d7 5 \u00b7 100 kg");
    await expect(page.getByTestId("coach-log-row")).toHaveCount(5);
    await expect(page.getByTestId("coach-log-save")).toBeVisible();

    await page.getByTestId("coach-log-edit").click();
    await page.getByRole("spinbutton", { name: /set 1, reps/ }).first().fill("501");
    await page.getByTestId("coach-log-done").click();
    await expect(page.getByTestId("coach-log-form")).toBeVisible();
    await page.getByTestId("coach-log-cancel").click();
    await expect(card).toContainText("8, 2 \u00d7 5 \u00b7 100 kg");
  });

  test("a change the plan cannot carry offers no Apply", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=blocked`);
    await expect(page.getByTestId("coach-preview")).toBeVisible();
    await expect(page.getByTestId("coach-apply")).toHaveCount(0);
    await page.getByTestId("coach-not-now").click();
    await expect(page.getByTestId("coach-preview")).toHaveAttribute("data-status", "dismissed");
  });

  test("with the coach off, the field is off and Settings is one tap away", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=off`);
    await expect(page.getByLabel("Message to your coach")).toBeDisabled();
    await expect(page.getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/app/settings");
    await expect(page.getByRole("switch")).toHaveCount(0);
  });

  test("the Coach view opens from its card as a sheet, a day is touched to see what it holds, and Escape puts it away", async ({ page }) => {
    await openReady(page);
    const card = page.getByRole("button", { name: "Overview", exact: true });
    const dialog = page.getByTestId("coach-overview-dialog");
    await card.scrollIntoViewIfNeeded();
    await until(() => card.click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    const box = (await dialog.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(374);
    await expect(dialog.getByRole("tab")).toHaveCount(4);
    for (const control of await dialog.getByRole("tab").all()) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect((await dialog.getByRole("button", { name: "Close" }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);

    const wednesday = dialog.getByRole("button", { name: "Wed 25 Nov" });
    await wednesday.click();
    await expect(wednesday).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator('[aria-live="polite"]').filter({ hasText: "Wed 25 Nov" })).toContainText("Running");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
  });

  test("a change saved in the Coach view is told at the foot of the sheet, within the screen, and every button in it can be hit with a thumb", async ({ page }) => {
    await openReady(page);
    const card = page.getByRole("button", { name: "Overview", exact: true });
    const dialog = page.getByTestId("coach-overview-dialog");
    await card.scrollIntoViewIfNeeded();
    await until(() => card.click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    await dialog.getByRole("tab", { name: "About you" }).click();
    const change = dialog.getByRole("button", { name: "Change pool" });
    await change.scrollIntoViewIfNeeded();
    await change.click();
    const form = dialog.getByRole("form", { name: "Pool" });
    await form.getByRole("button", { name: "50 m" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    const report = dialog.getByTestId("change-report");
    await expect(report).toContainText("Saved");
    await expect(dialog).toBeVisible();
    const view = page.viewportSize()!;
    const at = (await report.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(view.width);
    expect(at.y + at.height).toBeLessThanOrEqual(view.height);
    for (const button of await report.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("a bar of a trend names its week when it is tapped, and the tip goes when it is tapped again", async ({ page }) => {
    await openReady(page);
    const dialog = page.getByTestId("coach-overview-dialog");
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    const bar = dialog.locator('[role="img"][aria-label^="16 Nov"]').first();
    await bar.scrollIntoViewIfNeeded();
    await until(() => bar.click(), () => expect(dialog.getByRole("tooltip")).toContainText("16 Nov – 22 Nov", { timeout: 1_000 }));
  });

  test("the cycling chart labels this week's two rides rather than the previous week's zero", async ({ page }) => {
    await openReady(page);
    const dialog = page.getByTestId("coach-overview-dialog");
    await expect(page.getByRole("button", { name: "Overview", exact: true })).toBeVisible();
    await until(() => page.getByTestId("coach-overview").click(), () => expect(dialog).toBeVisible({ timeout: 1_000 }));
    const cycling = dialog.getByRole("heading", { name: "Cycling", exact: true }).locator("..");
    await cycling.scrollIntoViewIfNeeded();
    await expect(cycling.locator("svg text").filter({ hasText: /^37\.5 km$/ })).toBeVisible();
    await expect(cycling.locator("svg text").filter({ hasText: /^0 km$/ })).toHaveCount(0);
    const current = cycling.getByRole("img", { name: /\(this week\)/ });
    await current.tap();
    await expect(dialog.getByRole("tooltip")).toContainText("37.5 km so far");
    await current.tap();
    await expect(dialog.getByRole("tooltip")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("dismissing the suggestion collapses it and takes it out of the tab order", async ({ page }) => {
    await openReady(page);
    const dismiss = page.getByTestId("coach-dismiss-suggestion");
    await dismiss.scrollIntoViewIfNeeded();
    await until(
      () => dismiss.click(),
      () => expect(page.locator('section[data-gone="true"]')).toHaveCount(1, { timeout: 1_000 }),
    );
    await expect(page.locator('section[data-gone="true"]')).toHaveAttribute("inert", "");
    await expect(page.locator(":focus")).toHaveAttribute("data-testid", "coach-note");
  });

  test("Accept and Not now stay in reach from the head of the week down to its days, above the composer and the tab bar, and nothing runs off the side", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week`);
    const card = page.getByTestId("coach-layout");
    await expect(card).toBeVisible();
    const reach = async () => {
      await expect(async () => {
        const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
        const composer = (await page.getByTestId("coach-composer").boundingBox())!;
        for (const id of ["coach-layout-accept", "coach-layout-not-now"]) {
          const box = (await page.getByTestId(id).boundingBox())!;
          expect(box.y, id).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height, id).toBeLessThanOrEqual(Math.min(bar.y, composer.y));
          expect(box.height, id).toBeGreaterThanOrEqual(43.5);
          // Nothing lies over it.
          expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("[data-testid]")?.getAttribute("data-testid"), [box.x + box.width / 2, box.y + box.height / 2]), id).toBe(id);
        }
      }).toPass({ timeout: 5_000 });
    };
    await card.evaluate((node) => node.scrollIntoView({ block: "start" }));
    await reach();
    // The buttons stay with the athlete on the way down to the last day.
    await card.getByTestId("coach-layout-day").last().evaluate((node) => node.scrollIntoView({ block: "center" }));
    await reach();
    expect(await page.evaluate(() => {
      const edge = document.querySelector<HTMLElement>('[data-testid="coach-layout"]')!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('[data-testid="coach-layout"] *')].filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.right > edge.right + 0.5 || box.left < edge.left - 0.5);
      }).length;
    })).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("a week that asks first shows what it replaces and what is already planned, and adds the week when confirmed", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-review`);
    const accept = page.getByTestId("coach-layout-accept");
    await accept.scrollIntoViewIfNeeded();
    await until(() => accept.click(), () => expect(page.getByTestId("coach-layout-review")).toBeVisible({ timeout: 1_500 }));
    await expect(page.getByTestId("coach-layout-replaces")).toHaveText("This replaces your current program, Hybrid block.");
    await expect(page.getByTestId("coach-layout-overlap")).toHaveCount(1);
    await expect(page.getByTestId("coach-layout-accept")).toHaveCount(0);
    for (const control of [page.getByTestId("coach-layout-confirm"), page.getByTestId("coach-layout-cancel")]) {
      const box = await control.boundingBox();
      expect(box && box.height >= 43.5 && box.width >= 43.5).toBe(true);
    }
    // Cancel leaves the week open and asks again on the next Accept.
    await page.getByTestId("coach-layout-cancel").click();
    await expect(page.getByTestId("coach-layout-review")).toHaveCount(0);
    await expect(page.getByTestId("coach-layout-accept")).toBeVisible();
    await page.getByTestId("coach-layout-accept").click();
    await expect(page.getByTestId("coach-layout-review")).toBeVisible();
    await page.getByTestId("coach-layout-confirm").click();
    await expect(page.getByTestId("coach-layout")).toHaveAttribute("data-status", "accepted");
    await expect(page.getByTestId("coach-layout-place")).toHaveCount(0);
    await expect(page.getByTestId("coach-layout-schedule-link")).toHaveAttribute("href", "/app/plan");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("an accepted week can be planned again: the new layout replaces it until it is answered", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-accepted`);
    const layout = page.getByTestId("coach-layout");
    await expect(layout).toHaveAttribute("data-status", "accepted");
    await page.getByTestId("coach-actions").click();
    const plan = page.getByTestId("coach-plan");
    await expect(plan).toBeEnabled();
    await plan.scrollIntoViewIfNeeded();
    await until(() => plan.click(), () => expect(layout).toHaveAttribute("data-status", "open", { timeout: 4_000 }));
    await expect(layout).toHaveCount(1);
    await expect(page.getByTestId("coach-plan")).toHaveCount(0);
  });

  test("an accepted week can be removed from the schedule: the button can be hit, and the week is offered again", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-accepted`);
    const layout = page.getByTestId("coach-layout");
    await expect(layout).toHaveAttribute("data-status", "accepted");
    const undo = page.getByTestId("coach-layout-undo");
    await undo.scrollIntoViewIfNeeded();
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await until(() => undo.click(), () => expect(layout).toHaveAttribute("data-status", "open", { timeout: 4_000 }));
    await expect(page.getByTestId("coach-layout-undo")).toHaveCount(0);
    await expect(page.getByTestId("coach-layout-accept")).toBeVisible();
  });

  test("an accepted swim plan can be removed from the calendar: the button can be hit, and the plan is offered again", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-accepted`);
    const card = page.getByTestId("coach-swim");
    await expect(card).toHaveAttribute("data-status", "accepted");
    const undo = page.getByTestId("coach-swim-undo");
    await undo.scrollIntoViewIfNeeded();
    await expect(undo).toHaveText("Remove plan");
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect(await faults(page, "coach-swim")).toEqual([]);
    await until(() => undo.click(), () => expect(card).toHaveAttribute("data-status", "open", { timeout: 4_000 }));
    await expect(page.getByTestId("coach-swim-undo")).toHaveCount(0);
    await expect(page.getByTestId("coach-swim-accept")).toBeVisible();
  });

  /** What of a card is off its edge or too small to hit, measured in the page. */
  const faults = (page: Page, testid: string) =>
    page.evaluate((id) => {
      const card = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      const edge = card.getBoundingClientRect();
      const found: string[] = [];
      card.querySelectorAll<HTMLElement>("*").forEach((node) => {
        const box = node.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;
        if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) found.push(`outside ${node.tagName} ${node.getAttribute("data-testid") ?? node.textContent?.slice(0, 20)}`);
        if (node.tagName === "BUTTON" && (box.height < 43.5 || box.width < 43.5)) found.push(`small ${node.getAttribute("data-testid") ?? node.textContent?.slice(0, 20)} ${Math.round(box.width)}x${Math.round(box.height)}`);
      });
      if (card.scrollWidth > card.clientWidth) found.push(`scrolls ${card.scrollWidth}>${card.clientWidth}`);
      return found;
    }, testid);

  test("a swim plan reads on a phone: nothing runs off the side, every control can be hit, and Accept and Not now sit above the composer and the tab bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim`);
    const card = page.getByTestId("coach-swim");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("coach-swim-fact")).toHaveCount(5);
    // The first week only is in view, so the card is short; open everything for the widest it gets.
    await expect(card.locator('[data-testid="coach-swim-day"]:visible')).toHaveCount(2);
    for (const open of [false, true]) {
      if (open) {
        const all = card.getByTestId("coach-swim-toggle-all");
        await until(() => all.click(), () => expect(card.locator('[data-testid="coach-swim-lines"]:visible')).toHaveCount(7, { timeout: 1_000 }));
      }
      await expect(async () => {
        expect(await faults(page, "coach-swim")).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      }).toPass({ timeout: 5_000 });
      if (open) await card.getByTestId("coach-swim-toggle-all").click();
    }

    const accept = card.getByTestId("coach-swim-accept");
    const notNow = card.getByTestId("coach-swim-not-now");
    await accept.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await expect(async () => {
      const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      for (const button of [accept, notNow]) {
        const box = (await button.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(Math.min(bar.y, composer.y));
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    }).toPass({ timeout: 5_000 });

    await until(() => accept.click(), () => expect(card).toHaveAttribute("data-status", "accepted", { timeout: 2_500 }));
    await expect(accept).toHaveCount(0);
  });

  test("a watch swim card reads on a phone: nothing runs off the side, the effort and both buttons can be hit with a thumb, and the buttons sit above the composer and the tab bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-result`);
    const card = page.getByTestId("coach-swim-result").first();
    await expect(card).toBeVisible();
    await expect(async () => {
      expect(await page.evaluate(() => {
        const found: string[] = [];
        for (const node of document.querySelectorAll<HTMLElement>('[data-testid="coach-swim-result"]')) {
          const edge = node.getBoundingClientRect();
          node.querySelectorAll<HTMLElement>("*").forEach((child) => {
            const box = child.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) return;
            if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) found.push(`outside ${child.tagName} ${child.getAttribute("data-testid") ?? child.textContent?.slice(0, 20)}`);
            if (child.tagName === "BUTTON" && (box.height < 43.5 || box.width < 43.5)) found.push(`small ${child.getAttribute("data-testid")} ${Math.round(box.width)}x${Math.round(box.height)}`);
          });
          if (node.scrollWidth > node.clientWidth) found.push(`scrolls ${node.scrollWidth}>${node.clientWidth}`);
        }
        return found;
      })).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });

    const record = card.getByTestId("coach-swim-result-record");
    const skip = card.getByTestId("coach-swim-result-skip");
    await record.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await expect(async () => {
      const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      for (const button of [record, skip]) {
        const box = (await button.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(Math.min(bar.y, composer.y));
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    }).toPass({ timeout: 5_000 });

    const seven = card.getByTestId("coach-swim-effort-7");
    await until(() => seven.click(), () => expect(seven).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await record.click();
    await expect(page.getByTestId("coach-swim-result")).toHaveCount(1, { timeout: 5_000 });
  });

  test("the week's swims card reads on a phone: nothing runs off the side, the effort and the buttons can be hit with a thumb and sit above the composer and the tab bar, in both of its states", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-effort`);
    const card = page.getByTestId("coach-swim-progression");
    await expect(card).toBeVisible();
    await expect(async () => {
      expect(await faults(page, "coach-swim-progression")).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });

    const above = async (...buttons: ReturnType<Page["getByTestId"]>[]) => {
      await buttons[0]!.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await expect(async () => {
        const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
        const composer = (await page.getByTestId("coach-composer").boundingBox())!;
        for (const button of buttons) {
          const box = (await button.boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual(Math.min(bar.y, composer.y));
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
        }
      }).toPass({ timeout: 5_000 });
    };
    await above(card.getByTestId("coach-swim-progression-save"), card.getByTestId("coach-swim-progression-skip"));

    const seven = card.getByTestId("coach-swim-progression-effort-7");
    await until(() => seven.click(), () => expect(seven).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await card.getByTestId("coach-swim-progression-save").click();
    await expect(card).toHaveAttribute("data-kind", "proposal", { timeout: 5_000 });
    await expect(async () => {
      expect(await faults(page, "coach-swim-progression")).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
    await above(card.getByTestId("coach-swim-progression-apply"), card.getByTestId("coach-swim-progression-keep"));
    await card.getByTestId("coach-swim-progression-apply").click();
    await expect(card).toHaveCount(0, { timeout: 5_000 });
  });

  test("the effort card reads on a phone: nothing runs off the side, every chip and Not now can be hit with a thumb, a tap saves on its row, and Not now sits above the composer and the tab bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=effort`);
    const card = page.getByTestId("coach-effort");
    await expect(card).toBeVisible();
    await expect(async () => {
      expect(await faults(page, "coach-effort")).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
    await expect(card.locator('button[aria-label^="Effort "]')).toHaveCount(30);

    // The ten chips of a row are in two lines of five.
    const [one, five, six] = await Promise.all(["1", "5", "6"].map((rpe) => card.getByTestId(`coach-effort-21000000103-${rpe}`).boundingBox()));
    expect(Math.abs(one!.y - five!.y)).toBeLessThan(1);
    expect(six!.y).toBeGreaterThan(one!.y + one!.height - 1);

    const skip = card.getByTestId("coach-effort-skip");
    await skip.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await expect(async () => {
      const bar = (await page.getByTestId("bottom-tabbar").boundingBox())!;
      const composer = (await page.getByTestId("coach-composer").boundingBox())!;
      const box = (await skip.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(Math.min(bar.y, composer.y));
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }).toPass({ timeout: 5_000 });

    const seven = card.getByRole("button", { name: "Effort 7 for Monday's run" });
    await until(() => seven.click(), () => expect(card.getByTestId("coach-effort-saved")).toHaveCount(1, { timeout: 1_000 }));
    await expect(card.getByTestId("coach-effort-saved")).toHaveText("7");
    await expect(async () => {
      expect(await faults(page, "coach-effort")).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
    await skip.click();
    await expect(card).toHaveCount(0, { timeout: 5_000 });
  });

  test("the block of a week reads on a phone: its weeks wrap and nothing runs off the side of the card or the page", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-block`);
    const block = page.getByTestId("coach-layout-block");
    await block.scrollIntoViewIfNeeded();
    await expect(block).toBeVisible();
    await expect(async () => {
      expect(await page.evaluate(() => {
        const found: string[] = [];
        const section = document.querySelector<HTMLElement>('[data-testid="coach-layout-block"]')!;
        const edge = section.getBoundingClientRect();
        section.querySelectorAll<HTMLElement>("*").forEach((node) => {
          const box = node.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return;
          if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) found.push(`outside ${node.tagName} ${node.getAttribute("data-testid") ?? node.textContent?.slice(0, 20)}`);
        });
        if (section.scrollWidth > section.clientWidth) found.push(`scrolls ${section.scrollWidth}>${section.clientWidth}`);
        return found;
      })).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
  });

  test("a change that reaches the next block reads on a phone: the bars and the outline stay within the card and the page, and the question's Answer button can be hit with a thumb", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=answer-near`);
    const card = page.getByTestId("coach-preview");
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByTestId("coach-week")).toHaveCount(6);
    await expect(card.getByTestId("coach-outline")).toBeVisible();
    await expect(async () => {
      const outside = await page.evaluate(() => {
        const section = document.querySelector<HTMLElement>('[data-testid="coach-preview"]')!;
        const edge = section.getBoundingClientRect();
        const found: string[] = [];
        section.querySelectorAll<HTMLElement>("*").forEach((node) => {
          const box = node.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return;
          if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) found.push(`${node.tagName} ${node.textContent?.slice(0, 12)}`);
        });
        return found;
      });
      expect(outside).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
    const answer = await card.getByTestId("coach-preview-answer").boundingBox();
    expect(answer!.height).toBeGreaterThanOrEqual(44);
  });

  test("what the week is for reads on a phone: nothing runs off the side of the section or the page", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-why`);
    const why = page.getByTestId("coach-week-why");
    await why.scrollIntoViewIfNeeded();
    await expect(why).toBeVisible();
    await expect(why.getByTestId("coach-week-why-title")).toHaveCount(0);
    await expect(why.getByTestId("coach-layout-reason")).toHaveCount(3);
    await expect(async () => {
      expect(await page.evaluate(() => {
        const found: string[] = [];
        const section = document.querySelector<HTMLElement>('[data-testid="coach-week-why"]')!;
        const edge = section.getBoundingClientRect();
        section.querySelectorAll<HTMLElement>("*").forEach((node) => {
          const box = node.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return;
          if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) found.push(`outside ${node.tagName} ${node.getAttribute("data-testid") ?? node.textContent?.slice(0, 20)}`);
        });
        if (section.scrollWidth > section.clientWidth) found.push(`scrolls ${section.scrollWidth}>${section.clientWidth}`);
        return found;
      })).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });
  });

  test("the questions about how they swim are one form that can be filled with a thumb: nothing is sent until each has an answer, and sending takes the card away", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-ask`);
    const ask = page.getByTestId("coach-swim-ask");
    await expect(ask).toBeVisible();
    await expect(ask.getByTestId("coach-swim-field")).toHaveCount(4);
    await expect(async () => expect(await faults(page, "coach-swim-ask")).toEqual([])).toPass({ timeout: 5_000 });
    const send = ask.getByTestId("coach-swim-send");
    await expect(send).toBeDisabled();
    const chip = (name: string) => ask.getByRole("button", { name, exact: true });
    await until(() => chip("Freestyle").click(), () => expect(chip("Freestyle")).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }));
    await chip("Freestyle").click();
    await chip("Breaststroke").click();
    await ask.getByTestId("coach-swim-distance").fill("16");
    await chip("lengths").click();
    await chip("Regular").click();
    // Everything but the equipment is answered, so there is nothing to send yet.
    await expect(send).toBeDisabled();
    await chip("Fins").click();
    await expect(send).toBeEnabled();
    await chip("None").click();
    await expect(chip("Fins")).toHaveAttribute("aria-pressed", "false");
    await expect(send).toBeEnabled();
    await expect(async () => expect(await faults(page, "coach-swim-ask")).toEqual([])).toPass({ timeout: 5_000 });
    await until(() => send.click(), () => expect(ask).toHaveCount(0, { timeout: 1_000 }));
  });

  test("the offer to write the swims again reads on a phone: nothing runs off the side, and both buttons can be hit with a thumb above the composer and the tab bar", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=swim-offer`);
    const offer = page.getByTestId("coach-swim-offer");
    await expect(offer).toBeVisible();
    await expect(async () => expect(await faults(page, "coach-swim-offer")).toEqual([])).toPass({ timeout: 5_000 });
    for (const id of ["coach-swim-offer-write", "coach-swim-offer-not-now"]) {
      const button = offer.getByTestId(id);
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
  });

  test("weekly actions fit in the phone menu and the resulting week holds the swim plan", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${PREVIEW}?state=plan-swim`);
    await page.getByTestId("coach-actions").click();
    const ids = ["coach-plan", "coach-write"];
    await expect(async () => {
      const boxes = await Promise.all(ids.map((id) => page.getByTestId(id).boundingBox()));
      expect(boxes.every((box) => box !== null)).toBe(true);
      const row = boxes as NonNullable<(typeof boxes)[number]>[];
      for (const box of row) {
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(360);
      }
      row.slice(1).forEach((box, i) => expect(box.y).toBeGreaterThanOrEqual(row[i]!.y + row[i]!.height));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5_000 });

    const plan = page.getByTestId("coach-plan");
    await until(() => plan.click(), () => expect(plan).toBeDisabled({ timeout: 1_000 }));
    const week = page.getByTestId("coach-layout");
    await expect(week).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId("coach-swim")).toHaveCount(0);
    const toggle = week.getByTestId("coach-layout-swim-plan-toggle");
    await toggle.scrollIntoViewIfNeeded();
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await toggle.click();
    await expect(week.getByTestId("coach-layout-swim-plan-body")).toBeVisible();
    await expect(async () => expect(await faults(page, "coach-layout-swim-plan")).toEqual([])).toPass({ timeout: 5_000 });
  });

  test("the page does not scroll sideways, and every control meets the 44px touch floor", async ({ page }) => {
    await openReady(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const small = await page.evaluate(() => {
      const found: string[] = [];
      document.querySelectorAll<HTMLElement>('[data-testid="coach-page"] button, [data-testid="coach-page"] textarea').forEach((node) => {
        if (node.closest('[role="group"]')) return; // the phase bands carry a taller touch area than they draw
        const { width, height } = node.getBoundingClientRect();
        if (width > 0 && height > 0 && (height < 43.5 || width < 43.5)) found.push(`${node.tagName} ${node.getAttribute("data-testid") ?? node.textContent?.slice(0, 20)} ${Math.round(width)}x${Math.round(height)}`);
      });
      return found;
    });
    expect(small).toEqual([]);
  });
});
