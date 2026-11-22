import { describe, expect, it } from "vitest";
import { placeSwims, weekOf, type DayLoad } from "./swim-week";

function week(loads: DayLoad[], start = "2026-11-23") {
  return weekOf(start, loads.length).map((date, index) => ({ date, load: loads[index]! }));
}

describe("placing swims in an existing week", () => {
  it("DC-K4 never proposes a hard day", () => {
    const result = placeSwims({ days: week(["hard", "hard", "hard", "rest", "hard", "hard", "rest"]), wanted: 3 });
    expect(result.dates).toEqual(["2026-11-26", "2026-11-29"]);
    expect(result.warnings).toContain("fewer_than_wanted");
  });

  it("prefers easy days, then empty days, then moderate days, and spaces the swims out", () => {
    const loads: DayLoad[] = ["moderate", "easy", "rest", "moderate", "easy", "moderate", "rest"];
    expect(placeSwims({ days: week(loads), wanted: 2 }).dates).toEqual(["2026-11-24", "2026-11-27"]);
    expect(placeSwims({ days: week(["moderate", "rest", "moderate", "moderate", "rest", "moderate", "moderate"]), wanted: 2 }).dates)
      .toEqual(["2026-11-24", "2026-11-27"]);
    expect(placeSwims({ days: week(["moderate", "moderate", "moderate", "rest", "moderate", "moderate", "moderate"]), wanted: 2 }).dates)
      .toEqual(["2026-11-23", "2026-11-26"]);
  });

  it("warns when a swim shares a moderate day or the week loses its last empty day", () => {
    const crowded = placeSwims({ days: week(["moderate", "moderate", "moderate", "moderate", "moderate", "moderate", "rest"]), wanted: 2 });
    expect(crowded.warnings).toEqual(expect.arrayContaining(["shares_day_with_moderate", "no_rest_day_left"]));
    const roomy = placeSwims({ days: week(["easy", "moderate", "rest", "moderate", "easy", "moderate", "rest"]), wanted: 2 });
    expect(roomy.warnings).toEqual([]);
  });

  it("keeps swims out of the final days before a race", () => {
    const days = week(["easy", "easy", "easy", "easy", "easy", "easy", "rest"], "2026-12-14");
    const result = placeSwims({ days, wanted: 3, raceDate: "2026-12-20" });
    expect(result.dates.every((date) => date <= "2026-12-17")).toBe(true);
    expect(result.dates).toHaveLength(3);
  });

  it("returns nothing, with a warning, when no day qualifies", () => {
    expect(placeSwims({ days: week(["hard", "hard"]), wanted: 2 })).toEqual({ dates: [], warnings: ["fewer_than_wanted"] });
  });
});
