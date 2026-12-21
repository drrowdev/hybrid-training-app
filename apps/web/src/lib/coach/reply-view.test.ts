import { describe, expect, it } from "vitest";
import type { AheadWeekInput } from "@/components/coach/coach-view";
import type { Considered } from "./reply";
import { coachLabels } from "./labels";
import { NOT_HELD } from "./reply";
import { previewRecordOf, previewViewOf, readingLines, tellLine, tellLines } from "./reply-view";
import type { Tell } from "./tell";

const day = (ymd: string) => `d:${ymd.slice(5)}`;
const week = (weekStart: string, was: number | null, total: number): AheadWeekInput => ({ weekStart, kind: "build", total, was, minutes: { run: total } });
const considered = (over: Partial<Considered> = {}): Considered => ({
  basis: "b", taken: [], refused: [], effect: "revision", blocked: null, warnings: [], effects: [], told: {}, revised: null, ahead: [], redraw: false, reasons: [], scope: null, digest: null, ...over,
});

describe("what a change says to the athlete", () => {
  const says = (tell: Tell) => tellLine(tell, day);

  it("is in their words and date format, never a raw key, slug or ISO date", () => {
    const lines = [
      says({ kind: "unavailable", modality: "strength", from: "2027-12-07", until: "2027-12-13" }),
      says({ kind: "unavailable", from: "2027-12-07", until: "2027-12-07" }),
      says({ kind: "avoid", label: "burpees", slugs: ["burpee"], patterns: ["jump"], from: "2027-12-01", until: "2027-12-31" }),
      says({ kind: "session-limit", modality: "bike", maxMinutes: 90, days: ["Mon", "Tue", "Wed", "Thu", "Fri"] }),
      says({ kind: "build-to", date: "2027-07-09", level: "minimum" }),
      says({ kind: "add-event", name: "300 km ride", date: "2027-07-09" }),
    ];
    expect(lines).toEqual([
      "No strength d:12-07 to d:12-13",
      "No training d:12-07",
      "No burpees from d:12-01 until d:12-31",
      "Cycling sessions at most 90 min on Mon, Tue, Wed, Thu, Fri",
      "Build towards the least for the event on d:07-09",
      "Add 300 km ride on d:07-09",
    ]);
    for (const line of lines) expect(line).not.toMatch(/\d{4}-\d{2}-\d{2}|burpee\b|jump/);
  });

  it("says a changed event as a move, a rename or a priority, each part in its own words and joined with a semicolon, and by the day when it has no name", () => {
    const change = (over: Partial<Extract<Tell, { kind: "change-event" }>>): Tell => ({ kind: "change-event", date: "2027-04-16", ...over });
    expect(says(change({ label: "HYROX Open", to: "2027-04-23" }))).toBe("Move HYROX Open from d:04-16 to d:04-23");
    expect(says(change({ label: "HYROX Open", name: "HYROX Singles" }))).toBe("Rename HYROX Open to HYROX Singles");
    expect(says(change({ label: "HYROX Open", priority: "B" }))).toBe("HYROX Open: priority B");
    expect(says(change({ label: "HYROX Open", to: "2027-04-23", name: "Singles", priority: "A" }))).toBe("Move HYROX Open from d:04-16 to d:04-23; Rename HYROX Open to Singles; HYROX Open: priority A");
    expect(says(change({ to: "2027-04-23" }))).toBe("Move the event on d:04-16 from d:04-16 to d:04-23");
    expect(says(change({ name: "Singles" }))).toBe("Rename the event on d:04-16 to Singles");
    expect(says(change({ priority: "C" }))).toBe("The event on d:04-16: priority C");
    for (const line of [says(change({ label: "HYROX Open", to: "2027-04-23" })), says(change({ to: "2027-04-23" }))]) expect(line).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(tellLines(change({ label: "HYROX Open", to: "2027-04-23" }), day)).toEqual(["Move HYROX Open from d:04-16 to d:04-23"]);
  });

  it("names every kind of change", () => {
    const tells: Tell[] = [
      { kind: "remove-event", date: "2027-04-16" }, { kind: "change-event", date: "2027-04-16", to: "2027-04-23" }, { kind: "weekly-hours", hours: 12 }, { kind: "clear-weekly-hours" }, { kind: "build-to", date: "2027-04-16", level: "none" },
      { kind: "clear-limit", modality: "run" }, { kind: "clear-unavailable", modality: "swim", from: "2027-01-01", until: "2027-01-02" }, { kind: "clear-avoid", label: "burpees" }, { kind: "note", text: "Sundays" }, { kind: "runs", runs: [{ date: "2027-01-20", text: "5 km easy" }] },
    ];
    for (const tell of tells) expect(says(tell), tell.kind).toMatch(/\S/);
    expect(says({ kind: "clear-avoid", label: "burpees" })).toBe("Burpees again");
    expect(says({ kind: "note", text: "Sundays" })).toBe("Remember: Sundays");
    // A note the coach wrote from their words may carry dates, which are shown in their format.
    expect(says({ kind: "note", text: "In Lisbon from 2026-12-14 through 2026-12-20" })).toBe("Remember: In Lisbon from d:12-14 through d:12-20");
  });
});

