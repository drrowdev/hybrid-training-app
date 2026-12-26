import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import type { TrainingEvent } from "./events";
import type { LivedAccount } from "./lived-vs-roadmap";
import type { LoadWeek } from "./load-fusion";
import type { ModalityMinutes } from "./progression-eval";
import { RISE_EVIDENCE } from "./rise";
import { weekRead, type WeekRead } from "./week-read";
import { headOf } from "./accepted-roadmap";
import { roadmap } from "./reply-fixtures";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const sum = (minutes: ModalityMinutes) => Object.values(minutes).reduce((total, value) => total + value, 0);
const MONDAYS = ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"];
const load = (weekStart: string, minutes: Partial<ModalityMinutes>): LoadWeek => ({ weekStart, sessions: 1, minutes: 0, byModality: { strength: minutes.strength ?? 0, run: minutes.run ?? 0, hyrox: minutes.hyrox ?? 0, swim: minutes.swim ?? 0, class: minutes.mobility ?? 0, bike: minutes.bike ?? 0 } });
const AS_OF = "2026-11-22";

/** Five complete weeks in the record, the last of which is the week gone by. */
const record = (weeks: Partial<ModalityMinutes>[]): LoadWeek[] => weeks.map((week, index) => load(MONDAYS[index + MONDAYS.length - weeks.length]!, week));
const livedOf = (planned: Partial<ModalityMinutes>, did: Partial<ModalityMinutes>): LivedAccount => {
  const [p, d] = [mins(planned), mins(did)];
  return { asOf: AS_OF, plannedTotal: sum(p), livedTotal: sum(d), weeks: [{ weekStart: "2026-11-16", kind: "build", planned: p, lived: d, plannedTotal: sum(p), livedTotal: sum(d) }] };
};
const skeleton = (baseline: Partial<ModalityMinutes>, weeks: { weekStart: string; total: number }[] = []) => ({ skeleton: { baseline: { ...mins(baseline), total: sum(mins(baseline)), effort: sum(mins(baseline)) }, weeks } }) as never;
const hyrox: TrainingEvent = { date: "2026-12-20", name: "Doubles", kind: "hyrox", priority: "A" };
const ride: TrainingEvent = { date: "2027-07-09", name: "Long ride", kind: "ride", priority: "B" };

const steady = { strength: 60, run: 60, hyrox: 40, swim: 30, mobility: 40, bike: 50 };
const read = (over: { planned?: Partial<ModalityMinutes>; did?: Partial<ModalityMinutes>; before?: Partial<ModalityMinutes>[]; events?: TrainingEvent[] } = {}): WeekRead => {
  const did = over.did ?? steady;
  const earlier = over.before ?? [steady, steady, steady, steady];
  return weekRead({ lived: livedOf(over.planned ?? steady, did), history: record([...earlier, did]), events: over.events ?? [hyrox, ride], before: skeleton(steady), head: skeleton(steady), asOf: AS_OF })!;
};

