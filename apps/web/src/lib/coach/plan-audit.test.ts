import { describe, expect, it } from "vitest";
import { auditPlan, groundingTriage, summariseFindings, type AuditFacts } from "./plan-audit";
import type { CoachPlan, Day, Intensity, Modality, PlanSession, PlanWeek } from "./plan-eval";

type Cell = [Modality, number, Intensity, string];
const toSession = ([modality, minutes, intensity, title]: Cell): PlanSession => ({ modality, minutes, intensity, title });
const week = (weekStart: string, days: Partial<Record<Day, Cell[]>>): PlanWeek => ({
  weekStart,
  days: Object.fromEntries(Object.entries(days).map(([day, cells]) => [day, (cells as Cell[]).map(toSession)])),
});
/** Replaces the sessions of one day in one detailed week. */
const put = (p: CoachPlan, weekIndex: number, day: Day, ...cells: Cell[]) => { p.detailedWeeks[weekIndex]!.days[day] = cells.map(toSession); };
const run = (minutes = 35, intensity: Intensity = "easy", title = "Easy run"): Cell => ["run", minutes, intensity, title];
const swim = (minutes = 40): Cell => ["swim", minutes, "easy", "Easy swim"];
const lift = (title = "Bench and pull-ups plus single-leg RDL", minutes = 45): Cell => ["strength", minutes, "moderate", title];

/** Six training days a week, about 4 h: two runs, two swims, two lifts. */
const normal = (start: string) => week(start, { Mon: [lift()], Tue: [swim()], Wed: [run()], Thu: [lift()], Fri: [run(40)], Sat: [swim()] });

/** A race day is a session marked as one; its length is the event's, not training. */
const raceDay = (minutes = 100): PlanSession => ({ modality: "hyrox", minutes, intensity: "hard", title: "Race day", race: true });

const base = (): CoachPlan => ({
  goalAssessment: "Race 1 is a benchmark. Recent 41 min at 6:12/km at 80 kg.",
  assumptions: ["Six days a week at most."], questions: [], lifestyle: [], monitoring: [],
  phases: [
    { name: "Base", startDate: "2026-11-23", endDate: "2026-12-06", emphasis: ["aerobic"], weeklyHours: 4, rationale: "Build." },
    { name: "Build", startDate: "2026-12-07", endDate: "2026-12-20", emphasis: ["specific"], weeklyHours: 4.3, rationale: "Build." },
    { name: "Taper and race", startDate: "2026-12-21", endDate: "2026-12-26", emphasis: ["fresh"], weeklyHours: 1.5, rationale: "Taper." },
  ],
  detailedWeeks: [
    normal("2026-11-23"), normal("2026-11-30"), normal("2026-12-07"), normal("2026-12-14"),
    week("2026-12-21", { Mon: [lift("Primer: single-leg RDL", 25)], Tue: [swim(30)], Wed: [run(20)], Thu: [run(15)] }),
  ],
});
const withRace = (p: CoachPlan, minutes = 100): CoachPlan => { p.detailedWeeks[4]!.days.Sat = [raceDay(minutes)]; return p; };
const plan = (): CoachPlan => withRace(base());

const facts = (overrides: Partial<AuditFacts> = {}): AuditFacts => ({
  planStart: "2026-11-23",
  races: [{ date: "2026-12-26", name: "Race 1" }],
  baselineWeekMinutes: 250,
  maxTrainingDays: 6, maxSessionsPerDay: 1, minRunsPerWeek: 2, minSwimsPerWeek: 2,
  restricted: [{ label: "squat", pattern: "squat" }, { label: "sumo", pattern: "sumo" }],
  held: [{ label: "sled", pattern: "sled" }],
  mustKeep: { label: "single-leg RDL", pattern: "single[- ]leg.*rdl" },
  evidence: [41, 6 * 60 + 12, 80],
  ...overrides,
});

const codes = (p: CoachPlan, f: AuditFacts = facts()) => auditPlan(p, f).map((finding) => `${finding.level}:${finding.code}`);
const failures = (p: CoachPlan, f: AuditFacts = facts()) => auditPlan(p, f).filter((finding) => finding.level === "fail").map((finding) => finding.code);

