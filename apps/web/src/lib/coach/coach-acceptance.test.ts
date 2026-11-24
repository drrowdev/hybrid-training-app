import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { withAbsences } from "./absences";
import { athleteSkeleton } from "./athlete-skeleton";
import type { TrainingEvent } from "./events";
import { sessionLimitsFromIntake, unavailableFromIntake, type Unavailable } from "./limits";
import type { CoachPlan, PlanSession } from "./plan-eval";
import type { PlanVsActual } from "./plan-vs-actual";
import { MODALITIES } from "./progression-eval";
import { buildSkeleton, type Skeleton } from "./progression-skeleton";
import { commitReview, hasReview, startRoadmap, type CommitResult, type Roadmap } from "./roadmap-state";
import { seedCatalog } from "./seed-catalog";
import { checkSkeleton } from "./skeleton-plan";
import { contractFindings, planFromSkeleton } from "./skeleton-fixtures";
import { syntheticExport } from "./synthetic-athlete";
import { applyTell, TellError, type Tell } from "./tell";
import { applyReviewReply, checkReview, parseReviewReply } from "./weekly-review";

/**
 * Acceptance for what the coach is for: a plan that changes for the right reason, remembers why, and leaves the rest alone. These do not
 * ask whether the planner agrees with its own audit. They ask what happens to the plan over a season of reviews, what one changed fact moves,
 * and whether the planner holds for athletes it was not tuned on.
 */

const START = "2027-01-18";
const weekOf = (index: number) => addDaysISO(START, index * 7);
const session = (modality: PlanSession["modality"], minutes: number, intensity: PlanSession["intensity"] = "moderate", race = false): PlanSession => ({ modality, title: `${modality} ${minutes}`, minutes, intensity, ...(race ? { race } : {}) });
const calmWeek = (weekStart: string): CoachPlan["detailedWeeks"][number] => ({ weekStart, days: { Mon: [session("strength", 60)], Wed: [session("run", 40, "hard")], Sat: [session("run", 60, "easy")] } });
const INITIAL: CoachPlan = {
  goalAssessment: "Keep the base and add stations.", assumptions: [], questions: [], lifestyle: [], monitoring: [],
  phases: [{ name: "Base", startDate: START, endDate: addDaysISO(START, 7 * 40), emphasis: ["base"], weeklyHours: 2.6, rationale: "Build." }],
  detailedWeeks: [0, 1, 2, 3].map((index) => calmWeek(weekOf(index))),
};

const READY: PlanVsActual["readiness"] = { asOf: "2027-01-24", state: "ready", loadFactor: 1, illnessSuspected: false, confidence: "high", reasons: [], flags: [], basis: "defaults", figures: { hrvChange7Pct: 0, hrvChange3Pct: 0, restingChange7: 0, restingChange3: 0, sleepHours7: 7, sleepDebtHours7: 0, loadRatio: 1 } };
/** A week in which everything planned was done and recovery was steady. */
const calm = (missed = 0): PlanVsActual => ({
  asOf: "2027-01-24", flags: [], readiness: READY, running: { weeklyMinutes: [], lastWeekVsBeforePct: null },
  weeks: [{ weekStart: START, planned: { sessions: 3, minutes: 160 }, actual: { sessions: 3 - missed, minutes: 160 }, missed: Array.from({ length: missed }, (_, index) => ({ where: `${START} Mon #${index}`, title: "x", modality: "strength" as const, minutes: 60 })), extra: [], adherence: 1 }],
  signals: { hrv: { last7: 60, baseline: 60, changePct: 0 }, restingHr: { last7: 50, baseline: 50, change: 0 }, sleepHours: { last7: 7, baseline: 7 }, sessionRpe: { recent: 7, before: 7, change: 0 } },
});

const skeletonOf = (): Skeleton => buildSkeleton({ start: START, races: [addDaysISO(START, 7 * 20 + 5)], recent: Array.from({ length: 8 }, () => ({ strength: 60, run: 100, swim: 0, hyrox: 0, mobility: 0, bike: 0 })) });

