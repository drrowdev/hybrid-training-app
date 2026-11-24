import { describe, expect, it } from "vitest";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { COACH_PROGRAM_ID, coachProgramInstance, planToProgram } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";

const catalog = seedCatalog();
const lift: CoachPart[] = [
  { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 },
  { kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" },
];
const run: CoachPart[] = [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Run", effort: "easy", seconds: 2400 }] }];
const stations: CoachPart[] = [{ kind: "circuit", name: "Carry", rounds: 4, movements: [{ slug: "sled-drag-light", metres: 10 }, { slug: "farmer-carry-db", metres: 30, load: "24 kg" }] }];
const session = (modality: PlanSession["modality"], title: string, parts?: CoachPart[], minutes = 45): PlanSession =>
  ({ modality, title, minutes, intensity: "easy", ...(parts ? { parts } : {}) });
const planOf = (...weeks: CoachPlan["detailedWeeks"]): CoachPlan => ({
  goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [], detailedWeeks: weeks,
});
const week1 = {
  weekStart: "2027-01-18", days: {
    Mon: [session("strength", "Full body", lift)], Tue: [session("swim", "Easy swim")],
    Wed: [session("run", "Easy run", run), session("strength", "Evening lift", lift)], Sat: [session("hyrox", "Carry practice", stations)],
  },
} satisfies CoachPlan["detailedWeeks"][number];
const week2 = { weekStart: "2027-01-25", days: { Mon: [session("strength", "Full body", lift)], Thu: [session("run", "Easy run", run)] } };
const today = "2027-01-17";

describe("coach-owned program from a plan", () => {
  it("turns each session into a dated workout with its own exercises and a stable identity", () => {
    const program = planToProgram(planOf(week1, week2), { today, catalog });
    expect(program.issues).toEqual([]);
    expect(program).toMatchObject({ startedOn: "2027-01-18", weeks: 2, trainingDays: [0, 2, 3, 5], twoADay: true });
    expect(program.rows.map((row) => [row.ref, row.date, row.week_index, row.day_index, row.slot])).toEqual([
      ["coach:2027-01-18:Mon:single", "2027-01-18", 0, 0, "single"],
      ["coach:2027-01-18:Wed:am", "2027-01-20", 0, 2, "am"],
      ["coach:2027-01-18:Wed:pm", "2027-01-20", 0, 2, "pm"],
      ["coach:2027-01-18:Sat:single", "2027-01-23", 0, 5, "single"],
      ["coach:2027-01-25:Mon:single", "2027-01-25", 1, 0, "single"],
      ["coach:2027-01-25:Thu:single", "2027-01-28", 1, 3, "single"],
    ]);
    const monday = program.rows[0]!;
    expect(monday.prescription.programRef).toBe(monday.ref);
    expect(monday.prescription.items).toHaveLength(6);
    expect(monday.prescription.meta?.coachSession).toEqual({ weekStart: "2027-01-18", day: "Mon", minutes: 45, intensity: "easy", modality: "strength" });
    expect(monday.prescription.items.every((item) => typeof item.meta?.authoredPartId === "string")).toBe(true);
    expect(program.rows[3]!.prescription.items).toHaveLength(8);
    expect(program.rows[1]!.role).toBe("cardio");
    expect(program.rows.every((row) => row.session_modality !== "")).toBe(true);
  });

  it("leaves a swim to the swimming module and a session already in the past out of the program", () => {
    const program = planToProgram(planOf(week1, week2), { today: "2027-01-19", catalog });
    expect(program.skipped).toEqual([
      { date: "2027-01-18", title: "Full body", reason: "past" },
      { date: "2027-01-19", title: "Easy swim", reason: "swim" },
    ]);
    expect(program.rows[0]!.date).toBe("2027-01-20");
  });

  it("leaves a race out of the program without calling it a session it cannot build", () => {
    const race = planOf({ weekStart: "2027-01-18", days: { Mon: [session("strength", "Full body", lift)], Sun: [{ ...session("hyrox", "The race", undefined, 100), race: true }] } });
    const program = planToProgram(race, { today: "2027-01-17", catalog });
    expect(program.issues).toEqual([]);
    expect(program.skipped).toEqual([{ date: "2027-01-24", title: "The race", reason: "race" }]);
    expect(program.rows).toHaveLength(1);
  });

  it("leaves a run that another coach programs out of the program, and still refuses a run left unwritten", () => {
    const external = planOf({ weekStart: "2027-01-18", days: { Mon: [session("strength", "Full body", lift)], Wed: [{ ...session("run", "Runna run"), external: true }] } });
    const program = planToProgram(external, { today: "2027-01-17", catalog });
    expect(program.issues).toEqual([]);
    expect(program.skipped).toEqual([{ date: "2027-01-20", title: "Runna run", reason: "external" }]);
    const unwritten = planOf({ weekStart: "2027-01-18", days: { Wed: [session("run", "Run")] } });
    expect(planToProgram(unwritten, { today: "2027-01-17", catalog }).issues.map((issue) => issue.code)).toEqual(["no_parts"]);
  });

  it("leaves a ride out of the program, which the athlete rides and the watch records, without refusing the plan", () => {
    const riding = planOf({ weekStart: "2027-01-18", days: { Mon: [session("strength", "Full body", lift)], Sun: [session("bike", "Long ride", undefined, 180)] } });
    const program = planToProgram(riding, { today: "2027-01-17", catalog });
    expect(program.issues).toEqual([]);
    expect(program.skipped).toEqual([{ date: "2027-01-24", title: "Long ride", reason: "no_parts" }]);
    expect(program.rows).toHaveLength(1);
  });
  it("does not apply a plan with a session it cannot build, and says which", () => {
    const bad = planOf({
      weekStart: "2027-01-18", days: {
        Mon: [session("strength", "No exercises")],
        Tue: [session("strength", "Made up", [{ kind: "movement", slug: "made-up-lift", sets: 3, reps: "5" }])],
        Wed: [session("run", "A", run), session("run", "B", run), session("run", "C", run)],
        Thu: [session("mobility", "Stretch")],
      },
    });
    const issues = planToProgram(bad, { today, catalog }).issues.map((issue) => `${issue.where}:${issue.code}`);
    expect(issues).toEqual(["coach:2027-01-18:Mon:single:no_parts", "coach:2027-01-18:Tue:single:unknown_slug", "2027-01-20:too_many_sessions"]);
  });

  it("refuses weeks that do not start on a Monday or do not follow each other", () => {
    expect(planToProgram(planOf({ ...week1, weekStart: "2027-01-19" }), { today, catalog }).issues.map((issue) => issue.code)).toContain("not_monday");
    expect(planToProgram(planOf(week1, { ...week2, weekStart: "2027-02-01" }), { today, catalog }).issues.map((issue) => issue.code)).toContain("week_gap");
    expect(planToProgram(planOf(), { today, catalog }).issues.map((issue) => issue.code)).toEqual(["no_weeks"]);
  });

  it("keeps the plan it followed in the program, whole, for the coach's next review", () => {
    const plan = { ...planOf(week1), goalAssessment: "Keep the base." };
    expect(coachProgramInstance(plan)).toEqual({ version: 1, goalAssessment: "Keep the base.", phases: [], detailedWeeks: plan.detailedWeeks });
    expect(COACH_PROGRAM_ID).toBe("coach");
  });
});
