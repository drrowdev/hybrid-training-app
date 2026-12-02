import { describe, expect, it } from "vitest";
import { doneBeforeOf, readDoneBefore } from "./done-before";

const soFar = [{ date: "2027-01-18", did: { strength: 65 } }, { date: "2027-01-19", did: { swim: 40 } }];

describe("what was done before a layout began", () => {
  it("is kept for a week that had begun, with the day the layout starts from, and for one that had not begun there is nothing", () => {
    expect(doneBeforeOf(soFar, "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: soFar });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-20")).toEqual({ from: "2027-01-20", days: [] });
    expect(doneBeforeOf([], "2027-01-18", "2027-01-18")).toBeUndefined();
    expect(doneBeforeOf([], "2027-01-18", "2027-01-17")).toBeUndefined();
  });

  it("reads back what was kept, in whole minutes, and nothing for what is not that", () => {
    const kept = { from: "2027-01-20", days: soFar };
    expect(readDoneBefore(kept)).toEqual(kept);
    expect(readDoneBefore({ from: "2027-01-20", days: [{ date: "2027-01-18", did: { strength: 64.6 } }] })).toEqual({ from: "2027-01-20", days: [{ date: "2027-01-18", did: { strength: 65 } }] });
    for (const value of [undefined, null, "x", [], {}, { from: "soon", days: [] }, { from: "2027-01-20" }, { from: "2027-01-20", days: "x" }]) expect(readDoneBefore(value), JSON.stringify(value)).toBeUndefined();
  });

  it("leaves out a day that is not one, one that is not before the day the layout starts, and minutes that are not minutes of a kind", () => {
    const read = readDoneBefore({
      from: "2027-01-20",
      days: [null, 5, { date: "Mon", did: { strength: 30 } }, { date: "01-18", did: { strength: 30 } }, { date: "2027-01-20", did: { strength: 30 } }, { date: "2027-01-21", did: { strength: 30 } }, { date: "2027-01-19", did: null },
        { date: "2027-01-19", did: { yoga: 30, strength: -5, run: "30", swim: Number.NaN, mobility: 0 } }, { date: "2027-01-18", did: { run: 40, yoga: 30 } }],
    });
    expect(read).toEqual({ from: "2027-01-20", days: [{ date: "2027-01-18", did: { run: 40 } }] });
  });

  it("keeps at most a week of days", () => {
    const days = Array.from({ length: 9 }, (_, index) => ({ date: `2027-01-${String(10 + index).padStart(2, "0")}`, did: { run: 30 } }));
    expect(readDoneBefore({ from: "2027-01-31", days })?.days).toHaveLength(7);
  });
});
