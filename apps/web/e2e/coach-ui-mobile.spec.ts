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
  await expect(page.getByTestId("coach-note")).toBeVisible();
}

test.describe("@mobile coach page", () => {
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

  test("answering a question quotes it; the reply becomes a change that can be applied", async ({ page }) => {
    await openReady(page);
    await until(
      () => page.getByTestId("coach-answer").first().click(),
      () => expect(page.getByTestId("coach-quote")).toBeVisible({ timeout: 1_000 }),
    );
    const field = page.getByLabel("Message to your coach");
    await field.fill("A one-off, it was a good week.");
    await field.press("Enter");

    await expect(page.getByTestId("coach-quote")).toHaveCount(0);
    const preview = page.getByTestId("coach-preview");
    await expect(preview).toBeVisible();
    await page.getByTestId("coach-apply").click();
    await expect(preview).toHaveAttribute("data-status", "applied");
    await expect(page.getByTestId("coach-apply")).toHaveCount(0);

    const undo = page.getByTestId("coach-undo");
    await expect(undo).toBeVisible();
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await undo.click();
    await expect(preview).toHaveAttribute("data-status", "undone");
    await expect(page.getByTestId("coach-undo")).toHaveCount(0);
    await expect(page.getByTestId("coach-undone")).toBeVisible();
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

  test("tapping a phase of the season says what it is for", async ({ page }) => {
    await openReady(page);
    const bands = page.getByRole("group", { name: "Phases of the season" }).getByRole("button");
    await bands.nth(2).scrollIntoViewIfNeeded();
    await until(
      () => bands.nth(2).click({ force: true }),
      () => expect(bands.nth(2)).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 }),
    );
    await expect(bands.nth(0)).toHaveAttribute("aria-pressed", "false");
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
    await expect(page.getByTestId("coach-layout-written")).toHaveText(["Added to your plan: 3 workouts", "Not in your plan: 2 runs, 1 swim"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("an accepted week can be planned again: the new layout replaces it until it is answered", async ({ page }) => {
    await page.goto(`${PREVIEW}?state=week-accepted`);
    const layout = page.getByTestId("coach-layout");
    await expect(layout).toHaveAttribute("data-status", "accepted");
    const plan = page.getByTestId("coach-plan");
    await expect(plan).toContainText("Plan again");
    await plan.scrollIntoViewIfNeeded();
    await until(() => plan.click(), () => expect(layout).toHaveAttribute("data-status", "open", { timeout: 4_000 }));
    await expect(layout).toHaveCount(1);
    await expect(page.getByTestId("coach-plan")).toHaveCount(0);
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
