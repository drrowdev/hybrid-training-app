import { describe, expect, it } from "vitest";
import { toldRunOn, toldRunsOf } from "./told-runs";

describe("the runs an intake holds", () => {
  it("are read oldest day first with their words trimmed, and nothing else of an entry is kept", () => {
    const intake = { toldRuns: [{ date: "2026-12-05", text: " 9 km ", provenance: "reported" }, { date: "2026-12-02", text: "2 km easy", provenance: "reported", pace: 5 }] };
    expect(toldRunsOf(intake)).toEqual([{ date: "2026-12-02", text: "2 km easy" }, { date: "2026-12-05", text: "9 km" }]);
  });

  it("leave out an entry that is not a day with words, and are none when the intake holds none or holds something else", () => {
    expect(toldRunsOf({ toldRuns: [null, 5, "Wed", [], { date: "Wed", text: "x" }, { date: "2026-12-02" }, { date: "2026-12-02", text: "  " }, { date: 20261202, text: "x" }, { date: "2026-12-03", text: "kept" }] })).toEqual([{ date: "2026-12-03", text: "kept" }]);
    expect(toldRunsOf({})).toEqual([]);
    expect(toldRunsOf({ toldRuns: "Wed" })).toEqual([]);
  });

  it("give the words for a day, and none for a day they were not told for", () => {
    const runs = [{ date: "2026-12-02", text: "2 km easy" }, { date: "2026-12-05", text: "9 km" }];
    expect(toldRunOn(runs, "2026-12-05")).toBe("9 km");
    expect(toldRunOn(runs, "2026-12-03")).toBeNull();
    expect(toldRunOn([], "2026-12-05")).toBeNull();
  });
});