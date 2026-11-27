import { describe, expect, it } from "vitest";
import {
  aheadCaption,
  aheadView,
  deltaOf,
  failureText,
  formatSpend,
  lastWeekView,
  applyOutcomeOf,
  outcomeOf,
  replyOutcomeOf,
  questionCount,
  revealMs,
  seasonPath,
  seasonView,
  spendPct,
  splitWords,
  weekLayoutView,
  weekOutcomeOf,
  type SeasonInput,
} from "./coach-view";
import type { WeekLayout } from "@/lib/coach/week-layout";

const day = (ymd: string) => ymd.slice(5);

describe("lastWeekView", () => {
  it("draws every modality on one scale, in a fixed order", () => {
    const view = lastWeekView([
      { modality: "swim", did: 50, planned: 100 },
      { modality: "strength", did: 200, planned: 100 },
    ])!;
    expect(view.rows.map((row) => row.modality)).toEqual(["strength", "swim"]);
    expect(view.rows[0]).toMatchObject({ didPct: 100, plannedPct: 50 });
    expect(view.rows[1]).toMatchObject({ didPct: 25, plannedPct: 50 });
    expect(view).toMatchObject({ did: 250, planned: 200 });
  });

  it("leaves out a modality with no minutes either way, and is null when nothing is left", () => {
    expect(lastWeekView([{ modality: "bike", did: 0, planned: 0 }, { modality: "run", did: 0, planned: 40 }])!.rows.map((row) => row.modality)).toEqual(["run"]);
    expect(lastWeekView([{ modality: "bike", did: 0, planned: 0 }])).toBeNull();
    expect(lastWeekView([])).toBeNull();
  });
});

describe("deltaOf", () => {
  it("writes the change from what the week was", () => {
    expect(deltaOf(495, 400)).toEqual({ label: "+95", tone: "up" });
    expect(deltaOf(445, 485)).toEqual({ label: "\u221240", tone: "down" });
    expect(deltaOf(360, 360)).toEqual({ label: "±0", tone: "same" });
  });

  it("says nothing for a week that was not in the earlier plan", () => {
    expect(deltaOf(300, null)).toBeNull();
  });
});

describe("aheadView", () => {
  const weeks = [
    { weekStart: "2026-11-30", kind: "build" as const, total: 200, was: 100, minutes: { strength: 150, swim: 50 } },
    { weekStart: "2026-12-07", kind: "taper" as const, total: 100, was: null, minutes: { strength: 100 } },
  ];

  it("puts the bars and the outline of the week before on one scale", () => {
    const view = aheadView(weeks, day)!;
    expect(view.weeks[0]).toMatchObject({ heightPct: 100, wasPct: 50, dateLabel: "11-30", kindLabel: "Build", delta: { label: "+100", tone: "up" } });
    expect(view.weeks[1]).toMatchObject({ heightPct: 50, wasPct: null, delta: null });
  });

  it("scales to the week before when that was the larger", () => {
    const view = aheadView([{ ...weeks[0]!, total: 100, was: 400 }], day)!;
    expect(view.weeks[0]).toMatchObject({ heightPct: 25, wasPct: 100 });
  });

  it("splits a bar by modality and lists only the modalities that appear", () => {
    const view = aheadView(weeks, day)!;
    expect(view.weeks[0]!.segments).toEqual([
      { modality: "strength", label: "Strength", minutes: 150, sharePct: 75 },
      { modality: "swim", label: "Swimming", minutes: 50, sharePct: 25 },
    ]);
    expect(view.legend.map((entry) => entry.modality)).toEqual(["strength", "swim"]);
  });

  it("is null with no weeks", () => {
    expect(aheadView([], day)).toBeNull();
  });
});

describe("aheadCaption", () => {
  it("names the number of weeks", () => {
    expect(aheadCaption(4)).toBe("Next four weeks");
    expect(aheadCaption(1)).toBe("Next week");
    expect(aheadCaption(9)).toBe("Next 9 weeks");
  });
});

