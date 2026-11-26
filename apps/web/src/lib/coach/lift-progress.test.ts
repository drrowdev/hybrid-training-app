import { describe, expect, it } from "vitest";
import { epley } from "../training-maxes/e1rm";
import { E1RM_MAX_REPS, liftFrame, liftProgressFromExport, MIN_ACTIVE_WEEKS, NEAR_FAILURE_RPE, readLift, REPEATABILITY } from "./lift-progress";
import { trainingSummaryFromExport } from "./training-summary";

type SetRow = { week: number; kg: number; reps?: number; rpe?: number; kind?: string; skipped?: boolean; pct?: number; slug?: string; basis?: "1RM" | "TM" };
const MONDAY = Date.parse("2026-01-05T00:00:00Z");
const dayOf = (week: number) => new Date(MONDAY + week * 7 * 86_400_000).toISOString().slice(0, 10);

/** An export whose sets are single reps without an effort, so that each estimate is the weight itself. */
function exportOf(sets: SetRow[], options: { bodyweightKg?: number; maxes?: { slug: string; kg: number; source?: string; tmPercent?: number }[]; asOfWeek?: number } = {}) {
  const asOfWeek = options.asOfWeek ?? Math.max(...sets.map((set) => set.week)) + 1;
  const sessions = [...new Set(sets.map((set) => set.week))].map((week) => ({ id: `s${week}`, performed_at: `${dayOf(week)}T08:00:00Z`, completed_at: `${dayOf(week)}T09:00:00Z`, deleted_at: null }));
  return {
    exported_at: `${dayOf(asOfWeek)}T10:00:00Z`,
    profile: { ...(options.bodyweightKg !== undefined ? { bodyweight_kg: options.bodyweightKg } : {}) },
    sessions,
    set_logs: sets.map((set, index) => ({
      id: `l${index}`, session_id: `s${set.week}`, movement: { slug: set.slug ?? "bench" }, weight_kg: set.kg, reps: set.reps ?? 1, rpe: set.rpe ?? null, set_kind: set.kind ?? "main", skipped: set.skipped ?? false,
      prescribed: set.pct !== undefined ? { percentTm: set.pct, ...(set.basis ? { basis: set.basis } : {}) } : null,
    })),
    training_maxes: (options.maxes ?? []).map((max) => ({ movement: { slug: max.slug }, one_rm_kg: max.kg, tm_percent: max.tmPercent ?? 100, source: max.source ?? "entered", updated_at: "2026-02-01T00:00:00Z" })),
  };
}
const bench = (raw: ReturnType<typeof exportOf>) => liftProgressFromExport(raw).find((lift) => lift.slug === "bench");
const series = (kgs: number[]) => bench(exportOf(kgs.map((kg, week) => ({ week, kg }))))!;

