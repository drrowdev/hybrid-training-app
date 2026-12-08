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
});
