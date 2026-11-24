import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { garminSummaryFromExport, ownSpread } from "./garmin-summary";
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

describe("readiness is judged against the athlete's own variation", () => {
  const ASOF = "2027-03-28";
  const row = (day: string, hrv: number, resting: number) => ({ day, summary: { hrv: { lastNightAvg: hrv }, daily: { heartRate_restingValue: resting }, sleep: { sleepTimeSeconds: 7.5 * 3600 } } });
  /** `weeks` complete weeks of an athlete whose weekly level moves by `swing`, then a last week at `last` of HRV. Every day of a week is the same. */
  const record = (weeks: number, swing: number, last: number, resting = 52) => {
    const days = weeks * 7 + 7;
    return Array.from({ length: days }, (_, index) => {
      const week = Math.floor(index / 7);
      const final = index >= weeks * 7;
      return row(addDaysToYmd(ASOF, index - days + 1), final ? last : 65 + (week % 2 === 0 ? swing : -swing), resting);
    });
  };
  const read = (rows: unknown[]) => readinessFromGarmin(garminSummaryFromExport({ exported_at: `${ASOF}T18:00:00Z`, garmin_daily_health: rows }), ASOF);

  it("flags the same drop in one athlete and not in another, by how much each of them usually varies", () => {
    // A drop of about 6%: well inside the default threshold of 10%, and a long way outside what the steady athlete does.
    const steady = read(record(12, 0.5, 61));
    const variable = read(record(12, 10, 61));
    expect(steady.basis).toBe("own");
    expect(variable.basis).toBe("own");
    expect(steady.flags).toContain("hrv_down");
    expect(variable.flags).not.toContain("hrv_down");
    expect(steady.figures.hrvZ7).toBeLessThan(-1);
    expect(variable.figures.hrvZ7).toBeGreaterThan(-1);
  });

  it("says plainly that it used the default thresholds when the record is too short to know the athlete, and applies them", () => {
    const short = read(record(3, 0.5, 50));
    expect(short.basis).toBe("defaults");
    expect(short.flags).toContain("hrv_down");
    expect(read(record(3, 0.5, 62)).flags).not.toContain("hrv_down");
    expect(read(record(3, 0.5, 65)).reasons.join(" ")).toContain("not enough of your own record");
  });

  it("does not let the week it judges into the usual it judges it against", () => {
    const days = record(12, 2, 65).map((day) => ({ ...day })).map((entry) => ({ day: entry.day, summary: entry.summary })) as ReturnType<typeof row>[];
    const summaryOf = (rows: unknown[]) => garminSummaryFromExport({ exported_at: `${ASOF}T18:00:00Z`, garmin_daily_health: rows })!;
    const drop = summaryOf(record(12, 2, 40)).health!.days;
    const same = summaryOf(days).health!.days;
    const pick = (day: { hrvMs: number | null }) => day.hrvMs;
    const spreadOf = (rows: unknown[]) => ownSpread(summaryOf(rows).health!.days.length > 0 ? allDays(rows) : [], pick, 7, ASOF);
    const allDays = (rows: unknown[]) => (rows as ReturnType<typeof row>[]).map((entry) => ({ date: entry.day, sleepHours: 7.5, sleepBpm: null, restingBpm: 52, hrvMs: entry.summary.hrv.lastNightAvg, hrvStatus: null, stress: null }));
    expect(drop.at(-1)!.hrvMs).toBe(40);
    expect(same.at(-1)!.hrvMs).toBe(65);
    expect(spreadOf(record(12, 2, 40))).toEqual(spreadOf(days));
  });
});