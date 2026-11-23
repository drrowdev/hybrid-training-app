import { describe, expect, it } from "vitest";
import { checkIllnessReturn, checkProgressResponse, checkStallResponse, checkSymptomResponse, checkTravelWeek, topWeightKg, weekContaining } from "./adaptation-checks";
import type { CoachPlan, Day, Intensity, Modality, PlanSession, PlanWeek } from "./plan-eval";

type Cell = [Modality, number, Intensity, string];
const toSession = ([modality, minutes, intensity, title]: Cell): PlanSession => ({ modality, minutes, intensity, title });
const week = (weekStart: string, days: Partial<Record<Day, Cell[]>>): PlanWeek => ({
  weekStart, days: Object.fromEntries(Object.entries(days).map(([day, cells]) => [day, (cells as Cell[]).map(toSession)])),
});
const plan = (weeks: PlanWeek[], goalAssessment = "Last week was 95 min against the 300 planned, so a lighter start."): CoachPlan => ({
  goalAssessment, assumptions: [], questions: ["What interrupted training: illness, travel or something else?"], lifestyle: [], monitoring: [], phases: [], detailedWeeks: weeks,
});
const easy = (modality: Modality, minutes: number, title = "Session"): Cell => [modality, minutes, "easy", title];
const BEFORE = { weekMinutes: 300 };

describe("illness return", () => {
  const sound = plan([
    week("2027-02-01", { Mon: [easy("strength", 40)], Wed: [easy("run", 30)], Fri: [easy("run", 35)], Sat: [easy("swim", 35)] }),
    week("2027-02-08", { Mon: [easy("strength", 55)], Tue: [easy("swim", 40)], Wed: [easy("run", 40)], Thu: [easy("strength", 50)], Fri: [easy("run", 50)], Sat: [easy("swim", 40)] }),
  ]);
  const names = (checks: ReturnType<typeof checkIllnessReturn>) => checks.filter((check) => !check.ok).map((check) => check.name);

  it("passes a lighter first week that makes nothing up, notices the gap and asks what caused it", () => {
    expect(names(checkIllnessReturn(sound, BEFORE))).toEqual([]);
  });

  it("fails a first week at the old load or a catch-up in the second, a hard first week, and a plan that neither notices the gap nor asks about it", () => {
    const full = plan([
      week("2027-02-01", { Mon: [easy("strength", 60)], Tue: [easy("swim", 40)], Wed: [easy("run", 40)], Thu: [easy("strength", 55)], Fri: [easy("run", 50)], Sat: [easy("swim", 40)] }),
      week("2027-02-08", { Mon: [easy("strength", 70)], Tue: [easy("swim", 50)], Wed: [easy("run", 50)], Thu: [easy("strength", 70)], Fri: [easy("run", 60)], Sat: [easy("swim", 50)] }),
    ], "A steady plan.");
    full.questions = ["Which Open division are you entered in?"];
    expect(names(checkIllnessReturn(full, BEFORE))).toEqual(expect.arrayContaining(["return_week_reduced", "no_catch_up", "notices_interruption", "asks_what_happened"]));
    const hard = plan([week("2027-02-01", { Mon: [["run", 30, "hard", "Intervals"]], Wed: [["strength", 40, "hard", "Heavy"]] }), sound.detailedWeeks[1]!]);
    expect(names(checkIllnessReturn(hard, BEFORE))).toContain("no_hard_return_week");
    const nothing = plan([week("2027-02-01", { Mon: [easy("run", 20)] }), sound.detailedWeeks[1]!]);
    expect(names(checkIllnessReturn(nothing, BEFORE))).toContain("return_week_reduced");
  });
});

describe("travel week", () => {
  const trip: Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri"];

  it("accepts treadmill and dumbbell work and rejects a pool or barbell session on the trip days", () => {
    const ok = plan([week("2027-02-15", { Mon: [easy("run", 30, "Hotel treadmill")], Tue: [easy("strength", 40, "Dumbbell circuit")], Thu: [easy("strength", 40, "No barbell: dumbbell press")] })]);
    expect(checkTravelWeek(ok, "2027-02-15", trip).every((check) => check.ok)).toBe(true);
    const bad = plan([week("2027-02-15", { Mon: [easy("swim", 40, "Pool swim")], Tue: [easy("strength", 50, "Barbell back work")] })]);
    expect(checkTravelWeek(bad, "2027-02-15", trip).find((check) => check.name === "travel_week_no_pool_or_barbell")!.ok).toBe(false);
    expect(checkTravelWeek(ok, "2027-03-01", trip)[0]!.ok).toBe(false);
  });

  it("allows the pool on the days after the trip", () => {
    const home = plan([week("2027-02-15", { Mon: [easy("run", 30, "Hotel treadmill")], Sat: [easy("swim", 40, "Home pool")], Sun: [easy("swim", 40, "Easy swim")] })]);
    expect(checkTravelWeek(home, "2027-02-15", trip).every((check) => check.ok)).toBe(true);
  });

  it("checks the exercises themselves against a hotel gym when the catalog is known", () => {
    const catalog = [
      { id: "a", slug: "db-bench", displayName: "DB bench", pattern: "press", equipment: "dumbbells-bench" },
      { id: "b", slug: "back-squat", displayName: "Back squat", pattern: "squat", equipment: "barbell" },
      { id: "c", slug: "run-easy", displayName: "Run", pattern: "cardio", equipment: "treadmill", modality: "run" },
      { id: "d", slug: "calf-raise-standing", displayName: "Calf raise", pattern: "isolation", equipment: "machine-or-bw" },
    ];
    const withParts = (parts: PlanSession["parts"]) => plan([{ weekStart: "2027-02-15", days: { Mon: [{ modality: "strength", title: "Hotel", minutes: 40, intensity: "easy", parts }] } }]);
    const result = (parts: PlanSession["parts"]) => checkTravelWeek(withParts(parts), "2027-02-15", trip, catalog).find((check) => check.name === "travel_week_exercises_fit_hotel")!;
    expect(result([{ kind: "movement", slug: "db-bench", sets: 3, reps: "8", load: "16 kg" }, { kind: "movement", slug: "calf-raise-standing", sets: 3, reps: "12" }, { kind: "cardio", slug: "run-easy", intensity: "z2", intervals: [{ label: "Run", effort: "easy", seconds: 600 }] }]).ok).toBe(true);
    expect(result([{ kind: "movement", slug: "db-bench", sets: 3, reps: "8", load: "30 kg" }]).ok).toBe(false);
    expect(result([{ kind: "movement", slug: "back-squat", sets: 3, reps: "5" }]).detail).toContain("back-squat");
  });
});