describe("how each main lift is moving, from the sets the athlete logged", () => {
  it("takes the best estimate of each week from the main and back-off sets only, and from sets few enough reps to estimate from", () => {
    const raw = exportOf([
      { week: 0, kg: 100 }, { week: 0, kg: 120, kind: "warmup" }, { week: 0, kg: 130, kind: "accessory" }, { week: 0, kg: 140, skipped: true },
      { week: 0, kg: 60, reps: E1RM_MAX_REPS + 1 }, { week: 0, kg: 90, kind: "back_off" },
    ]);
    const lift = bench(raw)!;
    expect(lift.weeks).toHaveLength(1);
    expect(lift.weeks[0]).toMatchObject({ e1rmKg: 100, sets: 2 });
    const five = bench(exportOf([{ week: 0, kg: 100, reps: 5 }, { week: 0, kg: 100, reps: 1 }]))!;
    expect(five.weeks[0]!.e1rmKg).toBeGreaterThan(100);
    expect(five.weeks[0]!.e1rmKg).toBeLessThanOrEqual(Math.round(epley(100, 5) * 10) / 10);
    expect(bench(exportOf([{ week: 0, kg: 100, reps: E1RM_MAX_REPS }]))!.weeks).toHaveLength(1);
  });

  it("names the harder set as the one a week's best came from when two sets estimate the same", () => {
    // Eight reps at 57.5 estimate the same whatever the effort logged for them (Brzycki is the lowest of the three), so the week's best is shown with the effort it was taken at.
    const easyFirst = bench(exportOf([{ week: 0, kg: 57.5, reps: 8, rpe: 7.5 }, { week: 0, kg: 57.5, reps: 8, rpe: 8.8 }]))!;
    expect(easyFirst.best!.set.rpe).toBe(8.8);
    expect(easyFirst.bestNearFailure).not.toBeNull();
  });

  it("estimates from the effort the athlete logged where there is one, and keeps the set the best came from", () => {
    const reps = { week: 0, kg: 100, reps: 5 };
    const plain = bench(exportOf([reps]))!.weeks[0]!;
    const hard = bench(exportOf([{ ...reps, rpe: 10 }]))!.weeks[0]!;
    expect(hard.e1rmKg).toBeLessThanOrEqual(plain.e1rmKg);
    expect(hard.topSet).toEqual({ kg: 100, reps: 5, rpe: 10 });
    expect(plain.topSet.rpe).toBeNull();
    expect(bench(exportOf([reps]))!.best!.set).toEqual({ kg: 100, reps: 5, rpe: null });
  });

  it("reads a change against the larger of the lift's own scatter and what a maximum test repeats to: a flat run of weeks is within it, a steady climb or fall is not, and too few weeks are not read", () => {
    const flat = series([100, 104, 100, 104, 100, 104, 100, 104]);
    expect(flat.scatterKg).toBe(4);
    expect(flat.reading).toBe("within scatter");
    const climbing = series([100, 102, 104, 106, 108, 110, 112, 114]);
    expect(climbing.scatterKg).toBe(2);
    expect(climbing.reading).toBe("rising");
    expect(climbing.change).toMatchObject({ earlierKg: 103, recentKg: 111 });
    expect(series([114, 112, 110, 108, 106, 104, 102, 100]).reading).toBe("falling");
    // The scatter is how far a week moves, whichever way: a lift that falls twice for each time it jumps back is as unsteady as one that rises twice.
    expect(series([100, 90, 80, 100, 90, 80, 100]).scatterKg).toBe(10);
    const thin = series(Array.from({ length: MIN_ACTIVE_WEEKS - 1 }, (_, index) => 100 + index * 5));
    expect(thin.reading).toBe("too few weeks");
    expect(thin.change).toBeNull();
    expect(readLift(null, 3, 4)).toBe("too few weeks");
    expect(readLift({ earlierKg: 100, recentKg: 110, pct: 10 }, null, 4)).toBe("too few weeks");
    expect(readLift({ earlierKg: 100, recentKg: 110, pct: 10 }, 3, null)).toBe("too few weeks");
    // A change exactly as large as what it is read against is not more than it, whichever of the two is larger.
    expect(readLift({ earlierKg: 100, recentKg: 104, pct: 4 }, 4, 1)).toBe("within scatter");
    expect(readLift({ earlierKg: 100, recentKg: 104, pct: 4 }, 1, 4)).toBe("within scatter");
    expect(readLift({ earlierKg: 100, recentKg: 104.1, pct: 4 }, 4, 4)).toBe("rising");
    expect(climbing.weeksSinceBest).toBe(1);
    expect(climbing.best).toMatchObject({ e1rmKg: 114 });
  });

  it("does not read a step down that leaves no week to week scatter as a fall: what a test repeats to is the least a change must beat", () => {
    // Flat at 100, then three weeks at 96: the steps are all zero but for one, so the lift's own scatter is nothing, and a 3% drop is inside what a test repeats to.
    const lift = series([100, 100, 100, 100, 100, 96, 96, 96]);
    expect(lift.scatterKg).toBe(0);
    expect(lift.repeatabilityKg).toBeCloseTo(0.042 * 98.5, 0);
    expect(REPEATABILITY).toBe(0.042);
    expect(lift.reading).toBe("within scatter");
    // The same step, large enough that a test would tell it, is a fall.
    expect(series([100, 100, 100, 100, 100, 88, 88, 88]).reading).toBe("falling");
  });

  it("puts the stored one-rep max beside the best estimate from sets taken near failure only, and says nothing of how far it is from a floor", () => {
    const raw = (rpe?: number) => exportOf(Array.from({ length: 6 }, (_, week) => ({ week, kg: 100, pct: 80, ...(rpe !== undefined ? { rpe } : {}) })), { maxes: [{ slug: "bench", kg: 125, source: "scheduled_progression" }] });
    const near = bench(raw(NEAR_FAILURE_RPE + 0.5))!;
    expect(near.trainingMax).toEqual({ oneRepMaxKg: 125, workingMaxKg: 125, source: "scheduled_progression", updatedOn: "2026-02-01" });
    expect(near.bestNearFailure).not.toBeNull();
    expect(near.maxOverNearFailurePct).toBe(Math.round((125 / near.bestNearFailure!.e1rmKg) * 100));
    // The same sets logged well short of failure show a floor: there is a best, and nothing is said of the max.
    const easy = bench(raw(6.5))!;
    expect(easy.best).not.toBeNull();
    expect(easy.bestNearFailure).toBeNull();
    expect(easy.maxOverNearFailurePct).toBeNull();
    expect(bench(raw())!.maxOverNearFailurePct).toBeNull();
    expect(bench(exportOf([{ week: 0, kg: 100 }]))!.trainingMax).toBeNull();
  });
});

