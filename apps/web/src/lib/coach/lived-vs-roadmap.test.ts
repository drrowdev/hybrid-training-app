import { describe, expect, it } from "vitest";
import type { LoadWeek } from "./load-fusion";
import { aheadOfPlan, describeLived, livedAgainstRoadmap } from "./lived-vs-roadmap";
import type { ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const week = (weekStart: string, minutes: Partial<ModalityMinutes>, kind = "build") => {
  const full = mins(minutes);
  return { weekStart, kind, race: false, phase: 0, minutes: full, total: Object.values(full).reduce((sum, value) => sum + value, 0), effort: 0 };
};
const roadmap = (weeks: ReturnType<typeof week>[], start = weeks[0]!.weekStart) => ({ facts: { start }, skeleton: { weeks } as unknown as Skeleton }) as Parameters<typeof livedAgainstRoadmap>[0];
const loaded = (weekStart: string, byModality: LoadWeek["byModality"]): LoadWeek => ({ weekStart, sessions: 3, minutes: Object.values(byModality).reduce((sum, value) => sum + (value ?? 0), 0), byModality });

describe("what the athlete has done above the plan, week after week", () => {
  const plan = [week("2026-11-02", { run: 60, bike: 100, strength: 90 }), week("2026-11-09", { run: 60, bike: 100, strength: 90 }), week("2026-11-16", { run: 60, bike: 100, strength: 90 }), week("2026-11-23", { run: 60, bike: 100, strength: 90 })];
  const done = (...rows: Partial<ModalityMinutes>[]) => rows.map((row, index) => loaded(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"][index]!, { run: row.run ?? 0, bike: row.bike ?? 0, strength: row.strength ?? 0 }));
  const above = { run: 85, bike: 130, strength: 90 };

  it("is the modalities above the plan in each of the last three complete weeks, with the plan's minutes a week and theirs as means, and not the one that was at the plan", () => {
    const found = aheadOfPlan(roadmap(plan), done(above, above, above, above), "2026-11-29");
    expect(found).toEqual({ weeks: 3, since: "2026-11-09", modalities: [{ modality: "run", planned: 60, did: 85 }, { modality: "bike", planned: 100, did: 130 }] });
  });

  it("is changed by one input: a week at the plan, or short of the minutes or of the share, in one modality takes it out", () => {
    const record = (bike: number[]) => done(...bike.map((minutes) => ({ bike: minutes })));
    const bikes = (...minutes: number[]) => aheadOfPlan(roadmap(plan), record([0, ...minutes]), "2026-11-29")?.modalities.map((entry) => entry.modality) ?? [];
    expect(bikes(130, 130, 130)).toEqual(["bike"]);
    expect(bikes(130, 100, 130)).toEqual([]);
    // 15% of 100 minutes is 15, and the least above the plan is 20 minutes: that is what holds a small modality back.
    expect(bikes(119, 130, 130)).toEqual([]);
    expect(bikes(120, 130, 130)).toEqual(["bike"]);
    // Where the plan is large it is the share that holds: 15% of 300 minutes is 45.
    const large = ["2026-11-09", "2026-11-16", "2026-11-23"].map((start) => week(start, { swim: 300 }));
    const swims = (minutes: number) => aheadOfPlan(roadmap(large), [0, 1, 2, 3].map((index) => loaded(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"][index]!, { swim: index === 0 ? 0 : minutes })), "2026-11-29");
    expect(swims(344)).toBeNull();
    expect(swims(345)).toMatchObject({ modalities: [{ modality: "swim", planned: 300, did: 345 }] });
    // A small modality is not ahead by a few minutes.
    const small = [week("2026-11-09", { run: 10 }), week("2026-11-16", { run: 10 }), week("2026-11-23", { run: 10 })];
    expect(aheadOfPlan(roadmap(small), done({}, { run: 13 }, { run: 13 }, { run: 13 }), "2026-11-29")).toBeNull();
  });

  it("is nothing when the weeks are not enough, one is not over, an easier week breaks the run, or the record has no week", () => {
    expect(aheadOfPlan(roadmap(plan.slice(0, 2)), done(above, above), "2026-11-29")).toBeNull();
    expect(aheadOfPlan(roadmap(plan.slice(0, 3)), done(above, above, above), "2026-11-21")).toBeNull();
    const eased = [plan[0]!, plan[1]!, week("2026-11-16", { run: 60, bike: 100, strength: 90 }, "deload"), plan[3]!];
    expect(aheadOfPlan(roadmap(eased), done(above, above, above, above), "2026-11-29")).toBeNull();
    expect(aheadOfPlan(roadmap(plan), [], "2026-11-29")).toBeNull();
  });

  it("does not count a modality the plan did not hold, whatever they did", () => {
    const withoutBike = plan.map((entry) => week(entry.weekStart, { run: 60, strength: 90 }));
    expect(aheadOfPlan(roadmap(withoutBike), done(above, above, above, above), "2026-11-29")?.modalities.map((entry) => entry.modality)).toEqual(["run"]);
  });

  it("leaves out a modality whose response has fallen, with nothing else changed: more than the plan is not ahead of it (ADR 0104)", () => {
    const record = done(above, above, above, above);
    const names = (except: ReadonlySet<keyof ModalityMinutes>) => aheadOfPlan(roadmap(plan), record, "2026-11-29", except)?.modalities.map((entry) => entry.modality) ?? [];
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
    const record = [loaded("2026-11-02", { strength: 100, run: 58, bike: 40, row: 10, class: 20 }), loaded("2026-11-16", { strength: 100, run: 60, bike: 100 })];
    const account = livedAgainstRoadmap(roadmap(planned), record, "2026-11-22");
    expect(account.weeks.map((entry) => entry.weekStart)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(account.weeks[0]).toMatchObject({ plannedTotal: 240, livedTotal: 228, lived: { strength: 100, run: 58, bike: 40, hyrox: 10, mobility: 20 } });
    expect(account.weeks[1]).toMatchObject({ livedTotal: 0, plannedTotal: 260 });
    expect(account.weeks[2]).toMatchObject({ livedTotal: 260, plannedTotal: 260, kind: "deload" });
    expect(account.plannedTotal).toBe(760);
    expect(account.livedTotal).toBe(488);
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
