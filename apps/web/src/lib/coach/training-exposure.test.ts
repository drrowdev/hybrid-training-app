import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { swimFixture } from "../swim/__tests__/fixtures";
import { headOf } from "./accepted-roadmap";
import { assembleCoachContext } from "./context";
import { contextInputFromExport } from "./export-input";
import { modalityProgressFromExport } from "./modality-progress";
import { prepareModelPayload } from "./outbound";
import { roadmap } from "./reply-fixtures";
import { roadmapBrief } from "./roadmap-ask";
import { trainingExposure } from "./training-exposure";
import { higherReportedEffort } from "./effort-ratings";
import { weekLayoutBrief } from "./week-layout";
import { weeklyNoteBrief } from "./weekly-note";

const today = "2027-01-17";
const exported_at = `${today}T18:00:00Z`;
const session = (day: string) => ({ id: day, performed_at: `${day}T08:00:00Z`, completed_at: `${day}T09:00:00Z`, duration_min: 60 });
const run = (day: string, speed: number) => ({
  sport: "running", started_at: `${day}T07:00:00Z`, duration_s: 1800,
  summary: { averageHR: 150, averageSpeed: speed, hrTimeInZone_2: 1800 },
});
const squat = (day: string) => ({ session_id: day, movement: { slug: "back-squat-high-bar" }, reps: 5, weight_kg: 80, rpe: 8 });

function record(speed: number) {
  const sundays = ["2026-12-20", "2026-12-27", "2027-01-03", "2027-01-10"];
  return {
    exported_at, sessions: sundays.map(session), set_logs: sundays.map(squat),
    garmin_activities: [
      ...sundays.map((d, i) => run(addDaysToYmd(d, 1), i === 3 ? 3.1 : speed)),
      ...["2026-12-16", "2026-12-23", "2026-12-30", "2027-01-06", "2027-01-13"].map((d) => run(d, 3)),
    ],
  };
}

