import { describe, expect, it } from "vitest";
import type { LoadWeek } from "./load-fusion";
import { describeLived, livedAgainstRoadmap } from "./lived-vs-roadmap";
import type { ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const week = (weekStart: string, minutes: Partial<ModalityMinutes>, kind = "build") => {
  const full = mins(minutes);
  return { weekStart, kind, race: false, phase: 0, minutes: full, total: Object.values(full).reduce((sum, value) => sum + value, 0), effort: 0 };
};
const roadmap = (weeks: ReturnType<typeof week>[], start = weeks[0]!.weekStart) => ({ facts: { start }, skeleton: { weeks } as unknown as Skeleton }) as Parameters<typeof livedAgainstRoadmap>[0];
const loaded = (weekStart: string, byModality: LoadWeek["byModality"]): LoadWeek => ({ weekStart, sessions: 3, minutes: Object.values(byModality).reduce((sum, value) => sum + (value ?? 0), 0), byModality, load: {} });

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