describe("seasonPath", () => {
  it("is empty with no weeks, and closes the fill to the base", () => {
    expect(seasonPath([])).toEqual({ line: "", fill: "" });
    expect(seasonPath([300, 400]).fill.endsWith("L320,92 L0,92 Z")).toBe(true);
  });

  it("moves when one week's total moves", () => {
    expect(seasonPath([300, 400, 300]).line).not.toBe(seasonPath([300, 250, 300]).line);
  });
});

describe("seasonView", () => {
  const weeks = Array.from({ length: 8 }, (_, i) => ({ weekStart: new Date(Date.UTC(2026, 11, 7 + i * 7)).toISOString().slice(0, 10), total: 300 + i * 10 }));
  const input: SeasonInput = {
    weeks,
    phases: [
      { role: "build", from: "2026-12-07", until: "2026-12-28", objective: "Raise time." },
      { role: "taper", from: "2027-01-04", until: "2027-01-11", objective: "Cut volume." },
    ],
    events: [{ name: "Race", date: "2027-01-11" }],
    today: "2026-12-09",
  };

  it("groups weeks into the phases that hold them, and shows weeks no phase holds as a gap", () => {
    const view = seasonView(input, day)!;
    expect(view.bands.map((band) => [band.kind, band.weeks])).toEqual([["build", 4], ["taper", 2], [null, 2]]);
    expect(view.bands[0]).toMatchObject({ objective: "Raise time.", fromLabel: "12-07", untilLabel: "01-03" });
    expect(view.legend).toEqual(["build", "taper"]);
  });

  it("calls the phase today is in Now, and the first phase Next when today is before the season", () => {
    const now = seasonView(input, day)!;
    expect(now.bands[0]!.lead).toBe("Now");
    expect(now.firstBand).toBe(0);
    const before = seasonView({ ...input, today: "2026-12-01" }, day)!;
    expect(before.bands[0]!.lead).toBe("Next");
    expect(before.nowAt).toBe(0);
  });

  it("puts today and the events at their place along the weeks, and drops an event outside them", () => {
    const view = seasonView({ ...input, events: [{ name: "Race", date: "2027-01-11" }, { name: "Far", date: "2030-01-01" }] }, day)!;
    expect(view.nowAt).toBeCloseTo((0 + 2 / 7) / 8, 2);
    expect(view.events.map((event) => event.name)).toEqual(["Race"]);
    expect(view.events[0]!.at).toBeCloseTo((5 + 0 / 7) / 8, 2);
  });

  it("puts an event whose label would sit on the one before it on another row, and back on the first row once it is free", () => {
    const named = (events: { name: string; date: string }[]) => seasonView({ ...input, events }, day)!.events.map((event) => event.lane);
    // 12-14 and 12-17 are three days apart: their labels overlap.
    expect(named([{ name: "Hybrid race", date: "2026-12-14" }, { name: "Century ride", date: "2026-12-17" }, { name: "Long race", date: "2027-01-25" }])).toEqual([0, 1, 0]);
    // Far apart, every label has the first row.
    expect(named([{ name: "Hybrid race", date: "2026-12-14" }, { name: "Long race", date: "2027-01-25" }])).toEqual([0, 0]);
  });

  it("uses a third row when three labels overlap", () => {
    const lanes = seasonView({ ...input, events: [{ name: "Hybrid race", date: "2026-12-14" }, { name: "Century ride", date: "2026-12-17" }, { name: "Long race", date: "2026-12-20" }] }, day)!.events.map((event) => event.lane);
    expect(lanes).toEqual([0, 1, 2]);
  });

  it("judges whether labels overlap by how long they are", () => {
    const lanes = (a: string, b: string) => seasonView({ ...input, events: [{ name: a, date: "2026-12-14" }, { name: b, date: "2026-12-25" }] }, day)!.events.map((event) => event.lane);
    expect(lanes("A", "B")).toEqual([0, 0]);
    expect(lanes("Hybrid race", "Century ride")).toEqual([0, 1]);
  });

  it("is null with no weeks", () => {
    expect(seasonView({ ...input, weeks: [] }, day)).toBeNull();
  });
});