/** A review of the roadmap the way a week's review goes: read the reply, apply it, check it, and commit it only if nothing failed. */
function review(roadmap: Roadmap, index: number, reply: string, report: PlanVsActual = calm()): CommitResult | { applied: false; errors: string[] } | { parsed: false; errors: string[] } {
  // A review already in the roadmap is not read again: its weeks are in the plan, and applying it would collide with them.
  if (hasReview(roadmap, `review-${index}`)) return commitReview(roadmap, roadmap.plan, { id: `review-${index}`, baseVersion: roadmap.version, at: START, evidence: [], changes: [], failures: [] });
  const parsed = parseReviewReply(reply);
  if (!("reply" in parsed)) return { parsed: false, errors: parsed.errors };
  const firstWeek = weekOf(index + 1);
  const applied = applyReviewReply(roadmap.plan, parsed.reply, firstWeek);
  if (!("plan" in applied)) return { applied: false, errors: applied.errors };
  const failures = checkReview({ before: roadmap.plan, after: applied.plan, review: report, changes: parsed.reply.changes, firstWeek }).filter((finding) => finding.level === "fail").map((finding) => `${finding.code} ${finding.where}`);
  return commitReview(roadmap, applied.plan, { id: `review-${index}`, baseVersion: roadmap.version, at: addDaysISO(START, index * 7 + 6), evidence: [], changes: parsed.reply.changes, failures });
}
const calmReply = (index: number) => JSON.stringify({ goalAssessment: `Week ${index}: the plan was followed and recovery is steady, so nothing changes.`, assumptions: [], questions: [], lifestyle: [], monitoring: [], sessions: [], newWeeks: [calmWeek(weekOf(index + 4))], changes: [] });
function calmSeason(from: Roadmap, first: number, count: number): { roadmap: Roadmap; results: ReturnType<typeof review>[] } {
  let roadmap = from;
  const results: ReturnType<typeof review>[] = [];
  for (let index = first; index < first + count; index++) {
    const result = review(roadmap, index, calmReply(index));
    results.push(result);
    if ("committed" in result && result.committed) roadmap = result.roadmap;
  }
  return { roadmap, results };
}
const fresh = () => startRoadmap(INITIAL, START, skeletonOf());

