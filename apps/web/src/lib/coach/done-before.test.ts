import { describe, expect, it } from "vitest";
import { doneBeforeOf, readDoneBefore } from "./done-before";

const soFar = [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 65 }] }, { date: "2027-01-19", sessions: [{ modality: "run" as const, minutes: 25 }, { modality: "run" as const, minutes: 43 }] }];

describe("what was done before a layout began", () => {
  it("is kept for a week that had begun, each session on its own, with the day the layout starts from, and for one that had not begun there is nothing", () => {
    expect(doneBeforeOf(soFar, "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: soFar });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: [] });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-18")).toBeUndefined();
    expect(doneBeforeOf([], "2027-01-18", "2027-01-17")).toBeUndefined();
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
