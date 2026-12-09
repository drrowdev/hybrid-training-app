import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { eventName, eventsFromIntake, courseBrief, courseText, TRI_DISTANCES, TRI_RANGE, TRI_STANDARD, triDistanceFromName, type TrainingEvent } from "./events";
import { type ModalityMinutes } from "./progression-eval";
import { buildSkeleton } from "./progression-skeleton";
import { tellLines } from "./reply-view";
import { skeletonFindings } from "./skeleton-contract";
import { applyTell, TellError, type Tell } from "./tell";
import { checkLayout, foldBricks, layoutOf, parseWeekLayout, type LayoutFacts, type LayoutSession } from "./week-layout";
import { weekRead } from "./week-read";

const TODAY = "2026-12-09";
const intakeWith = (...events: Record<string, unknown>[]) => ({ goals: { events: events.map((event) => ({ provenance: "reported", ...event })) } });
const eventOf = (entry: Record<string, unknown>): TrainingEvent => eventsFromIntake(intakeWith({ date: "2027-06-06", ...entry }))[0]!;
const told = (intake: Record<string, unknown>, tell: Tell) => eventsFromIntake(applyTell(intake, tell, TODAY));
const dayLabel = (ymd: string) => ymd;

describe("a triathlon in the athlete's events", () => {
  it("is a triathlon with the standard lengths of the distance they gave, and says they are standard", () => {
    const lengths = (distance: string) => eventOf({ kind: "triathlon", triDistance: distance }).triathlon;
    expect(lengths("sprint")).toEqual({ distance: "sprint", swimM: 750, bikeKm: 20, runKm: 5, basis: "standard" });
    expect(lengths("olympic")).toMatchObject({ swimM: 1500, bikeKm: 40, runKm: 10 });
    expect(lengths("half")).toMatchObject({ swimM: 1900, bikeKm: 90, runKm: 21.1 });
    expect(lengths("full")).toMatchObject({ swimM: 3800, bikeKm: 180, runKm: 42.2 });
    expect(lengths("super-sprint")).toMatchObject({ swimM: 400, bikeKm: 10, runKm: 2.5 });
  });

  it("reads the distance from its name when the athlete gave only a name, and treats a race of another name as no triathlon", () => {
    const named = (name: string) => eventOf({ name });
    expect(named("Ironman 70.3 Aix")).toMatchObject({ kind: "triathlon", triathlon: { distance: "half" } });
    expect(named("Ironman Copenhagen")).toMatchObject({ kind: "triathlon", triathlon: { distance: "full" } });
    expect(named("Sprint triathlon, Hamburg")).toMatchObject({ triathlon: { distance: "sprint" } });
    expect(named("Olympic distance triathlon")).toMatchObject({ triathlon: { distance: "olympic" } });
    expect(named("Super sprint tri")).toMatchObject({ triathlon: { distance: "super-sprint" } });
    expect(named("Tri-State gran fondo")).toMatchObject({ kind: "ride" });
    expect(triDistanceFromName("Sprint start 10 km")).toBe("sprint");
    expect(triDistanceFromName("Doubles")).toBeUndefined();
  });

  it("holds the lengths they gave over the standard ones, and a custom course has only what they gave", () => {
    expect(eventOf({ kind: "triathlon", triDistance: "olympic", runKm: 8 }).triathlon).toEqual({ distance: "olympic", swimM: 1500, bikeKm: 40, runKm: 8, basis: "stated" });
    expect(eventOf({ kind: "triathlon", triDistance: "custom", swimM: 600, bikeKm: 30, runKm: 6 }).triathlon).toEqual({ distance: "custom", swimM: 600, bikeKm: 30, runKm: 6, basis: "stated" });
    // A custom course missing a length has no course at all: nothing is filled in for it.
    expect(eventOf({ kind: "triathlon", triDistance: "custom", swimM: 600, bikeKm: 30 }).triathlon).toBeUndefined();
    expect(eventOf({ kind: "triathlon", name: "Club race" }).triathlon).toBeUndefined();
  });

  it("has no finish time unless the athlete gave one, and never works one out from the distance", () => {
    for (const distance of TRI_DISTANCES.filter((entry) => entry !== "custom")) {
      expect(eventOf({ kind: "triathlon", triDistance: distance }).minutes, distance).toBeUndefined();
    }
    expect(eventOf({ kind: "triathlon", triDistance: "half", expectedHours: 5.5 })).toMatchObject({ minutes: 330, minutesBasis: "stated" });
  });

  it("tells the coach the course and where each length comes from, and tells it when the course is not known", () => {
    expect(courseBrief(eventOf({ kind: "triathlon", triDistance: "half" }))).toEqual({ legs: ["swim", "bike", "run"], course: { distance: "Half (70.3)", swimMetres: 1900, rideKm: 90, runKm: 21.1, from: "the standard lengths of this distance" } });
    expect(courseBrief(eventOf({ kind: "triathlon", triDistance: "olympic", swimM: 1200 })).course).toMatchObject({ swimMetres: 1200, from: "stated by the athlete" });
    expect(courseBrief(eventOf({ kind: "triathlon", name: "Club race" }))).toEqual({ legs: ["swim", "bike", "run"], course: "not known" });
    expect(courseBrief(eventOf({ kind: "hyrox" }))).toEqual({});
  });

  it("is called by its distance when it has no name, and its course is read out in lengths a person says", () => {
    expect(eventName({ kind: "triathlon", triathlon: TRI_STANDARD.half && { distance: "half", ...TRI_STANDARD.half, basis: "standard" } })).toBe("Half (70.3) triathlon");
    expect(eventName({ kind: "ride" })).toBe("Ride");
    expect(courseText({ ...TRI_STANDARD.half })).toBe("1.9 km swim, 90 km ride, 21.1 km run");
    expect(courseText({ ...TRI_STANDARD.sprint })).toBe("750 m swim, 20 km ride, 5 km run");
  });
});

