import { describe, expect, it } from "vitest";
import { doneBeforeOf, MAX_DONE_BYTES, readDoneBefore } from "./done-before";

const soFar = [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 65 }] }, { date: "2027-01-19", sessions: [{ modality: "run" as const, minutes: 25 }, { modality: "run" as const, minutes: 43 }] }];

describe("what was done before a layout began", () => {
  it("is kept for a week that had begun, each session on its own, with the day the layout starts from, and for one that had not begun there is nothing", () => {
    expect(doneBeforeOf(soFar, "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: soFar });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: [] });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-18")).toBeUndefined();
    expect(doneBeforeOf([], "2027-01-18", "2027-01-17")).toBeUndefined();
  });

  it("keeps what was done in each session with it, and keeps the minutes and not what was done when it would be too much for the row", () => {
    const detail = { exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 90, n: 3 }] }] };
    const lifted = [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 63, detail }] }];
    expect(doneBeforeOf(lifted, "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: lifted });
    const exercises = Array.from({ length: 14 }, (_, index) => ({ slug: `movement-${index}-${"x".repeat(60)}`, sets: Array.from({ length: 12 }, (__, set) => ({ reps: set + 1, kg: 50 + set, n: 2 })) }));
    const heavy = Array.from({ length: 3 }, (_, index) => ({ date: `2027-01-1${index}`, sessions: [{ modality: "strength" as const, minutes: 60, detail: { exercises } }] }));
    const trimmed = doneBeforeOf(heavy, "2027-01-10", "2027-01-20")!;
    expect(trimmed.days.map((entry) => entry.sessions)).toEqual(heavy.map(() => [{ modality: "strength", minutes: 60 }]));
    expect(JSON.stringify(doneBeforeOf(lifted, "2027-01-18", "2027-01-20")).length).toBeLessThan(MAX_DONE_BYTES);
  });

  it("reads back the exercises and the cardio figures that are well formed, and leaves out what is not", () => {
    const kept = { from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [
      { modality: "strength", minutes: 63, detail: { exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 90.456, n: 3 }, { seconds: 45 }] }] } },
      { modality: "run", minutes: 38, detail: { cardio: { distanceM: 5080.4, seconds: 1880, avgHr: 146, timeBasis: "moving" } } },
      { modality: "bike", minutes: 35, detail: { cardio: { seconds: 2100 } } },
    ] }] };
    expect(readDoneBefore(kept)).toEqual({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [
      { modality: "strength", minutes: 63, detail: { exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 90.46, n: 3 }, { seconds: 45 }] }] } },
      { modality: "run", minutes: 38, detail: { cardio: { distanceM: 5080.4, seconds: 1880, avgHr: 146, timeBasis: "moving" } } },
      { modality: "bike", minutes: 35, detail: { cardio: { seconds: 2100 } } },
    ] }] });
    const damaged = readDoneBefore({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [
      { modality: "strength", minutes: 63, detail: { exercises: [{ slug: "Bad Slug!", sets: [{ reps: 5 }] }, { slug: "no-sets", sets: [] }, { slug: "empty-sets", sets: [{ kg: 90 }, { reps: 0 }, { reps: 5000 }, "x"] }, { slug: "ok", sets: [{ reps: 5, kg: -3, n: 1000 }] }] } },
      { modality: "run", minutes: 38, detail: { cardio: { distanceM: -5, seconds: "x", avgHr: 12 } } },
      { modality: "swim", minutes: 30, detail: "nothing" },
    ] }] });
    expect(damaged?.days[0]?.sessions).toEqual([{ modality: "strength", minutes: 63, detail: { exercises: [{ slug: "ok", sets: [{ reps: 5 }] }] } }, { modality: "run", minutes: 38 }, { modality: "swim", minutes: 30 }]);
  });

  it("keeps at most fourteen exercises of a session and twelve groups of sets of an exercise", () => {
    const exercises = Array.from({ length: 20 }, (_, index) => ({ slug: `movement-${index}`, sets: Array.from({ length: 20 }, (__, set) => ({ reps: set + 1 })) }));
    const read = readDoneBefore({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 60, detail: { exercises } }] }] });
    const detail = read?.days[0]?.sessions[0]?.detail;
    expect(detail?.exercises).toHaveLength(14);
    expect(detail?.exercises?.[0]?.sets).toHaveLength(12);
  });

  it("reads back what was kept, in whole minutes, and nothing for what is not that", () => {
    const kept = { from: "2027-01-20", days: soFar };
    expect(readDoneBefore(kept)).toEqual(kept);
    expect(readDoneBefore({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 64.6 }] }] })).toEqual({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 65 }] }] });
    for (const value of [undefined, null, "x", [], {}, { from: "soon", days: [] }, { from: "2027-01-20" }, { from: "2027-01-20", days: "x" }]) expect(readDoneBefore(value), JSON.stringify(value)).toBeUndefined();
  });

  it("reads a layout kept with one figure for each kind of the day as one session of each kind", () => {
    expect(readDoneBefore({ from: "2027-01-20", days: [{ date: "2027-01-19", did: { swim: 40, strength: 20, yoga: 30, run: 0 } }] })).toEqual({
      from: "2027-01-20", days: [{ date: "2027-01-19", sessions: [{ modality: "strength", minutes: 20 }, { modality: "swim", minutes: 40 }] }],
    });
  });

  it("leaves out a day that is not one, one that is not before the day the layout starts, and sessions that are not minutes of a kind", () => {
    const read = readDoneBefore({
      from: "2027-01-20",
      days: [null, 5, { date: "Mon", sessions: [{ modality: "strength", minutes: 30 }] }, { date: "01-18", sessions: [{ modality: "strength", minutes: 30 }] }, { date: "2027-01-20", sessions: [{ modality: "strength", minutes: 30 }] },
        { date: "2027-01-21", sessions: [{ modality: "strength", minutes: 30 }] }, { date: "2027-01-19", sessions: null }, { date: "2027-01-19" },
        { date: "2027-01-19", sessions: [null, 7, { modality: "yoga", minutes: 30 }, { modality: "strength", minutes: -5 }, { modality: "run", minutes: "30" }, { modality: "swim", minutes: Number.NaN }, { modality: "mobility", minutes: 0 }] },
        { date: "2027-01-18", sessions: [{ modality: "run", minutes: 40 }, { modality: "yoga", minutes: 30 }] }],
    });
    expect(read).toEqual({ from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "run", minutes: 40 }] }] });
  });

  it("keeps at most a week of days and eight sessions in a day", () => {
    const days = Array.from({ length: 9 }, (_, index) => ({ date: `2027-01-${String(10 + index).padStart(2, "0")}`, sessions: Array.from({ length: 10 }, () => ({ modality: "run", minutes: 30 })) }));
    const read = readDoneBefore({ from: "2027-01-31", days });
    expect(read?.days).toHaveLength(7);
    expect(read?.days[0]?.sessions).toHaveLength(8);
  });
});
