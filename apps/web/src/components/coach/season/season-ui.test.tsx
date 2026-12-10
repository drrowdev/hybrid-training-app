import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { seasonFixture } from "@/app/dev/season-preview/fixtures";
import { SeasonPage } from "./SeasonPage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/app/coach/season" }));

describe("the season page", () => {
  const html = (over: Parameters<typeof seasonFixture>[0] = {}) => renderToStaticMarkup(<SeasonPage model={seasonFixture(over)} />);
  const count = (text: string, part: string) => text.split(part).length - 1;

  it("has the season with a column for each week, the races and the field to tell the coach", () => {
    const page = html();
    expect(count(page, 'data-testid="season-chart"')).toBe(1);
    expect(count(page, "Week of ")).toBeGreaterThanOrEqual(31);
    expect(page).toContain("HYROX Open");
    expect(page).toContain('placeholder="Tell the coach what to change"');
  });

  it("quotes what they said only when they said it, and always says where the coach is in the season", () => {
    expect(html()).toContain("HYROX first until April");
    const quiet = html({ said: null });
    expect(quiet).not.toContain("You said");
    expect(quiet).toContain("Now: Build 1");
  });

  it("says what was never told, and what each told thing rests on, in the details", () => {
    const page = html();
    expect(page).toContain("Not told");
    expect(page).toContain("Planned at 8 h");
    expect(page).toContain("You told it · 4 Dec");
    expect(html({ details: [] })).not.toContain("Not told");
  });

  it("has the field off when the coach is", () => {
    expect(html({ enabled: false })).toMatch(/<textarea[^>]*disabled/);
    expect(html()).not.toMatch(/<textarea[^>]*disabled/);
  });

  it("lets them change what a form can set exactly, and nothing with the coach off", () => {
    const page = html();
    for (const control of ['aria-label="Change pool"', 'aria-label="Add weekly time"', 'aria-label="Remove away: 24 Dec – 31 Dec"', 'aria-label="Change away: 24 Dec – 31 Dec"', 'aria-label="Remove HYROX Open"', 'aria-label="Healed left knee strain: Moderate"', 'aria-label="Remove note: Nothing before 7 on weekdays"', ">Add a race<", ">Add days away<", ">Add a session limit<", ">Add a regular session<", ">Add a class<", ">Add a sport<", ">Add a note<"]) expect(page, control).toContain(control);
    // No form is open until they ask for one.
    expect(page).not.toMatch(/<form[^>]*aria-label="(Pool|Weekly time|Race|Days away|Session length|Runs|Regular session|Class|Sport|Injury|About you|Note)"/);
    const off = html({ enabled: false });
    for (const control of ["Change pool", "Add weekly time", "Remove", "Healed", "Add a race", "Add days away", "Add a note"]) expect(off, control).not.toContain(control);
    expect(off).toContain("HYROX Open");
  });

  it("lists the sports with the stance they asked for beside it, and nothing beside the ones they did not, and marks one the plan does not build", () => {
    const page = html();
    expect(count(page, 'data-testid="season-sports"')).toBe(1);
    expect(page).toContain("Build");
    expect(page).toContain("Maintain");
    expect(page).toMatch(/data-stance="build"/);
    expect(page).toMatch(/data-stance="none"/);
    expect(page).not.toContain('data-misses="true"');
    const base = seasonFixture();
    const unmet = html({ sports: base.sports.map((sport) => (sport.modality === "swim" ? { ...sport, plan: "Stays at 45 min a week", misses: true } : sport)) });
    expect(unmet).toContain('data-misses="true"');
    expect(unmet).toContain("Stays at 45 min a week");
    expect(html({ sports: [] })).not.toContain('data-testid="season-sports"');
  });
});