describe("what the weight logged on a lift means", () => {
  const sets = (kg: number, pct: number, count = 4) => Array.from({ length: count }, () => ({ date: "2026-02-01", weightKg: kg, reps: 4, rpe: null, prescribedPct: pct }));
  it("is the load itself when the share of the working max the program prescribed is what was logged, with room for a max that has moved since", () => {
    expect(liftFrame(sets(80, 80), 100, 86)).toBe("external");
    expect(liftFrame(sets(82.5, 80), 100, 86)).toBe("external");
    expect(liftFrame(sets(72, 80), 100, 86)).toBe("external");
  });

  it("is the added load when the max is the whole load, body included, as the difference between what was prescribed and what was logged shows", () => {
    // 80% of a max of 130 is 104; 17.5 was logged on top of a body of 86.
    expect(liftFrame(sets(17.5, 80), 130, 86)).toBe("bodyweight-plus");
  });

  it("is not read without a prescribed share, a max and sets enough, or when the difference is neither nothing nor the body", () => {
    expect(liftFrame(sets(17.5, 80), 130, null)).toBe("unknown");
    expect(liftFrame(sets(80, 80), 100, null)).toBe("external");
    expect(liftFrame(sets(17.5, 80), null, 86)).toBe("unknown");
    expect(liftFrame(sets(17.5, 80, 2), 130, 86)).toBe("unknown");
    expect(liftFrame(sets(40, 80), 130, 86)).toBe("unknown");
    expect(liftFrame([{ date: "2026-02-01", weightKg: 80, reps: 4, rpe: null, prescribedPct: null }, { date: "2026-02-01", weightKg: 80, reps: 4, rpe: null, prescribedPct: null }, { date: "2026-02-01", weightKg: 80, reps: 4, rpe: null, prescribedPct: null }], 100, 86)).toBe("unknown");
  });

  it("counts the training-max percent when the prescription is a share of the training max", () => {
    // A stored max of 100 with a training-max percent of 90 and a prescription of 80% of the training max is 72 kg, which was logged.
    const raw = exportOf(Array.from({ length: 5 }, (_, week) => ({ week, kg: 72, pct: 80 })), { maxes: [{ slug: "bench", kg: 100, tmPercent: 90 }] });
    const lift = bench(raw)!;
    expect(lift.frame).toBe("external");
    expect(lift.trainingMax).toMatchObject({ oneRepMaxKg: 100, workingMaxKg: 90 });
  });

  it("reads a share of the one-rep max as a share of the one-rep max, whatever the training-max percent: an authored program records that basis on each set", () => {
    // 80% of a stored max of 100 is 80 kg, which was logged, and not 80% of the 90 kg training max.
    const bench80 = exportOf(Array.from({ length: 5 }, (_, week) => ({ week, kg: 80, pct: 80, basis: "1RM" as const })), { maxes: [{ slug: "bench", kg: 100, tmPercent: 90 }] });
    expect(bench(bench80)!.frame).toBe("external");
    // 75% of a 120 kg system max is 90 kg in all: 10 kg added to an 80 kg body. Read as a share of the 102 kg training max it would be 76.5 kg and the body would not be found.
    const pulls = (basis: "1RM" | "TM") => exportOf(Array.from({ length: 5 }, (_, week) => ({ week, kg: 10, pct: 75, slug: "weighted-pull-up", basis })), { bodyweightKg: 80, maxes: [{ slug: "weighted-pull-up", kg: 120, tmPercent: 85 }] });
    expect(liftProgressFromExport(pulls("1RM"))[0]!.frame).toBe("bodyweight-plus");
    expect(liftProgressFromExport(pulls("TM"))[0]!.frame).toBe("unknown");
  });

  it("counts the body in a bodyweight lift's estimate, and names a lift with a max whose frame cannot be told instead of turning it into a maximum", () => {
    const pullUps = Array.from({ length: 5 }, (_, week) => ({ week, kg: 17.5, pct: 80, slug: "weighted-pull-up" }));
    const raw = exportOf(pullUps, { bodyweightKg: 86, maxes: [{ slug: "weighted-pull-up", kg: 130 }] });
    const lift = liftProgressFromExport(raw).find((entry) => entry.slug === "weighted-pull-up")!;
    expect(lift.frame).toBe("bodyweight-plus");
    // 17.5 added to 86 is a lift of 103.5, not of 17.5.
    expect(lift.best!.e1rmKg).toBeGreaterThan(100);
    expect(lift.weeks[0]!.topSet.kg).toBe(103.5);
    // No body mass to count: the logged part alone would read as a collapse, so there is no figure, and the lift is kept to be named.
    const unread = liftProgressFromExport(exportOf(pullUps, { maxes: [{ slug: "weighted-pull-up", kg: 130 }] })).find((entry) => entry.slug === "weighted-pull-up")!;
    expect(unread).toMatchObject({ frame: "unknown", weeks: [], best: null, reading: "too few weeks" });
    expect(unread.trainingMax).toMatchObject({ oneRepMaxKg: 130 });
    // A lift with no max has no frame to check, and is read as logged.
    expect(liftProgressFromExport(exportOf(pullUps)).find((entry) => entry.slug === "weighted-pull-up")!.frame).toBe("unknown");
  });

  it("is the frame the plan coach's older lift summary reads too, so that a bodyweight lift is not shown as a collapse in one place and a gain in the other", () => {
    const pullUps = Array.from({ length: 5 }, (_, week) => ({ week, kg: 17.5, reps: 4, pct: 80, slug: "weighted-pull-up" }));
    const raw = exportOf(pullUps, { bodyweightKg: 86, maxes: [{ slug: "weighted-pull-up", kg: 130 }] });
    const lift = trainingSummaryFromExport(raw).lifts.find((entry) => entry.movement === "weighted-pull-up")!;
    expect(lift.bestSet).toEqual({ weightKg: 17.5, reps: 4 });
    expect(lift.bestE1rmKg).toBeGreaterThan(100);
    const without = trainingSummaryFromExport(exportOf(pullUps, { maxes: [{ slug: "weighted-pull-up", kg: 130 }] })).lifts.find((entry) => entry.movement === "weighted-pull-up")!;
    expect(without.bestE1rmKg).toBeLessThan(25);
  });

  it("returns nothing for an export with no date", () => {
    expect(liftProgressFromExport({})).toEqual([]);
  });
});
