import { describe, expect, it } from "vitest";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { liftHistoryFromExport, predictedRir } from "./lift-history";
import { evaluateProgram } from "./program-quality";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";

const catalog = seedCatalog();
const exported = {
  sessions: [{ id: "a", performed_at: "2027-01-04T18:00:00Z", completed_at: "2027-01-04T19:00:00Z", deleted_at: null }],
  set_logs: [
    { session_id: "a", movement: { slug: "bench-press-flat" }, weight_kg: 90, reps: 5, set_kind: "main" },
    { session_id: "a", movement: { slug: "bench-press-flat" }, weight_kg: 40, reps: 8, set_kind: "warmup" },
    { session_id: "a", movement: { slug: "leg-press-45" }, weight_kg: 150, reps: 10 },
  ],
};
const history = liftHistoryFromExport(exported);
const races = [{ name: "HYROX Open", date: "2027-02-28" }];

const strength = (parts: CoachPart[], title = "Lift"): PlanSession => ({ modality: "strength", title, minutes: 45, intensity: "moderate", parts });
const bench = (extra: Partial<Extract<CoachPart, { kind: "movement" }>>): CoachPart => ({ kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "90 kg", restSeconds: 180, ...extra });
const planOf = (...weeks: { weekStart: string; sessions: PlanSession[] }[]): CoachPlan => ({
  goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
  detailedWeeks: weeks.map((week) => ({ weekStart: week.weekStart, days: { Mon: week.sessions } })),
});
const codes = (plan: CoachPlan, protectedSlugs: string[] = []) => evaluateProgram(plan, { catalog, history, races, protectedSlugs }).map((finding) => `${finding.level}:${finding.code}`);

describe("lift history", () => {
  it("reads the best estimated max from working sets only, and predicts reps in reserve from it", () => {
    expect(history.get("bench-press-flat")).toMatchObject({ sets: 1, bestE1rmKg: 105, lastWeightKg: 90, lastReps: 5 });
    expect(predictedRir(90, 5, 105)).toBeCloseTo(0, 5);
    expect(predictedRir(60, 5, 105)).toBeGreaterThan(10);
  });
});

