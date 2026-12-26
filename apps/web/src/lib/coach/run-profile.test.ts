import { describe, expect, it } from "vitest";
import { formatPace, runnerProfileFromExport } from "./run-profile";
import { syntheticExport } from "./synthetic-athlete";

const run = (day: string, minutes: number, km: number, avg: number, max: number, laps?: { duration: number; distance: number }[]) => ({
  garmin_activity_id: Number(day.replaceAll("-", "")), started_at: `${day}T06:02:00Z`, sport: "running", duration_s: minutes * 60, distance_m: km * 1000,
  summary: { averageHR: avg, maxHR: max, ...(laps ? { laps } : {}) },
});
const exported = (activities: object[]) => ({ exported_at: "2027-01-17T18:00:00Z", garmin_activities: activities });

describe("runner profile", () => {
  it("DC-K4: dates a run locally and ignores later activity and an excluded class", () => {
    const record = {
      exported_at: "2027-01-17T23:15:00Z", profile: { timezone: "Europe/Helsinki" },
      garmin_activities: ["22:05", "23:45"].map((time) => ({ ...run("2027-01-17", 30, 5, 145, 160), started_at: `2027-01-17T${time}:00Z` })),
    };
    expect(runnerProfileFromExport(record).recentRuns.map((r) => r.date)).toEqual(["2027-01-18"]);
    expect(runnerProfileFromExport(record, "2027-01-17").recentRuns).toEqual([]);
    expect(runnerProfileFromExport(record, undefined, [{ sport: "running", otherwise: "run",
      classes: [{ name: "Class", weekday: "Mon", from: "00:00", to: "01:00", ignored: true }] }]).recentRuns).toEqual([]);
  });

  it("reads the fictional athlete's volume, longest run, typical pace and how far the data supports zones", () => {
    const profile = runnerProfileFromExport(syntheticExport({ asOf: "2027-01-17" }));
    expect(profile.recentWeeklyMinutes).toBe(90);
    expect(profile.longestRun).toMatchObject({ minutes: 50, km: 9 });
    expect(profile.typicalPaceSecPerKm).toBe(338);
    expect(profile.hr).toMatchObject({ maxObservedBpm: 160 });
    expect(profile.usualRunDays).toEqual(["Wed", "Fri"]);
    expect(profile.typicalRunMinutes).toBe(45);
    expect(profile.evidence).toBe("thin");
    expect(profile.paceAtHr?.tempo).toBeNull();
    expect(profile.notes.join(" ")).toContain("calibration");
  });

  it("knows how long the runs on a weekday usually are once there are two of them", () => {
    const profile = runnerProfileFromExport(exported([run("2027-01-06", 30, 5, 140, 170), run("2027-01-13", 34, 5.5, 140, 170), run("2027-01-09", 60, 9, 140, 170), run("2027-01-16", 70, 10, 140, 170), run("2027-01-11", 45, 7, 140, 170)]));
    expect(profile.typicalMinutesByDay).toEqual({ Wed: 32, Sat: 65 });
  });

  it("sets tempo and interval paces only when the athlete has run clearly harder than usual", () => {
    const base = [4, 6, 8, 11, 13, 15, 18, 20].map((d) => run(`2027-01-${String(d).padStart(2, "0")}`, 40, 6.5, 140, 170));
    const fast = (day: string, lap: number) => run(day, 30, 6, 168, 185, [{ duration: lap + 5, distance: 1000 }, { duration: lap, distance: 1000 }]);
    const profile = runnerProfileFromExport(exported([...base.slice(0, 6), fast("2027-01-14", 265), fast("2027-01-16", 270)]));
    expect(profile.evidence).toBe("usable");
    expect(profile.paceAtHr?.hard).not.toBeNull();
    expect(profile.paceAtHr!.hard!.fastSecPerKm).toBeLessThan(profile.paceAtHr!.easy!.fastSecPerKm);
    expect(profile.fastestLapPaceSecPerKm).toBe(265);
    expect(profile.hrBands?.easy[1]).toBeLessThan(150);
  });

  it("says when usual runs are hard for the heart, and when the athlete has not run for a while", () => {
    const hard = [run("2027-01-02", 40, 6.4, 165, 180), run("2027-01-05", 40, 6.4, 166, 181), run("2027-01-08", 40, 6.4, 164, 180)];
    const profile = runnerProfileFromExport(exported(hard));
    expect(profile.notes.join(" ")).toMatch(/harder than easy running/);
    expect(profile.daysSinceLastRun).toBe(9);
    expect(runnerProfileFromExport(exported([])).evidence).toBe("none");
  });

  it("formats a pace", () => {
    expect(formatPace(372)).toBe("6:12");
    expect(formatPace(305)).toBe("5:05");
  });
});
