import { describe, expect, it } from "vitest";
import { garminSummaryFromExport } from "./garmin-summary";
import { readinessFromGarmin } from "./readiness";
import { syntheticExport } from "./synthetic-athlete";

const readiness = (options: Parameters<typeof syntheticExport>[0]) => {
  const raw = syntheticExport(options);
  return readinessFromGarmin(garminSummaryFromExport(raw), options.asOf);
};

describe("readiness", () => {
  it("says ready, with the numbers, for an athlete whose recovery is steady", () => {
    const result = readiness({ asOf: "2027-01-17" });
    expect(result).toMatchObject({ state: "ready", loadFactor: 1, illnessSuspected: false, confidence: "high" });
    expect(result.reasons[0]).toContain("No flag from HRV, resting heart rate, sleep or load");
  });

  it("says recover when sleep has been short for a week, and names it; a long decline is not a drop against its own baseline", () => {
    const result = readiness({ asOf: "2027-01-17", trend: "stall" });
    expect(result.state).toBe("recover");
    expect(result.loadFactor).toBe(0.7);
    expect(result.reasons.join(" ")).toMatch(/\d+(\.\d)? h less sleep than 7\.5 h a night/);
    expect(result.reasons.join(" ")).toMatch(/Sleep over the last 7 days averages 6\.\d h/);
  });

  it("suspects an illness when HRV falls and resting heart rate climbs over three days, and halves the load", () => {
    const result = readiness({ asOf: "2027-01-29", illWeek: "2027-01-25" });
    expect(result).toMatchObject({ state: "recover", illnessSuspected: true, loadFactor: 0.5 });
    expect(result.reasons[0]).toContain("an illness coming on");
  });

  it("says unknown, and does not guess, without enough recent days or any watch data", () => {
    expect(readinessFromGarmin(null, "2027-01-17")).toMatchObject({ state: "unknown", loadFactor: 1 });
    const raw = syntheticExport({ asOf: "2027-01-17" });
    const sparse = garminSummaryFromExport({ ...raw, garmin_daily_health: (raw["garmin_daily_health"] as unknown[]).slice(0, 5) });
    expect(readinessFromGarmin(sparse, "2027-01-17").state).toBe("unknown");
  });
});