describe("the runs they told", () => {
  const runs: Tell = { kind: "runs", runs: [{ date: "2026-12-02", text: "2 km conversational, 6 \u00d7 400 m repeats" }, { date: "2026-12-05", text: "9 km conversational" }] };

  it("are a line for each run on its day in the athlete's date format, in their words, and no raw date", () => {
    const lines = tellLines(runs, day);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("d:12-02: 2 km conversational, 6 \u00d7 400 m repeats");
    expect(lines[1]).toContain("d:12-05: 9 km conversational");
    for (const line of lines) expect(line).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(readingLines(considered({ effect: "intake", taken: [runs, { kind: "note", text: "Sundays" }] }), [], day).map((line) => line.text)).toEqual([...lines, "Remember: Sundays"]);
    // Any other change is the one line it was.
    expect(tellLines({ kind: "note", text: "Sundays" }, day)).toEqual([tellLine({ kind: "note", text: "Sundays" }, day)]);
  });

  it("are said as one line, with each run on its day and none left out, when the change is shown with why it was refused", () => {
    const line = tellLine(runs, day);
    expect(line).toContain("d:12-02: 2 km conversational, 6 \u00d7 400 m repeats");
    expect(line).toContain("d:12-05: 9 km conversational");
    expect(line).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("are the title of a reading that holds only them, a note's when notes are told with them, and a plan change when anything else is", () => {
    const title = (taken: Tell[]) => previewRecordOf(considered({ effect: "intake", taken }), [], day).title;
    const note: Tell = { kind: "note", text: "Sundays" };
    expect(new Set([title([runs]), title([note]), title([runs, note]), title([runs, { kind: "weekly-hours", hours: 12 }])]).size).toBe(3);
    expect(title([runs, note])).toBe(title([note]));
    expect(title([runs, { kind: "weekly-hours", hours: 12 }])).toBe(title([{ kind: "weekly-hours", hours: 12 }]));
    expect(title([runs])).not.toBe(title([{ kind: "weekly-hours", hours: 12 }]));
  });
});

describe("the lines of a reading", () => {
  it("are what was taken, then what was refused with the reason in the athlete's dates, then what the coach still needs and what to look at", () => {
    const lines = readingLines(
      considered({ taken: [{ kind: "note", text: "Sundays" }], refused: [{ tell: { kind: "unavailable", modality: "swim", from: "2026-01-01", until: "2026-01-02" }, reason: "2026-01-02 has passed." }], warnings: ["The first week changes by -35%."] }),
      ["When does it start?"], day,
    );
    expect(lines).toEqual([
      { tone: "ok", text: "Remember: Sundays" },
      { tone: "warn", text: "No swimming d:01-01 to d:01-02: d:01-02 has passed." },
      { tone: "ask", text: "When does it start?" },
      { tone: "warn", text: "The first week changes by -35%." },
    ]);
  });

  it("show the coach's reasons for a season it drew again and how much it moves, in the athlete's dates, straight after what they told it", () => {
    const lines = readingLines(
      considered({
        taken: [{ kind: "add-event", name: "Ride", date: "2027-09-04" }], reasons: ["I added a build for the ride, resting on the weeks from 2027-06-07.", "The taper stays three weeks."], scope: "13 weeks change, through 2027-09-05.",
        refused: [{ tell: { kind: "weekly-hours", hours: 2 }, reason: "Too few." }], warnings: ["The first week changes by -35%."],
      }),
      ["When is the ride?"], day,
    );
    expect(lines).toEqual([
      { tone: "ok", text: "Add Ride on d:09-04" },
      { tone: "ok", text: "I added a build for the ride, resting on the weeks from d:06-07." },
      { tone: "ok", text: "The taper stays three weeks." },
      { tone: "ok", text: "13 weeks change, through d:09-05." },
      { tone: "warn", text: "At most 2 hours a week: Too few." },
      { tone: "ask", text: "When is the ride?" },
      { tone: "warn", text: "The first week changes by -35%." },
    ]);
    // A reading that did not draw the season again says nothing of one.
    expect(readingLines(considered({ taken: [{ kind: "note", text: "Sundays" }] }), [], day)).toEqual([{ tone: "ok", text: "Remember: Sundays" }]);
  });

  it("show a date the model wrote that is not a day as it was written, in the athlete's own format", () => {
    const { day: real } = coachLabels(null);
    const lines = readingLines(
      considered({ refused: [{ tell: { kind: "unavailable", modality: "swim", from: "2027-12-07", until: "next friday" }, reason: "The dates are given as YYYY-MM-DD." }, { tell: { kind: "build-to", date: "2027-13-01", level: "none" }, reason: "There is no event on 2027-13-01." }] }),
      [], real,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]!.text).toMatch(/^No swimming .*7.* to next friday: The dates are given as YYYY-MM-DD\.$/);
    expect(lines[1]!.text).toBe("No level to build towards for the event on 2027-13-01: There is no event on 2027-13-01.");
  });
});

describe("what a reading shows", () => {
  it("groups saved phase details, dates old and new proposals, and keeps actionable warnings visible (DC-K4)", () => {
    const { day } = coachLabels(null);
    const view = previewViewOf({ title: "Proposed change", blocked: null, ahead: null, fact: null, lines: [
      { tone: "ok", text: "Use Dec 28–Jan 24 to build." },
      { tone: "ok", text: "21 Dec to 27 Dec — Recover. Longest swim: 800 m. cycling: 40 min." },
      { tone: "ok", text: "2026-12-28 to 2027-01-24 — swimming: 90 min." },
      { tone: "warn", text: "26 Apr: cycling 125 min, 150% above the larger of the two weeks before (50); the 15% guideline is a convention with no source." },
      { tone: "warn", text: "11 Jan: 365 min is 1.40 times the mean of the four weeks before (261); the 1.3 guideline reads the four weeks before it, more strictly than the team-sport studies it comes from, which put the week in the four." },
      { tone: "warn", text: "deload is 5.25 h against 6.1 h before it, only 14% lighter; the 15% guideline is a convention with no source." },
      { tone: "warn", text: "First week 200 min against the last weeks 320 min a week (63%). The 70% guideline is a convention with no source." },
      { tone: "warn", text: "2027-01-01: this conflicts with your session limit." },
      { tone: "ask", text: "Can you swim on 2027-01-02?" },
    ] }, "open", day);
    expect(view.lines.map((line) => line.text)).toEqual(["Use 28.12.–24.1. to build.", "1.1.2027: this conflicts with your session limit.", "Can you swim on 2.1.2027?"]);
    expect(view.phaseChanges).toEqual([
      { label: "21.12.–27.12.", objective: "Recover.", targets: ["Longest swim: 800 m.", "cycling: 40 min."] },
      { label: "28.12.2026–24.1.2027", objective: "", targets: ["swimming: 90 min."] },
    ]);
  });
  const ahead = [week("2027-12-06", 445, 295), week("2027-12-13", 400, 395), week("2027-12-20", 300, 300), week("2027-12-27", null, 250)];

  it("is a plan change with the weeks and the one that changes most", () => {
    const record = previewRecordOf(considered({ taken: [{ kind: "weekly-hours", hours: 8 }], ahead }), [], day);
    expect(record).toMatchObject({ title: "Plan change", blocked: null, ahead, fact: { label: "Week of d:12-06", value: "445 \u2192 295 min" } });
  });

  it("is a note when every change is a note, and has no figure when no week changes", () => {
    const record = previewRecordOf(considered({ taken: [{ kind: "note", text: "a" }, { kind: "note", text: "b" }], effect: "intake" }), [], day);
    expect(record).toMatchObject({ title: "Note", ahead: null, fact: null });
    expect(previewRecordOf(considered({ taken: [{ kind: "note", text: "a" }, { kind: "weekly-hours", hours: 9 }] }), [], day).title).toBe("Plan change");
  });

  it("says it cannot be applied yet, and why, when the season cannot take it", () => {
    const record = previewRecordOf(considered({ taken: [{ kind: "remove-event", date: "2027-04-16" }], effect: "blocked", blocked: NOT_HELD }), [], day);
    expect(record).toMatchObject({ title: "Can't apply yet", blocked: NOT_HELD, ahead: null });
  });

  it("is drawn with the weeks from their minutes and the status it has", () => {
    const record = previewRecordOf(considered({ taken: [{ kind: "weekly-hours", hours: 8 }], ahead }), [], day);
    const view = previewViewOf(record, "open", day);
    expect(view.status).toBe("open");
    expect(view.ahead?.weeks).toHaveLength(4);
    expect(previewViewOf({ ...record, ahead: null }, "applied", day)).toMatchObject({ status: "applied", ahead: null });
  });

  it("can be put back only once it is applied, and only when it was asked to be offered", () => {
    const record = previewRecordOf(considered({ taken: [{ kind: "weekly-hours", hours: 8 }], ahead }), [], day);
    expect(previewViewOf(record, "applied", day, true).undoable).toBe(true);
    for (const shown of [previewViewOf(record, "applied", day), previewViewOf(record, "applied", day, false), previewViewOf(record, "open", day, true), previewViewOf(record, "dismissed", day, true), previewViewOf(record, "undone", day, true)]) {
      expect(shown).not.toHaveProperty("undoable");
    }
  });
});
