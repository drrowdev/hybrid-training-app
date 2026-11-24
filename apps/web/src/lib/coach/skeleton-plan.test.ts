import { describe, expect, it } from "vitest";
import type { LoadWeek } from "./load-fusion";
import { parsePlan, type CoachPlan, type Day, type PlanPhase, type PlanSession } from "./plan-eval";
import { buildSkeleton } from "./progression-skeleton";
import { applySkeleton, checkSkeleton, demonstratedPeaks, effortWeights, goalFromRaces, recentWeeksByModality, withSkeleton } from "./skeleton-plan";

const skeleton = buildSkeleton({ start: "2027-01-18", races: ["2027-05-08"], recent: Array.from({ length: 6 }, () => ({ strength: 120, run: 90, swim: 60, hyrox: 30 })) });
const s = (modality: PlanSession["modality"], minutes: number, race = false): PlanSession => ({ modality, title: `${modality} ${minutes}`, minutes, intensity: "moderate", ...(race ? { race } : {}) });
const planWith = (phases: PlanPhase[], detailedWeeks: CoachPlan["detailedWeeks"], adjustments?: CoachPlan["adjustments"]): CoachPlan => ({ goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases, detailedWeeks, ...(adjustments ? { adjustments } : {}) });
const phase = (name: string, startDate: string, endDate: string, weeklyHours: number): PlanPhase => ({ name, startDate, endDate, weeklyHours, emphasis: ["base"], rationale: "why" });
/** A week that follows the skeleton's week exactly, one session per modality. */
const following = (index: number): CoachPlan["detailedWeeks"][number] => {
  const week = skeleton.weeks[index]!;
  const days: Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  return { weekStart: week.weekStart, days: Object.fromEntries((["strength", "run", "hyrox", "swim", "mobility"] as const).filter((key) => week.minutes[key] > 0).map((key, at) => [days[at]!, [s(key, week.minutes[key])]])) };
};