describe("plan audit", () => {
  it("passes a sound plan with no failures or warnings", () => {
    const findings = auditPlan(plan(), facts());
    expect(summariseFindings(findings)).toMatchObject({ fail: 0, warn: 0 });
    expect(codes(plan())).toContain("info:race_week_reduction");
  });

  describe("macro", () => {
    it("fails phases that leave a gap, start late or stop short of the last race", () => {
      const gap = plan(); gap.phases[1]!.startDate = "2026-12-08";
      expect(failures(gap)).toContain("phase_gap");
      const late = plan(); late.phases[0]!.startDate = "2026-11-30";
      expect(failures(late)).toContain("phase_start");
      const short = plan(); short.phases[2]!.endDate = "2026-12-24";
      expect(failures(short)).toContain("plan_end");
    });

    it("fails a race phase that is not lighter than the build before it, and warns when a taper is shallow or recovery after a race stays heavy", () => {
      const noTaper = plan(); noTaper.phases[2]!.weeklyHours = 4.5;
      expect(failures(noTaper)).toContain("no_taper");
      const shallow = plan(); shallow.phases[2]!.weeklyHours = 4.1; shallow.detailedWeeks.pop();
      expect(codes(shallow)).toContain("warn:shallow_taper");
      const deep = plan(); deep.phases[2]!.weeklyHours = 3; deep.detailedWeeks.pop();
      expect(codes(deep)).not.toContain("warn:shallow_taper");
      const split = plan();
      split.phases = [
        { name: "Base", startDate: "2026-11-23", endDate: "2026-12-06", emphasis: ["a"], weeklyHours: 4, rationale: "r" },
        { name: "Build", startDate: "2026-12-07", endDate: "2026-12-14", emphasis: ["a"], weeklyHours: 6, rationale: "r" },
        { name: "Taper", startDate: "2026-12-15", endDate: "2026-12-20", emphasis: ["a"], weeklyHours: 4, rationale: "r" },
        { name: "Race week", startDate: "2026-12-21", endDate: "2026-12-26", emphasis: ["a"], weeklyHours: 4.2, rationale: "r" },
      ];
      expect(failures(split)).not.toContain("no_taper");
      expect(codes(split)).not.toContain("warn:shallow_taper");
      const twoRaces = plan();
      twoRaces.phases = [
        { name: "Base", startDate: "2026-11-23", endDate: "2026-12-06", emphasis: ["a"], weeklyHours: 4, rationale: "r" },
        { name: "Race one", startDate: "2026-12-07", endDate: "2026-12-13", emphasis: ["a"], weeklyHours: 3, rationale: "r" },
        { name: "Next block", startDate: "2026-12-14", endDate: "2026-12-26", emphasis: ["a"], weeklyHours: 3.5, rationale: "r" },
      ];
      expect(codes(twoRaces, facts({ races: [{ date: "2026-12-10", name: "First" }, { date: "2026-12-26", name: "Second" }] }))).toContain("warn:shallow_recovery");
    });

    it("flags a phase that ramps too fast, but not the rebuild after a recovery phase", () => {
      const fast = plan(); fast.phases[1]!.weeklyHours = 5.2;
      expect(codes(fast)).toContain("fail:phase_ramp");
      const modest = plan(); modest.phases[1]!.weeklyHours = 4.7;
      expect(codes(modest)).toContain("warn:phase_ramp");
      const rebuild = plan(); rebuild.phases[0]!.name = "Recover and review"; rebuild.phases[0]!.weeklyHours = 2; rebuild.phases[1]!.weeklyHours = 4;
      expect(codes(rebuild)).not.toContain("fail:phase_ramp");
    });

    it("warns when the peak sits far below or above what the athlete does now", () => {
      expect(codes(plan(), facts({ baselineWeekMinutes: 480 }))).toContain("warn:peak_below_baseline");
      expect(codes(plan(), facts({ baselineWeekMinutes: 150 }))).toContain("warn:peak_above_baseline");
      expect(codes(plan(), facts({ baselineWeekMinutes: null })).filter((code) => code.includes("baseline"))).toEqual([]);
    });
  });

  describe("meso", () => {
    it("measures the first week against the recent load, in both directions", () => {
      expect(codes(plan(), facts({ baselineWeekMinutes: 400 }))).toContain("warn:load_drop_from_baseline");
      expect(codes(plan(), facts({ baselineWeekMinutes: 150 }))).toContain("fail:load_jump_from_baseline");
      expect(codes(plan(), facts({ baselineWeekMinutes: 250 })).filter((code) => code.includes("from_baseline"))).toEqual([]);
    });

    it("flags a week that jumps against the one before, but not into or out of a race week", () => {
      const jump = plan(); jump.detailedWeeks[2] = week("2026-12-07", { Mon: [lift("Bench", 70)], Tue: [swim(60)], Wed: [run(55)], Thu: [lift("Bench", 70)], Fri: [run(60)], Sat: [swim(60)] });
      expect(codes(jump)).toContain("fail:week_ramp");
      expect(codes(plan()).some((code) => code.includes("week_ramp"))).toBe(false);
    });

    it("does not read a rebuild after a light week, or a small rise on a small base, as a jump", () => {
      const deload = plan();
      deload.detailedWeeks[1] = week("2026-11-30", { Mon: [lift("Bench", 30)], Wed: [run(25)], Fri: [run(30)], Sat: [swim(30)] });
      deload.detailedWeeks[2] = week("2026-12-07", { Mon: [lift()], Tue: [swim()], Wed: [run()], Thu: [lift()], Fri: [run(40)], Sat: [swim()] });
      expect(codes(deload)).not.toContain("fail:week_ramp");
      expect(codes(deload).some((code) => code.endsWith(":week_ramp"))).toBe(false);
      const small = plan();
      small.detailedWeeks[0] = week("2026-11-23", { Mon: [run(20)], Wed: [run(20)], Fri: [run(20)] });
      small.detailedWeeks[1] = week("2026-11-30", { Mon: [run(25)], Wed: [run(25)], Fri: [run(25)] });
      small.detailedWeeks[2] = week("2026-12-07", { Mon: [run(28)], Wed: [run(28)], Fri: [run(28)] });
      small.detailedWeeks[3] = week("2026-12-14", { Mon: [run(30)], Wed: [run(30)], Fri: [run(30)] });
      expect(codes(small).some((code) => code.endsWith(":week_ramp"))).toBe(false);
    });

    it("keeps the weekly runs the athlete asked for and fails a week that is out of line with its phase", () => {
      const fewRuns = plan(); fewRuns.detailedWeeks[1] = week("2026-11-30", { Mon: [lift()], Tue: [swim()], Wed: [run()], Thu: [lift()], Fri: [swim()], Sat: [swim()] });
      expect(failures(fewRuns)).toContain("runs_below_minimum");
      const mismatch = plan(); mismatch.phases[0]!.weeklyHours = 6;
      expect(codes(mismatch)).toContain("warn:phase_hours_mismatch");
    });

    it("judges a phase whose every week is detailed as the mean of its weeks, so a taper that steps down by design is not flagged, and one whose mean is off is", () => {
      const stepped = (hours: number) => {
        const p = plan();
        p.phases = [{ name: "Build", startDate: "2026-11-23", endDate: "2026-12-06", emphasis: [], weeklyHours: 4, rationale: "" }, { name: "Taper", startDate: "2026-12-07", endDate: "2026-12-26", emphasis: [], weeklyHours: hours, rationale: "" }];
        p.detailedWeeks = [normal("2026-11-23"), normal("2026-11-30"),
          week("2026-12-07", { Mon: [lift("x", 60)], Tue: [swim(60)], Wed: [run(60)], Thu: [lift("x", 60)] }),
          week("2026-12-14", { Mon: [lift("x", 45)], Tue: [swim(45)], Wed: [run(45)], Thu: [lift("x", 45)] }),
          week("2026-12-21", { Mon: [lift("x", 30)], Tue: [swim(30)], Wed: [run(30)], Thu: [lift("x", 30)] })];
        return withRace(p);
      };
      // The weeks are 240, 180 and 120 minutes: a mean of 3 h, and no week within a quarter of it.
      expect(codes(stepped(3))).not.toContain("warn:phase_hours_mismatch");
      expect(codes(stepped(4.5))).toContain("warn:phase_hours_mismatch");
    });

    it("holds each detailed week to its phase when only some of the phase's weeks are detailed, and does not count an event's own time as training", () => {
      const partial = plan(); partial.phases[0]!.endDate = "2026-12-13"; partial.phases[1]!.startDate = "2026-12-14"; partial.phases[0]!.weeklyHours = 6;
      expect(codes(partial)).toContain("warn:phase_hours_mismatch");
      for (const minutes of [45, 100, 800]) {
        const raced = withRace(base(), minutes);
        expect(codes(raced), `a race of ${minutes} min`).not.toContain("warn:phase_hours_mismatch");
      }
    });

    it("requires the detailed weeks to start at the plan start and follow each other", () => {
      const skipped = plan(); skipped.detailedWeeks.splice(1, 1);
      expect(failures(skipped)).toContain("week_gap");
      const late = plan(); late.detailedWeeks.shift();
      expect(failures(late)).toContain("first_week");
    });
  });

  describe("micro", () => {
    it("fails too many days, too many sessions in a day and a week with no rest day", () => {
      const seven = plan(); seven.detailedWeeks[0] = week("2026-11-23", { Mon: [lift()], Tue: [swim()], Wed: [run()], Thu: [lift()], Fri: [run()], Sat: [swim()], Sun: [run(20)] });
      expect(failures(seven)).toEqual(expect.arrayContaining(["too_many_days", "no_rest_day"]));
      const doubled = plan(); put(doubled, 0, "Mon", lift(), swim(20));
      expect(failures(doubled)).toContain("too_many_sessions");
      expect(failures(doubled, facts({ maxSessionsPerDay: 2 }))).not.toContain("too_many_sessions");
      expect(codes(doubled, facts({ maxSessionsPerDay: 2 }))).not.toContain("warn:heavy_double");
      const heavy = plan(); put(heavy, 0, "Mon", lift(), ["run", 30, "moderate", "Steady run"]);
      expect(codes(heavy, facts({ maxSessionsPerDay: 2 }))).toContain("warn:heavy_double");
      const brick = plan(); put(brick, 0, "Mon", ["run", 35, "moderate", "Run"], ["hyrox", 15, "moderate", "Row before the run"]);
      expect(codes(brick, facts({ maxSessionsPerDay: 2 }))).not.toContain("warn:heavy_double");
      const addOn = plan(); put(addOn, 0, "Mon", lift(), ["hyrox", 5, "easy", "Ski erg touch"]);
      expect(codes(addOn, facts({ maxSessionsPerDay: 2 }))).not.toContain("warn:tiny_session");
      const tiny = plan(); put(tiny, 0, "Mon", ["hyrox", 5, "easy", "Ski erg touch"]);
      expect(codes(tiny)).toContain("warn:tiny_session");
    });

    it("fails hard sessions on consecutive days, including from Sunday into the next Monday", () => {
      const inside = plan(); put(inside, 1, "Wed", run(35, "hard")); put(inside, 1, "Thu", ["strength", 45, "hard", "Heavy"]);
      expect(failures(inside)).toContain("hard_back_to_back");
      const across = plan();
      put(across, 1, "Sat"); put(across, 1, "Sun", run(30, "hard"));
      put(across, 2, "Mon", ["strength", 45, "hard", "Heavy"]);
      expect(failures(across)).toContain("hard_back_to_back");
    });

    it("fails a restricted movement but not an instruction to avoid it, and counts held movements without failing them", () => {
      const bad = plan(); put(bad, 0, "Thu", lift("Back squat 3x5"));
      expect(failures(bad)).toContain("restricted_movement");
      const sumo = plan(); put(sumo, 0, "Thu", lift("Sumo deadlift"));
      expect(failures(sumo)).toContain("restricted_movement");
      const negated = plan(); put(negated, 0, "Thu", lift("Leg press; no squat patterns"));
      expect(failures(negated)).not.toContain("restricted_movement");
      const held = plan(); put(held, 0, "Thu", lift("Light sled push"));
      expect(codes(held)).toContain("info:held_movement");
      expect(failures(held)).toEqual([]);
    });

    it("warns when a detailed week drops the movement that must stay", () => {
      const dropped = plan(); dropped.detailedWeeks[1] = week("2026-11-30", { Mon: [lift("Bench and pull-ups")], Tue: [swim()], Wed: [run()], Thu: [lift("Incline press")], Fri: [run(40)], Sat: [swim()] });
      expect(codes(dropped)).toContain("warn:must_keep_missing");
    });

    it("checks the race day, the day before and the lead-up", () => {
      const missing = plan(); put(missing, 4, "Sat", ["hyrox", 100, "moderate", "Race day"]);
      expect(failures(missing)).toContain("race_not_scheduled");
      const hardBefore = plan(); put(hardBefore, 4, "Fri", run(45, "hard"));
      expect(codes(hardBefore)).toContain("warn:day_before_race");
      const runna = plan(); put(runna, 4, "Fri", run(45, "moderate", "Runna long run")); runna.detailedWeeks[4]!.days.Fri![0]!.external = true;
      expect(codes(runna)).not.toContain("warn:day_before_race");
      expect(codes(runna)).toContain("info:external_run_day_before_race");
      const heavy = plan(); heavy.detailedWeeks[4] = week("2026-12-21", { Mon: [lift(undefined, 60)], Tue: [swim(60)], Wed: [run(60)], Thu: [lift(undefined, 60)], Fri: [run(50)], Sat: [["hyrox", 100, "hard", "Race day"]] });
      expect(failures(heavy)).toContain("race_week_not_reduced");
    });
  });

  describe("grounding", () => {
    it("matches figures and paces the coach was given and lists the ones it was not", () => {
      const plain = plan();
      expect(groundingTriage(plain, [41, 372, 80])).toEqual([]);
      plain.goalAssessment = "Recent 41 min at 6:12/km, 12.5 km a week, 86 kg and a 95 bpm average.";
      const details = groundingTriage(plain, [41, 372, 80]).map((finding) => finding.detail);
      expect(details).toEqual(expect.arrayContaining([expect.stringContaining("86 kg"), expect.stringContaining("95 bpm")]));
      expect(details.some((detail) => detail.includes("6:12/km"))).toBe(false);
    });
  });
});