describe("the athlete tells the coach about a triathlon", () => {
  const add = (over: Partial<Extract<Tell, { kind: "add-event" }>>): Tell => ({ kind: "add-event", name: "Aix", date: "2027-06-06", ...over });

  it("writes the distance to the athlete's events, and the lengths only when they gave them", () => {
    expect(told({}, add({ triathlon: { distance: "half" } }))[0]).toMatchObject({ kind: "triathlon", triathlon: { distance: "half", basis: "standard" } });
    expect(told({}, add({ triathlon: { distance: "custom", swimM: 800, bikeKm: 35, runKm: 7 } }))[0]).toMatchObject({ triathlon: { swimM: 800, bikeKm: 35, runKm: 7, basis: "stated" } });
    expect(told({}, add({ name: "Ironman 70.3 Aix" }))[0]?.triathlon?.distance).toBe("half");
  });

  it("refuses a triathlon with no distance, a custom course with a length missing, and a length no race has, in words for the athlete", () => {
    const refused = (tell: Tell): string => { try { applyTell({}, tell, TODAY); } catch (error) { if (error instanceof TellError) return error.message; throw error; } return ""; };
    expect(refused(add({ eventKind: "triathlon" }))).toMatch(/which triathlon distance/i);
    expect(refused(add({ name: "Club triathlon" }))).toMatch(/which triathlon distance/i);
    expect(refused(add({ triathlon: { distance: "custom", swimM: 800, bikeKm: 35 } }))).toMatch(/swim, ride and run lengths/i);
    expect(refused(add({ triathlon: { distance: "sprint", swimM: TRI_RANGE.swimM.max + 1 } }))).toMatch(/swim is between/i);
    expect(refused(add({ triathlon: { distance: "sprint", runKm: 0.5 } }))).toMatch(/run is between/i);
    expect(refused(add({ eventKind: "ride", triathlon: { distance: "sprint" } }))).toMatch(/goes with a triathlon/i);
  });

  it("replaces the triathlon on the same day when the athlete changes its distance", () => {
    const first = applyTell({}, add({ triathlon: { distance: "olympic" } }), TODAY);
    const events = eventsFromIntake(applyTell(first, add({ triathlon: { distance: "half" } }), TODAY));
    expect(events).toHaveLength(1);
    expect(events[0]?.triathlon?.distance).toBe("half");
  });

  it("shows the athlete the course it will write, in their own lengths", () => {
    expect(tellLines(add({ triathlon: { distance: "half" } }), dayLabel)).toEqual(["Add Aix on 2027-06-06", "Half (70.3): 1.9 km swim, 90 km ride, 21.1 km run"]);
    expect(tellLines(add({ triathlon: { distance: "custom", swimM: 800, bikeKm: 35, runKm: 7 } }), dayLabel)[1]).toBe("Custom: 800 m swim, 35 km ride, 7 km run");
    expect(tellLines(add({ eventKind: "hyrox" }), dayLabel)).toEqual(["Add Aix on 2027-06-06"]);
  });
});