describe("small helpers", () => {
  it("formats spend and its share of the limit", () => {
    expect(formatSpend(0.64, 5)).toBe("$0.64 of $5");
    expect(formatSpend(1, 2.5)).toBe("$1.00 of $2.50");
    expect(spendPct(1, 4)).toBe(25);
    expect(spendPct(9, 4)).toBe(100);
    expect(spendPct(1, 0)).toBe(100);
  });

  it("counts questions", () => {
    expect(questionCount(1)).toBe("1 question");
    expect(questionCount(3)).toBe("3 questions");
  });

  it("splits a note into words and caps how long it takes to appear", () => {
    expect(splitWords("  one  two\nthree ")).toEqual(["one", "two", "three"]);
    expect(revealMs(10)).toBe(660);
    expect(revealMs(500)).toBe(3200);
  });
});

describe("failureText", () => {
  it("names what happened for the failures it knows and keeps the rest to one line", () => {
    expect(failureText("over_budget", "1 Dec")).toBe("Monthly limit reached. Notes resume 1 Dec.");
    expect(failureText("timeout", "x")).toBe("That took too long. Try again.");
    expect(failureText("not_read", "x")).toBe("Couldn't read the reply. Try again.");
    expect(failureText("not_kept", "x")).toBe("Couldn't save the note. Try again.");
    expect(failureText("something", "x")).toBe("Couldn't write the note. Try again.");
    expect(failureText(null, "x")).toBe("Couldn't write the note. Try again.");
  });
});