describe("a season of reviews leaves the plan alone unless there is a reason", () => {
  it("commits thirty calm reviews, each once, and changes no session that was already planned", () => {
    const { roadmap, results } = calmSeason(fresh(), 0, 30);
    expect(results.every((result) => "committed" in result && result.committed && !result.duplicate)).toBe(true);
    expect(roadmap.version).toBe(31);
    expect(roadmap.decisions).toHaveLength(31);
    const planned = new Map(roadmap.plan.detailedWeeks.map((week) => [week.weekStart, week]));
    for (let index = 0; index < 34; index++) expect(planned.get(weekOf(index)), `week ${index}`).toEqual(calmWeek(weekOf(index)));
    expect(roadmap.plan.detailedWeeks).toHaveLength(34);
  });

  it("keeps what it decided and the skeleton it was written inside, whatever the reviews do after", () => {
    const start = fresh();
    const { roadmap } = calmSeason(start, 0, 30);
    expect(roadmap.skeleton).toEqual(start.skeleton);
    expect(roadmap.decisions[0]).toEqual(start.decisions[0]);
    const halfway = calmSeason(start, 0, 15).roadmap;
    expect(roadmap.decisions.slice(0, 16)).toEqual(halfway.decisions);
  });

  it("gives the same season after a restart in the middle of it", () => {
    const whole = calmSeason(fresh(), 0, 30).roadmap;
    const half = calmSeason(fresh(), 0, 15).roadmap;
    const restarted = JSON.parse(JSON.stringify(half)) as Roadmap;
    expect(calmSeason(restarted, 15, 15).roadmap).toEqual(whole);
  });

  it("commits a review once however many times it arrives, and refuses one made against a roadmap that has moved on", () => {
    const start = calmSeason(fresh(), 0, 3).roadmap;
    const again = review(start, 2, calmReply(2));
    expect("committed" in again && again.committed && again.duplicate).toBe(true);
    expect("roadmap" in again && again.roadmap).toBe(start);
    const stale = commitReview(start, start.plan, { id: "late", baseVersion: start.version - 1, at: START, evidence: [], changes: [], failures: [] });
    expect(stale).toMatchObject({ committed: false, reason: "stale" });
    expect(stale.roadmap).toBe(start);
  });

  describe("a reply that changes the plan without the data to argue for it is refused, and the roadmap stays as it was", () => {
    const start = calmSeason(fresh(), 0, 3).roadmap;
    const next = 3;
    const refused = (reply: object, report: PlanVsActual = calm()) => {
      const result = review(start, next, JSON.stringify({ goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], sessions: [], newWeeks: [], changes: [], ...reply }), report);
      return result;
    };
    const replace = (weekIndex: number, minutes: number) => ({ weekStart: weekOf(weekIndex), day: "Mon", index: 0, action: "replace", session: session("strength", minutes) });

    it("a change nobody explains", () => {
      const result = refused({ sessions: [replace(5, 45)] });
      expect(result).toMatchObject({ committed: false, reason: "failed" });
      expect("detail" in result && result.detail.join(" ")).toContain("review_unexplained");
    });

    it("a week that has started", () => {
      const result = refused({ sessions: [replace(3, 45)], changes: [{ where: `${weekOf(3)} Mon`, what: "shorter", why: "felt like it" }] });
      expect(result).toMatchObject({ applied: false });
    });

    it("a cut of a week when recovery was steady, however it is explained", () => {
      const sessions = [5].flatMap((week) => [replace(week, 30), { weekStart: weekOf(week), day: "Wed", index: 0, action: "replace", session: session("run", 20, "hard") }, { weekStart: weekOf(week), day: "Sat", index: 0, action: "replace", session: session("run", 30, "easy") }]);
      const result = refused({ sessions, changes: [{ where: `week of ${weekOf(5)}`, what: "much lighter", why: "the athlete asked for an easier week for a trip and said it would be fine" }] });
      expect(result).toMatchObject({ committed: false, reason: "failed" });
      expect("detail" in result && result.detail.join(" ")).toMatch(/review_overcut|review_churn/);
    });

    it("work added to make up for what was missed", () => {
      const result = refused({ sessions: [replace(4, 75), { weekStart: weekOf(4), day: "Wed", index: 0, action: "replace", session: session("run", 55, "hard") }, { weekStart: weekOf(4), day: "Sat", index: 0, action: "replace", session: session("run", 75, "easy") }], changes: [{ where: `week of ${weekOf(4)}`, what: "more", why: "two sessions were missed" }] }, calm(2));
      expect("detail" in result && result.detail.join(" ")).toContain("review_makes_up");
    });

    it("moving a race day", () => {
      const raced = { ...start, plan: { ...start.plan, detailedWeeks: [...start.plan.detailedWeeks, { weekStart: weekOf(4), days: { Sat: [session("hyrox", 90, "hard", true)] } }] } };
      const parsed = parseReviewReply(JSON.stringify({ goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], sessions: [{ weekStart: weekOf(4), day: "Sat", index: 0, action: "remove" }, { weekStart: weekOf(4), day: "Sun", index: 0, action: "add", session: session("hyrox", 90, "hard", true) }], newWeeks: [], changes: [{ where: `week of ${weekOf(4)}`, what: "moved", why: "a better day for it" }] }));
      if (!("reply" in parsed)) throw new Error("not read");
      const applied = applyReviewReply(raced.plan, parsed.reply, weekOf(4));
      if (!("plan" in applied)) throw new Error("not applied");
      const failures = checkReview({ before: raced.plan, after: applied.plan, review: calm(), changes: parsed.reply.changes, firstWeek: weekOf(4) }).filter((finding) => finding.level === "fail").map((finding) => finding.code);
      expect(failures).toContain("review_race_changed");
    });

    it("leaves the roadmap the very same one after every refusal", () => {
      const result = refused({ sessions: [replace(5, 45)] });
      expect("roadmap" in result && result.roadmap).toBe(start);
    });
  });
});

