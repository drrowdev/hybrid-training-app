import { describe, expect, it } from "vitest";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { COACH_PROGRAM_ID, coachProgramInstance, planToProgram, weekToRows } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";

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

describe("the sessions of one accepted week", () => {
  const laid = (days: Partial<Record<Day, LayoutSession[]>>, weekStart = "2027-01-18"): WeekLayout => ({
    weekStart, reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [], ...days },
  });
  const made = (modality: LayoutSession["modality"], title: string, extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title, minutes: 45, intensity: "moderate", ...extra });
  const options = { today, catalog, weekIndex: 3, proposalId: "proposal-1" };

  it("writes a strength or HYROX session that has exercises, as a workout of the program, and says which layout wrote it", () => {
    const { rows, skipped } = weekToRows(laid({ Mon: [made("strength", "Full body", { parts: lift })], Sat: [made("hyrox", "Carry practice", { parts: stations })] }), options);
    expect(skipped).toEqual([]);
    expect(rows.map((row) => [row.ref, row.date, row.week_index, row.day_index, row.slot])).toEqual([
      ["coach:2027-01-18:Mon:single", "2027-01-18", 3, 0, "single"],
      ["coach:2027-01-18:Sat:single", "2027-01-23", 3, 5, "single"],
    ]);
    expect(rows[0]!.prescription.meta?.coachSession).toEqual({ weekStart: "2027-01-18", day: "Mon", minutes: 45, intensity: "moderate", modality: "strength", proposalId: "proposal-1" });
    expect(rows[0]!.prescription.programRef).toBe(rows[0]!.ref);
    expect(rows[0]!.prescription.items).toHaveLength(6);
  });

  it("leaves out what the coach's program does not carry, and says what each was: a run, ride or mobility session with steps, a swim, and one set elsewhere", () => {
    const { rows, skipped } = weekToRows(laid({
      Mon: [made("run", "Easy run", { steps: ["40 min easy"] })], Tue: [made("swim", "Easy swim", { steps: ["Easy"] })], Wed: [made("bike", "Long ride", { steps: ["2 h"] })],
      Thu: [made("run", "Runna run", { held: true })], Fri: [made("mobility", "Mobility", { steps: ["20 min"] })], Sat: [made("strength", "Lift", { parts: lift })],
    }), options);
    expect(rows.map((row) => row.title)).toEqual(["Lift"]);
    expect(skipped.map((entry) => [entry.title, entry.modality, entry.reason])).toEqual([
      ["Easy run", "run", "no_parts"], ["Easy swim", "swim", "swim"], ["Long ride", "bike", "no_parts"], ["Runna run", "run", "external"], ["Mobility", "mobility", "no_parts"],
    ]);
  });

  it("writes a ride that is one cardio part as a cardio workout, and leaves out the same ride written as steps (varying only the detail)", () => {
    const ride: CoachPart[] = [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 5400 }] }];
    const written = weekToRows(laid({ Sat: [made("bike", "Long ride", { minutes: 90, parts: ride })] }), options);
    expect(written.skipped).toEqual([]);
    expect(written.rows).toHaveLength(1);
    const [row] = written.rows;
    expect(row!.role).toBe("cardio");
    expect(row!.prescription.items).toHaveLength(1);
    expect(row!.prescription.items[0]).toMatchObject({ kind: "cardio_z2", meta: { modality: "bike" } });
    expect(row!.prescription.meta?.coachSession).toMatchObject({ modality: "bike", minutes: 90 });
    const asSteps = weekToRows(laid({ Sat: [made("bike", "Long ride", { minutes: 90, steps: ["90 min easy"] })] }), options);
    expect(asSteps.rows).toEqual([]);
    expect(asSteps.skipped.map((entry) => entry.reason)).toEqual(["no_parts"]);
  });

  it("does not write a day that has gone, and writes today", () => {
    const week = laid({ Mon: [made("strength", "Monday", { parts: lift })], Tue: [made("strength", "Tuesday", { parts: lift })], Wed: [made("strength", "Wednesday", { parts: lift })] });
    const { rows, skipped } = weekToRows(week, { ...options, today: "2027-01-19" });
    expect(rows.map((row) => row.title)).toEqual(["Tuesday", "Wednesday"]);
    expect(skipped).toEqual([{ date: "2027-01-18", title: "Monday", modality: "strength", reason: "past" }]);
  });

  it("puts a day's two workouts in the morning and the evening, counting only those that are written, and leaves a third out", () => {
    const week = laid({ Mon: [made("run", "Runna run", { held: true }), made("strength", "Lift", { parts: lift })], Wed: [made("strength", "First", { parts: lift }), made("hyrox", "Second", { parts: stations }), made("strength", "Third", { parts: lift })] });
    const { rows, skipped } = weekToRows(week, options);
    expect(rows.map((row) => [row.title, row.slot])).toEqual([["Lift", "single"], ["First", "am"], ["Second", "pm"]]);
    expect(rows.map((row) => row.ref)).toEqual(["coach:2027-01-18:Mon:single", "coach:2027-01-18:Wed:am", "coach:2027-01-18:Wed:pm"]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Runna run", "external"], ["Third", "cannot_build"]]);
  });

  it("leaves out only the session it cannot build, and names it: an exercise that is not in the catalog does not stop the rest of the week", () => {
    const unknown: CoachPart[] = [{ kind: "movement", slug: "not-a-movement", sets: 3, reps: "5" }];
    const { rows, skipped } = weekToRows(laid({ Mon: [made("strength", "Made up", { parts: unknown })], Tue: [made("strength", "Lift", { parts: lift })] }), options);
    expect(rows.map((row) => row.title)).toEqual(["Lift"]);
    expect(skipped).toEqual([{ date: "2027-01-18", title: "Made up", modality: "strength", reason: "cannot_build" }]);
    // Varying one input: the same session with a movement the catalog has is written.
    expect(weekToRows(laid({ Mon: [made("strength", "Made up", { parts: lift })] }), options).rows).toHaveLength(1);
  });

  it("leaves out a session whose parts are not parts, and says it could not be built and not that it had no exercises", () => {
    const { rows, skipped } = weekToRows(laid({ Mon: [made("strength", "Odd", { parts: [{ kind: "mystery" }] as unknown as CoachPart[] })], Tue: [made("strength", "Lift", { parts: lift })] }), options);
    expect(rows.map((row) => row.title)).toEqual(["Lift"]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Odd", "cannot_build"]]);
  });
});
