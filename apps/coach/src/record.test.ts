import { describe, expect, it } from "vitest";
import { absenceText, goalDates, goalDetails, limitText } from "./record";

const goal = { title: "Goal", sport: "run", date: null };

describe("training record wording", () => {
  it("shows conflicting priorities separately, with no inferred priority or duration", () => {
    expect(goalDetails(goal)).toEqual([]);
    const same = goalDetails({ ...goal, statedPriority: "B", eventRecord: { priority: "B" } });
    expect(same.join(" ").match(/\bB\b/g)).toHaveLength(1);
    const conflict = goalDetails({ ...goal, statedPriority: "A", statedExpectedMinutes: 390,
      eventRecord: { priority: "B", targetDistanceKm: 155, avgPowerW: 165 } });
    expect(conflict[0]).toMatch(/A.*Coach.*B.*Events/);
    expect(conflict[0]).toContain("6 h 30 min");
    expect(conflict[1]).toMatch(/155 km.*165 W/);
    const ride = { ...goal, title: "Harbour loop — 155 km" };
    expect(goalDetails({ ...ride, eventRecord: { targetDistanceKm: 155 } })).toEqual([]);
    expect(goalDetails({ ...ride, eventRecord: { targetDistanceKm: 55 } }).join(" ")).toContain("55 km");
    expect(goalDetails({ ...goal, eventRecord: { paceSecPerKm: 304 } }).join(" ")).toContain("5:04/km");
  });

  it("keeps a fitness block end apart from an event date, with years", () => {
    expect(goalDates({ ...goal, startsOn: "2026-12-28", blockThrough: "2027-02-21" })).toBe("Fitness block 28 Dec 2026 – 21 Feb 2027");
    expect(goalDates({ ...goal, blockThrough: "2027-02-21" })).toBe("Fitness block to 21 Feb 2027");
    expect(goalDates({ ...goal, date: "2028-06-18" })).toBe("Event 18 Jun 2028");
    expect(goalDates({ ...goal, date: "2028-06-18", targetOnly: true })).toBe("Target 18 Jun 2028");
    expect(goalDates({ ...goal, date: "2028-06-18", startsOn: "2027-01-04" })).toBe("From 4 Jan 2027 · Event 18 Jun 2028");
  });

  it("does not invent a date that was not given", () => {
    expect(goalDates(goal)).toBe("No date");
    expect(goalDates({ ...goal, startsOn: "2027-01-04" })).toBe("From 4 Jan 2027");
    expect(limitText({ modality: "bike", maxMinutes: 60 })).toBe("Ride · up to 60 min");
  });

  it("states what a limit or absence covers", () => {
    expect(limitText({ modality: "run", maxMinutes: 45, days: ["Tue", "Thu"], until: "2027-01-10" }))
      .toBe("Run · up to 45 min · Tue, Thu · Until 10 Jan 2027");
    expect(absenceText({ from: "2026-12-30", until: "2027-01-02" })).toBe("All training · 30 Dec 2026 – 2 Jan 2027");
    expect(absenceText({ modality: "swim", from: "2027-01-05", until: "2027-01-05" })).toBe("Swim · 5 Jan 2027");
  });
});