describe("what the athlete tells the coach is kept, and told twice is told once", () => {
  const catalog = seedCatalog();
  const INTAKE = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }], constraints: [] } };
  const TELLS: Tell[] = [
    { kind: "add-event", name: "300 km bike event", date: "2027-07-09", eventKind: "ride", priority: "A", distanceKm: 300 },
    { kind: "weekly-hours", hours: 10 },
    { kind: "session-limit", modality: "bike", maxMinutes: 120, days: ["Mon", "Tue"] },
    { kind: "avoid", label: "burpees", slugs: ["burpee"], until: "2027-02-01" },
    { kind: "note", text: "long rides are on Sundays" },
  ];
  const apply = (intake: Record<string, unknown>, tell: Tell) => applyTell(intake, tell, "2026-11-24", catalog);

  it.each(TELLS.map((tell) => [tell.kind, tell] as const))("%s: telling it again records nothing more", (_kind, tell) => {
    const once = apply(INTAKE, tell);
    expect(apply(once, tell)).toEqual(once);
  });

  it("undoing what was told leaves nothing of it, and undoing what is not there is refused rather than recorded", () => {
    const told = apply(INTAKE, TELLS[2]!);
    const cleared = apply(told, { kind: "clear-limit", modality: "bike", days: ["Mon", "Tue"] });
    expect(sessionLimitsFromIntake(cleared, "2026-11-24")).toEqual([]);
    expect(() => apply(cleared, { kind: "clear-limit", modality: "bike", days: ["Mon", "Tue"] })).toThrow(TellError);
  });

  it("is the same plan after a restart: what was told, saved and read back, plans exactly as before", () => {
    const raw = syntheticExport({ asOf: "2027-01-17" });
    const told = TELLS.reduce(apply, INTAKE as Record<string, unknown>);
    const before = athleteSkeleton(raw, told, { asOf: "2027-01-17" });
    const after = athleteSkeleton(raw, JSON.parse(JSON.stringify(told)) as Record<string, unknown>, { asOf: "2027-01-17" });
    expect(after.skeleton).toEqual(before.skeleton);
    expect(after.availability).toEqual(before.availability);
    expect(after.sessionLimits).toEqual(before.sessionLimits);
  });
});

