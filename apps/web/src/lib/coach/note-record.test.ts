import { describe, expect, it } from "vitest";
import { parseStoredNote, type StoredNote } from "./coach-state";
import { isRecordDay, recordEndsOf, unseenWeekLine } from "./note-record";

describe("where a weekly note says the watch's record ended", () => {
  it("reads back the day from the line the generator writes, for any week and any day", () => {
    for (const [week, end] of [["2026-11-30", "2026-12-03"], ["2027-01-18", "2027-01-21"], ["2028-02-28", "2028-03-01"]] as const) {
      expect(recordEndsOf({ lived: [unseenWeekLine(week, end)] })).toBe(end);
    }
  });

  it("reads the day from a line kept by an earlier version, word for word", () => {
    const kept = "Week of 2026-11-30: the watch's record ends on 2026-12-03, so what they did in it is not known.";
    expect(unseenWeekLine("2026-11-30", "2026-12-03")).toBe(kept);
    expect(recordEndsOf({ lived: ["Strength: 90 of 120 planned minutes.", kept] })).toBe("2026-12-03");
  });

  it("takes the day the note carries before the lines, and the latest of several lines", () => {
    expect(recordEndsOf({ recordEnds: "2026-12-05", lived: [unseenWeekLine("2026-11-30", "2026-12-03")] })).toBe("2026-12-05");
    expect(recordEndsOf({ lived: [unseenWeekLine("2026-11-23", "2026-12-03"), unseenWeekLine("2026-11-30", "2026-12-03")] })).toBe("2026-12-03");
    expect(recordEndsOf({ lived: [unseenWeekLine("2026-11-23", "2026-12-01"), unseenWeekLine("2026-11-30", "2026-12-03")] })).toBe("2026-12-03");
  });

  it("finds no day in a note that names none, or in a day that is not one", () => {
    expect(recordEndsOf({ lived: [] })).toBeNull();
    expect(recordEndsOf({ lived: ["Strength: 90 of 120 planned minutes."] })).toBeNull();
    expect(recordEndsOf({ lived: ["Week of 2026-11-30: the watch's record ends on 3 December, so what they did in it is not known."] })).toBeNull();
    expect(recordEndsOf({ recordEnds: "3 December", lived: [] })).toBeNull();
    expect(isRecordDay("2026-12-03")).toBe(true);
    expect(isRecordDay("2026-12-3")).toBe(false);
    expect(isRecordDay(20261203)).toBe(false);
  });

  it("is kept on a stored note when it is a day, and dropped when it is not, and an old note without it stays valid", () => {
    const stored = { asOf: "2026-12-05", roadmap: { from: "a", to: "b" }, lived: [], ahead: [], summary: "S.", questions: [], suggestion: null, numbersNotGiven: [] };
    expect((parseStoredNote({ ...stored, recordEnds: "2026-12-03" }) as StoredNote).recordEnds).toBe("2026-12-03");
    expect(parseStoredNote({ ...stored, recordEnds: "soon" })).not.toHaveProperty("recordEnds");
    const old = parseStoredNote(stored);
    expect(old).not.toBeNull();
    expect(old).not.toHaveProperty("recordEnds");
  });
});
