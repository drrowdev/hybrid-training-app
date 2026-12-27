import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import type { GarminModality } from "./garmin-modality";
import { DAYS, type Day } from "./plan-eval";
import { fallingLifts, findingLine, GUIDELINES, guidelineFindings, recentFacts, runPlanChanges, weeksWithoutLighterBefore, type HistorySession } from "./plan-guidelines";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import type { LiftReading } from "./lift-progress";
import type { LayoutSession, WeekLayout } from "./week-layout";

const WEEK = "2026-12-07";
const TODAY = "2026-12-04";

/** A week of the record `back` weeks before the layout's week: its minutes in three sessions. */
const weekOf = (back: number, minutes: number, modality: GarminModality = "strength"): HistorySession[] =>
  minutes <= 0 ? [] : [0, 2, 4].map((day) => ({ day: addDaysToYmd(WEEK, -7 * back + day), modality, minutes: minutes / 3 }));
/** The record from its weeks' minutes, oldest first, ending with the week before the layout's. */
const record = (...weeks: number[]): HistorySession[] => weeks.flatMap((minutes, index) => weekOf(weeks.length - index, minutes));
const run = (daysBefore: number, minutes: number): HistorySession => ({ day: addDaysToYmd(WEEK, -daysBefore), modality: "run", minutes });

const session = (modality: LayoutSession["modality"], minutes: number, extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality, title: modality, minutes, intensity: "moderate", ...extra });
const layout = (days: Partial<Record<Day, LayoutSession[]>>): WeekLayout => ({ weekStart: WEEK, days: Object.fromEntries(DAYS.map((day) => [day, days[day] ?? []])) as WeekLayout["days"], reasons: [] });
/** A week of strength sessions on Monday, Wednesday and Friday that comes to `minutes`. */
const strengthWeek = (minutes: number): WeekLayout => layout({ Mon: [session("strength", minutes / 3)], Wed: [session("strength", minutes / 3)], Fri: [session("strength", minutes / 3)] });
const ids = (found: ReturnType<typeof guidelineFindings>) => found.map((finding) => finding.id);

it("DC-K4: a completed run only satisfies today's preference, not later runs", () => {
  const preferences = [{ day: "Mon", kind: null }, { day: "Thu", kind: null }] as const;
  expect(runPlanChanges(layout({}), preferences, WEEK, [], true, true)).toHaveLength(1);
  expect(runPlanChanges(layout({ Thu: [session("run", 35)] }), preferences, WEEK, [], true, true)).toEqual([]);
});

it("DC-K4: checks the actual running intervals and exempts elapsed or unavailable preferred days", () => {
  const check = (efforts: ("easy" | "hard" | "steady" | "recovery")[], repeats = 1, intensity: "z2" | "threshold" = "z2", brick = false) => runPlanChanges(layout({
    Thu: [session("run", 30, { ...(brick && { brick: true }), parts: [{ kind: "cardio", slug: "run-tempo", intensity, repeats,
      intervals: efforts.map((effort) => ({ label: "Run", effort, seconds: 300 })) }] })],
    Sat: [session("run", 50)],
  }), [{ day: "Mon", kind: null }, { day: "Wed", kind: null }, { day: "Thu", kind: "quality" }, { day: "Sat", kind: "long" }],
  "2026-12-08", [{ from: "2026-12-09", until: "2026-12-09", modality: "run" }], true);
  expect(check(["easy", "hard", "recovery", "hard", "easy"])).toEqual([]);
  expect(check(["easy", "hard", "hard", "easy"])).toHaveLength(1);
  expect(check(["hard"], 3)).toHaveLength(2);
  expect(check(["easy"])).toHaveLength(1);
  expect(check(["steady"])).toHaveLength(1);
  expect(check(["steady"], 1, "threshold")).toHaveLength(1);
  expect(check(["steady", "easy"], 1, "threshold", true)).toEqual([]);
});