describe("what the page does with the answer to a request for a note", () => {
  const out = (status: number, body: unknown) => outcomeOf(status, body, "1 Dec");
  const warn = (text: string) => ({ refresh: false, notice: { tone: "warn", text } });

  it("shows a note that was written, and a run another request has going", () => {
    expect(out(200, { kind: "written" })).toEqual({ refresh: true, notice: null });
    expect(out(200, { kind: "already", status: "running" })).toEqual({ refresh: true, notice: null });
    expect(out(200, { kind: "stopped", reason: "not_shared" })).toEqual({ refresh: true, notice: null });
  });

  it("says there is nothing new, in the same words, when the day has its note or the week has been carried forward", () => {
    const plain = { refresh: false, notice: { tone: "plain", text: "Nothing new since the last note." } };
    expect(out(200, { kind: "already", status: "done" })).toEqual(plain);
    expect(out(200, { kind: "nothing_new" })).toEqual(plain);
  });

  it("says, when no week is over yet, which day the next note is ready", () => {
    expect(out(200, { kind: "nothing_new", readyOn: "Sun 6 Dec" })).toEqual({ refresh: false, notice: { tone: "plain", text: "The week isn't over yet. The next note is ready Sun 6 Dec." } });
    // A note already written for the day is not that.
    expect(out(200, { kind: "already", status: "done", readyOn: "Sun 6 Dec" }).notice?.text).toBe("Nothing new since the last note.");
    expect(out(200, { kind: "nothing_new", readyOn: 3 }).notice?.text).toBe("Nothing new since the last note.");
  });

  it("says in one line what came of a failure, by its code", () => {
    expect(out(200, { kind: "failed", code: "over_budget" })).toEqual(warn("Monthly limit reached. Notes resume 1 Dec."));
    expect(out(200, { kind: "failed", code: "timeout" })).toEqual(warn("That took too long. Try again."));
    expect(out(200, { kind: "failed" })).toEqual(warn("Couldn't write the note. Try again."));
    expect(out(200, { kind: "stopped", reason: "carry_forward" })).toEqual(warn("The season needs to be redrawn first."));
    expect(out(200, { kind: "stopped", reason: "no_roadmap" })).toEqual(warn("There's no season to write from yet."));
    expect(out(200, { kind: "stopped", reason: "data_not_fresh", code: "rate_limited" })).toEqual(warn("Couldn't update from Garmin. Try again later."));
    expect(out(200, { kind: "failed", code: "state_changed" })).toEqual(warn("The plan changed while the note was being written. Try again."));
    expect(out(503, { kind: "not_set_up" })).toEqual(warn("The coach isn't connected."));
    expect(out(404, { kind: "no_coach" })).toEqual(warn("There's no coach here."));
  });

  it("says to sign in again for a signed-out answer, and keeps an answer it cannot read to one line", () => {
    expect(out(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    expect(out(500, null)).toEqual(warn("Couldn't write the note. Try again."));
    expect(out(200, "garbage")).toEqual(warn("Couldn't write the note. Try again."));
    expect(out(200, { kind: "surprise" })).toEqual(warn("Couldn't write the note. Try again."));
  });
});

describe("what the page does with the answer to a reply", () => {
  const out = (status: number, body: unknown) => replyOutcomeOf(status, body, "1 Dec");
  const warn = (text: string) => ({ sent: false, notice: { tone: "warn", text } });

  it("shows what the server kept when the reply was read, whether it holds a change or none", () => {
    for (const kind of ["previewed", "nothing"]) expect(out(200, { kind })).toEqual({ sent: true, notice: null });
    expect(out(200, { kind: "stopped", reason: "not_shared" })).toEqual({ sent: true, notice: null });
  });

  it("says in one line why it was not sent, and sends the words back to the field", () => {
    expect(out(200, { kind: "failed", code: "over_budget" })).toEqual(warn("Monthly limit reached. Replies resume 1 Dec."));
    expect(out(200, { kind: "failed", code: "timeout" })).toEqual(warn("That took too long. Try again."));
    expect(out(200, { kind: "failed", code: "not_read" })).toEqual(warn("Couldn't read that. Try again."));
    expect(out(503, { kind: "failed", code: "not_kept" })).toEqual(warn("Couldn't save that. Try again."));
    expect(out(503, { kind: "failed", code: "export" })).toEqual(warn("Couldn't read your training. Try again."));
    expect(out(200, { kind: "stopped", reason: "no_roadmap" })).toEqual(warn("There's no season to reply to yet."));
    expect(out(200, { kind: "stopped", reason: "no_history" })).toEqual(warn("There isn't enough training recorded to reply from yet."));
    expect(out(200, { kind: "stopped", reason: "week_gone_by" })).toEqual(warn("A week has gone by since the last note. Write this week's note first."));
    expect(out(503, { kind: "not_set_up" })).toEqual(warn("The coach isn't connected."));
    expect(out(404, { kind: "no_coach" })).toEqual(warn("There's no coach here."));
    expect(out(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    for (const answer of [null, "x", { kind: "surprise" }, { kind: "invalid" }]) expect(out(500, answer)).toEqual(warn("Couldn't send that. Try again."));
  });
});

describe("what the page does with the answer to a request to lay out the week", () => {
  const out = (status: number, body: unknown) => weekOutcomeOf(status, body, "1 Dec");

  it("shows what the server kept when a layout was made or was already there, and when the athlete has not chosen to share", () => {
    for (const body of [{ kind: "made" }, { kind: "already", status: "pending" }, { kind: "stopped", reason: "not_shared" }]) expect(out(200, body), JSON.stringify(body)).toEqual({ refresh: true, notice: null });
  });

  it("says in one line, with a way forward, what came of a failure, and leaves the page as it was", () => {
    const failed = out(200, { kind: "failed" });
    expect(failed).toEqual({ refresh: false, notice: { tone: "warn", text: "Couldn't plan the week. Try again." } });
    // A layout that was refused, one that could not be read and one that could not be kept are the same line to the athlete.
    for (const body of [{ kind: "refused" }, { kind: "failed", code: "not_read" }, { kind: "failed", code: "state_changed" }, { kind: "failed", code: "error" }, { kind: "stopped", reason: "carry_forward" }, { kind: "surprise" }, null, "garbage"]) {
      expect(out(200, body), JSON.stringify(body)).toEqual(failed);
    }
    expect(out(500, null)).toEqual(failed);
  });

  it("names the limit and the day it lifts, a call that took too long, and Garmin not being up to date, apart from the rest", () => {
    expect(out(200, { kind: "failed", code: "over_budget" }).notice).toMatchObject({ tone: "warn", text: expect.stringContaining("1 Dec") });
    for (const body of [{ kind: "failed", code: "timeout" }, { kind: "stopped", reason: "data_not_fresh", code: "rate_limited" }, { kind: "stopped", reason: "no_roadmap" }, { kind: "not_set_up" }, { kind: "no_coach" }]) {
      const outcome = out(200, body);
      expect(outcome.refresh, JSON.stringify(body)).toBe(false);
      expect(outcome.notice?.tone).toBe("warn");
      expect(outcome.notice?.text).not.toBe(out(200, { kind: "failed" }).notice?.text);
    }
  });

  it("says to sign in again for a signed-out answer, and says plainly that there is no week to lay out, and shows the page for it", () => {
    expect(out(401, { kind: "signed_out" })).toEqual({ refresh: false, notice: { tone: "warn", text: "Sign in again." } });
    expect(out(200, { kind: "nothing_new" })).toMatchObject({ refresh: true, notice: { tone: "plain" } });
  });
});

describe("the week laid out as the card shows it", () => {
  const layout: WeekLayout = {
    weekStart: "2027-01-18", reasons: ["One.", "Two.", "Three."],
    days: {
      Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate", note: "Heavy." }], Tue: [], Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "easy", held: true }],
      Thu: [{ modality: "swim", title: "Swim", minutes: 30, intensity: "easy" }, { modality: "mobility", title: "Mobility", minutes: 20, intensity: "easy" }], Fri: [], Sat: [], Sun: [],
    },
  };
  const view = (status: "open" | "accepted" | "dismissed" = "open") => weekLayoutView(layout, { warnings: ["W."], unmatched: ["40"] }, status, day);

  it("is the seven days in order, each with its date in the athlete's format, and the days with nothing in them kept", () => {
    expect(view().days.map((entry) => [entry.day, entry.dateLabel, entry.sessions.length])).toEqual([["Mon", "01-18", 1], ["Tue", "01-19", 0], ["Wed", "01-20", 1], ["Thu", "01-21", 2], ["Fri", "01-22", 0], ["Sat", "01-23", 0], ["Sun", "01-24", 0]]);
    expect(view().title).toBe("Week of 01-18");
  });

  it("carries each session's kind, its label, minutes, hardness, whether someone else sets it and its note, and the week's minutes", () => {
    expect(view().days[0]!.sessions[0]).toEqual({ modality: "strength", label: "Strength", title: "Lift", minutes: 60, intensity: "moderate", held: false, note: "Heavy." });
    expect(view().days[2]!.sessions[0]).toMatchObject({ held: true, note: null });
    expect(view().total).toBe(155);
  });

  it("shows the coach's reasons as they are kept, and all of what the conventions said, the figures not matched and the status it is given", () => {
    expect(view().reasons).toEqual(["One.", "Two.", "Three."]);
    expect(view().warnings).toEqual(["W."]);
    expect(view().unmatched).toEqual(["40"]);
    expect(view("accepted").status).toBe("accepted");
    expect(view("dismissed").status).toBe("dismissed");
  });
});

describe("what the page does with the answer to applying a change", () => {
  const apply = (status: number, body: unknown) => applyOutcomeOf(status, body);

  it("says Applied only when it was, and otherwise shows what the server kept", () => {
    expect(apply(200, { kind: "applied" })).toEqual({ applied: true, notice: null });
    for (const kind of ["stale", "decided", "gone"]) expect(apply(200, { kind }), kind).toEqual({ applied: false, notice: null });
    expect(apply(200, { kind: "blocked" })).toEqual({ applied: false, notice: null });
  });

  it("says in one line when it could not be applied", () => {
    const warn = (text: string) => ({ applied: false, notice: { tone: "warn", text } });
    expect(apply(503, { kind: "failed", code: "export" })).toEqual(warn("Couldn't read your training. Try again."));
    expect(apply(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    expect(apply(200, { kind: "blocked", reason: "A week has gone by since the last note. Write this week's note first." })).toEqual(warn("A week has gone by since the last note. Write this week's note first."));
    for (const answer of [null, "x", { kind: "surprise" }]) expect(apply(500, answer)).toEqual(warn("Couldn't apply that. Try again."));
  });
});