describe("program quality", () => {
  it("fails a level of reps in reserve nobody can judge, and a main lift left loose", () => {
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "80 kg" }), { kind: "movement", slug: "db-bench-incline", sets: 2, reps: "8", load: "RIR 6" }])] }))).toContain("fail:rir_too_far");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "RIR 4" })])] }))).toContain("warn:rir_loose");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "RIR 3" })])] }))).not.toContain("fail:rir_too_far");
  });

  it("holds a weight to what this athlete has lifted: not beyond it, not without any history, not far too light for a main lift", () => {
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "100 kg", reps: "5" })])] }))).toContain("fail:load_beyond_history");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([{ kind: "movement", slug: "bulgarian-split-squat-db", sets: 3, reps: "6", load: "20 kg" }])] }))).toContain("fail:kg_without_history");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "50 kg" })])] }))).toContain("warn:load_too_light");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "50 kg" })])] }), ["bench-press-flat"])).not.toContain("warn:load_too_light");
  });

  it("accepts a lighter set before a heavy one as a ramp, and asks for one when there is none", () => {
    const ramp = bench({ role: "accessory", sets: 2, reps: "5", load: "60 kg" });
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([ramp, bench({ load: "90 kg", reps: "3" })])] }))).not.toContain("warn:no_ramp");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ load: "90 kg", reps: "3" })])] }))).toContain("warn:no_ramp");
  });

  it("does not count a warm-up part as a working set: the same sets as accessory work are a session with too many", () => {
    const drills = (role: "accessory" | "warmup") => strength(Array.from({ length: 7 }, () => ({ kind: "movement", slug: "leg-press-45", role, sets: 5, reps: "8" }) as CoachPart));
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [drills("accessory")] }))).toContain("warn:session_volume");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [drills("warmup")] }))).not.toContain("warn:session_volume");
  });

  it("does not count the warm-up sets of a squat or a hinge as heavy leg lifting the day before a hard run", () => {
    const legs = (role: "main" | "warmup") => strength([{ kind: "movement", slug: "leg-press-45", role, sets: 4, reps: "8", load: "RIR 2" }, { kind: "movement", slug: "rdl-bb", role, sets: 3, reps: "8", load: "RIR 3" }]);
    const week = (lifting: PlanSession): CoachPlan => ({
      goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
      detailedWeeks: [{ weekStart: "2027-01-11", days: { Mon: [lifting], Tue: [{ modality: "run", title: "Run", minutes: 40, intensity: "hard" }] } }],
    });
    expect(codes(week(legs("main")))).toContain("warn:legs_before_hard_run");
    expect(codes(week(legs("warmup")))).not.toContain("warn:legs_before_hard_run");
  });

  it("asks for a cue rather than timing arithmetic", () => {
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ notes: "30 s setup and reps per set, 12 min total." })])] }))).toContain("warn:note_not_a_cue");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([bench({ notes: "Pause on the chest." })])] }))).not.toContain("warn:note_not_a_cue");
  });

  it("flags a jump in a lift's weight between build weeks but not into or out of a lighter week", () => {
    const week = (weekStart: string, load: string, minutes = 45) => ({ weekStart, sessions: [{ ...strength([bench({ load, reps: "3" })]), minutes }] });
    expect(codes(planOf(week("2027-01-11", "80 kg"), week("2027-01-18", "90 kg")))).toContain("fail:load_jump");
    expect(codes(planOf(week("2027-01-11", "80 kg"), week("2027-01-18", "70 kg", 20), week("2027-01-25", "82.5 kg")))).not.toContain("fail:load_jump");
  });

  it("flags a jump in a lift's weekly working reps, but not a rep or two on a small total", () => {
    const week = (weekStart: string, sets: number, reps: string) => ({ weekStart, sessions: [strength([bench({ load: "80 kg", sets, reps })])] });
    expect(codes(planOf(week("2027-01-11", 4, "5"), week("2027-01-18", 6, "6")))).toContain("fail:volume_jump");
    expect(codes(planOf(week("2027-01-11", 4, "3"), week("2027-01-18", 4, "4")))).not.toContain("warn:volume_jump");
  });

  it("gives no reps in reserve for a timed hold or a jump", () => {
    const hold: CoachPart = { kind: "movement", slug: "plank", sets: 3, seconds: 30, load: "RIR 3" };
    const jump: CoachPart = { kind: "movement", slug: "broad-jump", sets: 3, reps: "4", load: "RIR 3" };
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([hold])] }))).toContain("warn:rir_on_hold_or_jump");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([jump])] }))).toContain("warn:rir_on_hold_or_jump");
  });

  it("warns when a lift the athlete logs is in no detailed week", () => {
    const bare = planOf({ weekStart: "2027-01-11", sessions: [strength([{ kind: "movement", slug: "leg-press-45", role: "main", sets: 3, reps: "8", load: "RIR 3" }])] });
    const found = evaluateProgram(bare, { catalog, history: new Map([["db-bench-incline", { slug: "db-bench-incline", sets: 12, bestE1rmKg: 40, lastWeightKg: 30, lastReps: 8, lastOn: "2027-01-05" }]]), races: [] });
    expect(found.map((finding) => finding.code)).toContain("logged_lift_dropped");
    const said = { ...bare, assumptions: ["The incline dumbbell work rotates out for the race block."] };
    expect(evaluateProgram(said, { catalog, history: new Map([["db-bench-incline", { slug: "db-bench-incline", sets: 12, bestE1rmKg: 40, lastWeightKg: 30, lastReps: 8, lastOn: "2027-01-05" }]]), races: [] }).map((finding) => finding.code)).toEqual(expect.arrayContaining(["logged_lift_left_out"]));
    const kept = planOf({ weekStart: "2027-01-11", sessions: [strength([{ kind: "movement", slug: "db-bench-incline", role: "main", sets: 3, reps: "8", load: "RIR 3" }])] });
    expect(evaluateProgram(kept, { catalog, history: new Map([["db-bench-incline", { slug: "db-bench-incline", sets: 12, bestE1rmKg: 40, lastWeightKg: 30, lastReps: 8, lastOn: "2027-01-05" }]]), races: [] }).map((finding) => finding.code)).not.toContain("logged_lift_dropped");
  });

  it("warns about a big step from the last lighter set to the working set", () => {
    const ramp = (kg: string): CoachPart => bench({ role: "accessory", sets: 1, reps: "5", load: kg });
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([ramp("50 kg"), bench({ load: "85 kg", reps: "3" })])] }))).toContain("warn:ramp_gap");
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [strength([ramp("50 kg"), ramp("65 kg"), ramp("75 kg"), bench({ load: "85 kg", reps: "3" })])] }))).not.toContain("warn:ramp_gap");
  });

  it("lets a carry the athlete has not logged start light, by bodyweight, and nothing else", () => {
    const carry = (load: string): PlanSession => ({ modality: "hyrox", title: "Carries", minutes: 30, intensity: "moderate", parts: [{ kind: "circuit", name: "Carry", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 30, load }, { slug: "plank", seconds: 30 }] }] });
    const found = (load: string) => evaluateProgram(planOf({ weekStart: "2027-01-11", sessions: [carry(load)] }), { catalog, history, races: [], bodyweightKg: 80 }).map((finding) => finding.code);
    expect(found("20 kg")).not.toContain("kg_without_history");
    expect(found("40 kg")).toContain("kg_without_history");
  });

  it("warns when weight, reps, running and hard minutes rise together in one week", () => {
    const run = (minutes: number, intensity: PlanSession["intensity"]): PlanSession => ({ modality: "run", title: "Run", minutes, intensity });
    const week = (weekStart: string, kg: number, sets: number, runMinutes: number, intensity: PlanSession["intensity"]) => ({ weekStart, sessions: [strength([bench({ load: `${kg} kg`, sets, reps: "5" })]), run(runMinutes, intensity)] });
    const stacked = planOf(week("2027-01-11", 80, 3, 40, "easy"), week("2027-01-18", 85, 4, 50, "hard"));
    expect(codes(stacked)).toContain("warn:stacked_increases");
    expect(codes(planOf(week("2027-01-11", 80, 3, 40, "easy"), week("2027-01-18", 80, 4, 40, "easy")))).not.toContain("warn:stacked_increases");
  });

  it("does not read a lighter set beside reps-in-reserve work as an unchanging working weight", () => {
    const week = (weekStart: string) => ({ weekStart, sessions: [strength([bench({ role: "accessory", sets: 1, reps: "8", load: "20 kg" }), bench({ role: "main", sets: 3, reps: "8", load: "RIR 3" })])] });
    expect(codes(planOf(week("2027-01-04"), week("2027-01-11"), week("2027-01-18")))).not.toContain("warn:no_progression");
  });

  it("notes a lift that never changes across build weeks", () => {
    const week = (weekStart: string) => ({ weekStart, sessions: [strength([bench({ load: "80 kg", reps: "3" })])] });
    expect(codes(planOf(week("2027-01-04"), week("2027-01-11"), week("2027-01-18")))).toContain("warn:no_progression");
  });

  it("asks for lower body, a press and a pull when the week has two strength sessions", () => {
    const sessions = [strength([bench({ load: "RIR 2" })]), strength([bench({ load: "RIR 2" })])];
    expect(codes(planOf({ weekStart: "2027-01-11", sessions }))).toEqual(expect.arrayContaining(["warn:pattern_missing"]));
  });

  it("counts the HYROX stations a build covers", () => {
    const station = (slug: string): PlanSession => ({ modality: "hyrox", title: "Stations", minutes: 40, intensity: "moderate", parts: [{ kind: "circuit", name: "Stations", rounds: 2, movements: [{ slug, metres: 20 }, { slug: "farmer-carry-db", metres: 20 }] }] });
    expect(codes(planOf({ weekStart: "2027-01-11", sessions: [station("sled-push-heavy")] }))).toContain("warn:few_stations");
    const far = evaluateProgram(planOf({ weekStart: "2027-01-11", sessions: [station("sled-push-heavy")] }), { catalog, history, races: [{ name: "HYROX Open", date: "2027-06-01" }] });
    expect(far.map((finding) => `${finding.level}:${finding.code}`)).toContain("info:stations_covered");
    expect(far.map((finding) => finding.code)).not.toContain("few_stations");
  });

  it("warns about heavy leg lifting the day before a hard or long run", () => {
    const legs = strength([{ kind: "movement", slug: "leg-press-45", role: "main", sets: 4, reps: "8", load: "140 kg" }, { kind: "movement", slug: "rdl-bb", role: "main", sets: 3, reps: "8", load: "RIR 3" }]);
    const run = (intensity: PlanSession["intensity"], minutes: number): PlanSession => ({ modality: "run", title: "Run", minutes, intensity });
    const week = (next: PlanSession): CoachPlan => ({
      goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
      detailedWeeks: [{ weekStart: "2027-01-11", days: { Mon: [legs], Tue: [next] } }],
    });
    expect(codes(week(run("hard", 40)))).toContain("warn:legs_before_hard_run");
    expect(codes(week(run("easy", 75)))).toContain("warn:legs_before_hard_run");
    expect(codes(week(run("easy", 40)))).not.toContain("warn:legs_before_hard_run");
  });
});
