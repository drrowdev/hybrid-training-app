import { describe, expect, it } from "vitest";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { COACH_PROGRAM_ID, coachProgramInstance, planToProgram, weekToRows, type RecordedSession } from "./coach-program";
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

  it("DC-R3: assigns only executable workouts to program slots beside a swim and an external class", () => {
    const made = planToProgram(planOf({ weekStart: week1.weekStart, days: { Mon: [
      session("swim", "Swim"), session("run", "Run", run), { ...session("mobility", "Class"), external: true },
      session("strength", "Lift", lift),
    ] } }), { today, catalog });
    expect(made.issues).toEqual([]);
    expect(made.rows.map(({ slot, title }) => [slot, title])).toEqual([["am", "Run"], ["pm", "Lift"]]);
    expect(made.skipped.map((entry) => entry.reason)).toEqual(["swim", "external"]);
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

  it("leaves a swim the swimming plan sets out of the program and out of what it names as left out, since the plan already holds it; a swim the coach wrote is still named", () => {
    const planned = made("swim", "Technique & base · 1325 m", { held: true, setBy: "swim_plan", steps: ["Warm-up: 100 m freestyle"] });
    const { rows, skipped } = weekToRows(laid({ Tue: [planned], Fri: [made("swim", "Easy swim", { steps: ["Easy"] })], Sat: [made("strength", "Lift", { parts: lift })] }), options);
    expect(rows.map((row) => row.title)).toEqual(["Lift"]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Easy swim", "swim"]]);
  });

  describe("warm-up sets", () => {
    const drill: CoachPart = { kind: "movement", slug: "goblet-squat", role: "warmup", sets: 2, reps: "8", load: "RIR 3" };
    const rowOf = (parts: CoachPart[]) => weekToRows(laid({ Mon: [made("strength", "Full body", { parts })] }), options).rows[0]!;
    const kinds = (parts: CoachPart[]) => rowOf(parts).prescription.items.map((item) => item.kind);

    it("writes the sets of a drill marked as a warm-up as warm-up sets, wherever it is, and leaves the rest of the session as it was built (varying only the role)", () => {
      const as = (role: "warmup" | "accessory"): CoachPart[] => [...lift, { ...drill, role } as CoachPart];
      expect(kinds(as("warmup"))).toEqual(["main", "main", "main", "accessory", "accessory", "accessory", "warmup", "warmup"]);
      expect(kinds(as("accessory"))).toEqual(["main", "main", "main", "accessory", "accessory", "accessory", "accessory", "accessory"]);
      expect(rowOf(as("warmup")).prescription.items.slice(0, 6)).toEqual(rowOf(as("accessory")).prescription.items.slice(0, 6));
    });

    it("does not write the ramp the coach gave a lift the session has a main part of, which the application adds from the athlete's own warm-up settings (varying only the movement)", () => {
      const ramp = (slug: string): CoachPart => ({ kind: "movement", slug, role: "warmup", sets: 2, reps: "8", load: "50%" });
      const items = (slug: string) => rowOf([ramp(slug), ...lift]).prescription.items;
      expect(items("bench-press-flat").map((item) => item.kind)).toEqual(["main", "main", "main", "accessory", "accessory", "accessory"]);
      expect(items("goblet-squat").map((item) => item.kind)).toEqual(["warmup", "warmup", "main", "main", "main", "accessory", "accessory", "accessory"]);
    });

    it("does not write a warm-up of an accessory the session works, and keeps an easier version of a main lift, which is another movement", () => {
      const parts: CoachPart[] = [
        { kind: "movement", slug: "leg-press-45", role: "warmup", sets: 1, reps: "10", load: "RIR 3" },
        { kind: "movement", slug: "pull-up-overhand", role: "warmup", sets: 2, reps: "4" },
        { kind: "movement", slug: "weighted-pull-up", role: "main", sets: 3, reps: "4", load: "17.5 kg" },
        { kind: "movement", slug: "leg-press-45", role: "accessory", sets: 3, reps: "10", load: "RIR 2" },
      ];
      const items = rowOf(parts).prescription.items;
      expect(items.map((item) => `${item.kind} ${item.movementSlug}`)).toEqual([
        "warmup pull-up-overhand", "warmup pull-up-overhand", "main weighted-pull-up", "main weighted-pull-up", "main weighted-pull-up", "accessory leg-press-45", "accessory leg-press-45", "accessory leg-press-45",
      ]);
    });

    it("gives a drill a place of its own, which is not the identity of any lift of the session", () => {
      const items = rowOf([drill, ...lift]).prescription.items;
      const identity = (item: (typeof items)[number]) => [item.meta?.authoredPartId, item.meta?.authoredMovementId];
      const warmups = items.filter((item) => item.kind === "warmup");
      expect(new Set(warmups.map((item) => identity(item).join())).size).toBe(1);
      for (const other of items.filter((item) => item.kind !== "warmup")) expect(identity(other)).not.toEqual(identity(warmups[0]!));
    });

    it("marks a warm-up of a movement whose load counts the bodyweight, so its kilograms are the load added to the belt (varying only the movement)", () => {
      const of = (slug: string): CoachPart[] => [{ kind: "movement", slug, role: "warmup", sets: 2, reps: "5", load: "10 kg" } as CoachPart, ...lift];
      const marked = (slug: string) => rowOf(of(slug)).prescription.items.filter((item) => item.kind === "warmup").map((item) => item.systemLoad);
      expect(marked("goblet-squat")).toEqual([undefined, undefined]);
      expect(marked("weighted-pull-up")).toEqual([true, true]);
    });

    it("counts a warm-up as no work in the stress the session is planned at (varying only the role)", () => {
      const as = (role: "warmup" | "accessory"): CoachPart[] => [{ ...drill, role } as CoachPart, ...lift];
      expect(rowOf(as("warmup")).effective_stress_load).toBeLessThan(rowOf(as("accessory")).effective_stress_load!);
    });
  });

  it("DC-K4: a conditional run keeps both the decision to start and the effort cue on the scheduled workout", () => {
    const condition = "Only run if the earlier outing felt normal.";
    const cue = "Keep a conversational effort.";
    const parts: CoachPart[] = [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", notes: cue,
      intervals: [{ label: "Easy", effort: "easy", seconds: 2700 }] }];
    const item = (note?: string) => weekToRows(laid({ Sat: [made("run", "Long run", { note, parts })] }), options)
      .rows[0]!.prescription.items[0]!;
    expect(item(condition)).toMatchObject({ notes: `${condition} ${cue}`, cardioPlan: { effort: `${condition} ${cue}` },
      meta: { intervals: [{ effort: "easy", target: { seconds: 2700 } }] } });
    expect(item(cue).cardioPlan?.effort).toBe(cue);
    expect(item().cardioPlan?.effort).toBe(cue);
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

describe("the days gone by and the runs another app sets", () => {
  const laid = (days: Partial<Record<Day, LayoutSession[]>>, weekStart = "2027-01-18"): WeekLayout => ({
    weekStart, reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [], ...days },
  });
  const made = (modality: LayoutSession["modality"], title: string, extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title, minutes: 45, intensity: "moderate", ...extra });
  const slugOf = (kind: "run" | "bike" | "row") => catalog.find((entry) => entry.modality === kind)?.slug;
  const options = { today: "2027-01-20", catalog, weekIndex: 3, proposalId: "proposal-1", cardioSlug: slugOf };
  const done: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", sets: 3, reps: 5, load: "90 kg" }, { kind: "movement", slug: "leg-press-45", sets: 2, reps: 10 }];
  const gone = (over: Partial<Extract<RecordedSession, { kind: "cardio" }>> = {}): RecordedSession => ({ kind: "cardio", date: "2027-01-19", modality: "run", minutes: 43, title: "Running", ...over });
  const lifted = (over: Partial<Extract<RecordedSession, { kind: "strength" }>> = {}): RecordedSession => ({ kind: "strength", date: "2027-01-18", modality: "strength", minutes: 60, title: "Upper", parts: done, sessionId: "session-1", ...over });

  it("holds a place on its day for a run another app sets, one steady interval of its length, and only when a movement is given for it (varying only the movement)", () => {
    const week = laid({ Thu: [made("run", "Runna run", { held: true, minutes: 50 })] });
    const held = weekToRows(week, options);
    expect(held.skipped).toEqual([]);
    expect(held.rows).toHaveLength(1);
    const [row] = held.rows;
    expect([row!.date, row!.slot, row!.role, row!.title]).toEqual(["2027-01-21", "single", "cardio", "Runna run"]);
    expect(row!.prescription.items).toHaveLength(1);
    expect(row!.prescription.items[0]).toMatchObject({ meta: { modality: "run" } });
    expect(row!.prescription.meta?.coachSession).toMatchObject({ modality: "run", minutes: 50, setElsewhere: true });
    expect(JSON.stringify(row!.prescription.items)).toContain("3000");
    expect(row!.prescription.meta?.coachSession).not.toHaveProperty("recorded");
    expect(weekToRows(week, { ...options, cardioSlug: () => undefined }).skipped.map((entry) => entry.reason)).toEqual(["external"]);
  });

  it("holds no place for what another app sets that is not a run, or for a run on a day that has gone", () => {
    const week = laid({ Tue: [made("run", "Runna run", { held: true })], Thu: [made("bike", "Their ride", { held: true }), made("mobility", "Their class", { held: true })] });
    const { rows, skipped } = weekToRows(week, options);
    expect(rows).toEqual([]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Runna run", "external"], ["Their ride", "external"], ["Their class", "external"]]);
  });

  it("holds a place for a run set elsewhere only while the day has room, counting the sessions before it", () => {
    const week = laid({ Thu: [made("strength", "First", { parts: lift }), made("strength", "Second", { parts: lift }), made("run", "Runna run", { held: true })] });
    const { rows, skipped } = weekToRows(week, options);
    expect(rows.map((row) => [row.title, row.slot])).toEqual([["First", "am"], ["Second", "pm"]]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Runna run", "cannot_build"]]);
  });

  it("records a run the athlete did on a day that has gone as a row of that day, marked as recorded and not planned, and leaves today and later days to the layout", () => {
    const week = laid({ Tue: [made("strength", "Planned lift", { parts: lift })] });
    const { rows, skipped } = weekToRows(week, { ...options, recorded: [gone({ date: "2027-01-19" }), gone({ date: "2027-01-20" })] });
    expect(rows.map((row) => [row.date, row.title, row.slot])).toEqual([["2027-01-19", "Running", "single"]]);
    expect(rows[0]!.prescription.meta?.coachSession).toMatchObject({ modality: "run", minutes: 43, recorded: true });
    expect(JSON.stringify(rows[0]!.prescription.items)).toContain("2580");
    expect(rows[0]!.role).toBe("cardio");
    expect(skipped).toEqual([{ date: "2027-01-19", title: "Planned lift", modality: "strength", reason: "past" }]);
    expect(weekToRows(week, { ...options, cardioSlug: () => undefined, recorded: [gone({ date: "2027-01-19" })] }).skipped.map((entry) => entry.reason)).toEqual(["past", "cannot_build"]);
  });

  it("records a strength session they logged with the sets they did, and says which of their sessions it is", () => {
    const { rows, skipped } = weekToRows(laid({}), { ...options, recorded: [lifted()] });
    expect(skipped).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2027-01-18", title: "Upper", slot: "single", linkSessionId: "session-1" });
    expect(rows[0]!.prescription.items).toHaveLength(5);
    expect(rows[0]!.prescription.meta?.coachSession).toMatchObject({ modality: "strength", minutes: 60, recorded: true });
    expect(weekToRows(laid({}), { ...options, recorded: [gone({ date: "2027-01-18" })] }).rows[0]).not.toHaveProperty("linkSessionId");
  });

  it("records a ride and a row on the movement of their own kind", () => {
    const { rows } = weekToRows(laid({}), { ...options, recorded: [gone({ date: "2027-01-18", modality: "bike", title: "Riding" }), gone({ date: "2027-01-19", modality: "row", title: "Rowing" })] });
    expect(rows.map((row) => [row.title, (row.prescription.items[0] as { meta?: { modality?: string } }).meta?.modality])).toEqual([["Riding", "bike"], ["Rowing", "row"]]);
  });

  it("puts what was done on one day in the morning and the evening, and leaves a third out", () => {
    const { rows, skipped } = weekToRows(laid({}), { ...options, recorded: [lifted(), gone({ date: "2027-01-18" }), gone({ date: "2027-01-18", modality: "bike", title: "Riding" })] });
    expect(rows.map((row) => [row.title, row.slot])).toEqual([["Upper", "am"], ["Running", "pm"]]);
    expect(skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Riding", "cannot_build"]]);
  });
});