describe("what the week gone by was", () => {
  it("DC-K4: an omitted optional ride is not a sport or total deficit, and a missed lift remains visible", () => {
    const before = structuredClone(headOf(roadmap.roadmap));
    const phase = before.intents[0]!;
    phase.from = MONDAYS[4]!;
    phase.commitments = [{ modality: "bike", metric: "optional", timing: "weekly", minimum: 0, from: phase.from, until: AS_OF,
      why: "Travel.", expected: "Keep flexibility.", review: "Check access." }];
    const compare = () => weekRead({ lived: livedOf({ bike: 90, strength: 120 }, { strength: 60 }), history: record([{ strength: 60 }]),
      events: [ride], before, head: before, asOf: AS_OF })!;
    expect(compare().load).toMatchObject({ did: 60, planned: 210, optionalMinutes: 90, vsPlanPct: null });
    expect(compare().gaps.map((gap) => gap.modality)).toEqual(["strength"]);
    phase.commitments[0]!.from = "2026-11-23";
    phase.commitments[0]!.until = "2026-11-29";
    expect(compare().gaps.map((gap) => gap.modality)).toEqual(["bike", "strength"]);
  });

  it("is nothing when no complete week has gone by", () => {
    expect(weekRead({ lived: { asOf: AS_OF, weeks: [], plannedTotal: 0, livedTotal: 0 }, history: [], events: [], before: skeleton({}), head: skeleton({}), asOf: AS_OF })).toBeNull();
  });

  it("puts the week against the plan, signed, and says nothing of a plan share when nothing was planned", () => {
    expect(read({ did: { ...steady, strength: 150 } }).load).toMatchObject({ did: 370, planned: 280, vsPlanPct: 32 });
    expect(read({ did: { ...steady, strength: 30 } }).load.vsPlanPct).toBe(-11);
    expect(read({ planned: {}, did: { run: 60 } }).load.vsPlanPct).toBeNull();
  });

  it("reads the week against the mean of the four weeks ending with it, and moves with the week and with nothing else", () => {
    const four = (week: Partial<ModalityMinutes>) => read({ did: week }).load.vsFourWeeks!;
    expect(four(steady)).toEqual({ mean: 280, ratio: 1, position: "within" });
    expect(four({ ...steady, strength: 190 })).toEqual({ mean: 313, ratio: 1.31, position: "above" });
    expect(four({ ...steady, strength: 110 })).toEqual({ mean: 293, ratio: 1.13, position: "within" });
    expect(four({ strength: 60 })).toMatchObject({ position: "below" });
    // The same week after equally heavy weeks is an ordinary one.
    const heavier = { ...steady, strength: 190 };
    expect(read({ did: heavier, before: [heavier, heavier, heavier, heavier] }).load.vsFourWeeks).toEqual({ mean: 410, ratio: 1, position: "within" });
  });

  it("takes a week exactly at an edge of the range as within it, and tells the ratio at the figure that decides it", () => {
    const edge = (before: number, did: number) => read({ planned: { run: did }, did: { run: did }, before: Array.from({ length: 4 }, () => ({ run: before })) }).load.vsFourWeeks!;
    expect(edge(270, 390)).toEqual({ mean: 300, ratio: 1.3, position: "within" });
    expect(edge(280, 210)).toEqual({ mean: 263, ratio: 0.8, position: "within" });
    // 391 is 1.3022 times its mean: told as 1.3, so it is within; it is past the edge only once it is told as more.
    expect(edge(270, 391)).toMatchObject({ ratio: 1.3, position: "within" });
    expect(edge(280, 209)).toMatchObject({ ratio: 0.8, position: "within" });
    expect(edge(270, 395)).toMatchObject({ ratio: 1.31, position: "above" });
    expect(edge(280, 208)).toMatchObject({ ratio: 0.79, position: "below" });
  });

  it("reads which weeks are before the week: the mean of the three before it with itself, the larger of the two before it, and the week just before", () => {
    const week = read({ planned: { run: 500 }, did: { run: 500 }, before: [{ run: 100 }, { run: 200 }, { run: 300 }, { run: 400 }] });
    expect(week.load.vsFourWeeks).toEqual({ mean: 350, ratio: 1.43, position: "above" });
    expect(week.load.vsLargerOfTwoBefore).toEqual({ larger: 400, risePct: 25, limitPct: 30 });
    expect(week.modalities).toEqual([{ modality: "run", did: 500, planned: 500, vsPlanPct: 0, before: 400, largerOfTwoBefore: 400, vsLargerOfTwoBeforePct: 25 }]);
    // With one week before it there is a week just before and nothing to take a larger of.
    const two = weekRead({ lived: livedOf({ run: 200 }, { run: 200 }), history: record([{ run: 100 }, { run: 200 }]), events: [], before: skeleton({}), head: skeleton({}), asOf: AS_OF })!;
    expect(two.load.vsLargerOfTwoBefore).toBeNull();
    expect(two.modalities).toEqual([{ modality: "run", did: 200, planned: 200, vsPlanPct: 0, before: 100, largerOfTwoBefore: null, vsLargerOfTwoBeforePct: null }]);
  });

  it("states the band it reads against from the one place the cited numbers are kept", () => {
    expect(RISE_EVIDENCE.acuteChronic.low).toBe(0.8);
    const { basis } = read();
    expect(basis.load).toContain(`${RISE_EVIDENCE.acuteChronic.low} to ${RISE_EVIDENCE.acuteChronic.ratio}`);
    expect(basis.load).toMatch(/team-sport/);
    expect(basis.rise).toMatch(/novice runners/);
    expect(basis.rise).toMatch(/not a finding/);
  });

  it("says when the record is too short for a ratio, and does not make one up", () => {
    const short = weekRead({ lived: livedOf(steady, steady), history: record([steady, steady, steady]), events: [], before: skeleton(steady), head: skeleton(steady), asOf: AS_OF })!;
    expect(short.load.vsFourWeeks).toBeNull();
    expect(short.load.vsLargerOfTwoBefore).not.toBeNull();
    const one = weekRead({ lived: livedOf(steady, steady), history: record([steady]), events: [], before: skeleton(steady), head: skeleton(steady), asOf: AS_OF })!;
    expect(one.load.vsLargerOfTwoBefore).toBeNull();
    expect(one.modalities.every((entry) => entry.before === null && entry.vsLargerOfTwoBeforePct === null)).toBe(true);
  });

  it("DC-K4: an unobserved week cannot be replaced by an older one in a rolling comparison", () => {
    const history = record([steady, steady, steady, steady, steady]);
    history[3]!.unavailable = true;
    const review = weekRead({ lived: livedOf(steady, steady), history, events: [], before: skeleton(steady), head: skeleton(steady), asOf: AS_OF })!;
    expect(review.load).toMatchObject({ vsFourWeeks: null, vsLargerOfTwoBefore: null });
    expect(review.modalities.every((sport) => sport.before === null)).toBe(true);
  });

  it("gives the rise on the larger of the two weeks before, for the week and for each modality, against the limit a study supports", () => {
    const week = read({ did: { ...steady, swim: 90 }, before: [steady, { ...steady, swim: 20 }, steady, { ...steady, swim: 30 }] });
    expect(week.load.vsLargerOfTwoBefore).toEqual({ larger: 280, risePct: 21, limitPct: 30 });
    expect(week.modalities.find((entry) => entry.modality === "swim")).toMatchObject({ did: 90, before: 30, largerOfTwoBefore: 30, vsLargerOfTwoBeforePct: 200 });
    expect(week.modalities.find((entry) => entry.modality === "run")).toMatchObject({ vsLargerOfTwoBeforePct: 0 });
  });

  it("leaves out a modality that was neither planned nor done, and counts one that was done without being planned", () => {
    const week = read({ planned: { strength: 60 }, did: { strength: 60, swim: 45 } });
    expect(week.modalities.map((entry) => entry.modality)).toEqual(["strength", "swim"]);
    expect(week.modalities[1]).toMatchObject({ planned: 0, did: 45, vsPlanPct: null });
  });
});

