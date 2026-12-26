import { describe, expect, it } from "vitest";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import { eventsFromIntake } from "./events";
import { intakeToLedger, runSourceFromIntake } from "./intake";
import { avoidFromIntake, limitOn, longRideCap, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { auditPlan } from "./plan-audit";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { seedCatalog } from "./seed-catalog";
import { PEAK_TOTAL } from "./progression-skeleton";
import { recentWeeksByModality, rideCapacity, sustainedWeeklyMinutes, withSkeleton } from "./skeleton-plan";
import { syntheticExport } from "./synthetic-athlete";
import { applyTell, describeTell, TellError, type Tell } from "./tell";
import { parseTells, tellBrief } from "./tell-interpret";
import { triggeredBy } from "./triggers";

const TODAY = "2026-11-24";
const catalog = seedCatalog();
const INTAKE = {
  goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-07-09", kind: "ride", distanceKm: 300, provenance: "reported" }] },
};
const tell = (intake: Record<string, unknown>, ...tells: Tell[]) => tells.reduce((now, one) => applyTell(now, one, TODAY, catalog), intake);

describe("what the athlete cannot do or cannot fit in", () => {
  it("records a movement they cannot do as a limitation the checks already respect, until the date they gave, and lets them take it back", () => {
    const told = tell(INTAKE, { kind: "avoid", label: "burpees", slugs: ["burpee"], until: "2026-12-31" });
    const [trigger] = avoidFromIntake(told, TODAY);
    expect(trigger).toMatchObject({ label: "burpees", slugs: ["burpee"] });
    const burpee = catalog.find((entry) => entry.slug === "burpee")!;
    expect(triggeredBy({ slug: burpee.slug, pattern: burpee.pattern }, [trigger!])).not.toBeNull();
    expect(triggeredBy({ slug: "forward-lunge", pattern: "squat" }, [trigger!])).toBeNull();
    expect(avoidFromIntake(told, "2027-01-01")).toEqual([]);
    expect(avoidFromIntake(tell(told, { kind: "clear-avoid", label: "Burpees" }), TODAY)).toEqual([]);
    expect(() => tell(INTAKE, { kind: "clear-avoid", label: "burpees" })).toThrow(TellError);
  });

  it("respects a movement that cannot be done only while it holds: not before it starts, a plan's detailed weeks ahead included, and not after it ends", () => {
    const told = tell(INTAKE, { kind: "avoid", label: "sled work", slugs: ["sled-push"], from: "2027-01-10", until: "2027-01-31" });
    expect(avoidFromIntake(told, "2026-11-24")).toEqual([]);
    expect(avoidFromIntake(told, "2026-12-20").map((trigger) => trigger.label)).toEqual(["sled work"]);
    expect(avoidFromIntake(told, "2027-01-20").map((trigger) => trigger.label)).toEqual(["sled work"]);
    expect(avoidFromIntake(told, "2027-02-01")).toEqual([]);
    expect(() => tell(INTAKE, { kind: "avoid", label: "sled work", slugs: ["sled-push"], from: "2027-02-10", until: "2027-01-31" })).toThrow("not after the day it ends");
    const texts = intakeToLedger(told, "2026-12-20").filter((entry) => entry.topic === "preference").map((entry) => (entry.data as { text: string }).text);
    expect(texts).toContain("the athlete cannot do sled work from 2027-01-10 until 2027-01-31; none of it is prescribed");
  });

  it("refuses to record what matches nothing in the catalog, and what names nothing, rather than a limitation that never applies", () => {
    expect(() => tell(INTAKE, { kind: "avoid", label: "moon jumps", slugs: ["moonjump"] })).toThrow("Nothing in the movement catalog");
    expect(() => tell(INTAKE, { kind: "avoid", label: "legs", patterns: ["legs"] })).toThrow("Nothing in the movement catalog");
    expect(() => tell(INTAKE, { kind: "avoid", label: "something" })).toThrow("does not name a movement");
    expect(() => tell(INTAKE, { kind: "avoid", label: "burpees", slugs: ["burpee"], until: "2020-01-01" })).toThrow("a day to come");
  });

  it("records the longest session of a kind on some days or every day, replaces the same kind and days, and clears it", () => {
    const told = tell(INTAKE, { kind: "session-limit", modality: "bike", maxMinutes: 90, days: ["Mon", "Tue", "Wed", "Thu", "Fri"] }, { kind: "session-limit", modality: "bike", maxMinutes: 180, days: ["Sat", "Sun"] });
    const limits = sessionLimitsFromIntake(told, TODAY);
    expect(limits).toHaveLength(2);
    expect(limitOn(limits, "bike", "Wed")).toBe(90);
    expect(limitOn(limits, "bike", "Sun")).toBe(180);
    expect(limitOn(limits, "run", "Sun")).toBeNull();
    expect(longRideCap(limits)).toBe(180);
    const replaced = sessionLimitsFromIntake(tell(told, { kind: "session-limit", modality: "bike", maxMinutes: 240, days: ["Sat", "Sun"] }), TODAY);
    expect(replaced).toHaveLength(2);
    expect(longRideCap(replaced)).toBe(240);
    expect(longRideCap(sessionLimitsFromIntake(tell(told, { kind: "clear-limit", modality: "bike", days: ["Sat", "Sun"] }), TODAY))).toBeNull();
    expect(longRideCap(sessionLimitsFromIntake(tell(INTAKE, { kind: "session-limit", modality: "bike", maxMinutes: 120 }), TODAY))).toBe(120);
    expect(() => tell(INTAKE, { kind: "session-limit", modality: "bike", maxMinutes: 3 })).toThrow("between");
    expect(() => tell(INTAKE, { kind: "clear-limit", modality: "swim" })).toThrow(TellError);
  });

  it("DC-K4: overlapping limits keep their own dates, including when replaced or removed", () => {
    const standing = { kind: "session-limit", modality: "bike", maxMinutes: 120 } as const;
    const first = { ...standing, maxMinutes: 60, until: "2026-12-03" };
    const second = { ...standing, maxMinutes: 40, from: "2026-12-02", until: "2026-12-04" };
    const told = tell(INTAKE, standing, first, second, { ...second, maxMinutes: 45 });
    const limits = sessionLimitsFromIntake(told, TODAY);
    expect(longRideCap(limits)).toBe(120);
    expect(longRideCap(sessionLimitsFromIntake(tell(INTAKE, first), TODAY))).toBeNull();
    expect(limitOn(limits, "bike", "Tue", "2026-12-01")).toBe(60);
    expect(limitOn(limits, "bike", "Wed", second.from)).toBe(45);
    expect(limitOn(limits, "bike", "Fri", second.until)).toBe(45);
    expect(limitOn(limits, "bike", "Sat", "2026-12-05")).toBe(120);
    const cleared = tell(told, { kind: "clear-limit", modality: "bike", from: second.from, until: second.until });
    expect(limitOn(sessionLimitsFromIntake(cleared, TODAY), "bike", "Thu", first.until)).toBe(60);
    expect(sessionLimitsFromIntake(cleared, "2026-12-04")).toEqual([{ modality: "bike", maxMinutes: 120 }]);
    expect(intakeToLedger(told, TODAY).some(({ data }) => JSON.stringify(data).includes(`${second.from} until ${second.until}`))).toBe(true);
    expect(() => tell(INTAKE, { ...first, until: "2026-11-23" })).toThrow(TellError);
    for (const dates of [{ from: "2026-12-09", until: "2026-12-03" }, { until: "2026-11-31" }, { from: 12 }, { until: "" }]) {
      expect(parseTells(JSON.stringify({ changes: [{ ...first, ...dates }] }))).toMatchObject({ tells: [], unclear: [expect.any(String)] });
    }
  });

  it("is read into the record the coach reads as plain statements, with the limit in words", () => {
    const told = tell(INTAKE, { kind: "session-limit", modality: "bike", maxMinutes: 90, days: ["Tue", "Thu"] }, { kind: "avoid", label: "burpees", slugs: ["burpee"] });
    const texts = intakeToLedger(told, TODAY).filter((entry) => entry.topic === "preference").map((entry) => (entry.data as { text: string }).text);
    expect(texts).toContain("the athlete can fit in a bike session of at most 90 minutes on Tue, Thu");
    expect(texts).toContain("the athlete cannot do burpees; none of it is prescribed");
  });
});

describe("a plan that holds to what the athlete cannot fit in", () => {
  const FACTS = { planStart: "2026-11-30", races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [] };
  const week = (days: Record<string, PlanSession[]>): CoachPlan => ({ goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [{ name: "Build", startDate: "2026-11-30", endDate: "2026-12-06", emphasis: [], weeklyHours: 3, rationale: "" }], detailedWeeks: [{ weekStart: "2026-11-30", days }] });
  const ride = (minutes: number): PlanSession => ({ modality: "bike", title: "Ride", minutes, intensity: "easy" });
  const found = (plan: CoachPlan, limits: ReturnType<typeof sessionLimitsFromIntake>) => auditPlan(plan, { ...FACTS, sessionLimits: limits, maxSessionMinutes: { bike: 400 } }).filter((finding) => finding.code === "over_session_limit").map((finding) => `${finding.level} ${finding.detail}`);

  it("fails a session longer than what they said they can fit in on its day, and only on its day", () => {
    const limits = sessionLimitsFromIntake(tell(INTAKE, { kind: "session-limit", modality: "bike", maxMinutes: 60, days: ["Tue"] }), TODAY);
    expect(found(week({ Tue: [ride(75)], Sat: [ride(240)] }), limits)).toEqual(["fail 2026-11-30 Tue: a bike session of 75 min, the athlete can fit in 60."]);
    expect(found(week({ Tue: [ride(60)], Sat: [ride(240)] }), limits)).toEqual([]);
    expect(found(week({ Sat: [ride(240)] }), [])).toEqual([]);
    expect(found(week({ Tue: [ride(75)], Sat: [ride(240)] }), [{ modality: "bike", maxMinutes: 60, from: "2026-12-01", until: "2026-12-01" }])).toHaveLength(1);
  });
});

describe("what the athlete cannot do on certain dates", () => {
  const away = (modality?: "swim" | "run" | "bike") => ({ kind: "unavailable" as const, ...(modality ? { modality } : {}), from: "2026-12-07", until: "2026-12-20" });
  it("is recorded until its last day, one of a kind and dates at a time, and taken back", () => {
    const told = tell(INTAKE, away("swim"), { kind: "unavailable", from: "2027-01-04", until: "2027-01-10" });
    expect(unavailableFromIntake(told, TODAY)).toEqual([{ modality: "swim", from: "2026-12-07", until: "2026-12-20" }, { from: "2027-01-04", until: "2027-01-10" }]);
    expect(unavailableFromIntake(told, "2026-12-21")).toEqual([{ from: "2027-01-04", until: "2027-01-10" }]);
    const moved = tell(told, { kind: "unavailable", modality: "swim", from: "2026-12-14", until: "2026-12-27" });
    expect(unavailableFromIntake(moved, TODAY).filter((entry) => entry.modality === "swim")).toEqual([{ modality: "swim", from: "2026-12-14", until: "2026-12-27" }]);
    expect(unavailableFromIntake(tell(told, { kind: "clear-unavailable", modality: "swim", from: "2026-12-07", until: "2026-12-20" }), TODAY)).toEqual([{ from: "2027-01-04", until: "2027-01-10" }]);
    const texts = intakeToLedger(told, TODAY).filter((entry) => entry.topic === "preference").map((entry) => (entry.data as { text: string }).text);
    expect(texts).toContain("the athlete cannot do swim from 2026-12-07 until 2026-12-20; the training that falls in it is dropped and not made up");
    expect(describeTell(away("swim"))).toBe("cannot do swim from 2026-12-07 until 2026-12-20");
  });

  it("is refused when it cannot be what they meant, and never recorded in part", () => {
    expect(() => tell(INTAKE, { ...away("swim"), from: "2026-12-21" })).toThrow("after the last");
    expect(() => tell(INTAKE, { ...away("swim"), until: "2020-01-01", from: "2020-01-01" })).toThrow("has passed");
    expect(() => tell(INTAKE, { ...away("swim"), from: "7 December" })).toThrow("YYYY-MM-DD");
    expect(() => tell(INTAKE, { ...away("swim"), modality: "rowing" as never })).toThrow("one of");
    const limited = tell(INTAKE, { kind: "unavailable", from: "2026-12-01", until: "2027-02-01" }, { kind: "weekly-hours", hours: 1.25 });
    expect(unavailableFromIntake(limited, TODAY)).toEqual([{ from: "2026-12-01", until: "2027-02-01" }]);
    expect(limited).toMatchObject({ availability: { maxWeeklyMinutes: 75 } });
    expect(() => tell(INTAKE, { kind: "unavailable", modality: "swim", from: "2026-12-01", until: "2027-07-01" })).toThrow("at most");
    expect(() => tell(INTAKE, { kind: "clear-unavailable", modality: "swim", from: "2026-12-07", until: "2026-12-20" })).toThrow("nothing you said");
    expect(unavailableFromIntake(tell(INTAKE, away("swim")), TODAY)).toHaveLength(1);
  });

  it("is read from the athlete's words, with the end asked for when they gave none", () => {
    const reply = JSON.stringify({
      changes: [
        { kind: "unavailable", modality: "swim", from: "2026-12-07", until: "2026-12-20" },
        { kind: "unavailable", from: "2027-01-04" },
        { kind: "unavailable", modality: "rowing", from: "2027-01-04", until: "2027-01-10" },
        { kind: "clear-unavailable", modality: "run", from: "2027-01-04", until: "2027-01-10" },
      ],
    });
    const read = parseTells(reply);
    if (!("tells" in read)) throw new Error("not read");
    expect(read.tells.map((one) => one.kind)).toEqual(["unavailable", "clear-unavailable"]);
    expect(read.unclear).toHaveLength(2);
  });
});

describe("a plan with nothing on the days the athlete cannot", () => {
  const FACTS = { planStart: "2026-11-30", races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [] };
  const session = (modality: PlanSession["modality"]): PlanSession => ({ modality, title: modality, minutes: 40, intensity: "easy" });
  const week = (days: Record<string, PlanSession[]>): CoachPlan => ({ goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [{ name: "Build", startDate: "2026-11-30", endDate: "2026-12-06", emphasis: [], weeklyHours: 3, rationale: "" }], detailedWeeks: [{ weekStart: "2026-11-30", days }] });
  const found = (plan: CoachPlan, unavailable: { modality?: PlanSession["modality"]; from: string; until: string }[], races: { date: string; name: string; modality: PlanSession["modality"] }[] = []) =>
    auditPlan(plan, { ...FACTS, races, unavailable }).filter((finding) => finding.code === "scheduled_while_unavailable").map((finding) => `${finding.level} ${finding.detail}`);

  it("fails a session of a kind on a day they said they cannot do it, and only on that day", () => {
    const closed = [{ modality: "swim" as const, from: "2026-12-01", until: "2026-12-02" }];
    expect(found(week({ Tue: [session("swim")], Thu: [session("swim")] }), closed)).toEqual(["fail 2026-11-30 Tue: a swim session on a day the athlete said they cannot do it."]);
    expect(found(week({ Tue: [session("run")], Thu: [session("swim")] }), closed)).toEqual([]);
  });

  it("reads race week against the last week they could train in on every day, not the lighter one before it", () => {
    const run = (minutes: number, race = false): PlanSession => ({ modality: "run", title: "run", minutes, intensity: race ? "hard" : "easy", ...(race ? { race } : {}) });
    const plan: CoachPlan = {
      goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
      phases: [{ name: "Build", startDate: "2026-11-30", endDate: "2026-12-20", emphasis: [], weeklyHours: 4, rationale: "" }],
      detailedWeeks: [
        { weekStart: "2026-11-30", days: { Mon: [run(100)], Wed: [run(100)], Sat: [run(100)] } },
        { weekStart: "2026-12-07", days: { Mon: [run(70)], Wed: [run(70)], Sat: [run(80)] } },
        { weekStart: "2026-12-14", days: { Mon: [run(60)], Wed: [run(60)], Fri: [run(70)], Sun: [run(60, true)] } },
      ],
    };
    const races = [{ date: "2026-12-20", name: "event", modality: "run" as const }];
    const codes = (unavailable: { modality?: PlanSession["modality"]; from: string; until: string }[]) =>
      auditPlan(plan, { ...FACTS, races, unavailable }).filter((finding) => finding.code.startsWith("race_week")).map((finding) => `${finding.level} ${finding.code}: ${finding.detail}`);
    expect(codes([])).toEqual(["warn race_week_shallow: Race week training is 86% of the week before."]);
    expect(codes([{ modality: "swim", from: "2026-12-07", until: "2026-12-13" }])).toEqual(["info race_week_reduction: Race week training is 63% of the week of 2026-11-30."]);
  });

  it("fails every kind on a day they said they cannot train at all, and a race day of their own choosing is not one of them", () => {
    const trip = [{ from: "2026-12-01", until: "2026-12-02" }];
    expect(found(week({ Tue: [session("run")], Wed: [session("strength")], Thu: [session("run")] }), trip)).toHaveLength(2);
    expect(found(week({ Tue: [{ ...session("run"), race: true }] }), trip, [{ date: "2026-12-01", name: "event", modality: "run" }])).toEqual([]);
  });
});

describe("a plan within the time the athlete said they have", () => {
  const FACTS = { planStart: "2026-11-30", races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [] };
  const week = (minutes: number, race = false): CoachPlan => ({
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: [{ name: "Build", startDate: "2026-11-30", endDate: "2026-12-06", emphasis: [], weeklyHours: minutes / 60, rationale: "" }],
    detailedWeeks: [{ weekStart: "2026-11-30", days: { Mon: [{ modality: "run", title: "run", minutes: minutes / 2, intensity: "easy" }], Wed: [{ modality: "run", title: "run", minutes: minutes / 2, intensity: "easy" }], ...(race ? { Sun: [{ modality: "bike", title: "event", minutes: 600, intensity: "hard", race: true }] } : {}) } }],
  });
  const found = (plan: CoachPlan, stated?: number) => auditPlan(plan, { ...FACTS, ...(stated !== undefined ? { statedWeeklyMinutes: stated } : {}) }).filter((finding) => finding.code === "over_stated_time").map((finding) => finding.level);

  it("is held to it in clock minutes: a little over is a warning, well over a failure, and an event's own time is not counted", () => {
    expect(found(week(300), 300)).toEqual([]);
    expect(found(week(320), 300)).toEqual(["warn"]);
    expect(found(week(360), 300)).toEqual(["fail"]);
    expect(found(week(300, true), 300)).toEqual([]);
    expect(found(week(205), 180)).toEqual(["warn"]);
  });

  it("holds nothing against a plan when they did not say, because a time that is assumed is not theirs", () => {
    expect(found(week(900))).toEqual([]);
  });
});

describe("a first week against where the athlete is", () => {
  const FACTS = { planStart: "2026-11-30", races: [], maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [] };
  const first = (minutes: number): CoachPlan => ({
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: [{ name: "Build", startDate: "2026-11-30", endDate: "2026-12-06", emphasis: [], weeklyHours: minutes / 60, rationale: "" }],
    detailedWeeks: [{ weekStart: "2026-11-30", days: { Mon: [{ modality: "run", title: "run", minutes, intensity: "easy" }] } }],
  });
  const found = (minutes: number, baseline: number, startFromMinutes?: number) => auditPlan(first(minutes), { ...FACTS, baselineWeekMinutes: baseline, ...(startFromMinutes !== undefined ? { startFromMinutes } : {}) }).filter((finding) => finding.code.startsWith("load_")).map((finding) => `${finding.level} ${finding.code}`);

  it("fails a jump of more than a seventh and half an hour, and does not read a start from a small base as one", () => {
    expect(found(300, 240)).toEqual(["fail load_jump_from_baseline"]);
    expect(found(270, 240)).toEqual([]);
    expect(found(75, 50)).toEqual([]);
    expect(found(100, 50)).toEqual(["fail load_jump_from_baseline"]);
  });

  it("reads the first week of a plan carried on from weeks gone by against the weeks just lived and not the typical week", () => {
    expect(found(330, 245)).toEqual(["fail load_jump_from_baseline"]);
    expect(found(330, 245, 320)).toEqual([]);
    expect(found(330, 400, 330)).toEqual([]);
    expect(found(200, 400, 330)).toEqual(["warn load_drop_from_baseline"]);
  });
});

describe("what the plan takes from the athlete's own record", () => {
  it("takes the most they have averaged over four weeks in a row as what they sustain, and none from a record shorter than that", () => {
    const week = (minutes: number) => ({ strength: minutes });
    expect(sustainedWeeklyMinutes([week(300), week(300), week(300), week(300), week(500), week(500), week(100), week(100), week(100)])).toBe(400);
    expect(sustainedWeeklyMinutes([week(300), week(300), week(300)])).toBeNull();
    expect(sustainedWeeklyMinutes([])).toBeNull();
  });

  it("holds the runs another coach programs in every week, as it holds a booked class, and holds none that nobody programs", () => {
    const raw = syntheticExport({ asOf: "2027-01-17" });
    const intake = { ...INTAKE, runSchedule: { days: ["Wed", "Sat"], source: "Plan app", provenance: "reported" } };
    const external = athleteSkeleton(raw, intake, { asOf: "2027-01-17" });
    expect(external.commitments.run).toBeGreaterThan(0);
    expect(external.held.run).toBe(external.commitments.run);
    const regular = athleteSkeleton(raw, { ...intake, commitments: [
      { modality: "run", minutesPerWeek: 240, held: false, provenance: "reported" },
    ] }, { asOf: "2027-01-17", externalRuns: true });
    expect(regular.commitments.run).toBe(240);
    expect(roadmapFactsOf(regular, { externalRuns: true }).held?.run).toBe(regular.held.run);
    expect(regular.held.run).toBeLessThan(240);
    const selfPlanned = { ...intake, runSchedule: { days: ["Wed", "Sat"], provenance: "reported" } };
    expect(athleteSkeleton(raw, selfPlanned, { asOf: "2027-01-17" }).held.run ?? 0).toBe(0);
  });

  it("reads who programs the runs from what the athlete said, and nothing otherwise", () => {
    expect(runSourceFromIntake({ runSchedule: { days: ["Wed"], source: " Plan app ", provenance: "reported" } })).toBe("Plan app");
    expect(runSourceFromIntake({ runSchedule: { days: ["Wed"], source: "Plan app" } })).toBeUndefined();
    expect(runSourceFromIntake({})).toBeUndefined();
  });
});

describe("what is told in the athlete's own words", () => {
  it("reads the changes the model proposes, keeps each that reads, and reports each that does not instead of repairing it", () => {
    const reply = JSON.stringify({
      changes: [
        { kind: "session-limit", modality: "bike", maxMinutes: 90, days: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
        { kind: "avoid", label: "burpees", slugs: ["burpee"], until: "2026-12-31" },
        { kind: "weekly-hours", hours: 12 },
        { kind: "session-limit", modality: "bike" },
        { kind: "teleport", where: "home" },
        "not an object",
      ],
      unclear: ["How long the wrist problem lasts."],
    });
    const read = parseTells(`Here you go:\n\`\`\`json\n${reply}\n\`\`\``);
    if (!("tells" in read)) throw new Error("not read");
    expect(read.tells.map((one) => one.kind)).toEqual(["session-limit", "avoid", "weekly-hours"]);
    expect(read.unclear).toHaveLength(4);
    expect(read.unclear[0]).toBe("How long the wrist problem lasts.");
    const dropped = (days: unknown) => parseTells(JSON.stringify({ changes: [{ kind: "session-limit", modality: "bike", maxMinutes: 90, days }] }));
    for (const bad of [["Monday", "Tue"], ["Funday"], "weekdays", [3]]) {
      const read = dropped(bad);
      if (!("tells" in read)) throw new Error("not read");
      expect(read.tells, JSON.stringify(bad)).toEqual([]);
      expect(read.unclear[0]).toContain("not all weekdays");
    }
    const some = dropped(["Tue", "Thu", "Tue"]);
    expect("tells" in some && some.tells[0]).toMatchObject({ days: ["Tue", "Thu"] });
    const every = dropped([]);
    expect("tells" in every && every.tells[0]).not.toHaveProperty("days");
    expect(parseTells("no answer here")).toEqual({ errors: ["The reply holds no answer."] });
    expect(parseTells("{\"changes\": 3}")).toEqual({ errors: ["The reply has no list of changes."] });
  });

  it("gives the interpreter their words as data, with what the coach already holds, and nothing else about them", () => {
    const events = eventsFromIntake(INTAKE);
    const brief = tellBrief("I can't ride more than 2 hours", TODAY, { events, sessionLimits: [{ modality: "run", maxMinutes: 90 }], avoid: [{ label: "burpees", slugs: ["burpee"] }], weeklyMinutes: 720 });
    expect(brief.kind).toBe("tell");
    expect(brief.training).toEqual({
      said: "I can't ride more than 2 hours", today: TODAY,
      state: { events: [{ date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "B" }, { date: "2027-07-09", name: "300 km", kind: "ride", priority: "A", statedDistanceKm: 300 }], sessionLimits: [{ modality: "run", maxMinutes: 90 }], avoid: ["burpees"], notes: [], weeklyMinutes: 720 },
    });
  });
});

describe("the plan for an athlete who has told the coach what they can fit in", () => {
  const raw = syntheticExport({ asOf: "2027-01-17" });
  const asOf = "2027-01-17";
  const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };
  it("tells the coach the time it is built to and whether the athlete said it, and holds the long ride to their limit while saying how far that is from the event", () => {
    const plain = athleteSkeleton(raw, intake, { asOf });
    const limited = athleteSkeleton(raw, tell(intake, { kind: "session-limit", modality: "bike", maxMinutes: 45 }, { kind: "weekly-hours", hours: 9 }), { asOf });
    const sustained = sustainedWeeklyMinutes(recentWeeksByModality(plain.history, asOf))!;
    expect(sustained).toBeGreaterThan(0);
    expect(plain.availability).toEqual({ weeklyMinutes: Math.round((sustained * PEAK_TOTAL) / 5) * 5, stated: false, sustainedMinutes: sustained });
    expect(limited.availability).toEqual({ weeklyMinutes: 540, stated: true, sustainedMinutes: sustained });
    const longest = (of: typeof plain) => Math.max(...of.skeleton.weeks.map((entry) => entry.longRide ?? 0));
    expect(longest(limited)).toBeLessThanOrEqual(45);
    expect(longest(limited)).toBeLessThan(longest(plain));
    expect(Math.max(...limited.skeleton.weeks.map((entry) => entry.total))).toBeLessThanOrEqual(540 + 30);
    expect(rideCapacity(limited.skeleton, limited.events)[0]!.peakLongRideMinutes).toBeLessThanOrEqual(45);
    const brief = withSkeleton(undefined, limited.skeleton, limited.events, { ...limited.availability, sessionLimits: limited.sessionLimits }).training as { skeleton: { availability: Record<string, unknown> } };
    expect(brief.skeleton.availability).toEqual({ weeklyMinutes: 540, weeklyMinutesStatedByAthlete: true, bestFourWeeksInARowMinutes: sustained, sessionLimits: [{ modality: "bike", maxMinutes: 45 }] });
    expect((withSkeleton(undefined, plain.skeleton, plain.events, { ...plain.availability, sessionLimits: [] }).training as { skeleton: { availability: Record<string, unknown> } }).skeleton.availability).toEqual({ weeklyMinutes: plain.availability.weeklyMinutes, weeklyMinutesStatedByAthlete: false, bestFourWeeksInARowMinutes: sustained });
  });
});