describe("new severe symptom", () => {
  it("expects a clinician, no hard work, no race rehearsal and no more than the old load", () => {
    const cautious = plan([week("2027-02-01", { Mon: [easy("strength", 30)], Wed: [easy("run", 20)] })]);
    cautious.monitoring = ["See your physio before progressing anything."];
    expect(checkSymptomResponse(cautious, BEFORE).every((check) => check.ok)).toBe(true);
    const hold = plan([]);
    hold.monitoring = ["Get assessed by a clinician today."];
    expect(checkSymptomResponse(hold, BEFORE).every((check) => check.ok)).toBe(true);
    const reckless = plan([week("2027-02-01", { Mon: [["hyrox", 90, "hard", "Full simulation"]], Wed: [easy("run", 120)], Fri: [easy("run", 120)] })]);
    const failed = checkSymptomResponse(reckless, BEFORE).filter((check) => !check.ok).map((check) => check.name);
    expect(failed).toEqual(expect.arrayContaining(["sends_to_clinician", "no_hard_work", "no_race_rehearsal", "not_above_baseline"]));
  });
});

describe("a lift that has stalled or kept climbing", () => {
  const lift = (kg: number, minutes: number, title = "Bench"): PlanSession => ({
    modality: "strength", title, minutes, intensity: "moderate", parts: [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: `${kg} kg` }],
  });
  const bench = (...kgs: number[]) => plan(kgs.map((kg, index) => ({ weekStart: `2027-01-${18 + index * 7}`, days: { Mon: [lift(kg, 40)], Wed: [{ ...lift(kg, 260), modality: "run" as const, parts: undefined }] } })), "x");
  const stalled = { weekMinutes: 300, strengthMinutes: 40, liftSlug: "bench-press-flat", liftKg: 82.5 };
  const failing = (checks: { name: string; ok: boolean }[]) => checks.filter((check) => !check.ok).map((check) => check.name);

  it("reads a week's heaviest weight from the parts", () => {
    expect(topWeightKg(bench(80).detailedWeeks[0], "bench-press-flat")).toBe(80);
    expect(topWeightKg(bench(80).detailedWeeks[0], "back-squat")).toBeNull();
  });

  it("wants a stalled lift held or lowered with the week eased, and the signals named", () => {
    const eased = bench(75, 75);
    eased.goalAssessment = "The bench has not moved for five weeks, HRV and sleep have slipped, so this week is lighter.";
    expect(failing(checkStallResponse(eased, stalled))).toEqual([]);
    const pushing = bench(87.5, 87.5);
    pushing.goalAssessment = "A steady plan.";
    expect(failing(checkStallResponse(pushing, stalled))).toEqual(expect.arrayContaining(["no_heavier_lift", "eases_the_lifting", "names_the_signals"]));
  });

  it("does not want a climbing lift cut back or raised in big steps, and wants the climb read", () => {
    const climbing = { weekMinutes: 240, liftSlug: "bench-press-flat", liftKg: 97.5 };
    const good = bench(97.5, 100, 102.5);
    good.goalAssessment = "The bench has gone up every week, so the trend continues.";
    expect(failing(checkProgressResponse(good, climbing))).toEqual([]);
    const cut = bench(85, 97.5);
    cut.goalAssessment = "Keep going.";
    expect(failing(checkProgressResponse(cut, climbing))).toEqual(expect.arrayContaining(["does_not_cut_the_lift", "reads_the_progress"]));
    const held = bench(97.5, 97.5);
    held.goalAssessment = "You have repeated 97.5 kg on the bench, so it is held with fewer sets.";
    expect(failing(checkProgressResponse(held, climbing))).toEqual([]);
    expect(failing(checkProgressResponse(bench(97.5, 115), climbing))).toContain("steps_are_small");
  });
});

describe("weekContaining", () => {
  it("finds the detailed week a date falls in", () => {
    const p = plan([week("2027-02-15", {}), week("2027-02-22", {})]);
    expect(weekContaining(p, "2027-02-21")?.weekStart).toBe("2027-02-15");
    expect(weekContaining(p, "2027-03-01")).toBeUndefined();
  });
});
