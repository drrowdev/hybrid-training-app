import { describe, expect, it } from "vitest";
import { checkExternalRuns, externalRunMinutes, externalRunsBrief, withStatedRunDays } from "./external-runs";
import { runDaysFromIntake, runScheduleFromIntake } from "./intake";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { prepareModelPayload } from "./outbound";
import { runnerProfileFromExport } from "./run-profile";
import { syntheticExport } from "./synthetic-athlete";

const profile = runnerProfileFromExport(syntheticExport({ asOf: "2027-01-17" }));
const run = (parts = false, external = true): PlanSession => ({ modality: "run", title: "Runna run", minutes: 45, intensity: "moderate", ...(external ? { external } : {}), ...(parts ? { parts: [{ kind: "cardio" as const, slug: "run-easy-z2", intensity: "z2" as const, intervals: [{ label: "x", effort: "easy" as const, seconds: 600 }] }] } : {}) });
const plan = (days: CoachPlan["detailedWeeks"][number]["days"]): CoachPlan => ({
  goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [], detailedWeeks: [{ weekStart: "2027-01-18", days }],
});

describe("runs programmed by another coach", () => {
  it("hands the head coach the days the athlete runs, how long and how much, as watch data", () => {
    const brief = externalRunsBrief(profile);
    expect(brief).toMatchObject({ kind: "external-runs", garmin: { usualRunDays: ["Wed", "Fri"], typicalRunMinutes: 45 } });
    const consent = (garmin: boolean) => prepareModelPayload({ today: "2027-01-17", context: { questions: [] } as never, memory: [], limitations: [], brief }, { granted: false, garmin }).payload.brief;
    expect(consent(false)).toEqual({ kind: "external-runs" });
    expect(JSON.stringify(consent(true))).toContain("usualRunDays");
  });

  it("uses the days the athlete says they run over the days the watch suggests, and only when they said it", () => {
    const stated = runDaysFromIntake({ runSchedule: { days: ["Mon", "Thu", "Sunday"], provenance: "reported" } });
    expect(stated).toEqual(["Mon", "Thu"]);
    expect(runDaysFromIntake({ runSchedule: { days: ["Mon"], provenance: "suggested" } })).toBeUndefined();
    expect(runDaysFromIntake({})).toBeUndefined();
    const own = withStatedRunDays(profile, stated);
    expect(externalRunsBrief(own)).toMatchObject({ garmin: { usualRunDays: ["Mon", "Thu"] } });
    expect(externalRunsBrief(own, [{ day: "Mon", kind: "long" }], "Plan app").training).toEqual({ runs: [{ day: "Mon", kind: "long" }], programmedBy: "Plan app" });
    expect(externalRunsBrief(own, [], "Plan app").training).toEqual({ programmedBy: "Plan app" });
    expect(externalRunsBrief(own)).not.toHaveProperty("training");
    expect(checkExternalRuns(plan({ Mon: [run()], Thu: [run()] }), own)).toEqual([]);
    expect(checkExternalRuns(plan({ Wed: [run()] }), own).map((finding) => finding.code)).toEqual(["external_run_day"]);
    expect(withStatedRunDays(profile, undefined)).toBe(profile);
    expect(externalRunMinutes({ usualRunDays: ["Wed", "Fri"], typicalRunMinutes: 29, typicalMinutesByDay: {} })).toBe(58);
    expect(externalRunMinutes({ usualRunDays: ["Wed", "Fri"], typicalRunMinutes: null, typicalMinutesByDay: {} })).toBe(0);
    expect(externalRunMinutes({ usualRunDays: ["Wed", "Sat"], typicalRunMinutes: 29, typicalMinutesByDay: { Sat: 55 } })).toBe(84);
  });

  it("tells the head coach what each run day is, as the athlete said it, with or without the watch data", () => {
    const schedule = runScheduleFromIntake({ runSchedule: { provenance: "reported", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }, "Mon", { day: "Wed", kind: "long" }, { day: "Sun", kind: "tempo" }] } });
    expect(schedule).toEqual([{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }, { day: "Mon", kind: null }, { day: "Sun", kind: null }]);
    expect(runScheduleFromIntake({ runSchedule: { provenance: "suggested", days: ["Wed"] } })).toEqual([]);
    const brief = externalRunsBrief(withStatedRunDays(profile, ["Wed", "Sat"]), schedule.slice(0, 2));
    expect(brief.training).toEqual({ runs: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }] });
    const sent = prepareModelPayload({ today: "2027-01-17", context: { questions: [] } as never, memory: [], limitations: [], brief }, { granted: false, garmin: false }).payload.brief;
    expect(sent).toEqual({ kind: "external-runs", training: { runs: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }] } });
    expect(externalRunsBrief(profile).training).toBeUndefined();
  });

  it("fails a run that was prescribed and warns about a run on a day the athlete does not usually run", () => {
    expect(checkExternalRuns(plan({ Wed: [run()], Fri: [run()] }), profile)).toEqual([]);
    expect(checkExternalRuns(plan({ Wed: [run(true)] }), profile).map((finding) => finding.code)).toEqual(["external_run_written"]);
    expect(checkExternalRuns(plan({ Tue: [run()] }), profile).map((finding) => `${finding.level} ${finding.code}`)).toEqual(["warn external_run_day"]);
    expect(checkExternalRuns(plan({ Wed: [run(false, false)] }), profile).map((finding) => finding.code)).toEqual(["external_run_unmarked"]);
  });
});