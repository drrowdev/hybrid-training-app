import { describe, expect, it } from "vitest";
import { isLighterWeek, LIGHTER_PLAN_SHARE, LIGHTER_SHARE } from "./lighter-week";

describe("a lighter week", () => {
  const rising = [248, 273, 300];

  it("is read against the biggest of the weeks before, so the lighter week a rising block plans is one", () => {
    expect(isLighterWeek(300 * LIGHTER_PLAN_SHARE, rising)).toBe(true);
    // Against the mean of the same weeks (274) that planned week is 82%, which is over the 80% that counts.
    expect(300 * LIGHTER_PLAN_SHARE).toBeGreaterThan(LIGHTER_SHARE * (rising.reduce((sum, week) => sum + week, 0) / rising.length));
  });

  it("counts a cut of 20%, and not a smaller one, and reads only the three weeks before", () => {
    expect(isLighterWeek(240, rising)).toBe(true);
    expect(isLighterWeek(241, rising)).toBe(false);
    expect(isLighterWeek(200, [1000, ...rising])).toBe(true);
    expect(isLighterWeek(10, [])).toBe(false);
  });
});