describe("where the week was far from its plan", () => {
  it("is a gap only beyond the share and the minutes the plan's own checks call a failure, biggest first", () => {
    const week = read({ planned: { strength: 55, run: 45, hyrox: 65, swim: 40, mobility: 75, bike: 60 }, did: { strength: 197, run: 73, hyrox: 20, swim: 117, mobility: 77, bike: 0 } });
    expect(week.gaps.map((gap) => [gap.modality, gap.direction])).toEqual([["strength", "over"], ["swim", "over"], ["bike", "under"], ["hyrox", "under"], ["run", "over"]]);
    expect(week.gaps.map((gap) => gap.modality)).not.toContain("mobility");
  });

  it("does not make a gap of a small difference in minutes or of a small share of a big modality", () => {
    expect(read({ planned: { run: 10 }, did: { run: 25 } }).gaps).toEqual([]);
    expect(read({ planned: { run: 200 }, did: { run: 240 } }).gaps).toEqual([]);
    expect(read({ planned: { run: 200 }, did: { run: 130 } }).gaps).toHaveLength(1);
  });

  it("marks the gap in the work the nearest event is done in, and which modality that is follows the event and not the athlete", () => {
    const planned = { hyrox: 65, bike: 60 };
    const did = { hyrox: 20, bike: 0 };
    expect(read({ planned, did, events: [hyrox, ride] }).gaps.map((gap) => [gap.modality, gap.forNextEvent])).toEqual([["bike", false], ["hyrox", true]]);
    // The same week with the ride as the nearest event marks riding instead.
    expect(read({ planned, did, events: [{ ...ride, date: "2026-12-05" }, hyrox] }).gaps.find((gap) => gap.forNextEvent)?.modality).toBe("bike");
    // A lesser event does not take the mark from a bigger one that is later.
    expect(read({ planned, did, events: [{ ...ride, date: "2026-12-05", priority: "C" }, hyrox] }).gaps.find((gap) => gap.forNextEvent)?.modality).toBe("hyrox");
    expect(read({ planned, did, events: [] }).gaps.some((gap) => gap.forNextEvent)).toBe(false);
  });
});

