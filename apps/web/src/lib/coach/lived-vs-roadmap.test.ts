import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import type { LoadWeek } from "./load-fusion";
import type { AcceptedRoadmap } from "./accepted-roadmap";
import { aheadOfPlan, describeLived, livedAgainstRoadmap, observedTraining } from "./lived-vs-roadmap";
import type { ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const week = (weekStart: string, minutes: Partial<ModalityMinutes>, kind = "build") => {
  const full = mins(minutes);
  return { weekStart, kind, race: false, phase: 0, minutes: full, total: Object.values(full).reduce((sum, value) => sum + value, 0), effort: 0 };
};
const roadmap = (weeks: ReturnType<typeof week>[], start = weeks[0]!.weekStart) => ({ facts: { start }, skeleton: { weeks } as unknown as Skeleton }) as Parameters<typeof livedAgainstRoadmap>[0];
/** A roadmap with the one revision that held `weeks`, made the day it began. */
const lineage = (weeks: ReturnType<typeof week>[], start = weeks[0]!.weekStart) => ({ revisions: [{ at: start, facts: { start }, skeleton: { weeks }, intents: [], unavailable: [] }] }) as unknown as AcceptedRoadmap;
const loaded = (weekStart: string, byModality: LoadWeek["byModality"]): LoadWeek => ({ weekStart, sessions: 3, minutes: Object.values(byModality).reduce((sum, value) => sum + (value ?? 0), 0), byModality });

describe("what the athlete has done above the plan, week after week", () => {
  const plan = [week("2026-11-02", { run: 60, bike: 100, strength: 90 }), week("2026-11-09", { run: 60, bike: 100, strength: 90 }), week("2026-11-16", { run: 60, bike: 100, strength: 90 }), week("2026-11-23", { run: 60, bike: 100, strength: 90 })];
  const done = (...rows: Partial<ModalityMinutes>[]) => rows.map((row, index) => loaded(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"][index]!, { run: row.run ?? 0, bike: row.bike ?? 0, strength: row.strength ?? 0 }));
  const above = { run: 85, bike: 130, strength: 90 };

  it("DC-K4: longer lifting sessions do not trigger a proposal to increase strength work", () => {
    const longer = { strength: 150 };
    expect(aheadOfPlan(lineage(plan), done(longer, longer, longer, longer), "2026-11-29")).toBeNull();
  });

  it("is the modalities above the plan in each of the last three complete weeks, with the plan's minutes a week and theirs as means, and not the one that was at the plan", () => {
    const found = aheadOfPlan(lineage(plan), done(above, above, above, above), "2026-11-29");
    expect(found).toEqual({ weeks: 3, since: "2026-11-09", weekStarts: plan.slice(1).map((row) => row.weekStart), modalities: [{ modality: "run", planned: 60, did: 85 }, { modality: "bike", planned: 100, did: 130 }] });
  });

  it("is changed by one input: a week at the plan, or short of the minutes or of the share, in one modality takes it out", () => {
    const record = (bike: number[]) => done(...bike.map((minutes) => ({ bike: minutes })));
    const bikes = (...minutes: number[]) => aheadOfPlan(lineage(plan), record([0, ...minutes]), "2026-11-29")?.modalities.map((entry) => entry.modality) ?? [];
    expect(bikes(130, 130, 130)).toEqual(["bike"]);
    expect(bikes(130, 100, 130)).toEqual([]);
    // 15% of 100 minutes is 15, and the least above the plan is 20 minutes: that is what holds a small modality back.
    expect(bikes(119, 130, 130)).toEqual([]);
    expect(bikes(120, 130, 130)).toEqual(["bike"]);
    // Where the plan is large it is the share that holds: 15% of 300 minutes is 45.
    const large = ["2026-11-09", "2026-11-16", "2026-11-23"].map((start) => week(start, { swim: 300 }));
    const swims = (minutes: number) => aheadOfPlan(lineage(large), [0, 1, 2, 3].map((index) => loaded(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"][index]!, { swim: index === 0 ? 0 : minutes })), "2026-11-29");
    expect(swims(344)).toBeNull();
    expect(swims(345)).toMatchObject({ modalities: [{ modality: "swim", planned: 300, did: 345 }] });
    // A small modality is not ahead by a few minutes.
    const small = [week("2026-11-09", { run: 10 }), week("2026-11-16", { run: 10 }), week("2026-11-23", { run: 10 })];
    expect(aheadOfPlan(lineage(small), done({}, { run: 13 }, { run: 13 }, { run: 13 }), "2026-11-29")).toBeNull();
  });

  it("DC-K4: skips an observed deload but never bridges missing coverage or counts it towards a rise", () => {
    expect(aheadOfPlan(lineage(plan.slice(0, 2)), done(above, above), "2026-11-29")).toBeNull();
    expect(aheadOfPlan(lineage(plan.slice(0, 3)), done(above, above, above), "2026-11-21")).toBeNull();
    const eased = [plan[0]!, plan[1]!, week("2026-11-16", { run: 60, bike: 100, strength: 90 }, "deload"), plan[3]!];
    const record = done(above, above, {}, above);
    expect(aheadOfPlan(lineage(eased), record, "2026-11-29")).toMatchObject({
      weekStarts: ["2026-11-02", "2026-11-09", "2026-11-23"], modalities: [{ did: 85 }, { did: 130 }],
    });
    record[2]!.unavailable = true;
    expect(aheadOfPlan(lineage(eased), record, "2026-11-29")).toBeNull();
    expect(aheadOfPlan(lineage(plan), [], "2026-11-29")).toBeNull();
  });

  it("held out: extra time against the season is not extra time against the accepted layout or external work", () => {
    const accepted = lineage(plan);
    const record = done(above, above, above, above);
    const compare = () => aheadOfPlan(accepted, record, "2026-11-29", new Set(),
      observedTraining(accepted, record, "2026-11-29", "2026-11-30", () => ({ run: 85, bike: 90 })));
    expect(compare()?.modalities).toEqual([{ modality: "bike", planned: 90, did: 130 }]);
    accepted.revisions[0]!.facts.externalPrograms = [{ modality: "bike", basis: "stated" }];
    expect(compare()).toBeNull();
  });

  it("does not count a modality the plan did not hold, whatever they did", () => {
    const withoutBike = plan.map((entry) => week(entry.weekStart, { run: 60, strength: 90 }));
    expect(aheadOfPlan(lineage(withoutBike), done(above, above, above, above), "2026-11-29")?.modalities.map((entry) => entry.modality)).toEqual(["run"]);
  });

  it("is read against what the roadmap held for each week when it was lived, across the weekly reviews that carried it forward from week to week", () => {
    // Each review keeps only the weeks from the one just gone: no revision holds three complete weeks, as the one at the head after a review never does.
    const starts = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"];
    const reviewed = {
      revisions: starts.map((start, index) => ({ at: addDaysISO(start, -1), facts: { start }, skeleton: { weeks: plan.slice(index) }, intents: [], unavailable: [] })),
    } as unknown as AcceptedRoadmap;
    const head = { revisions: reviewed.revisions.slice(-1) } as unknown as AcceptedRoadmap;
    const record = done(above, above, above, above);
    expect(aheadOfPlan(head, record, "2026-11-29")).toBeNull();
    expect(aheadOfPlan(reviewed, record, "2026-11-29")).toMatchObject({ weeks: 3, since: "2026-11-09", modalities: [{ modality: "run" }, { modality: "bike" }] });
    // A revision made after a week was lived is not what the athlete was shown then, and does not hold that week to another plan.
    const late = { revisions: [...lineage(plan).revisions, { at: "2026-12-05", facts: { start: "2026-11-02" }, skeleton: { weeks: plan.map((entry) => week(entry.weekStart, { run: 200, bike: 200, strength: 200 })) } }] } as unknown as AcceptedRoadmap;
    expect(aheadOfPlan(late, record, "2026-11-29")).toMatchObject({ weeks: 3, modalities: [{ modality: "run", planned: 60 }, { modality: "bike", planned: 100 }] });
    // Weeks the roadmap did not hold are not weeks of the plan.
    expect(aheadOfPlan({ revisions: reviewed.revisions.slice(1) } as unknown as AcceptedRoadmap, record, "2026-11-29")).toMatchObject({ since: "2026-11-09" });
    expect(aheadOfPlan({ revisions: reviewed.revisions.slice(2) } as unknown as AcceptedRoadmap, record, "2026-11-29")).toBeNull();
  });

  it("leaves out a modality whose response has fallen, with nothing else changed: more than the plan is not ahead of it (ADR 0104)", () => {
    const record = done(above, above, above, above);
    const names = (except: ReadonlySet<keyof ModalityMinutes>) => aheadOfPlan(lineage(plan), record, "2026-11-29", except)?.modalities.map((entry) => entry.modality) ?? [];
    expect(names(new Set())).toEqual(["run", "bike"]);
    expect(names(new Set(["run"]))).toEqual(["bike"]);
    expect(names(new Set(["bike"]))).toEqual(["run"]);
    expect(names(new Set(["run", "bike"]))).toEqual([]);
    // A modality that was not above the plan is not made so by being named.
    expect(names(new Set(["strength"]))).toEqual(["run", "bike"]);
  });
});

describe("what the athlete did against the roadmap", () => {
  const planned = [week("2026-11-02", { strength: 120, run: 60, bike: 60 }), week("2026-11-09", { strength: 120, run: 60, bike: 80 }), week("2026-11-16", { strength: 100, run: 60, bike: 100 }, "deload")];

  it("counts a complete week from the record by modality, the watch's row as HYROX and its class as mobility, and a week with nothing in it as nothing done", () => {
    const record = [loaded("2026-11-02", { strength: 100, run: 58, bike: 40, row: 10, class: 20 }), { ...loaded("2026-11-09", {}), sessions: 0 }, loaded("2026-11-16", { strength: 100, run: 60, bike: 100 })];
    const account = livedAgainstRoadmap(roadmap(planned), record, "2026-11-22");
    expect(account.weeks.map((entry) => entry.weekStart)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(account.weeks[0]).toMatchObject({ plannedTotal: 240, livedTotal: 228, lived: { strength: 100, run: 58, bike: 40, hyrox: 10, mobility: 20 } });
    expect(account.weeks[1]).toMatchObject({ livedTotal: 0, plannedTotal: 260 });
    expect(account.weeks[2]).toMatchObject({ livedTotal: 260, plannedTotal: 260, kind: "deload" });
    expect(account.plannedTotal).toBe(760);
    expect(account.livedTotal).toBe(488);
    const missing = livedAgainstRoadmap(roadmap(planned), [record[0]!, record[2]!], "2026-11-22");
    expect(missing.weeks.map((row) => row.weekStart)).toEqual(["2026-11-02", "2026-11-16"]);
    expect(missing.plannedTotal).toBe(500);
  });

  it("leaves out a week not yet over and a week before the revision began, and the same athlete doing half gives half", () => {
    const full = planned.map((entry) => loaded(entry.weekStart, { strength: entry.minutes.strength, run: entry.minutes.run, bike: entry.minutes.bike }));
    const half = planned.map((entry) => loaded(entry.weekStart, { strength: entry.minutes.strength / 2, run: entry.minutes.run / 2, bike: entry.minutes.bike / 2 }));
    expect(livedAgainstRoadmap(roadmap(planned), full, "2026-11-21").weeks.map((entry) => entry.weekStart)).toEqual(["2026-11-02", "2026-11-09"]);
    expect(livedAgainstRoadmap(roadmap(planned, "2026-11-09"), full, "2026-11-22").weeks.map((entry) => entry.weekStart)).toEqual(["2026-11-09", "2026-11-16"]);
    expect(livedAgainstRoadmap(roadmap(planned), full, "2026-11-22").livedTotal).toBe(760);
    expect(livedAgainstRoadmap(roadmap(planned), half, "2026-11-22").livedTotal).toBe(380);
  });

  it("holds for an athlete the roadmap was not written for: a swimmer, in two weeks", () => {
    const swim = [week("2027-02-01", { swim: 200, run: 50 }), week("2027-02-08", { swim: 220, run: 50 })];
    const account = livedAgainstRoadmap(roadmap(swim), [loaded("2027-02-01", { swim: 210, run: 30 }), loaded("2027-02-08", { swim: 220, run: 50 })], "2027-02-14");
    expect(account.weeks.map((entry) => [entry.plannedTotal, entry.livedTotal])).toEqual([[250, 240], [270, 270]]);
  });

  it("says it in words: each week, what differs, and the whole, with no judgement of why", () => {
    const record = [loaded("2026-11-02", { strength: 100, run: 60, bike: 60 })];
    const lines = describeLived(livedAgainstRoadmap(roadmap(planned.slice(0, 1)), record, "2026-11-08"));
    expect(lines).toEqual([
      "Week of 2026-11-02 (build): planned 240 min, did 220 (92%); strength 100 of 120.",
      "Together: planned 240 min, did 220 (92%).",
    ]);
    expect(describeLived(livedAgainstRoadmap(roadmap(planned), [], "2026-11-01"))).toEqual(["No complete week of the plan has gone by yet."]);
  });
});