describe("DC-K4 a plan for a triathlon grows swimming and riding with the running", () => {
  const START = "2026-12-14";
  const HISTORY = (over: Partial<ModalityMinutes> = {}): ModalityMinutes[] => Array.from({ length: 12 }, () => ({ strength: 105, run: 60, swim: 40, hyrox: 0, mobility: 30, bike: 20, ...over }));
  const raceOn = (weeks: number, kind: TrainingEvent["kind"]): TrainingEvent[] => [{ date: addDaysToYmd(START, weeks * 7 - 1), kind, priority: "A", ...(kind === "triathlon" ? { triathlon: { distance: "half" as const, ...TRI_STANDARD.half, basis: "standard" as const } } : {}) }];
  const peak = (weeks: ReturnType<typeof buildSkeleton>["weeks"], key: keyof ModalityMinutes): number => Math.max(...weeks.filter((week) => week.kind === "build").map((week) => week.minutes[key]));

  it("builds swimming and riding when the one thing that differs is that the race is a triathlon", () => {
    const tri = buildSkeleton({ start: START, events: raceOn(16, "triathlon"), recent: HISTORY() });
    const general = buildSkeleton({ start: START, events: raceOn(16, "general"), recent: HISTORY() });
    expect(peak(tri.weeks, "swim")).toBeGreaterThan(40 * 1.3);
    expect(peak(tri.weeks, "bike")).toBeGreaterThan(20 * 2);
    expect(peak(general.weeks, "swim")).toBeLessThanOrEqual(40);
    expect(peak(general.weeks, "bike")).toBeLessThan(peak(tri.weeks, "bike"));
  });

  it("starts an athlete with no swimming and no riding at a first session of each, and not at nothing, for a race of another length", () => {
    const none = buildSkeleton({ start: START, events: raceOn(12, "triathlon"), recent: HISTORY({ swim: 0, bike: 0 }) });
    const building = none.weeks.filter((week) => week.kind === "build");
    expect(building.length).toBeGreaterThan(3);
    // Each is built from a first session, and not from nothing, and there is no station work for an athlete who has none.
    expect(building.slice(1).every((week) => week.minutes.swim >= 20 && week.minutes.bike >= 35 && week.minutes.hyrox === 0), JSON.stringify(building.map((week) => week.minutes))).toBe(true);
    expect(Math.max(...building.map((week) => week.minutes.swim))).toBeGreaterThanOrEqual(30);
    expect(Math.max(...building.map((week) => week.minutes.bike))).toBeGreaterThanOrEqual(45);
    expect(none.weeks.at(-1)!.race).toBe(true);
  });

  it("holds the whole plan to the evaluator's rises, easier weeks and taper, and to the hours the athlete has", () => {
    for (const [weeks, over, hours] of [[16, {}, undefined], [12, { swim: 0, bike: 0 }, undefined], [20, { swim: 60, bike: 90 }, 540]] as const) {
      const events = raceOn(weeks, "triathlon");
      const skeleton = buildSkeleton({ start: START, events, recent: HISTORY(over), ...(hours ? { maxWeeklyMinutes: hours } : {}) });
      expect(skeletonFindings(skeleton, events, HISTORY(over), START).map((finding) => `${finding.source}/${finding.code}`), `${weeks} weeks`).toEqual([]);
      if (hours) expect(Math.max(...skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(hours + 5);
    }
  });
});

describe("a brick: a ride and the run straight off it", () => {
  const WEEK = "2027-01-18";
  const facts = (over: Partial<LayoutFacts> = {}): LayoutFacts => ({ weekStart: WEEK, unavailable: [], sessionLimits: [], externalRuns: false, ...over });
  const session = (modality: string, minutes: number, intensity = "moderate", extra: Record<string, unknown> = {}) => ({ modality, title: `${modality} ${minutes}`, minutes, intensity, ...extra });
  const rest = { Mon: [session("strength", 60)], Tue: [session("swim", 40, "easy")], Wed: [session("run", 45)], Thu: [session("strength", 60)], Fri: [], Sun: [] };
  const draftOf = (days: Record<string, unknown[]>) => {
    const read = parseWeekLayout(JSON.stringify({ days: { ...rest, ...days }, reasons: ["Why."] }));
    if (!("draft" in read)) throw new Error(read.errors.join(" "));
    return read.draft;
  };
  const checked = (days: Record<string, unknown[]>) => checkLayout(draftOf(days), facts());
  const warningsOf = (days: Record<string, unknown[]>): string[] => { const result = checked(days); if (!result.ok) throw new Error(result.reasons.join(" ")); return result.warnings; };

  it("is a run marked as a brick, listed straight after a ride, and is kept so", () => {
    const result = checked({ Sat: [session("bike", 90), session("run", 20, "moderate", { brick: true })] });
    expect(result.ok && result.layout.days.Sat.map((entry) => entry.brick === true)).toEqual([false, true]);
    const stored = JSON.parse(JSON.stringify(result.ok ? result.layout : null));
    expect(layoutOf(stored)?.days.Sat[1]?.brick).toBe(true);
  });

  it("is refused when the mark is not so: on a run that does not follow a ride, on anything else, or on a run someone else sets", () => {
    const reasons = (days: Record<string, unknown[]>): string => { const result = checked(days); return result.ok ? "" : result.reasons.join(" "); };
    expect(reasons({ Sat: [session("run", 20, "moderate", { brick: true })] })).toMatch(/brick.*straight after a ride/i);
    expect(reasons({ Sat: [session("bike", 60), session("strength", 20, "moderate", { brick: true })] })).toMatch(/brick/i);
    expect(reasons({ Sat: [session("bike", 60), session("swim", 30, "easy"), session("run", 20, "moderate", { brick: true })] })).toMatch(/brick/i);
    expect(reasons({ Sat: [session("bike", 60), session("run", 20, "moderate", { brick: true, held: true })] })).toBe("");
    const set = checkLayout(draftOf({ Sat: [session("bike", 60), session("run", 20, "moderate", { brick: true, held: true })] }), facts({ externalRuns: true, runDays: ["Sat"] }));
    expect(set.ok ? "" : set.reasons.join(" ")).toMatch(/brick/i);
  });

  it("is read back without the mark when what is kept does not hold it up", () => {
    const stored = JSON.parse(JSON.stringify((checked({ Sat: [session("bike", 90), session("run", 20, "moderate", { brick: true })] }) as { ok: true; layout: unknown }).layout));
    stored.days.Sat = [stored.days.Sat[1]];
    expect(layoutOf(stored)?.days.Sat[0]?.brick).toBeUndefined();
  });

  it("is one session when the day is counted: the same two sessions are warned of without the mark and not with it", () => {
    const pair = (brick: boolean) => ({ Sat: [session("bike", 90, "moderate"), session("run", 30, "moderate", brick ? { brick: true } : {})] });
    expect(warningsOf(pair(false)).some((line) => /2 sessions that aren't easy/.test(line))).toBe(true);
    expect(warningsOf(pair(true))).toEqual([]);
  });

  it("is as hard as the harder of its two, so a hard brick before a hard day is still back to back", () => {
    const days = { Sat: [session("bike", 90, "moderate"), session("run", 30, "hard", { brick: true })], Sun: [session("bike", 60, "hard")] };
    expect(warningsOf(days).some((line) => /Saturday and Sunday are both hard/.test(line))).toBe(true);
    expect(warningsOf({ ...days, Sun: [session("bike", 60, "easy")] }).some((line) => /both hard/.test(line))).toBe(false);
  });

  it("does not make a fourth session of a day with a ride, a brick and one more, and the rest of a busy day is still counted", () => {
    const busy = (extra: Record<string, unknown>[]) => warningsOf({ Sat: [session("swim", 30, "easy"), session("bike", 60, "easy"), session("run", 20, "easy", { brick: true }), ...extra] }).some((line) => /usually stop at 3/.test(line));
    expect(busy([])).toBe(false);
    expect(busy([session("mobility", 20, "easy"), session("mobility", 20, "easy")])).toBe(true);
  });

  it("folds a brick into its ride for the day, and a run that is not after a ride is left as it was", () => {
    const sessions: LayoutSession[] = [
      { modality: "bike", title: "ride", minutes: 90, intensity: "easy" },
      { modality: "run", title: "off the bike", minutes: 20, intensity: "hard", brick: true },
      { modality: "run", title: "later run", minutes: 30, intensity: "easy" },
    ];
    expect(foldBricks(sessions).map((entry) => [entry.modality, entry.minutes, entry.intensity])).toEqual([["bike", 110, "hard"], ["run", 30, "easy"]]);
  });
});

describe("the work a triathlon is done in, in the week's read", () => {
  it("is its three legs together, and a gap in any of them is the nearest event's", () => {
    const week = (key: string, planned: number, lived: number) => ({ weekStart: "2026-11-30", planned: { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, [key]: planned }, lived: { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, [key]: lived }, plannedTotal: planned, livedTotal: lived });
    const read = weekRead({
      lived: { weeks: [{ ...week("swim", 120, 40), planned: { strength: 0, run: 60, hyrox: 0, swim: 120, mobility: 0, bike: 90 }, lived: { strength: 0, run: 55, hyrox: 0, swim: 40, mobility: 0, bike: 85 }, plannedTotal: 270, livedTotal: 180 }] } as never,
      history: [], events: [{ date: "2027-03-14", kind: "triathlon", priority: "A", triathlon: { distance: "half", ...TRI_STANDARD.half, basis: "standard" } }], before: { skeleton: { weeks: [] } } as never, head: { skeleton: { weeks: [] } } as never, asOf: "2026-12-07",
    });
    expect(read?.events[0]).toMatchObject({ legs: ["swim", "bike", "run"], modality: null, planned: 270, did: 180, course: { distance: "Half (70.3)" } });
    expect(read?.gaps.find((gap) => gap.modality === "swim")?.forNextEvent).toBe(true);
  });
});