describe("how far the events are", () => {
  it("counts the days to each coming event, in date order, with the minutes of the work it is done in for the week against the plan", () => {
    const week = read({ planned: { hyrox: 65, bike: 60 }, did: { hyrox: 20, bike: 0 }, events: [ride, hyrox, { date: "2026-11-01", kind: "hyrox", priority: "A" }] });
    expect(week.events).toEqual([
      { name: "Doubles", date: "2026-12-20", kind: "hyrox", priority: "A", daysAway: 28, soon: true, modality: "hyrox", did: 20, planned: 65 },
      { name: "Long ride", date: "2027-07-09", kind: "ride", priority: "B", daysAway: 229, soon: false, modality: "bike", did: 0, planned: 60 },
    ]);
  });

  it("calls an event soon only when it falls within the four weeks the note looks ahead", () => {
    const soon = (days: number) => read({ events: [{ ...hyrox, date: addDaysToYmd(AS_OF, days) }] }).events[0]!.soon;
    expect(soon(28)).toBe(true);
    expect(soon(29)).toBe(false);
    expect(soon(0)).toBe(true);
  });

  it("counts an event today as zero days away, leaves out one gone by, and tells of at most three", () => {
    expect(read({ events: [{ ...hyrox, date: AS_OF }] }).events[0]!.daysAway).toBe(0);
    const many = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((date): TrainingEvent => ({ date, kind: "general", priority: "B" }));
    expect(read({ events: many }).events.map((event) => event.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("names no athlete and no event: an event without a name has none in what is read", () => {
    const week = read({ events: [{ date: "2026-12-20", kind: "hyrox", priority: "A" }] });
    expect(week.events[0]).not.toHaveProperty("name");
  });

  it("gives an event of no particular kind no work of its own, and marks no gap for it: the planner's assumption is not told to the athlete", () => {
    const planned = { hyrox: 65, bike: 60 };
    const did = { hyrox: 20, bike: 0 };
    const week = read({ planned, did, events: [{ date: "2026-12-20", name: "Trail race", kind: "general", priority: "A" }] });
    expect(week.events[0]).toMatchObject({ kind: "general", modality: null, did: null, planned: null });
    expect(week.gaps.map((gap) => gap.modality).sort()).toEqual(["bike", "hyrox"]);
    expect(week.gaps.some((gap) => gap.forNextEvent)).toBe(false);
    // The same week with the athlete saying it is a HYROX event has the work and the mark.
    const known = read({ planned, did, events: [{ date: "2026-12-20", name: "Trail race", kind: "hyrox", priority: "A" }] });
    expect(known.events[0]).toMatchObject({ modality: "hyrox", did: 20, planned: 65 });
    expect(known.gaps.find((gap) => gap.forNextEvent)?.modality).toBe("hyrox");
  });
});

describe("what the first planned week asks", () => {
  it("is nothing for a plan that holds no week", () => {
    const week = weekRead({ lived: livedOf(steady, steady), history: record([steady]), events: [], before: { skeleton: {} } as never, head: skeleton(steady), asOf: AS_OF })!;
    expect(week.nextWeek).toBeNull();
    expect(week).not.toHaveProperty("typicalWeek");
  });

  it("gives the first week the plan holds against what it held before and against the week gone by, and moves with the plan and with nothing else", () => {
    const planned = (total: number, from = "2026-11-30") => skeleton(steady, [{ weekStart: from, total }, { weekStart: "2026-12-07", total: 999 }]);
    const next = (head: unknown, before: unknown) => weekRead({ lived: livedOf(steady, steady), history: record([steady]), events: [], before: before as never, head: head as never, asOf: AS_OF })!.nextWeek;
    // The week gone by was 280 minutes.
    expect(next(planned(350), planned(280))).toEqual({ weekStart: "2026-11-30", total: 350, before: 280, vsWeekGoneByPct: 25 });
    expect(next(planned(250), planned(280))).toMatchObject({ total: 250, vsWeekGoneByPct: -11 });
    // A week the plan did not hold before has nothing to be compared with.
    expect(next(planned(350), skeleton(steady, [{ weekStart: "2026-12-07", total: 1 }]))).toMatchObject({ total: 350, before: null });
  });
});
