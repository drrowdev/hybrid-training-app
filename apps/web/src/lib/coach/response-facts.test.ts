import { describe, expect, it } from "vitest";
import { fallingEfficiency, responseFromExport, responseForBrief, RESPONSE_PROMPT, type EfficiencyTrend } from "./response-facts";

// The export is read on Monday 14 Dec 2026: the complete weeks are the twelve ending Sunday 13 Dec, the recent ones from 16 Nov.
const AS_OF = "2026-12-14";
const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
type Over = { sport?: string; minutes?: number; heart?: number | null; speed?: number; gap?: number | null; easy?: number | null; summary?: Record<string, unknown> };

/** One watch activity on a day, with the share of its time in zones 1 to 3 given as `easy`. */
function activity(day: string, over: Over = {}) {
  const minutes = over.minutes ?? 40;
  const seconds = minutes * 60;
  const easy = over.easy === undefined ? 0.95 : over.easy;
  const zones = easy === null ? {} : { hrTimeInZone_1: seconds * easy * 0.4, hrTimeInZone_2: seconds * easy * 0.4, hrTimeInZone_3: seconds * easy * 0.2, hrTimeInZone_4: seconds * (1 - easy) * 0.8, hrTimeInZone_5: seconds * (1 - easy) * 0.2 };
  return {
    started_at: `${day}T07:00:00Z`, sport: over.sport ?? "running", duration_s: seconds,
    summary: { ...(over.heart === null ? {} : { averageHR: over.heart ?? 145 }), averageSpeed: over.speed ?? 2.6, ...(over.gap === null ? {} : over.gap !== undefined ? { avgGradeAdjustedSpeed: over.gap } : {}), ...zones, ...over.summary },
  };
}
const exportOf = (activities: unknown[], asOf = AS_OF) => ({ exported_at: `${asOf}T18:00:00Z`, profile: { timezone: "UTC" }, garmin_activities: activities });
const run = (trend: ReturnType<typeof responseFromExport>) => trend!.efficiency.find((entry) => entry.modality === "run")!;

/** Sessions with the given metres-per-beat figures, one every other day counting back from `from`; speed is set so that speed * 60 / heart equals the figure. */
function steadyRuns(figures: readonly number[], from: string, heart = 145) {
  return figures.map((figure, index) => activity(addDays(from, -index * 2), { heart, speed: (figure * heart) / 60 }));
}

