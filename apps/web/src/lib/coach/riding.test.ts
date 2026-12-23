import { describe, expect, it } from "vitest";
import { longRideShareFromExport, ridingFromExport, withRiding } from "./riding";
import { rideRecordFigures } from "./figure";

const ride = (date: string, minutes: number, extra: Record<string, unknown> = {}) => ({ sport: "cycling", started_at: `${date}T07:00:00Z`, duration_s: minutes * 60, distance_m: minutes * 400, ...extra });
const raw = {
  garmin_activities: [
    ride("2025-08-10", 382), ride("2026-07-04", 271), ride("2026-09-01", 45), ride("2026-10-20", 60, { sport: "indoor_cycling", distance_m: null }),
    ride("2024-01-01", 500), ride("2026-12-30", 90),
    { sport: "running", started_at: "2026-10-01T07:00:00Z", duration_s: 3600, distance_m: 9000 },
  ],
};

describe("the riding the athlete has done", () => {
  it("keeps historical and rolling-year references tied to their measured dates", () => {
    expect(rideRecordFigures(ridingFromExport(raw, "2026-11-24"))).toMatchObject([
      { metric: "recordRide", period: "2024-01-01", value: 500, basis: "measured" },
      { metric: "yearRide", period: "2026-07-04", value: 271, basis: "measured" },
    ]);
    expect(rideRecordFigures(ridingFromExport(raw, "2029-01-01"))).toHaveLength(1);
  });
  it("counts the rides of the last year up to the day, indoors and out, and names the longest", () => {
    const riding = ridingFromExport(raw, "2026-11-24");
    expect(riding).toMatchObject({ rides: 3, longRides: 1, typicalMinutes: 60 });
    expect(riding.longestOnRecord).toEqual({ date: "2024-01-01", minutes: 500, km: 200 });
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

describe("how much of a week's riding the athlete's long ride has been", () => {
  const weekOf = (monday: string, minutes: number[]) => minutes.map((value, index) => ride(`2026-${monday}`.replace(/(\d\d)$/, (day) => String(Number(day) + index).padStart(2, "0")), value));
  it("takes the middle share of the longest ride in the weeks that have one, as many weeks of single long rides raise it", () => {
    const single = { garmin_activities: [...weekOf("05-04", [200]), ...weekOf("06-01", [180]), ...weekOf("07-06", [240]), ...weekOf("08-03", [150, 30])] };
    expect(longRideShareFromExport(single, "2026-11-24")).toEqual({ share: 1, basis: "measured", weeks: 4 });
    const mixed = { garmin_activities: [...weekOf("05-04", [200, 40]), ...weekOf("06-01", [180, 20, 20]), ...weekOf("07-06", [240, 20]), ...weekOf("08-03", [150, 60, 40])] };
    expect(longRideShareFromExport(mixed, "2026-11-24")).toMatchObject({ share: 0.85, basis: "measured" });
  });

  it("never asks less of a long ride than the default does, and leaves the default standing with too few weeks to go on", () => {
    const shared = { garmin_activities: [...weekOf("05-04", [150, 100, 100]), ...weekOf("06-01", [150, 100, 100]), ...weekOf("07-06", [150, 100, 100])] };
    expect(longRideShareFromExport(shared, "2026-11-24")).toMatchObject({ share: 0.7, basis: "assumed", weeks: 3 });
    const two = { garmin_activities: [...weekOf("05-04", [200]), ...weekOf("06-01", [180])] };
    expect(longRideShareFromExport(two, "2026-11-24")).toMatchObject({ share: 0.7, basis: "assumed", weeks: 2 });
    expect(longRideShareFromExport({}, "2026-11-24")).toMatchObject({ share: 0.7, basis: "assumed", weeks: 0 });
  });

  it("counts weeks up to the day and not the rides after it, and not rides that are short", () => {
    const later = { garmin_activities: [...weekOf("05-04", [200]), ...weekOf("06-01", [180]), ...weekOf("12-07", [240]), ...weekOf("07-06", [60])] };
    expect(longRideShareFromExport(later, "2026-11-24")).toMatchObject({ basis: "assumed", weeks: 2 });
  });
});