describe("guidelines: a week against the biggest of the last 8 (DC-K4: warned of, never refused)", () => {
  // A lighter week among them, so that the weeks are not also long without one.
  const steady = record(300, 300, 300, 200, 300, 300, 300, 300);

  it("finds nothing at or under 10% over the biggest recent week, and finds the week over it with both figures", () => {
    expect(ids(guidelineFindings(strengthWeek(330), { history: steady, today: TODAY }))).toEqual([]);
    const found = guidelineFindings(strengthWeek(345), { history: steady, today: TODAY });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: "week-rise", held: false });
    expect(found[0]!.text).toContain("345");
    expect(found[0]!.text).toContain("300");
  });

  it("holds for a smaller athlete as it does for a larger one", () => {
    const small = record(90, 90, 90, 90, 90, 90);
    expect(ids(guidelineFindings(strengthWeek(99), { history: small, today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(strengthWeek(120), { history: small, today: TODAY }))).toEqual(["week-rise"]);
  });

  it("does not read a return to their usual weeks after a break as a rise", () => {
    const afterBreak = record(300, 300, 300, 300, 0, 0, 0, 0);
    expect(ids(guidelineFindings(strengthWeek(300), { history: afterBreak, today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(strengthWeek(400), { history: afterBreak, today: TODAY }))).toEqual(["week-rise"]);
  });

  it("counts the days of the week that have gone by, which the layout does not hold", () => {
    const begun = [...steady, { day: addDaysToYmd(WEEK, 0), modality: "strength" as const, minutes: 200 }];
    expect(ids(guidelineFindings(layout({ Wed: [session("strength", 100)], Fri: [session("strength", 100)] }), { history: begun, today: addDaysToYmd(WEEK, 2) }))).toEqual(["week-rise"]);
    expect(ids(guidelineFindings(layout({ Wed: [session("strength", 60)], Fri: [session("strength", 60)] }), { history: begun, today: addDaysToYmd(WEEK, 2) }))).toEqual([]);
    expect(ids(guidelineFindings(layout({ Mon: [session("strength", 80)], Fri: [session("strength", 60)] }), { history: begun, today: WEEK }))).toEqual(["week-rise"]);
  });

  it("says so when nothing is on record for the 8 weeks, and says nothing when the record is too short or empty", () => {
    const old = [{ day: addDaysToYmd(WEEK, -200), modality: "strength" as const, minutes: 60 }];
    const [none] = guidelineFindings(strengthWeek(300), { history: old, today: TODAY });
    expect(none).toMatchObject({ id: "week-rise" });
    // Nothing to compare with, so no comparison is claimed.
    expect(none!.text).toContain("300");
    expect(none!.text).not.toMatch(/\d+%/);
    expect(ids(guidelineFindings(strengthWeek(300), { history: record(60, 60), today: TODAY }))).toEqual([]);
    expect(guidelineFindings(strengthWeek(300), { history: [], today: TODAY })).toEqual([]);
  });

  it("says nothing of a week with nothing laid out, and does not count mobility or a walk in the load", () => {
    const old = [{ day: addDaysToYmd(WEEK, -200), modality: "strength" as const, minutes: 60 }];
    expect(guidelineFindings(layout({}), { history: old, today: TODAY })).toEqual([]);
    expect(ids(guidelineFindings(layout({ Mon: [session("strength", 60)], Tue: [session("mobility", 400)] }), { history: steady, today: TODAY }))).toEqual([]);
    const walks = [...steady, ...weekOf(1, 900, "walk"), ...weekOf(2, 900, "other")];
    const found = guidelineFindings(strengthWeek(400), { history: walks, today: TODAY });
    expect(ids(found)).toEqual(["week-rise"]);
    expect(found[0]!.text).toContain("300");
  });
});

describe("guidelines: the longest run against the longest of the last 30 days", () => {
  const base = record(300, 300, 300, 300, 300);
  const runs = (minutes: number) => layout({ Tue: [session("run", minutes)] });

  it("finds a run more than 15 min or 30% past the longest, whichever is more, naming both", () => {
    const history = [...base, run(10, 40)];
    expect(ids(guidelineFindings(runs(55), { history, today: TODAY }))).toEqual([]);
    const found = guidelineFindings(runs(56), { history, today: TODAY });
    expect(ids(found)).toEqual(["long-run"]);
    expect(found[0]!.text).toContain("56");
    expect(found[0]!.text).toContain("40");
    const long = [...base, run(10, 100)];
    expect(ids(guidelineFindings(runs(130), { history: long, today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(runs(131), { history: long, today: TODAY }))).toEqual(["long-run"]);
  });

  it("reads only the last 30 days", () => {
    expect(ids(guidelineFindings(runs(90), { history: [...base, run(45, 80)], today: TODAY }))).toEqual(["long-run"]);
    expect(ids(guidelineFindings(runs(90), { history: [...base, run(20, 80)], today: TODAY }))).toEqual([]);
    // The layout's run is on the Tuesday, so a run 29 days before the week is exactly 30 days earlier.
    expect(ids(guidelineFindings(runs(90), { history: [...base, run(29, 80)], today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(runs(90), { history: [...base, run(35, 80)], today: TODAY }))).toEqual(["long-run"]);
  });

  it("reports the longest of the runs that are past it", () => {
    const week = layout({ Tue: [session("run", 70)], Fri: [session("run", 120)] });
    const found = guidelineFindings(week, { history: [...base, run(10, 40)], today: TODAY });
    expect(ids(found)).toEqual(["long-run"]);
    expect(found[0]!.text).toContain("120");
    expect(found[0]!.text).toContain("70");
  });

  it("says there is nothing to compare a run with when there was none in 30 days", () => {
    const found = guidelineFindings(runs(30), { history: base, today: TODAY });
    expect(found[0]).toMatchObject({ id: "long-run" });
    expect(found[0]!.text).toContain("30");
    // With no run to compare with there is no longest run to name.
    expect(found[0]!.text).not.toMatch(/longest/);
  });

  it("counts a run earlier in the same week, and reports the longest one", () => {
    const history = [...base, run(10, 40)];
    const week = layout({ Tue: [session("run", 50)], Fri: [session("run", 80)] });
    const found = guidelineFindings(week, { history, today: TODAY });
    expect(ids(found)).toEqual(["long-run"]);
    expect(found[0]!.text).toContain("80");
  });

  it("does not ask the coach for a reason for a run that someone else sets", () => {
    const found = guidelineFindings(layout({ Tue: [session("run", 90, { held: true })] }), { history: [...base, run(10, 40)], today: TODAY });
    expect(found[0]).toMatchObject({ id: "long-run", held: true });
    expect(findingLine(found[0]!, [])).not.toMatch(/reason/i);
  });
});

describe("guidelines: a lighter week every 6 weeks at the most", () => {
  const long = record(300, 310, 320, 300, 310, 320, 300, 310, 320);

  it("finds the sixth week in a row without a lighter one, and not a lighter one", () => {
    expect(weeksWithoutLighterBefore(long, WEEK)).toBe(6);
    const found = guidelineFindings(strengthWeek(320), { history: long, today: TODAY });
    expect(ids(found)).toEqual(["lighter-week"]);
    expect(/(\d+) weeks/.exec(found[0]!.text)![1]).toBe("7");
    expect(ids(guidelineFindings(strengthWeek(220), { history: long, today: TODAY }))).toEqual([]);
  });

  it("is not due after a lighter week in the last 5", () => {
    const eased = record(300, 310, 320, 300, 310, 320, 200, 310, 320);
    expect(weeksWithoutLighterBefore(eased, WEEK)).toBe(2);
    expect(ids(guidelineFindings(strengthWeek(320), { history: eased, today: TODAY }))).toEqual([]);
  });

  it("is due at the sixth week in a row, counting the one laid out", () => {
    const fifth = record(300, 310, 320, 200, 310, 320, 300, 310, 320);
    expect(weeksWithoutLighterBefore(fifth, WEEK)).toBe(5);
    expect(/(\d+) weeks/.exec(guidelineFindings(strengthWeek(320), { history: fifth, today: TODAY })[0]!.text)![1]).toBe("6");
  });

  it("takes a week at most 80% of the weeks before it for a lighter one, and not one at 85%", () => {
    expect(weeksWithoutLighterBefore(record(300, 300, 300, 300, 255, 300, 300, 300, 300), WEEK)).toBe(6);
    const flat = record(300, 300, 300, 300, 300, 300, 300, 300, 300);
    expect(ids(guidelineFindings(strengthWeek(240), { history: flat, today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(strengthWeek(250), { history: flat, today: TODAY }))).toEqual(["lighter-week"]);
  });

  it("says nothing when the record is too short to show it", () => {
    expect(weeksWithoutLighterBefore(record(300, 300, 300, 300), WEEK)).toBeNull();
  });

  it("reads the week against the biggest of the three before it: 250 is 78% of the 320 it was cut from, and 81% of their mean", () => {
    expect(ids(guidelineFindings(strengthWeek(250), { history: long, today: TODAY }))).toEqual([]);
    expect(ids(guidelineFindings(strengthWeek(260), { history: long, today: TODAY }))).toEqual(["lighter-week"]);
    expect(guidelineFindings(strengthWeek(320), { history: long, today: TODAY })[0]!.text).toContain("20% lighter");
  });
});

describe("guidelines: a day with no session in the week", () => {
  const everyDay = Object.fromEntries(DAYS.map((day) => [day, [session("swim", 30)]])) as Partial<Record<Day, LayoutSession[]>>;
  const full = layout(everyDay);
  const gone = [0, 1, 2].map((index): HistorySession => ({ day: addDaysToYmd(WEEK, index), modality: "strength", minutes: 40 }));
  const THURSDAY = addDaysToYmd(WEEK, 3);

  it("finds a week with a session on every day without a record, and not one with a day free", () => {
    expect(guidelineFindings(full, { history: [], today: TODAY })).toEqual([expect.objectContaining({ id: "rest-day", held: false })]);
    expect(ids(guidelineFindings(layout({ ...everyDay, Sun: [] }), { history: [], today: TODAY }))).toEqual([]);
  });

  it("counts a day gone by from the record, and a day with nothing logged as a day off", () => {
    const rest = layout({ ...everyDay, Mon: [], Tue: [], Wed: [] });
    expect(ids(guidelineFindings(rest, { history: gone, today: THURSDAY }))).toEqual(["rest-day"]);
    expect(ids(guidelineFindings(layout({ ...everyDay, Mon: [], Tue: [], Wed: [], Sun: [] }), { history: gone, today: THURSDAY }))).toEqual([]);
    expect(ids(guidelineFindings(rest, { history: gone.filter((entry) => entry.day !== addDaysToYmd(WEEK, 1)), today: THURSDAY }))).toEqual([]);
  });

  it("is not the coach's to answer for when what someone else sets fills every day", () => {
    const held = layout(Object.fromEntries(DAYS.map((day) => [day, [session("swim", 30, { held: true })]])) as Partial<Record<Day, LayoutSession[]>>);
    const [found] = guidelineFindings(held, { history: [], today: TODAY });
    expect(found).toMatchObject({ id: "rest-day", held: true });
    expect(findingLine(found!, [{ guideline: "rest-day", why: "Reason." }])).toBe(found!.text);
    expect(guidelineFindings(full, { history: [], today: TODAY })[0]).toMatchObject({ held: false });
  });
});

describe("guidelines: sessions with heavy leg work", () => {
  const catalog = seedCatalog();
  const parts = (slug: string, role: "main" | "accessory"): CoachPart[] => [{ kind: "movement", slug, sets: 4, reps: 5, role }];
  const lifting = (...days: Day[]) => layout(Object.fromEntries(days.map((day) => [day, [session("strength", 60, { parts: parts("back-squat-high-bar", "main") })]])));
  const history = record(300, 300, 300, 300, 300);

  it("finds a third session with a main squat, hinge or Olympic lift in a week", () => {
    expect(ids(guidelineFindings(lifting("Mon", "Fri"), { history, today: TODAY, catalog }))).toEqual([]);
    const found = guidelineFindings(lifting("Mon", "Wed", "Fri"), { history, today: TODAY, catalog });
    expect(ids(found)).toEqual(["heavy-legs"]);
    expect(found[0]!.text).toMatch(/Monday.*Wednesday.*Friday/);
    expect(found[0]!.text).toContain("3");
  });

  it("counts only a lift the session is built around", () => {
    const accessory = layout(Object.fromEntries((["Mon", "Wed", "Fri"] as Day[]).map((day) => [day, [session("strength", 60, { parts: parts("back-squat-high-bar", "accessory") })]])));
    expect(ids(guidelineFindings(accessory, { history, today: TODAY, catalog }))).toEqual([]);
    const press = layout(Object.fromEntries((["Mon", "Wed", "Fri"] as Day[]).map((day) => [day, [session("strength", 60, { parts: parts("bench-press-flat", "main") })]])));
    expect(ids(guidelineFindings(press, { history, today: TODAY, catalog }))).toEqual([]);
  });

  it("counts a main hinge or Olympic lift as it counts a squat, in a strength session and in a station session", () => {
    const of = (slug: string, modality: LayoutSession["modality"] = "strength") => layout(Object.fromEntries((["Mon", "Wed", "Fri"] as Day[]).map((day) => [day, [session(modality, 60, { parts: parts(slug, "main") })]])));
    expect(ids(guidelineFindings(of("conventional-deadlift"), { history, today: TODAY, catalog }))).toEqual(["heavy-legs"]);
    expect(ids(guidelineFindings(of("power-clean"), { history, today: TODAY, catalog }))).toEqual(["heavy-legs"]);
    expect(ids(guidelineFindings(of("back-squat-high-bar", "hyrox"), { history, today: TODAY, catalog }))).toEqual(["heavy-legs"]);
    expect(ids(guidelineFindings(of("back-squat-high-bar", "swim"), { history, today: TODAY, catalog }))).toEqual([]);
  });

  it("counts a session of ten sets of leg work with no main lift in it, a station session among them, and not nine or a warm-up", () => {
    const legs = (sets: number[], role: "accessory" | "warmup" = "accessory"): CoachPart[] => sets.map((count, index) => ({ kind: "movement", slug: ["walking-lunge", "sled-push-heavy", "leg-press-45", "reverse-lunge"][index % 4]!, sets: count, reps: 8, role }));
    const week = (parts: CoachPart[], modality: LayoutSession["modality"] = "hyrox") => layout(Object.fromEntries((["Mon", "Wed", "Fri"] as Day[]).map((day) => [day, [session(modality, 60, { parts })]])));
    expect(ids(guidelineFindings(week(legs([4, 3, 3])), { history, today: TODAY, catalog }))).toEqual(["heavy-legs"]);
    expect(ids(guidelineFindings(week(legs([3, 3, 3])), { history, today: TODAY, catalog }))).toEqual([]);
    expect(ids(guidelineFindings(week(legs([4, 3, 3], "warmup")), { history, today: TODAY, catalog }))).toEqual([]);
    const circuit: CoachPart[] = [{ kind: "circuit", name: "Legs", rounds: 5, movements: [{ slug: "walking-lunge", reps: 10 }, { slug: "sled-push-heavy", metres: 25 }] }];
    expect(ids(guidelineFindings(week(circuit), { history, today: TODAY, catalog }))).toEqual(["heavy-legs"]);
  });

  it("is not checked without the catalog", () => {
    expect(ids(guidelineFindings(lifting("Mon", "Wed", "Fri"), { history, today: TODAY }))).toEqual([]);
  });
});

describe("guidelines: heavy leg work next to a hard run", () => {
  const catalog = seedCatalog();
  const heavy: CoachPart[] = [{ kind: "movement", slug: "back-squat-high-bar", sets: 4, reps: 5, role: "main" }];
  const upper: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", sets: 4, reps: 5, role: "main" }];
  const squat = (parts: CoachPart[] = heavy) => session("strength", 60, { parts });
  const findings = (days: Partial<Record<Day, LayoutSession[]>>, extra: Partial<Parameters<typeof guidelineFindings>[1]> = {}) => guidelineFindings(layout(days), { history: [], today: TODAY, catalog, ...extra }).filter((found) => found.id === "leg-spacing");

  it("finds heavy leg work the day before a hard run, and the same day, and not with a day between or an easy run", () => {
    const before = findings({ Mon: [squat()], Tue: [session("run", 45, { intensity: "hard" })] });
    expect(before).toHaveLength(1);
    expect(before[0]!.text).toContain("Monday's heavy leg work is the day before Tuesday's hard run");
    expect(findings({ Mon: [squat()], Wed: [session("run", 45, { intensity: "hard" })] })).toEqual([]);
    expect(findings({ Mon: [squat()], Tue: [session("run", 45, { intensity: "easy" })] })).toEqual([]);
    expect(findings({ Mon: [squat(upper)], Tue: [session("run", 45, { intensity: "hard" })] })).toEqual([]);
    expect(findings({ Mon: [squat(), session("run", 45, { intensity: "hard" })] })[0]!.text).toContain("Monday has heavy leg work and a hard run, and nothing says which comes first");
  });

  it("DC-K4: checks both orders of leg loading, distinguishing station content from its title", () => {
    const stations = (parts: CoachPart[]) => session("hyrox", 35, { intensity: "hard", parts });
    expect(findings({ Mon: [stations(heavy)], Tue: [squat()] })).toHaveLength(1);
    expect(findings({ Mon: [stations(upper)], Tue: [squat()] })).toEqual([]);
    expect(findings({ Mon: [session("run", 45, { intensity: "hard" })], Tue: [squat()] })).toHaveLength(1);
  });

  it("reads a quality run someone else sets as hard on the days the athlete called quality, and Monday against the Sunday that closed last week", () => {
    const held = session("run", 45, { held: true, intensity: "moderate" });
    expect(findings({ Mon: [squat()], Tue: [held] }, { practice: { sessions: {}, quality: 1, heldQualityDays: ["Tue"] } })).toHaveLength(1);
    expect(findings({ Mon: [squat()], Tue: [held] }, { practice: { sessions: {}, quality: 1, heldQualityDays: ["Thu"] } })).toEqual([]);
    expect(findings({ Mon: [session("run", 45, { intensity: "hard" })] }, { lastWeekEndedHeavyLegs: true })[0]!.text).toContain("Sunday's heavy leg work, which closed last week, is the day before Monday's hard run");
    expect(findings({ Mon: [session("run", 45, { intensity: "hard" })] }, { lastWeekEndedHeavyLegs: false })).toEqual([]);
    expect(findings({ Mon: [session("run", 45, { intensity: "hard" })] })).toEqual([]);
  });

  it("is not read without the catalog, and a session with no exercises listed is not known to be heavy", () => {
    expect(findings({ Mon: [squat()], Tue: [session("run", 45, { intensity: "hard" })] }, { catalog: undefined })).toEqual([]);
    expect(findings({ Mon: [session("strength", 60)], Tue: [session("run", 45, { intensity: "hard" })] })).toEqual([]);
  });
});

describe("guidelines: a lift whose sets have been falling", () => {
  const lifting = (...loads: string[]) => layout({ Mon: [session("strength", 60, { parts: loads.map((load): CoachPart => ({ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: 5, load, role: "main" })) })] });
  const found = (load: string, taken: number | undefined, slug = "back-squat-high-bar") => guidelineFindings(lifting(load), { history: [], today: TODAY, ...(taken === undefined ? {} : { fallingLifts: { [slug]: taken } }) });

  it("finds a main lift taken above what it was last taken to, naming both loads, and not one that holds or comes down", () => {
    expect(found("100 kg", 100)).toEqual([]);
    expect(found("95 kg", 100)).toEqual([]);
    const over = found("102.5 kg", 100);
    expect(ids(over)).toEqual(["falling-lift"]);
    for (const shown of ["Back squat high bar", "102.5", "100"]) expect(over[0]!.text).toContain(shown);
  });

  it("is only for a lift that is falling: varying only that", () => {
    expect(found("102.5 kg", undefined)).toEqual([]);
    expect(found("102.5 kg", 100, "bench-press-flat")).toEqual([]);
    expect(guidelineFindings(lifting("102.5 kg"), { history: [], today: TODAY, fallingLifts: {} })).toEqual([]);
  });

  it("reads the heaviest load of the lift in the week, and only lifts a session is built around", () => {
    expect(ids(guidelineFindings(lifting("95 kg", "110 kg"), { history: [], today: TODAY, fallingLifts: { "back-squat-high-bar": 100 } }))).toEqual(["falling-lift"]);
    const accessory = layout({ Mon: [session("strength", 60, { parts: [{ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: 8, load: "140 kg", role: "accessory" }] })] });
    expect(guidelineFindings(accessory, { history: [], today: TODAY, fallingLifts: { "back-squat-high-bar": 100 } })).toEqual([]);
    // A load that is not in kilograms is not read against one.
    const effort = layout({ Mon: [session("strength", 60, { parts: [{ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: 5, load: "RIR 2", role: "main" }] })] });
    expect(guidelineFindings(effort, { history: [], today: TODAY, fallingLifts: { "back-squat-high-bar": 100 } })).toEqual([]);
  });

  it("is read without the athlete's sessions, and names each lift past it in the athlete's words for it", () => {
    const week = layout({
      Mon: [session("strength", 60, { parts: [{ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: 5, load: "110 kg", role: "main" }, { kind: "movement", slug: "bench-press-flat", sets: 3, reps: 5, load: "70 kg", role: "main" }] })],
    });
    const [finding] = guidelineFindings(week, { history: [], today: TODAY, fallingLifts: { "back-squat-high-bar": 100, "bench-press-flat": 65 }, name: (slug) => (slug === "bench-press-flat" ? "Bench press" : "High-bar back squat") });
    for (const shown of ["High-bar back squat", "110", "100", "Bench press", "70", "65"]) expect(finding!.text).toContain(shown);
  });

  it("takes from the app's reading the lifts that are falling, with the heaviest top set of their last 3 weeks, and leaves out the rest", () => {
    const weeks = (...kgs: number[]) => kgs.map((kg, index) => ({ weekStart: addDaysToYmd("2026-10-05", 7 * index), e1rmKg: kg, formula: "epley", topSet: { kg, reps: 5, rpe: null }, nearFailureE1rmKg: null, sets: 3 }));
    const lift = (slug: string, frame: "external" | "bodyweight-plus" | "unknown", reading: LiftReading, kgs: number[]) => ({ slug, frame, reading, weeks: weeks(...kgs) }) as unknown as Parameters<typeof fallingLifts>[0][number];
    expect(fallingLifts([
      lift("bench-press-flat", "external", "falling", [100, 98, 92, 95, 90]),
      lift("ohp-standing", "external", "rising", [40, 45]),
      lift("squat", "external", "within scatter", [100, 100]),
      lift("weighted-pull-up", "bodyweight-plus", "falling", [30, 25]),
      lift("rack-pull", "unknown", "falling", [100, 90]),
      lift("empty", "external", "falling", []),
    ])).toEqual({ "bench-press-flat": 95 });
  });
});

describe("guidelines: the main lifts of a block", () => {
  const main = (...slugs: string[]) => layout({ Mon: [session("strength", 60, { parts: slugs.map((slug): CoachPart => ({ kind: "movement", slug, sets: 4, reps: 5, role: "main" })) })] });
  const found = (week: WeekLayout, blockLifts?: readonly string[]) => guidelineFindings(week, { history: [], today: TODAY, ...(blockLifts ? { blockLifts } : {}), name: (slug) => ({ "back-squat-high-bar": "Back squat", "bench-press-flat": "Bench press", "ohp-standing": "Overhead press" })[slug] ?? slug });

  it("finds a main lift that is not one of the block's, naming it and the block's lifts, and not one that is", () => {
    expect(found(main("back-squat-high-bar", "bench-press-flat"), ["back-squat-high-bar", "bench-press-flat", "ohp-standing"])).toEqual([]);
    const outside = found(main("back-squat-high-bar", "ohp-standing"), ["back-squat-high-bar", "bench-press-flat"]);
    expect(ids(outside)).toEqual(["block-lifts"]);
    for (const shown of ["Overhead press", "Back squat", "Bench press"]) expect(outside[0]!.text).toContain(shown);
    expect(outside[0]!.held).toBe(false);
  });

  it("is only for a block that has lifts: varying only that", () => {
    expect(found(main("ohp-standing"))).toEqual([]);
    expect(found(main("ohp-standing"), [])).toEqual([]);
    expect(ids(found(main("ohp-standing"), ["bench-press-flat"]))).toEqual(["block-lifts"]);
  });

  it("reads only the lifts a strength session is built around, and one finding for all that are outside", () => {
    const accessory = layout({ Mon: [session("strength", 60, { parts: [{ kind: "movement", slug: "ohp-standing", sets: 3, reps: 10, role: "accessory" }] })] });
    expect(found(accessory, ["bench-press-flat"])).toEqual([]);
    const held = layout({ Mon: [session("strength", 60, { held: true, parts: [{ kind: "movement", slug: "ohp-standing", sets: 3, reps: 5, role: "main" }] })] });
    expect(found(held, ["bench-press-flat"])).toEqual([]);
    const many = found(main("ohp-standing", "back-squat-high-bar"), ["bench-press-flat"]);
    expect(many).toHaveLength(1);
    for (const shown of ["Overhead press", "Back squat"]) expect(many[0]!.text.split(". ")[0]).toContain(shown);
  });
});

describe("guidelines: what the athlete is shown", () => {
  const finding = { id: "week-rise" as const, text: "This week is 345 minutes.", held: false };

  it("shows the coach's reason beside the departure it answers, and nothing added to one it gave none for", () => {
    const shown = findingLine(finding, [{ guideline: "week-rise", why: "Last week was cut short by travel." }]);
    expect(shown).toContain(finding.text);
    expect(shown).toContain("Last week was cut short by travel.");
    expect(findingLine(finding, [])).toBe(finding.text);
    expect(findingLine(finding, [{ guideline: "long-run", why: "A different guideline." }])).toBe(finding.text);
    expect(findingLine({ ...finding, held: true }, [{ guideline: "week-rise", why: "Last week was cut short by travel." }])).toBe(finding.text);
  });

  it("tells the coach every guideline with the id its departure is given under", () => {
    expect(GUIDELINES.map((guideline) => guideline.id)).toEqual(["week-rise", "long-run", "lighter-week", "rest-day", "sport-frequency", "quality-sessions", "heavy-legs", "leg-spacing", "falling-lift", "block-lifts", "event-practice", "working-sets", "strength-continuity", "run-plan", "sport-balance"]);
    for (const guideline of GUIDELINES) expect(guideline.source.length).toBeGreaterThan(20);
  });

  it("gives the coach the record the guidelines are measured against, and null for what it cannot say", () => {
    const facts = recentFacts([...record(100, 200, 300, 250, 200, 150, 100, 50), run(10, 40)], WEEK, TODAY);
    expect(facts).toEqual({ weeklyMinutes: [100, 200, 300, 250, 200, 150, 140, 50], biggestWeekMinutes: 300, longestRunMinutes: 40, weeksWithoutLighter: 0 });
    expect(recentFacts(record(300, 300), WEEK, TODAY)?.weeksWithoutLighter).toBeNull();
    expect(recentFacts([], WEEK, TODAY)).toBeNull();
  });
});

describe("guidelines: the sessions of a sport and the hard ones in the week", () => {
  const bikes = (count: number, intensity: LayoutSession["intensity"] = "easy"): Partial<Record<Day, LayoutSession[]>> =>
    Object.fromEntries(DAYS.slice(0, count).map((day) => [day, [session("bike", 60, { intensity })]])) as Partial<Record<Day, LayoutSession[]>>;
  const asks = (sessions: Partial<Record<LayoutSession["modality"], number>>, quality = 0, heldQualityDays: Day[] = []) => ({ sessions, quality, heldQualityDays });

  it("finds a sport with fewer sessions than the events ask, said with both counts, and not one with enough", () => {
    const found = guidelineFindings(layout(bikes(1)), { history: [], today: TODAY, practice: asks({ bike: 2, swim: 2 }) });
    expect(found).toEqual([expect.objectContaining({ id: "sport-frequency", held: false })]);
    expect(found[0]!.text).toBe("This week has 1 ride and 0 swims. I usually give at least 2 rides and 2 swims.");
    const enough = layout({ ...bikes(2), Fri: [session("swim", 30), session("swim", 30, { held: true, setBy: "swim_plan" })] });
    expect(ids(guidelineFindings(enough, { history: [], today: TODAY, practice: asks({ bike: 2, swim: 2 }) }))).toEqual([]);
  });

  it("counts a session of the days gone by from the record, and asks nothing of a sport no event asks for", () => {
    const thursday = addDaysToYmd(WEEK, 3);
    const ridden = [{ day: addDaysToYmd(WEEK, 1), modality: "bike" as const, minutes: 60 }];
    const week = layout({ Fri: [session("bike", 60)] });
    expect(ids(guidelineFindings(week, { history: ridden, today: thursday, practice: asks({ bike: 2 }) }))).toEqual([]);
    expect(ids(guidelineFindings(week, { history: ridden, today: ridden[0]!.day, practice: asks({ bike: 2 }) }))).toEqual([]);
    expect(ids(guidelineFindings(week, { history: [], today: thursday, practice: asks({ bike: 2 }) }))).toEqual(["sport-frequency"]);
    expect(ids(guidelineFindings(week, { history: [], today: TODAY, practice: asks({}) }))).toEqual([]);
    // A log row with no minutes is not a session.
    expect(ids(guidelineFindings(week, { history: [{ ...ridden[0]!, minutes: 0 }], today: thursday, practice: asks({ bike: 2 }) }))).toEqual(["sport-frequency"]);
  });

  it("finds a week with fewer hard sessions of cardio or station work than the events ask, and counts a quality run set elsewhere only on its day, as held, and not easy", () => {
    const one = layout({ ...bikes(1, "hard"), Tue: [session("strength", 50, { intensity: "hard" })] });
    expect(guidelineFindings(one, { history: [], today: TODAY, practice: asks({}, 2) })[0]).toMatchObject({ id: "quality-sessions", text: "This week has 1 hard session of cardio or station work. I usually give at least 2." });
    expect(ids(guidelineFindings(layout({ ...bikes(1, "hard"), Wed: [session("hyrox", 40, { intensity: "hard" })] }), { history: [], today: TODAY, practice: asks({}, 2) }))).toEqual([]);
    const withRun = (extra: Partial<LayoutSession>) => layout({ ...bikes(1, "hard"), Wed: [session("run", 45, { held: true, ...extra })] });
    expect(ids(guidelineFindings(withRun({}), { history: [], today: TODAY, practice: asks({}, 2, ["Wed"]) }))).toEqual([]);
    expect(ids(guidelineFindings(withRun({}), { history: [], today: TODAY, practice: asks({}, 2, ["Fri"]) }))).toEqual(["quality-sessions"]);
    expect(ids(guidelineFindings(withRun({ intensity: "easy" }), { history: [], today: TODAY, practice: asks({}, 2, ["Wed"]) }))).toEqual(["quality-sessions"]);
    expect(ids(guidelineFindings(layout(bikes(1, "hard")), { history: [], today: TODAY, practice: asks({}, 2, ["Wed"]) }))).toEqual(["quality-sessions"]);
    expect(guidelineFindings(layout({}), { history: [], today: TODAY, practice: asks({}, 1) })[0]!.text).toContain("no hard session");
  });

  it("does not read the hard sessions of a week that has begun, since the record holds no hardness, and asks none of a week that owes none", () => {
    expect(ids(guidelineFindings(layout(bikes(1)), { history: [], today: addDaysToYmd(WEEK, 2), practice: asks({}, 2) }))).toEqual([]);
    expect(ids(guidelineFindings(layout(bikes(1)), { history: [], today: TODAY, practice: asks({}, 0) }))).toEqual([]);
  });
});