describe("how the athlete is responding, from the watch's record (the weekly note, ADR 0104)", () => {
  describe("which sessions are steady ones whose figure is a measure of efficiency", () => {
    const one = (over: Over) => responseFromExport(exportOf([activity("2026-12-02", over)]));
    it("counts a run of at least 20 minutes with 80% or more of its time in zones 1 to 3 and a heart rate, and leaves out the one that fails any of those, varying one at a time", () => {
      expect(one({})!.efficiency[0]!.recent.sessions).toBe(1);
      expect(one({ minutes: 19 })).toBeNull();
      expect(one({ easy: 0.79 })).toBeNull();
      expect(one({ easy: null })).toBeNull();
      expect(one({ heart: null })).toBeNull();
      expect(one({ minutes: 20, easy: 0.8 })!.efficiency[0]!.recent.sessions).toBe(1);
    });

    it("reads grade-adjusted speed when the watch gives it and plain speed when it does not", () => {
      expect(run(one({ speed: 2.6, gap: 2.9 })).recent.median).toBeCloseTo((2.9 * 60) / 145, 3);
      expect(run(one({ speed: 2.6 })).recent.median).toBeCloseTo((2.6 * 60) / 145, 3);
    });

    it("reads a ride from its normalised power for each heartbeat, and leaves out a ride with no power", () => {
      const ride = (summary: Record<string, unknown>) => responseFromExport(exportOf([activity("2026-12-02", { sport: "cycling", heart: 130, summary })]));
      expect(ride({ normPower: 195 })!.efficiency[0]).toMatchObject({ modality: "bike", measure: "watts per heartbeat", recent: { sessions: 1, median: 1.5 } });
      expect(ride({ avgPower: 170 })!.efficiency[0]!.recent.median).toBeCloseTo(170 / 130, 3);
      expect(ride({})).toBeNull();
    });

    it("ignores a swim and a lifting session, which have their own readings, and has nothing for a record without a run or a ride", () => {
      expect(responseFromExport(exportOf([activity("2026-12-02", { sport: "lap_swimming" }), activity("2026-12-03", { sport: "strength_training" })]))).toBeNull();
      expect(responseFromExport(exportOf([]))).toBeNull();
      expect(responseFromExport({ garmin_activities: [activity("2026-12-02")] })).toBeNull();
    });

    it("reads complete weeks only: the week in progress and the weeks before the twelve are left out", () => {
      const early = responseFromExport(exportOf([activity("2026-12-14"), activity("2026-12-13")]))!;
      expect(early.efficiency[0]!.recent.sessions).toBe(1);
      expect(responseFromExport(exportOf([activity("2026-12-14")]))).toBeNull();
      expect(responseFromExport(exportOf([activity("2026-09-20")]))).toBeNull();
      expect(responseFromExport(exportOf([activity("2026-09-21")]))!.efficiency[0]!.before.sessions).toBe(1);
    });
  });

  describe("whether a change in efficiency is more than the athlete's own scatter", () => {
    // The earlier eight weeks: six sessions around 1.00 metres a beat with an ordinary scatter of about 0.03; the recent four weeks: four sessions.
    const before = [0.97, 1.0, 1.03, 0.99, 1.01, 1.0];
    const read = (recentShift: number, recentCount = 4): EfficiencyTrend => {
      const recent = [-0.02, 0.02, -0.01, 0.01, 0, 0.015].slice(0, recentCount).map((jitter) => 1 + recentShift + jitter);
      return run(responseFromExport(exportOf([...steadyRuns(recent, "2026-12-12"), ...steadyRuns(before, "2026-11-10")])));
    };

    it("is rising or falling past twice what the scatter allows for and within noise short of it: the same sessions with only the size of the change varied", () => {
      expect(read(0.005).reading).toBe("within noise");
      expect(read(0.01).reading).toBe("within noise");
      expect(read(0.1).reading).toBe("rising");
      expect(read(-0.1).reading).toBe("falling");
      expect(read(-0.01).reading).toBe("within noise");
      const rising = read(0.1);
      expect(rising.changePct).toBeGreaterThan(9);
      expect(rising.scatterPct).toBeGreaterThan(0);
    });

    it("gives no reading with fewer than 3 recent or 4 earlier sessions, and says how many there were", () => {
      expect(read(0.1, 2)).toMatchObject({ reading: "too few sessions", recent: { sessions: 2 }, scatterPct: null });
      const fewBefore = run(responseFromExport(exportOf([...steadyRuns([1.1, 1.1, 1.1, 1.1], "2026-12-12"), ...steadyRuns([1, 1, 1], "2026-11-10")])));
      expect(fewBefore).toMatchObject({ reading: "too few sessions", before: { sessions: 3 } });
      expect(run(responseFromExport(exportOf(steadyRuns([1, 1, 1], "2026-12-12"))))).toMatchObject({ reading: "too few sessions", before: { sessions: 0, median: null }, changePct: null });
    });

    it("does not count a change smaller than a watch repeats to, even when every session in the weeks was the same", () => {
      const flat = (shift: number) => run(responseFromExport(exportOf([...steadyRuns([1 + shift, 1 + shift, 1 + shift], "2026-12-12"), ...steadyRuns([1, 1, 1, 1], "2026-11-10")])));
      expect(flat(0.004).reading).toBe("within noise");
      expect(flat(0.03).reading).toBe("rising");
    });

    it("holds for another athlete with other paces and heart rates, which the sizes above were not set from", () => {
      const other = (shift: number) => {
        const slow = steadyRuns([0.84, 0.87, 0.82, 0.85, 0.86, 0.83, 0.88].map((value) => value * (1 + shift)).slice(0, 4), "2026-12-12", 128);
        const earlier = steadyRuns([0.85, 0.83, 0.87, 0.84, 0.86, 0.82, 0.85], "2026-11-10", 128);
        return run(responseFromExport(exportOf([...slow, ...earlier])));
      };
      expect(other(0).reading).toBe("within noise");
      expect(other(-0.12).reading).toBe("falling");
      expect(other(0.12).reading).toBe("rising");
    });
  });

  describe("best efforts, which say something only when they are better", () => {
    const efforts = (recent: Record<string, unknown> | null, before: Record<string, unknown> | null) =>
      exportOf([
        ...(recent ? [activity("2026-12-05", { summary: recent })] : []),
        ...(before ? [activity("2026-10-20", { summary: before })] : []),
      ]);
    const best = (data: ReturnType<typeof exportOf>, effort: string) => responseFromExport(data)!.bestEfforts.find((entry) => entry.effort === effort)!;

    it("is better only when a time is faster than the earlier best by more than 3%, varying the time only", () => {
      expect(best(efforts({ fastestSplit_1000: 300 }, { fastestSplit_1000: 320 }), "fastest 1 km")).toMatchObject({ reading: "better", recent: 300, before: 320, unit: "seconds" });
      expect(best(efforts({ fastestSplit_1000: 311 }, { fastestSplit_1000: 320 }), "fastest 1 km").reading).toBe("no better");
      expect(best(efforts({ fastestSplit_1000: 340 }, { fastestSplit_1000: 320 }), "fastest 1 km").reading).toBe("no better");
    });

    it("says an effort was not tried when the recent weeks hold none, and does not call that slower", () => {
      const slower = best(efforts(null, { fastestSplit_5000: 1700 }), "fastest 5 km");
      expect(slower).toMatchObject({ reading: "not tried recently", recent: null, before: 1700 });
      expect(best(efforts({ fastestSplit_5000: 1700 }, null), "fastest 5 km").reading).toBe("no earlier effort");
    });

    it("reads the best power of 20 minutes of a ride as better when it is higher, whatever the ride's own efficiency", () => {
      const ride = (day: string, watts: number) => activity(day, { sport: "cycling", heart: 140, summary: { maxAvgPower_1200: watts } });
      const data = exportOf([ride("2026-12-05", 262), ride("2026-10-20", 240)]);
      expect(best(data, "best 20 min power")).toMatchObject({ modality: "bike", unit: "watts", reading: "better", recent: 262, before: 240 });
    });
  });

  describe("what the coach is given", () => {
    it("travels in the tier each part belongs to: efficiency, derived from heart rate, with health, the best efforts with the watch alone", () => {
      const data = exportOf([...steadyRuns([1, 1.02, 0.99, 1.01], "2026-12-12"), ...steadyRuns([1, 1, 1, 1, 1], "2026-11-10"), activity("2026-12-05", { summary: { fastestSplit_1000: 330 } })]);
      const shown = responseForBrief(responseFromExport(data)!);
      expect(Object.keys(shown.health!)).toEqual(["basis", "efficiency"]);
      expect(Object.keys(shown.garmin!)).toEqual(["basis", "bestEfforts"]);
      expect(shown.health!["basis"]).toBe("measured");
      expect(responseForBrief({ efficiency: [], bestEfforts: [] })).toEqual({});
    });

    it("names every figure it shows, and says what the figures are not corrected for and which numbers are conventions", () => {
      const shown = responseForBrief(responseFromExport(exportOf([...steadyRuns([1, 1.02, 0.99, 1.01], "2026-12-12"), ...steadyRuns([1, 1, 1, 1, 1], "2026-11-10"), activity("2026-12-05", { summary: { fastestSplit_1000: 330 } })]))!);
      const keys = [...Object.keys((shown.health!["efficiency"] as Record<string, unknown>[])[0]!), ...Object.keys((shown.garmin!["bestEfforts"] as Record<string, unknown>[])[0]!)];
      for (const key of keys) expect(RESPONSE_PROMPT, key).toContain(key);
      expect(RESPONSE_PROMPT).toMatch(/heat, wind, hills/);
      expect(RESPONSE_PROMPT).toMatch(/conventions with no source/);
      expect(RESPONSE_PROMPT).toMatch(/never read either as a decline/);
    });
  });

  it("names the modalities whose efficiency has fallen, and only those", () => {
    const falling = responseFromExport(exportOf([...steadyRuns([0.9, 0.9, 0.9, 0.9], "2026-12-12"), ...steadyRuns([1, 1.01, 0.99, 1, 1.02], "2026-11-10")]));
    expect([...fallingEfficiency(falling)]).toEqual(["run"]);
    const rising = responseFromExport(exportOf([...steadyRuns([1.1, 1.1, 1.1, 1.1], "2026-12-12"), ...steadyRuns([1, 1.01, 0.99, 1, 1.02], "2026-11-10")]));
    expect(fallingEfficiency(rising).size).toBe(0);
    expect(fallingEfficiency(null).size).toBe(0);
  });
});
