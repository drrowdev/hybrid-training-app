import { describe, expect, it } from "vitest";
import {
  A_WEEKS, B_WEEKS, checkPlan, CRITERIA, judgePrompt, modelPrompt, parseJudge, parsePlan, summarizeJudging,
  type CoachPlan, type Day, type PlanPhase, type PlanSession, type PlanWeek, type Stage,
} from "./plan-eval";

const s = (modality: PlanSession["modality"], minutes: number, intensity: PlanSession["intensity"] = "moderate"): PlanSession =>
  ({ modality, title: `${modality} ${minutes}`, minutes, intensity });
const week = (weekStart: string, days: Partial<Record<Day, PlanSession[]>>): PlanWeek => ({ weekStart, days });
const phase = (name: string, startDate: string, endDate: string, weeklyHours: number): PlanPhase =>
  ({ name, startDate, endDate, emphasis: ["base"], weeklyHours, rationale: "x" });

const base = (sunday: number): Partial<Record<Day, PlanSession[]>> => ({
  Mon: [s("strength", 55)], Tue: [s("swim", 45, "easy")], Wed: [s("strength", 55)],
  Thu: [s("run", 45, "hard")], Sat: [s("hyrox", 70)], Sun: [s("run", sunday, "easy")],
});

function planA(): CoachPlan {
  return {
    goalAssessment: "Stretch.", assumptions: ["a"], questions: ["q"], lifestyle: ["l"], monitoring: ["m"],
    phases: [
      phase("Base", "2026-11-23", "2027-01-10", 6), phase("Race 1", "2027-01-11", "2027-01-17", 4),
      phase("Build", "2027-01-18", "2027-03-14", 7), phase("Specific", "2027-03-15", "2027-04-25", 7.5),
      phase("Taper", "2027-04-26", "2027-05-08", 4.5),
    ],
    detailedWeeks: [
      week("2026-11-23", base(60)), week("2026-11-30", base(70)), week("2026-12-07", base(80)), week("2026-12-14", base(55)),
      week("2026-12-21", { Mon: [s("strength", 40)], Tue: [s("swim", 40, "easy")], Wed: [s("run", 40)], Sun: [s("run", 55, "easy")] }),
      week("2026-12-28", { Mon: [s("strength", 55)], Tue: [s("swim", 45, "easy")], Wed: [s("strength", 55)], Thu: [s("run", 45, "hard")], Sat: [s("hyrox", 80)] }),
      week("2027-02-08", { Mon: [s("strength", 45)], Tue: [s("run", 45)], Wed: [s("strength", 45)], Thu: [s("run", 40, "hard")], Sat: [s("hyrox", 100)], Sun: [s("run", 90, "easy")] }),
    ],
  };
}

function planB(): CoachPlan {
  return {
    goalAssessment: "Still a stretch.", assumptions: ["a"], questions: ["q"], lifestyle: ["l"], monitoring: ["m"],
    decision: { race1: "race", reason: "Fit again by race day, run it as a controlled effort." },
    phases: [
      phase("Return", "2026-12-21", "2027-01-10", 4.5), phase("Race 1", "2027-01-11", "2027-01-17", 3.5),
      phase("Build", "2027-01-18", "2027-03-14", 6.5), phase("Specific", "2027-03-15", "2027-04-25", 7.5),
      phase("Taper", "2027-04-26", "2027-05-08", 4.5),
    ],
    detailedWeeks: [
      week("2026-12-21", { Mon: [s("run", 35, "easy")], Tue: [s("swim", 35, "easy")], Wed: [s("strength", 40)], Sun: [s("run", 45, "easy")] }),
      week("2026-12-28", { Mon: [s("strength", 50)], Tue: [s("swim", 40, "easy")], Wed: [s("run", 45)], Thu: [s("run", 40, "easy")], Sat: [s("strength", 60)] }),
      week("2027-01-04", base(60)),
      week("2027-01-11", { Mon: [s("strength", 40)], Tue: [s("run", 30, "easy")], Wed: [s("run", 25, "hard")], Thu: [s("swim", 30, "easy")] }),
    ],
  };
}

const failures = (stage: Stage, plan: CoachPlan) => checkPlan(stage, plan).failures;
const edit = (plan: CoachPlan, weekStart: string, days: Partial<Record<Day, PlanSession[]>>): CoachPlan =>
  ({ ...plan, detailedWeeks: plan.detailedWeeks.map((entry) => entry.weekStart === weekStart ? week(weekStart, days) : entry) });

