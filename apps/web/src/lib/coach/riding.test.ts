import { describe, expect, it } from "vitest";
import { ridingFromExport, withRiding } from "./riding";

const ride = (date: string, minutes: number, extra: Record<string, unknown> = {}) => ({ sport: "cycling", started_at: `${date}T07:00:00Z`, duration_s: minutes * 60, distance_m: minutes * 400, ...extra });
const raw = {
  garmin_activities: [
    ride("2025-08-10", 382), ride("2026-07-04", 271), ride("2026-09-01", 45), ride("2026-10-20", 60, { sport: "indoor_cycling", distance_m: null }),
    ride("2024-01-01", 500), ride("2026-12-30", 90),
    { sport: "running", started_at: "2026-10-01T07:00:00Z", duration_s: 3600, distance_m: 9000 },
  ],
};

describe("the riding the athlete has done", () => {
  it("counts the rides of the last year up to the day, indoors and out, and names the longest", () => {
    const riding = ridingFromExport(raw, "2026-11-24");
    expect(riding).toMatchObject({ rides: 3, longRides: 1, typicalMinutes: 60 });
    expect(riding.longest).toEqual([{ date: "2026-07-04", minutes: 271, km: 108.4 }, { date: "2026-10-20", minutes: 60, km: null }, { date: "2026-09-01", minutes: 45, km: 18 }]);
  });

  it("gives the pace of the long rides all together, from at least three of them with a distance, and none from fewer", () => {
    const longRide = (date: string, minutes: number, km: number | null) => ({ sport: "cycling", started_at: `${date}T07:00:00Z`, duration_s: minutes * 60, distance_m: km === null ? null : km * 1000 });
    const three = { garmin_activities: [longRide("2026-06-01", 180, 60), longRide("2026-07-01", 240, 84), longRide("2026-08-01", 120, 42), longRide("2026-09-01", 60, 40)] };
    expect(ridingFromExport(three, "2026-11-24").longRidePaceKmh).toBe(20.7);
    expect(ridingFromExport({ garmin_activities: three.garmin_activities.slice(0, 2) }, "2026-11-24").longRidePaceKmh).toBeNull();
    expect(ridingFromExport({ garmin_activities: [...three.garmin_activities.slice(0, 2), longRide("2026-08-01", 120, null)] }, "2026-11-24").longRidePaceKmh).toBeNull();
  });

  it("is empty for an athlete who has not ridden, and adds to the training tier of a brief without losing what it holds", () => {
    expect(ridingFromExport({}, "2026-11-24")).toEqual({ asOf: "2026-11-24", rides: 0, longRides: 0, longest: [], typicalMinutes: null, longRidePaceKmh: null });
    const brief = withRiding({ kind: "external-runs", training: { runs: ["Wed"] } }, ridingFromExport(raw, "2026-11-24"));
    expect(brief.kind).toBe("external-runs");
    expect(brief.training).toMatchObject({ runs: ["Wed"], riding: { rides: 3 } });
    expect(withRiding(undefined, ridingFromExport({}, "2026-11-24")).kind).toBe("plan-riding");
  });
});