describe("skeleton in a plan", () => {
  it("builds for a HYROX race when the last race is one, and for nothing in particular otherwise", () => {
    expect(goalFromRaces([{ name: "Open Doubles" }, { name: "HYROX Men's Open (single)" }])).toBe("hyrox");
    expect(goalFromRaces([{ name: "HYROX Doubles" }, { name: "Marathon" }])).toBe("general");
    expect(goalFromRaces([{}])).toBe("general");
    expect(goalFromRaces([])).toBe("general");
  });

  it("counts station work and rowing as HYROX work, a named class as mobility and every kind of cycling as bike, leaves out what the coach does not plan, and takes only complete weeks", () => {
    const week = (weekStart: string, byModality: LoadWeek["byModality"], load: LoadWeek["load"] = {}): LoadWeek => ({ weekStart, sessions: 0, minutes: 0, byModality, load });
    const load = [week("2027-01-11", { strength: 100, run: 50.4, hyrox: 20, row: 10, bike: 30, walk: 15, class: 20, other: 5, swim: 40 }), week("2027-01-04", { strength: 90 }), week("2027-01-18", { run: 999 })];
    expect(recentWeeksByModality(load, "2027-01-17")).toEqual([
      { strength: 90, run: 0, swim: 0, hyrox: 0, mobility: 0, bike: 0 },
      { strength: 100, run: 50, swim: 40, hyrox: 30, mobility: 20, bike: 30 },
    ]);
  });

  it("finds the most the athlete has sustained in each modality: the best four weeks in a row over the last year", () => {
    const week = (weekStart: string, run: number, strength: number): LoadWeek => ({ weekStart, sessions: 0, minutes: 0, byModality: { run, strength }, load: {} });
    const weeks = [week("2026-09-07", 120, 100), week("2026-09-14", 100, 100), week("2026-09-21", 140, 100), week("2026-09-28", 120, 100), week("2026-10-05", 0, 100), week("2026-10-12", 0, 100), week("2026-10-19", 40, 100), week("2026-10-26", 0, 100)];
    expect(demonstratedPeaks(weeks, "2026-11-01")).toEqual({ strength: 100, run: 120, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
    expect(demonstratedPeaks(weeks.slice(-3), "2026-11-01")).toEqual({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
  });

  it("weighs a modality by what its minutes cost on the watch, and by 1 where there is too little to tell", () => {
    const week = (weekStart: string, load: LoadWeek["load"]): LoadWeek => ({ weekStart, sessions: 0, minutes: 0, byModality: {}, load });
    const weeks = [
      week("2026-11-02", { class: { points: 15, minutes: 75 }, strength: { points: 36, minutes: 60 }, run: { points: 600, minutes: 100 }, row: { points: 18, minutes: 60 }, swim: { points: 5, minutes: 30 }, bike: { points: 120, minutes: 300 } }),
      week("2026-11-09", { class: { points: 15, minutes: 75 }, strength: { points: 36, minutes: 60 }, run: { points: 600, minutes: 100 }, row: { points: 18, minutes: 60 } }),
    ];
    // A gymnastics class costs a third of a moderate minute, strength is the reference, running is capped at three times it, rowing is
    // half, easy riding is two thirds of it (120 points in 300 minutes), and 30 minutes of swimming is too little to trust.
    expect(effortWeights(weeks)).toEqual({ strength: 1, run: 3, hyrox: 0.5, swim: 1, mobility: 0.33, bike: 0.67 });
    expect(effortWeights([])).toEqual({ strength: 1, run: 1, hyrox: 1, swim: 1, mobility: 1, bike: 1 });
  });

  it("gives the model the skeleton under the training tier, next to whatever a brief already holds", () => {
    const brief = withSkeleton({ kind: "external-runs", garmin: { usualRunDays: ["Wed"] }, training: { note: "kept" } }, skeleton);
    expect(brief.kind).toBe("external-runs");
    expect(brief.garmin).toEqual({ usualRunDays: ["Wed"] });
    const training = brief.training as { note: string; skeleton: { weeks: { weekStart: string; minutes: Record<string, number> }[]; phases: unknown[] } };
    expect(training.note).toBe("kept");
    expect(training.skeleton.weeks).toHaveLength(skeleton.weeks.length);
    expect(training.skeleton.weeks[0]).toMatchObject({ weekStart: "2027-01-18", kind: "build", minutes: skeleton.weeks[0]!.minutes });
    expect(training.skeleton.phases).toHaveLength(skeleton.phases.length);
    expect(withSkeleton(undefined, skeleton).kind).toBe("plan-skeleton");
  });

  it("adds the readiness signals under the health tier only when they ease the start", () => {
    const readiness = { state: "recover" as const, loadFactor: 0.7, reasons: ["5.9 h less sleep than 7.5 h a night"] };
    expect(withSkeleton({ kind: "x", health: { other: 1 } }, skeleton, readiness).health).toEqual({ other: 1, readiness });
    expect(withSkeleton(undefined, skeleton, { ...readiness, state: "ready", loadFactor: 1 })).not.toHaveProperty("health");
    expect(withSkeleton(undefined, skeleton)).not.toHaveProperty("health");
  });

  describe("applying it", () => {
    const written = skeleton.phases.map((own, index) => phase(index === 1 ? "Lighter week" : `Block ${index}`, own.startDate, own.endDate, 9));

    it("puts the skeleton's dates and weekly hours on the phases and keeps the model's emphasis and reasons", () => {
      const { plan, findings } = applySkeleton(planWith(written.map((entry) => ({ ...entry, startDate: "2000-01-01", endDate: "2000-01-02" })).map((entry, index) => ({ ...entry, startDate: index === 0 ? "2027-01-18" : entry.startDate })), []), skeleton);
      expect(plan.phases.map((entry) => [entry.startDate, entry.endDate, entry.weeklyHours])).toEqual(skeleton.phases.map((own) => [own.startDate, own.endDate, own.weeklyHours]));
      expect(plan.phases[0]).toMatchObject({ emphasis: ["base"], rationale: "why" });
      expect(findings.filter((finding) => finding.code === "phase_boundary").length).toBe(skeleton.phases.length - 1);
    });

    it("says what a lighter phase is in its name and adds a phase the model left out", () => {
      const { plan, findings } = applySkeleton(planWith(written.slice(0, 1), []), skeleton);
      expect(plan.phases).toHaveLength(skeleton.phases.length);
      expect(plan.phases[1]!.name).toBe("Deload");
      expect(findings.some((finding) => finding.code === "phase_boundary" && finding.where === skeleton.phases[1]!.startDate)).toBe(true);
      expect(applySkeleton(planWith(written, []), skeleton).plan.phases[1]!.name).toBe("Deload: Lighter week");
      expect(applySkeleton(planWith(written.map((entry, index) => (index === 1 ? { ...entry, name: "Deload week" } : entry)), []), skeleton).plan.phases[1]!.name).toBe("Deload week");
    });

    it("drops an adjustment for a week the plan does not detail, and notes minutes or hours stated in a phase's text", () => {
      const detailed = following(0);
      const adjusted = planWith(written.map((entry, index) => (index === 0 ? { ...entry, rationale: "Build to 335 minutes a week." } : entry)), [detailed], [{ weekStart: "2027-01-18", why: "travel" }, { weekStart: "2027-03-01", why: "a flare" }]);
      const { plan, findings } = applySkeleton(adjusted, skeleton);
      expect(plan.adjustments).toEqual([{ weekStart: "2027-01-18", why: "travel" }]);
      expect(findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: "adjustment_outside_detail", where: "2027-03-01" }), expect.objectContaining({ code: "phase_text_volume", where: "2027-01-18" })]));
      expect(applySkeleton(planWith(written.map((entry) => ({ ...entry, rationale: "Two 40-minute swims; the 85-minute race budget." })), []), skeleton).findings.some((finding) => finding.code === "phase_text_volume")).toBe(false);
    });

    it("leaves a plan that already matches exactly as it is", () => {
      const matching = skeleton.phases.map((own) => phase(own.kind === "build" ? "Build" : own.kind === "deload" ? "Deload" : "Taper", own.startDate, own.endDate, own.weeklyHours));
      const { plan, findings } = applySkeleton(planWith(matching, []), skeleton);
      expect(plan.phases).toEqual(matching);
      expect(findings).toEqual([]);
    });
  });

  describe("checking the weeks against it", () => {
    const base = (week: CoachPlan["detailedWeeks"][number], adjustments?: CoachPlan["adjustments"]) => planWith([], [week], adjustments);

    it("accepts a week that follows it and one within a tenth of every modality", () => {
      expect(checkSkeleton(base(following(0)), skeleton)).toEqual([]);
      const week = following(0);
      week.days["Mon"] = [s("strength", skeleton.weeks[0]!.minutes.strength + 10)];
      expect(checkSkeleton(base(week), skeleton)).toEqual([]);
    });

    it("warns when a modality is further off than that and fails when it is far off", () => {
      const warn = following(0);
      warn.days["Mon"] = [s("strength", skeleton.weeks[0]!.minutes.strength + 20)];
      expect(checkSkeleton(base(warn), skeleton)).toEqual([expect.objectContaining({ level: "warn", code: "budget_deviation", where: "2027-01-18" })]);
      const fail = following(0);
      fail.days["Tue"] = [s("run", skeleton.weeks[0]!.minutes.run + 50)];
      expect(checkSkeleton(base(fail), skeleton)).toEqual([expect.objectContaining({ level: "fail", code: "budget_deviation" })]);
    });

    it("reports a week the plan explains under adjustments as information, with the reason, and a reason does not excuse a deviation beyond the margin", () => {
      const week = following(0);
      week.days["Mon"] = [s("strength", skeleton.weeks[0]!.minutes.strength + 20)];
      expect(checkSkeleton(base(week), skeleton)[0]).toMatchObject({ level: "warn" });
      expect(checkSkeleton(base(week, [{ weekStart: "2027-01-18", why: "travelling" }]), skeleton)).toEqual([expect.objectContaining({ level: "info", code: "budget_adjusted", detail: expect.stringContaining("travelling") })]);
      const far = following(0);
      far.days["Tue"] = [s("run", skeleton.weeks[0]!.minutes.run + 50)];
      expect(checkSkeleton(base(far, [{ weekStart: "2027-01-18", why: "travelling" }]), skeleton)).toEqual([expect.objectContaining({ level: "fail", code: "budget_deviation", detail: expect.stringContaining("Beyond what a reason can adjust: travelling") })]);
    });

    it("leaves a race session out, skips a modality someone else programs and a week outside the ones asked for", () => {
      const raceWeek = skeleton.weeks.findIndex((week) => week.race);
      const week = following(raceWeek);
      week.days["Sat"] = [s("hyrox", 90, true)];
      expect(checkSkeleton(base(week), skeleton)).toEqual([]);
      const off = following(0);
      off.days["Tue"] = [s("run", 200)];
      expect(checkSkeleton(base(off), skeleton, { skip: ["run"] })).toEqual([]);
      expect(checkSkeleton(base(off), skeleton, { weekStarts: ["2027-01-25"] })).toEqual([]);
      expect(checkSkeleton(base({ weekStart: "2030-01-07", days: {} }), skeleton)[0]).toMatchObject({ code: "week_outside_skeleton" });
    });
  });

  it("reads adjustments from a reply and rejects ones that are malformed", () => {
    const reply = (adjustments: unknown) => JSON.stringify({ goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [], detailedWeeks: [], ...(adjustments === undefined ? {} : { adjustments }) });
    expect(parsePlan(reply([{ weekStart: "2027-01-25", why: "a trip" }]))).toMatchObject({ plan: { adjustments: [{ weekStart: "2027-01-25", why: "a trip" }] } });
    expect(parsePlan(reply(undefined))).toHaveProperty("plan");
    expect(parsePlan(reply([{ weekStart: "next week", why: "a trip" }]))).toEqual({ errors: ["schema:adjustments"] });
    expect(parsePlan(reply("trip"))).toEqual({ errors: ["schema:adjustments"] });
  });
});