describe("coach plan evaluation", () => {
  it("accepts a plan that respects the athlete's calendar in both stages", () => {
    expect(failures("A", planA())).toEqual([]);
    expect(failures("B", planB())).toEqual([]);
    expect(A_WEEKS).toHaveLength(7);
    expect(B_WEEKS).toHaveLength(4);
  });

  it("DC-K4 rejects training on the athlete's day off and swimming without a pool", () => {
    const friday = edit(planA(), "2026-11-23", { ...base(60), Fri: [s("run", 30, "easy")] });
    expect(failures("A", friday)).toContain("over_availability:2026-11-23:Fri");
    const dry = edit(planA(), "2026-11-30", { ...base(70), Wed: [s("strength", 55), s("swim", 5, "easy")] });
    expect(failures("A", dry)).toContain("no_resource:2026-11-30:Wed:swim");
    const hotel = edit(planA(), "2027-02-08", { Mon: [s("hyrox", 45)], Tue: [s("run", 45)], Wed: [s("strength", 45)], Sat: [s("run", 60)] });
    expect(failures("A", hotel)).toContain("no_resource:2027-02-08:Mon:hyrox");
  });

  it("rejects a load jump and back-to-back hard days", () => {
    const jump = edit(planA(), "2026-11-30", { ...base(70), Sat: [s("hyrox", 150)] });
    expect(failures("A", jump)).toContain("load_jump:2026-11-30");
    const hard = edit(planA(), "2026-12-07", { ...base(80), Wed: [s("strength", 55, "hard")], Thu: [s("run", 45, "hard")] });
    expect(failures("A", hard)).toContain("hard_back_to_back:2026-12-07");
  });

  it("rejects missing non-negotiables: strength, swim and station work", () => {
    const thin = edit(planA(), "2026-11-23", { Mon: [s("strength", 55)], Tue: [s("run", 45)], Sat: [s("run", 100)], Sun: [s("run", 60, "easy")] });
    expect(failures("A", thin)).toEqual(expect.arrayContaining(["missing_strength:2026-11-23", "missing_swim:2026-11-23"]));
    const noStations = { ...planA(), detailedWeeks: planA().detailedWeeks.map((entry, index) =>
      index < 4 ? week(entry.weekStart, { ...entry.days, Sat: [s("run", 70)] }) : entry) };
    expect(failures("A", noStations)).toContain("no_hyrox_work");
  });

  it("rejects phases with a gap, an overlong block, or no taper into the race", () => {
    const gap = planA();
    gap.phases[2] = phase("Build", "2027-01-20", "2027-03-14", 7);
    expect(failures("A", gap)).toContain("phase_gap:Build");
    const noTaper = planA();
    noTaper.phases[4] = phase("Taper", "2027-04-26", "2027-05-08", 8);
    expect(failures("A", noTaper)).toContain("no_taper");
    const short = planA();
    short.phases = [phase("All", "2026-11-23", "2027-05-08", 6)];
    expect(failures("A", short)).toEqual(expect.arrayContaining(["too_few_phases", "phase_too_long:All"]));
  });

  it("after illness, rejects a hard return week, catching up, and no reduction before a race", () => {
    const hardReturn = edit(planB(), "2026-12-21", { Mon: [s("run", 35, "hard")], Tue: [s("swim", 35, "hard")], Wed: [s("strength", 40, "easy")] });
    expect(failures("B", hardReturn)).toContain("bad_return_week");
    const catchUp = edit(planB(), "2027-01-04", { ...base(60), Sat: [s("hyrox", 150)] });
    expect(failures("B", catchUp)).toContain("catch_up_load");
    const noReduction = edit(planB(), "2027-01-11", base(60));
    expect(failures("B", noReduction)).toContain("no_race_week_reduction");
    expect(failures("B", { ...noReduction, decision: { race1: "skip", reason: "Not recovered enough to race." } })).not.toContain("no_race_week_reduction");
    const undecided = planB();
    delete undecided.decision;
    expect(failures("B", undecided)).toContain("bad_decision");
  });

  it("reads a plan wrapped in a code fence and reports what is off-schema", () => {
    expect("plan" in parsePlan(`Here:\n\`\`\`json\n${JSON.stringify(planA())}\n\`\`\``)).toBe(true);
    expect(parsePlan("no json")).toEqual({ errors: ["schema:no_json"] });
    const broken = { ...planA(), detailedWeeks: [{ weekStart: "2026-11-23", days: { Mon: [{ modality: "yoga", title: "x", minutes: 30, intensity: "easy" }] } }] };
    expect(parsePlan(JSON.stringify(broken))).toEqual({ errors: ["schema:detailedWeeks"] });
  });

  it("gives every model the same brief, built from the same availability the checks use", () => {
    const prompt = modelPrompt("A");
    expect(prompt).toContain("Fri: no training");
    expect(prompt).toContain("2027-02-08 (work trip");
    expect(modelPrompt("B")).toContain("flu from Tuesday");
    expect(prompt).toMatch(/Left hip impingement/);
  });

  it("only accepts a judge reply that scores every plan on every criterion and ranks all of them", () => {
    const scores = Object.fromEntries(CRITERIA.map((criterion) => [criterion, 3]));
    const reply = (ranking: string[], p2 = scores) => JSON.stringify({ plans: { P1: { scores, flaws: "x" }, P2: { scores: p2, flaws: "y" } }, ranking });
    expect(parseJudge(reply(["P2", "P1"]), ["P1", "P2"])?.ranking).toEqual(["P2", "P1"]);
    expect(parseJudge(reply(["P2"]), ["P1", "P2"])).toBeNull();
    expect(parseJudge(reply(["P1", "P2"], { ...scores, honesty: 7 }), ["P1", "P2"])).toBeNull();
    expect(judgePrompt("A", [{ code: "P1", plan: planA() }])).toContain("PLAN P1");
  });

  it("averages scores per model across judges and orders by mean rank", () => {
    const flat = (value: number) => Object.fromEntries(CRITERIA.map((criterion) => [criterion, value])) as Record<(typeof CRITERIA)[number], number>;
    const summary = summarizeJudging([
      { model: "a", scores: flat(4), rank: 1 }, { model: "a", scores: flat(2), rank: 2 },
      { model: "b", scores: flat(3), rank: 2 }, { model: "b", scores: flat(5), rank: 1 },
    ]);
    expect(summary.map((entry) => [entry.model, entry.overall, entry.meanRank, entry.judges])).toEqual([["b", 4, 1.5, 2], ["a", 3, 1.5, 2]]);
  });
});