describe("personal exposure comparisons", () => {
  it.each(["strength", "lap_swimming", "hyrox"])("DC-K4: compares complete weeks of stated effort for %s, not exercise time", (sport) => {
    const days = [1, 2, 3, 6, 7, 8].map((back) => addDaysToYmd(today, -7 * back));
    const modality = sport === "lap_swimming" ? "swim" : sport;
    function signal(recent: number) {
      const raw = sport === "strength" ? { sessions: days.map((day, i) => ({ ...session(day), session_rpe: i < 3 ? recent : 5 })),
        set_logs: days.map(squat) } : { garmin_activities: days.map((day, i) => ({ ...run(day, 3), sport, garmin_activity_id: 20 + i,
          summary: { directWorkoutRpe: (i < 3 ? recent : 5) * 10 } })) };
      return higherReportedEffort({ crossTraining: trainingExposure({ ...raw, exported_at })! }, modality);
    }
    expect(signal(5)).toBeUndefined();
    expect(signal(7)).toMatchObject({ modality, recent: { sessions: 3, median: 7 }, before: { sessions: 3, median: 5 },
      sources: [sport === "strength" ? "session" : "watch"] });
  });
  it("DC-K4: distinguishes equal time at different efforts and keeps missing ratings unknown", () => {
    const evidence = (rpe: number) => trainingExposure({ exported_at, sessions: [{ ...session(today), session_rpe: rpe }],
      set_logs: [squat(today)], garmin_activities: [run("2027-01-16", 3)] })!.exposure.weeks.at(-1)!.bySport;
    expect(evidence(4)).toContainEqual(expect.objectContaining({ modality: "strength", minutes: 60, statedSessionRpe: [4] }));
    expect(evidence(9)).toContainEqual(expect.objectContaining({ modality: "strength", minutes: 60, statedSessionRpe: [9] }));
    expect(evidence(9)).toContainEqual(expect.objectContaining({ modality: "run", statedSessionRpe: [] }));
  });
  it("revises a Sunday/Monday pattern when only measured response changes, retaining a counterexample (DC-P4, DC-K4)", () => {
    const lower = trainingExposure(record(2.5))!;
    const higher = trainingExposure(record(3.5))!;
    expect(lower.exposure).toEqual(higher.exposure);
    const overlap = (result: typeof lower) => result.patterns?.find((p) => p.when.includes("overlapping"));
    expect(overlap(lower)).toMatchObject({
      observed: "lower", confidence: "tentative", exposed: { sessions: 4, median: 1 }, other: { sessions: 5, median: 1.2 },
      supporting: ["2026-12-28", "2027-01-04"], contraryOrEqual: ["2027-01-11"],
    });
    expect(overlap(higher)).toMatchObject({ observed: "higher", contraryOrEqual: [] });
    expect(overlap(trainingExposure(record(3))!)).toMatchObject({ confidence: "within noise" });
    const sparse = { ...record(2.5), sessions: record(2.5).sessions.slice(-1) };
    expect(overlap(trainingExposure(sparse)!)).toMatchObject({ confidence: "too few sessions" });
    expect(overlap(trainingExposure(sparse)!)).not.toHaveProperty("observed");
  });

  it("held out: compares a ride after a gap only with rides with a known preceding ride", () => {
    const rides = ["2026-12-01", "2026-12-02", "2026-12-12", "2026-12-13", "2026-12-23", "2026-12-24", "2027-01-03", "2027-01-04", "2027-01-05"];
    const garmin_activities = rides.map((day, i) => ({
      ...run(day, 3), sport: "cycling", summary: { averageHR: 150, normPower: [2, 4, 6].includes(i) ? 150 : 180, hrTimeInZone_2: 1800 },
    }));
    const result = trainingExposure({ exported_at, garmin_activities: [...garmin_activities.reverse(), run("2027-01-01", 4)] });
    expect(result?.patterns?.find((p) => p.when.includes("without this sport"))).toMatchObject({
      modality: "bike", measure: "watts/beat", exposed: { sessions: 3 }, other: { sessions: 5 }, observed: "lower",
    });
  });

  it("distinguishes more time on fewer days from the same time spread out, using stated effort without heart data", () => {
    const history = (singleMinutes: number) => Array.from({ length: 11 }, (_, i) => {
      const day = addDaysToYmd("2026-11-02", i * 7);
      const runDay = { ...run(day, 3), garmin_activity_id: 100 + i, summary: { directWorkoutRpe: i % 2 ? 80 : 40 } };
      const rides = (i % 2 ? [20, 20] : [singleMinutes]).map((minutes, index) => ({
        started_at: `${addDaysToYmd(day, 2 + index)}T08:00:00Z`, sport: "cycling", duration_s: minutes * 60,
      }));
      return [runDay, ...rides];
    }).flat();
    const evidence = (minutes: number) => modalityProgressFromExport({ exported_at, garmin_activities: history(minutes) })!.crossTraining!;
    expect(evidence(60).patterns).toBeUndefined();
    const rated = evidence(60).exposure.patterns!;
    for (const condition of ["more logged minutes", "fewer logged days"]) {
      expect(rated.find((p) => p.when.startsWith(condition))).toMatchObject({
        measure: "stated RPE", observed: "higher", exposed: { median: 8 }, other: { median: 4 },
      });
    }
    expect(evidence(40).exposure.patterns?.map((p) => p.when)).toEqual(["fewer logged days in preceding 7 days vs prior 7"]);
  });

  it("keeps dated split, station and structured swim exposure without counting duplicates or excluded work (DC-SW9)", () => {
    const day = "2027-01-15";
    const swim = "2027-01-16";
    const laps = [{ splitType: "INTERVAL_ACTIVE", noOfSplits: 4, duration: 720 }, { splitType: "INTERVAL_REST" }];
    const result = trainingExposure({
      exported_at, sessions: [session(day), session(swim), { ...session("2027-01-14"), external_source: "strava" }],
      set_logs: [squat(day), { ...squat(day), skipped: true }, { ...squat(day), set_kind: "warmup" },
        { session_id: day, movement: { slug: "sled-push-heavy" }, distance_m: 50, weight_kg: "90" }],
      cardio_logs: [{ session_id: swim, modality: "swimming", duration_sec: 1800, swim_result: swimFixture().history[0]!.result }],
      garmin_activities: [
        { started_at: `${swim}T08:00:00Z`, sport: "lap_swimming", duration_s: 1800, distance_m: 800 },
        { ...run(today, 3), summary: { laps } }, run("2027-01-18", 3),
      ],
    })!;
    expect(result.exposure.latest).toMatchObject([
      { day, workingSets: 2, peakSetRpe: 8, regions: expect.arrayContaining(["knee"]), stations: [{ station: "sled-push", metres: 50, peakKg: 90 }] },
      { day: swim, swimRegions: "logged snapshot", metres: 800, regions: expect.arrayContaining(["elbow_forearm"]) },
      { day: today, intervals: { source: "splits", detail: expect.stringContaining("4 work splits") } },
    ]);
    expect(result.exposure.weeks).toEqual([{ weekStart: "2027-01-11", days: 3, minutes: 120, intervalSessions: 1, workingSets: 2, swims: 1, stationSessions: 1,
      bySport: ["strength", "swim", "run"].map((modality) => ({ modality, sessions: 1, days: 1, minutes: modality === "strength" ? 60 : 30, statedSessionRpe: [] })) }]);
  });

  it("keeps fused history and heart-derived patterns in separate consent tiers for all three prescribers", () => {
    const raw = record(2.5);
    const progress = modalityProgressFromExport(raw);
    const context = assembleCoachContext(contextInputFromExport(raw));
    const head = headOf(roadmap.roadmap);
    const common = { today, progress, sessionLimits: [], unavailable: [] };
    const briefs = [
      weekLayoutBrief({ ...common, head, weekStart: head.facts.start }),
      roadmapBrief({ ...common, facts: head.facts, weeklyTime: { minutes: 400, stated: false }, athleteLongestRideMinutes: null }),
      weeklyNoteBrief({ head, before: head, progress, lived: { asOf: today, plannedTotal: 0, livedTotal: 0, weeks: [] } }),
    ];
    for (const brief of briefs) {
      const send = (granted: boolean, garmin: boolean) => prepareModelPayload({ today, context, brief, limitations: [], memory: [] }, { granted, garmin }).body;
      expect(send(true, false)).not.toContain('"exposure"');
      expect(send(true, false)).not.toContain('"patterns"');
      expect(send(false, true)).toContain('"workingSets"');
      expect(send(false, true)).not.toContain('"patterns"');
      expect(send(true, true)).toContain('"contraryOrEqual"');
    }
  });
});