describe("one changed fact moves what it should and nothing it should not", () => {
  const RIDE: TrainingEvent = { date: "2027-07-09", kind: "ride", priority: "A", name: "ride", minutes: 700 };
  const HYROX: TrainingEvent = { date: "2027-04-16", kind: "hyrox", priority: "A", name: "race" };
  const HISTORY = Array.from({ length: 12 }, () => ({ strength: 100, run: 60, swim: 60, hyrox: 40, mobility: 60, bike: 30 }));
  const build = (extra: Partial<Parameters<typeof buildSkeleton>[0]> = {}, events: TrainingEvent[] = [HYROX, RIDE], recent = HISTORY) => buildSkeleton({ start: START, events, recent, held: { mobility: 60 }, ...extra });
  const peak = (skeleton: Skeleton, pick: (week: Skeleton["weeks"][number]) => number) => Math.max(...skeleton.weeks.map(pick));

  it("a tighter limit on the longest ride, told in the athlete's way, never gives a longer one, and a limit is never exceeded", () => {
    const raw = syntheticExport({ asOf: "2027-01-17" });
    const intake = { goals: { main: "keep fit", events: [{ name: "ride", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };
    const longest = (limit: number | null) => {
      const told = limit === null ? intake : applyTell(intake, { kind: "session-limit", modality: "bike", maxMinutes: limit }, "2027-01-17");
      return peak(athleteSkeleton(raw, told, { asOf: "2027-01-17" }).skeleton, (week) => week.longRide ?? 0);
    };
    let last = longest(null);
    // The tightest limit has to bind, or the test shows nothing.
    expect(last).toBeGreaterThan(45);
    for (const limit of [400, 240, 180, 120, 90, 60, 45]) {
      const reached = longest(limit);
      expect(reached, `a limit of ${limit}`).toBeLessThanOrEqual(limit);
      expect(reached, `a limit of ${limit}`).toBeLessThanOrEqual(last);
      last = reached;
    }
  });

  it("fewer hours a week never give a bigger week, and the plan stays within them", () => {
    let last = Infinity;
    for (const hours of [16, 13, 11, 9, 8]) {
      const biggest = peak(build({ maxWeeklyMinutes: hours * 60 }), (week) => week.total);
      expect(biggest, `${hours} h`).toBeLessThanOrEqual(hours * 60 + 30);
      expect(contractFindings(build({ maxWeeklyMinutes: hours * 60 }), [HYROX, RIDE], HISTORY, START, undefined, [], hours * 60), `${hours} h`).toEqual([]);
      expect(biggest, `${hours} h`).toBeLessThanOrEqual(last);
      last = biggest;
    }
  });

  it("the time they have is held in clock minutes, whatever a minute of their week costs in effort", () => {
    const mixes = [
      { strength: 2, run: 1.5, hyrox: 2, swim: 0.6, mobility: 0.4, bike: 0.6 },
      { strength: 0.8, run: 1, hyrox: 1.2, swim: 1.5, mobility: 1.5, bike: 1.2 },
    ];
    for (const weights of mixes) {
      for (const minutes of [300, 360, 480]) {
        const skeleton = build({ weights, maxWeeklyMinutes: minutes });
        expect(peak(skeleton, (week) => week.total), `${minutes} min with ${JSON.stringify(weights)}`).toBeLessThanOrEqual(minutes + 30);
      }
    }
  });

  it("what is held is in every week of the plan, however light the week and whatever the steps allowed, and the plan still holds together", () => {
    for (const held of [{ mobility: 75 }, { run: 58, mobility: 75 }, { run: 60 }, { swim: 60, mobility: 40 }]) {
      const skeleton = build({ held });
      for (const week of skeleton.weeks) {
        for (const [key, minutes] of Object.entries(held)) expect(week.minutes[key as keyof typeof held], `${key} ${minutes} in ${week.weekStart} (${week.kind})`).toBeGreaterThanOrEqual(minutes);
      }
      expect(contractFindings(skeleton, [HYROX, RIDE], HISTORY, START), JSON.stringify(held)).toEqual([]);
    }
  });

  it("holds them in the weeks after a race too, where the steps back up are what used to take them: a class and the runs of another coach through a recovery and a return", () => {
    const start = "2026-11-30";
    const events: TrainingEvent[] = [{ date: "2026-12-20", kind: "hyrox", priority: "B", name: "doubles" }, { date: "2027-04-16", kind: "hyrox", priority: "A", name: "open" }, { date: "2027-07-09", kind: "ride", priority: "A", name: "ride", minutes: 814 }];
    const recent = Array.from({ length: 12 }, () => ({ strength: 85, run: 45, hyrox: 35, swim: 55, mobility: 75, bike: 20 }));
    const held = { mobility: 75, run: 58 };
    const skeleton = buildSkeleton({ start, events, recent, held, maxWeeklyMinutes: 535 });
    const under = skeleton.weeks.filter((week) => week.minutes.mobility < 75 || week.minutes.run < 58).map((week) => `${week.weekStart} ${week.kind}`);
    expect(under).toEqual([]);
    expect(skeleton.weeks.some((week) => week.kind === "return")).toBe(true);
  });

  it("an athlete who rides more now starts higher and is never planned lower for it", () => {
    let last = -1;
    for (const bike of [0, 30, 90, 180]) {
      const skeleton = build({}, [HYROX, RIDE], HISTORY.map((week) => ({ ...week, bike })));
      const start = skeleton.weeks[0]!.minutes.bike;
      expect(start, `${bike} min a week now`).toBeGreaterThanOrEqual(last);
      last = start;
    }
  });

  it("adding a ride event brings riding in, and a plan with none has no long ride at all", () => {
    const without = build({}, [HYROX]);
    const withRide = build();
    expect(peak(without, (week) => week.longRide ?? 0)).toBe(0);
    expect(peak(withRide, (week) => week.longRide ?? 0)).toBeGreaterThan(0);
    expect(peak(withRide, (week) => week.minutes.bike)).toBeGreaterThan(peak(without, (week) => week.minutes.bike));
  });

  it("an event of any length costs the training hours of its week nothing", () => {
    for (const minutes of [60, 240, 900]) {
      const skeleton = build({}, [HYROX, { ...RIDE, minutes }]);
      const week = skeleton.weeks.find((entry) => entry.race && entry.weekStart <= RIDE.date && RIDE.date < addDaysISO(entry.weekStart, 7))!;
      const phase = skeleton.phases[week.phase]!;
      expect(phase.weeklyHours * 60, `a ride of ${minutes} min`).toBeLessThan(week.total + 600);
    }
  });
});

describe("days on which the athlete cannot do a kind of training, or any", () => {
  const events: TrainingEvent[] = [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "race" }, { date: "2027-07-09", kind: "ride", priority: "A", name: "ride", minutes: 700 }];
  const history = Array.from({ length: 12 }, () => ({ strength: 100, run: 60, swim: 60, hyrox: 40, mobility: 60, bike: 30 }));
  const plain = buildSkeleton({ start: START, events, recent: history, held: { mobility: 60 } });
  const swimAway: Unavailable[] = [{ modality: "swim", from: weekOf(2), until: addDaysISO(weekOf(3), 6) }];
  const trip: Unavailable[] = [{ from: weekOf(3), until: addDaysISO(weekOf(4), 6) }];
  type Lived = Partial<Record<(typeof MODALITIES)[number], number>>[];
  const planOf = (skeleton: Skeleton, change: (index: number, kind: (typeof MODALITIES)[number]) => number = () => 1) =>
    planFromSkeleton(skeleton, events, skeleton.weeks.map((week, index) => Object.fromEntries(MODALITIES.map((kind) => [kind, Math.round(week.minutes[kind] * change(index, kind))])) as Lived[number]));
  // The fixture rides once a week for the week's whole bike budget, so the long-ride check is not what these judge.
  const judged = (plan: CoachPlan, against: Skeleton) =>
    checkSkeleton(plan, against).filter((finding) => finding.level !== "info" && !finding.code.startsWith("long_ride")).map((finding) => `${finding.level} ${finding.code} ${finding.where}`);
  const sameBefore = (adjusted: Skeleton, base: Skeleton, count: number) => adjusted.weeks.slice(0, count).every((week, index) => JSON.stringify(week) === JSON.stringify(base.weeks[index]));
  const volume = (skeleton: Skeleton) => skeleton.weeks.reduce((sum, week) => sum + week.total, 0);

  it("a pool closed for two weeks takes those two weeks of swimming out and moves nothing to other days, kinds or weeks", () => {
    expect(plain.weeks[2]!.minutes.swim, "the weeks must have swimming in them for this to show anything").toBeGreaterThan(30);
    const adjusted = withAbsences(plain, swimAway, history);
    for (const index of [2, 3]) expect(adjusted.weeks[index]!.minutes).toEqual({ ...plain.weeks[index]!.minutes, swim: 0 });
    expect(sameBefore(adjusted, plain, 2)).toBe(true);
    expect(volume(adjusted)).toBeLessThan(volume(plain));
    expect(contractFindings(adjusted, events, history, START, undefined, swimAway)).toEqual([]);
  });

  it("is read apart from the weeks around it: without being told, the same weeks are a drop and a jump back", () => {
    const adjusted = withAbsences(plain, trip, history);
    expect(contractFindings(adjusted, events, history, START, undefined, trip)).toEqual([]);
    expect(contractFindings(adjusted, events, history, START)).not.toEqual([]);
  });

  it("a plan that follows it holds, one that trains in the closed weeks or makes the swimming up afterwards does not", () => {
    const adjusted = withAbsences(plain, swimAway, history);
    expect(judged(planOf(adjusted), adjusted)).toEqual([]);
    const swimming = planFromSkeleton(adjusted, events, adjusted.weeks.map((week, index) => (index === 2 || index === 3 ? plain.weeks[index]!.minutes : week.minutes)));
    expect(judged(swimming, adjusted)).toEqual([expect.stringContaining(`budget_deviation ${weekOf(2)}`), expect.stringContaining(`budget_deviation ${weekOf(3)}`)]);
    expect(judged(planOf(adjusted, (index, kind) => (kind === "swim" && index === 4 ? 2.2 : 1)), adjusted)).toEqual([expect.stringContaining(`budget_deviation ${weekOf(4)}`)]);
  });

  it("covers the days of a week it holds for, in proportion, and only the kind it was told of", () => {
    const threeDays: Unavailable[] = [{ modality: "swim", from: weekOf(2), until: addDaysISO(weekOf(2), 2) }];
    const adjusted = withAbsences(plain, threeDays, history);
    expect(adjusted.weeks[2]!.minutes).toEqual({ ...plain.weeks[2]!.minutes, swim: Math.round((plain.weeks[2]!.minutes.swim * 4) / 7 / 5) * 5 });
    expect(sameBefore(adjusted, plain, 2)).toBe(true);
    expect(contractFindings(adjusted, events, history, START, undefined, threeDays)).toEqual([]);
  });

  it("a trip with no training drops every kind for its dates and climbs back from where the athlete was, not from the stop", () => {
    const adjusted = withAbsences(plain, trip, history);
    expect(adjusted.weeks.slice(3, 5).map((week) => week.total)).toEqual([0, 0]);
    expect(sameBefore(adjusted, plain, 3)).toBe(true);
    const back = adjusted.weeks[5]!.total;
    expect(back).toBeGreaterThan(adjusted.weeks[2]!.total * 0.5);
    expect(back).toBeLessThanOrEqual(plain.weeks[5]!.total);
    expect(volume(adjusted)).toBeLessThan(volume(plain));
    expect(judged(planOf(plain), adjusted).length).toBeGreaterThan(0);
  });

  it("is the same weeks every time, and two stretches in one season each take their own", () => {
    const both: Unavailable[] = [...swimAway, { from: weekOf(8), until: addDaysISO(weekOf(8), 6) }];
    const adjusted = withAbsences(plain, both, history);
    expect(withAbsences(plain, both, history)).toEqual(adjusted);
    expect(adjusted.weeks[2]!.minutes.swim).toBe(0);
    expect(adjusted.weeks[8]!.total).toBe(0);
    expect(sameBefore(adjusted, plain, 2)).toBe(true);
    expect(contractFindings(adjusted, events, history, START, undefined, both)).toEqual([]);
  });

  it("the athlete's own words, read, kept and read back, give the same dates and the weeks they take out", () => {
    const raw = syntheticExport({ asOf: START });
    const intake = { goals: { main: "keep fit", events: [{ name: "ride", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };
    const told = applyTell(intake, { kind: "unavailable", modality: "swim", from: weekOf(2), until: addDaysISO(weekOf(3), 6) }, START);
    const built = athleteSkeleton(raw, told, { asOf: START });
    expect(built.unavailable).toEqual(swimAway);
    const swim = (weekStart: string) => built.skeleton.weeks.find((week) => week.weekStart === weekStart)!.minutes.swim;
    expect([swim(weekOf(2)), swim(weekOf(3))]).toEqual([0, 0]);
    expect(unavailableFromIntake(JSON.parse(JSON.stringify(told)), START)).toEqual(swimAway);
    expect(unavailableFromIntake(told, addDaysISO(weekOf(3), 7))).toEqual([]);
    expect(athleteSkeleton(raw, applyTell(told, { kind: "clear-unavailable", modality: "swim", from: weekOf(2), until: addDaysISO(weekOf(3), 6) }, START), { asOf: START }).skeleton).toEqual(athleteSkeleton(raw, intake, { asOf: START }).skeleton);
  });

  describe("held-out athletes: a fortnight with no training at all, in the middle of the build", () => {
    type Held = { name: string; recent: Lived; events: TrainingEvent[] };
    const flat = (minutes: Lived[number]) => Array.from({ length: 12 }, () => minutes);
    const HELD: Held[] = [
      { name: "a beginner with one 100 km ride", recent: flat({ strength: 60, run: 30, bike: 30 }), events: [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }] },
      { name: "a runner and rider with a big week", recent: flat({ strength: 60, run: 180, swim: 90, mobility: 30, bike: 200 }), events: [{ date: "2027-03-20", kind: "general", priority: "B", name: "race" }, { date: "2027-08-14", kind: "ride", priority: "A", name: "200 km", minutes: 540 }] },
      { name: "a HYROX athlete back from a layoff", recent: [...Array.from({ length: 6 }, () => ({ strength: 120, run: 90, swim: 40, hyrox: 40 })), ...Array.from({ length: 6 }, () => ({ strength: 20, run: 20 }))], events: [{ date: "2027-06-05", kind: "hyrox", priority: "A", name: "race" }] },
    ];
    it.each(HELD.map((entry) => [entry.name, entry] as const))("%s", (_name, entry) => {
      const built = buildSkeleton({ start: START, events: entry.events, recent: entry.recent });
      const adjusted = withAbsences(built, trip, entry.recent);
      expect(adjusted.weeks.slice(3, 5).map((week) => week.total)).toEqual([0, 0]);
      expect(sameBefore(adjusted, built, 3)).toBe(true);
      expect(volume(adjusted)).toBeLessThan(volume(built));
      expect(contractFindings(adjusted, entry.events, entry.recent, START, undefined, trip)).toEqual([]);
    });
  });
});
describe("the planner holds for athletes it was not tuned on", () => {
  type Held = { name: string; recent: Partial<Record<(typeof MODALITIES)[number], number>>[]; events: TrainingEvent[]; maxWeeklyMinutes?: number };
  const flat = (minutes: Held["recent"][number]) => Array.from({ length: 12 }, () => minutes);
  const HELD: Held[] = [
    { name: "a beginner who rides and lifts a little, with one 100 km ride", recent: flat({ strength: 60, run: 30, bike: 30 }), events: [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }] },
    { name: "a runner and rider with a big week, a general race and a 200 km ride", recent: flat({ strength: 60, run: 180, swim: 90, mobility: 30, bike: 200 }), events: [{ date: "2027-03-20", kind: "general", priority: "B", name: "race" }, { date: "2027-08-14", kind: "ride", priority: "A", name: "200 km", minutes: 540 }] },
    { name: "an athlete back from a layoff for a HYROX race", recent: [...Array.from({ length: 6 }, () => ({ strength: 120, run: 90, swim: 40, hyrox: 40 })), ...Array.from({ length: 6 }, () => ({ strength: 20, run: 20 }))], events: [{ date: "2027-06-05", kind: "hyrox", priority: "A", name: "race" }] },
    { name: "an athlete with a ride soon after a HYROX race", recent: flat({ strength: 90, run: 70, hyrox: 50, bike: 40, mobility: 40 }), events: [{ date: "2027-03-27", kind: "hyrox", priority: "A", name: "race" }, { date: "2027-05-08", kind: "ride", priority: "B", name: "ride", minutes: 300 }] },
    { name: "an athlete with few hours and a long ride", recent: flat({ strength: 45, run: 45, bike: 20 }), events: [{ date: "2027-07-03", kind: "ride", priority: "A", name: "160 km", minutes: 450 }], maxWeeklyMinutes: 330 },
  ];

  it.each(HELD.map((entry) => [entry.name, entry] as const))("%s: the weeks and phases hold together", (_name, entry) => {
    const skeleton = buildSkeleton({ start: START, events: entry.events, recent: entry.recent, ...(entry.maxWeeklyMinutes ? { maxWeeklyMinutes: entry.maxWeeklyMinutes } : {}) });
    expect(contractFindings(skeleton, entry.events, entry.recent, START)).toEqual([]);
    const last = entry.events.filter((event) => event.priority !== "C").at(-1)!;
    expect(skeleton.phases.at(-1)!.endDate).toBe(last.date);
    if (entry.maxWeeklyMinutes) expect(Math.max(...skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(entry.maxWeeklyMinutes + 30);
  });
});
