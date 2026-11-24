import { describe, expect, it } from "vitest";
import { checkExternalRuns, externalRunsBrief } from "./external-runs";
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

  it("fails a run that was prescribed and warns about a run on a day the athlete does not usually run", () => {
    expect(checkExternalRuns(plan({ Wed: [run()], Fri: [run()] }), profile)).toEqual([]);
    expect(checkExternalRuns(plan({ Wed: [run(true)] }), profile).map((finding) => finding.code)).toEqual(["external_run_written"]);
    expect(checkExternalRuns(plan({ Tue: [run()] }), profile).map((finding) => `${finding.level} ${finding.code}`)).toEqual(["warn external_run_day"]);
    expect(checkExternalRuns(plan({ Wed: [run(false, false)] }), profile).map((finding) => finding.code)).toEqual(["external_run_unmarked"]);
  });
});