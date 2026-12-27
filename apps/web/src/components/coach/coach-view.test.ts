import { describe, expect, it } from "vitest";
import {
  aheadCaption,
  changeCaption,
  outlineCaption,
  aheadView,
  deltaOf,
  effortOutcomeOf,
  effortRequestOf,
  effortView,
  failureText,
  formatSpend,
  lastWeekView,
  applyOutcomeOf,
  changeOutcomeOf,
  outcomeOf,
  replyOutcomeOf,
  questionCount,
  revealMs,
  seasonView,
  spendPct,
  splitWords,
  swimAskView,
  swimAnswerOutcomeOf,
  swimFirstOf,
  planTheWeek,
  sendCoachCommand,
  swimOutcomeOf,
  swimPlanView,
  swimProgressionOutcomeOf,
  swimProgressionRequestOf,
  swimProgressionView,
  swimResultOutcomeOf,
  swimResultView,
  detailKeysOf,
  distanceText,
  durationText,
  partRowsOf,
  sectionsOf,
  toggleAll,
  toggleKey,
  undoOutcomeOf,
  editOutcomeOf,
  rpeText,
  setsText,
  workoutLogView,
  weekLayoutView,
  weekOutcomeOf,
  weekWhyOf,
  type MovementRowView,
  type PartRowView,
  type SeasonInput,
} from "./coach-view";
type MovementRowViewRole = MovementRowView["role"];
import type { WeekLayout } from "@/lib/coach/week-layout";
import type { KeptWhy } from "@/lib/coach/week-account";
import type { CoachPart } from "@/lib/coach/session-parts";
import type { DoneSession } from "@/lib/coach/done-before";
import { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "@/lib/coach/swim-questions";
import type { StoredSwimPlan } from "@/lib/coach/reply-store";
import type { EffortAsk } from "@/lib/coach/effort-ask";
import type { Block } from "@/lib/coach/block";
import type { SwimProgressionFacts } from "@/lib/coach/swim-progression";
import type { SwimProposalReason } from "@hta/domain";
import { WEEK_GONE_BY } from "@/lib/coach/reply-text";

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

  it("draws the weeks marked as an outline as bands of the same kind of week, with no minutes, and not as bars or in the scale", () => {
    const far = (index: number, kind: "taper" | "recovery" | "return" | "build") => ({ weekStart: new Date(Date.UTC(2027, 6, 5 + index * 7)).toISOString().slice(0, 10), kind, total: 900, was: null, minutes: { bike: 900 }, outline: true as const });
    const view = aheadView([...weeks, far(0, "taper"), far(1, "recovery"), far(2, "return"), far(3, "return"), far(4, "build")], day)!;
    // The bars are the two near weeks, on a scale that the far weeks' minutes do not move.
    expect(view.weeks).toHaveLength(2);
    expect(view.weeks[0]).toMatchObject({ heightPct: 100 });
    expect(view.outline).toEqual({
      bands: [
        { key: "2027-07-05", kind: "taper", kindLabel: "Taper", weeks: 1, fromLabel: "07-05" },
        { key: "2027-07-12", kind: "recovery", kindLabel: "Recovery", weeks: 1, fromLabel: "07-12" },
        { key: "2027-07-19", kind: "return", kindLabel: "Return", weeks: 2, fromLabel: "07-19" },
        { key: "2027-08-02", kind: "build", kindLabel: "Build", weeks: 1, fromLabel: "08-02" },
      ],
      kinds: [{ kind: "taper", label: "Taper" }, { kind: "recovery", label: "Recovery" }, { kind: "return", label: "Return" }, { kind: "build", label: "Build" }],
      weeks: 5, fromLabel: "07-05", untilLabel: "08-08",
    });
    expect(aheadView(weeks, day)!.outline).toBeNull();
    // A change that starts after the block has an outline and no bars.
    expect(aheadView([far(0, "build")], day)).toMatchObject({ weeks: [], legend: [], outline: { weeks: 1 } });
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

describe("changeCaption and outlineCaption", () => {
  const stretch = (count: number) => aheadView(Array.from({ length: count }, (_, index) => ({ weekStart: new Date(Date.UTC(2027, 6, 5 + index * 7)).toISOString().slice(0, 10), kind: "build" as const, total: 300, was: null, minutes: { run: 300 } })), day)!;

  it("says where the bars of a change begin, and never that they are the next weeks", () => {
    expect(changeCaption(stretch(4))).toBe("Four weeks from 07-05");
    expect(changeCaption(stretch(1))).toBe("Week of 07-05");
    expect(changeCaption(stretch(6))).toBe("Six weeks from 07-05");
  });

  it("says where an outline runs from and to, to the end of its last week", () => {
    const outline = aheadView(Array.from({ length: 10 }, (_, index) => ({ weekStart: new Date(Date.UTC(2027, 6, 5 + index * 7)).toISOString().slice(0, 10), kind: "build" as const, total: 300, was: null, minutes: { run: 300 }, outline: true as const })), day)!.outline!;
    expect(outlineCaption(outline)).toBe("Outline, 07-05 to 09-12");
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
    expect(failureText("over_budget", "1 Dec")).toContain("1 Dec");
    expect(failureText("timeout", "x")).toBe("That took too long. Try again.");
    expect(failureText("not_read", "x")).toBe("Couldn't read the reply. Try again.");
    expect(failureText("not_kept", "x")).not.toBe(failureText(null, "x"));
    expect(failureText("something", "x")).toBe(failureText(null, "x"));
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

  it("refreshes silently if the review finished elsewhere", () => {
    const plain = { refresh: true, notice: null };
    expect(out(200, { kind: "already", status: "done" })).toEqual(plain);
    expect(out(200, { kind: "nothing_new" })).toEqual(plain);
  });

  it("does not prompt the athlete to write a future review", () => {
    expect(out(200, { kind: "nothing_new", readyOn: "Sun 6 Dec" }).notice).toBeNull();
  });

  it("says in one line what came of a failure, by its code", () => {
    expect(out(200, { kind: "failed", code: "over_budget" })).toEqual(warn(failureText("over_budget", "1 Dec")));
    expect(out(200, { kind: "failed", code: "timeout" })).toEqual(warn("That took too long. Try again."));
    expect(out(200, { kind: "failed" })).toEqual(warn(failureText(null, "1 Dec")));
    expect(out(200, { kind: "stopped", reason: "carry_forward" })).toEqual(warn("The season needs to be redrawn first."));
    expect(out(200, { kind: "stopped", reason: "season_over" })).toEqual(warn("There's no event ahead to plan towards."));
    expect(out(200, { kind: "stopped", reason: "no_roadmap" })).toEqual(warn("There's no season to write from yet."));
    expect(out(200, { kind: "stopped", reason: "data_not_fresh", code: "rate_limited" })).toEqual(warn("Couldn't update from Garmin. Try again later."));
    expect(out(200, { kind: "failed", code: "state_changed" })).toEqual(warn(failureText("state_changed", "1 Dec")));
    expect(out(503, { kind: "not_set_up" })).toEqual(warn("The coach isn't connected."));
    expect(out(404, { kind: "no_coach" })).toEqual(warn("There's no coach here."));
  });

  it("says to sign in again for a signed-out answer, and keeps an answer it cannot read to one line", () => {
    expect(out(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    expect(out(500, null)).toEqual(warn(failureText(null, "1 Dec")));
    expect(out(200, "garbage")).toEqual(warn(failureText(null, "1 Dec")));
    expect(out(200, { kind: "surprise" })).toEqual(warn(failureText(null, "1 Dec")));
  });
});

describe("what the page does with the answer to a reply", () => {
  const out = (status: number, body: unknown) => replyOutcomeOf(status, body, "1 Dec");
  const warn = (text: string) => ({ sent: false, notice: { tone: "warn", text } });

  it("shows what the server kept when the reply was read, whether it holds a change or none", () => {
    for (const kind of ["previewed", "nothing"]) expect(out(200, { kind })).toEqual({ sent: true, notice: null });
    expect(out(200, { kind: "stopped", reason: "not_shared" })).toEqual({ sent: true, notice: null });
  });

  it("refreshes saved findings with a warning, but keeps a failed assessment in the composer", () => {
    const failed = { kind: "failed", code: "not_read", issue: "race" };
    expect(out(200, failed)).toMatchObject({ sent: false, notice: { tone: "warn" } });
    expect(out(200, { ...failed, assessmentSaved: true })).toMatchObject({ sent: true, notice: { tone: "warn" } });
    expect(out(200, failed).notice).not.toEqual(out(200, { ...failed, issue: "evidence" }).notice);
    expect(out(200, { kind: "failed", code: "not_read", repairExhausted: true }).notice)
      .not.toEqual(out(200, { kind: "failed", code: "not_read" }).notice);
  });

  it("distinguishes provider limits from unavailable service after findings were saved", () => {
    const notices = ["rate_limited", "context_limit", "output_limit", "strategy_incomplete", "not_read", "unavailable", "connection", "error"].map((code) => {
      const result = out(200, { kind: "failed", code, assessmentSaved: true });
      expect(result.sent).toBe(true);
      expect(result.notice?.tone).toBe("warn");
      return result.notice?.text;
    });
    expect(new Set(notices).size).toBe(notices.length);
  });

  it("says in one line why it was not sent, and sends the words back to the field", () => {
    expect(out(200, { kind: "failed", code: "over_budget" })).toEqual(warn("Monthly limit reached. Replies resume 1 Dec."));
    expect(out(200, { kind: "failed", code: "timeout" })).toEqual(warn("That took too long. Try again."));
    expect(out(200, { kind: "failed", code: "not_read" })).toEqual(warn("Couldn't read that. Try again."));
    expect(out(503, { kind: "failed", code: "not_kept" })).toEqual(warn("Couldn't save that. Try again."));
    expect(out(503, { kind: "failed", code: "export" })).toEqual(warn("Couldn't read your training. Try again."));
    expect(out(200, { kind: "stopped", reason: "no_roadmap" })).toEqual(warn("There's no season to reply to yet."));
    expect(out(200, { kind: "stopped", reason: "no_history" })).toEqual(warn("There isn't enough training recorded to reply from yet."));
    expect(out(200, { kind: "stopped", reason: "week_gone_by" })).toEqual(warn(WEEK_GONE_BY));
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

describe("the swimming plan as the card shows it", () => {
  const plan = (over: Partial<StoredSwimPlan> = {}): StoredSwimPlan => ({
    form: {}, start: "2026-12-01", weekdays: [2, 5], sessionMinutes: 45, weeks: 6, goal: "endurance",
    setup: [], preview: { course: "Endurance", weeks: [], sameDay: [] }, digest: "d", reasons: [], unmatched: [], notes: { absentDates: [], firstWeek: null, repeats: false }, smaller: null, generator: "1", ...over,
  });
  const view = (over: Partial<StoredSwimPlan> = {}, status: "open" | "accepted" | "dismissed" = "open") => swimPlanView(plan(over), status, day);

  it("offers to take the plan back only when it was accepted and can be taken back", () => {
    for (const status of ["open", "accepted", "dismissed"] as const) {
      expect(swimPlanView(plan(), status, day, true).undoable, status).toBe(status === "accepted" ? true : undefined);
      expect(swimPlanView(plan(), status, day)).not.toHaveProperty("undoable");
    }
    expect(swimPlanView(plan(), "accepted", day, false)).not.toHaveProperty("undoable");
  });
  it("says in a line how many weeks and on which days, in the order of the week from Monday", () => {
    expect(view().summary).toBe("6 weeks · Tue, Fri");
    // The days are put in the order of the week whatever order they were kept in, and a Sunday swim is the last of the week.
    expect(view({ weekdays: [5, 2] }).summary).toBe("6 weeks · Tue, Fri");
    expect(view({ weekdays: [6, 0, 3], weeks: 4 }).summary).toBe("4 weeks · Wed, Sat, Sun");
  });

  it("does not promise recurring days when the swim schedule changes or a week is off", () => {
    const swim = { title: "Endurance", total: "1200 m", lines: [] };
    const first = { startDate: "2027-01-18", swims: [{ ...swim, date: "2027-01-19" }] };
    const next = { startDate: "2027-01-25", swims: [{ ...swim, date: "2027-01-29" }] };
    const rest = { startDate: "2027-02-01", swims: [] };
    expect(view({ weeks: 3, preview: { course: "25 m", weeks: [first, next, rest], sameDay: [] } }).summary).toBe("3 weeks · 2 swims");
    expect(view({ weeks: 1, weekdays: [2], preview: { course: "25 m", weeks: [first], sameDay: [] } }).summary).toBe("1 week · Tue");
  });

  it("puts about how long a swim takes beside its day when the coach put a time to it, rounded to five minutes, and nothing when it did not", () => {
    const swim = { date: "2026-12-01", title: "Endurance", lines: [] };
    const out = view({ preview: { course: "x", weeks: [{ startDate: "2026-11-30", swims: [{ ...swim, total: "1325 m", minutes: 38 }, { ...swim, date: "2026-12-04", total: "900 m" }] }], sameDay: [] } });
    expect(out.weeks[0]!.swims.map((entry) => entry.total)).toEqual(["1325 m", "900 m"]);
    expect(out.weeks[0]!.swims[0]!.about).toContain("40 min");
    expect(out.weeks[0]!.swims[1]!.about).toBeNull();
  });

  it("names the weekday of each swim and of what is planned on the same days, and heads each week by its start", () => {
    const swim = { title: "Endurance", total: "1325 m", lines: ["Warm-up: 100 m freestyle"] };
    const out = view({ preview: { course: "x", weeks: [{ startDate: "2026-11-30", swims: [{ date: "2026-12-01", ...swim }, { date: "2026-12-04", ...swim }] }], sameDay: [{ date: "2026-12-01", title: "Mobility" }] } });
    expect(out.weeks).toEqual([{ startLabel: "Week of 11-30", swims: [{ date: "2026-12-01", dateLabel: "Tue 12-01", about: null, ...swim }, { date: "2026-12-04", dateLabel: "Fri 12-04", about: null, ...swim }] }]);
    expect(out.sameDay).toEqual([{ dateLabel: "Tue 12-01", title: "Mobility" }]);
  });

  it("gives each fact its basis, and the athlete's words only where they said it, cut to a line", () => {
    const long = "I can swim at least 100 m with flip turns, though I have never counted how far I get before I stop and rest at the wall.";
    const out = view({ setup: [
      { label: "Pool", value: "25 m", basis: "record" },
      { label: "Without stopping", value: "100 m", basis: "stated", from: "at least 100 m" },
      { label: "Equipment", value: "Fins", basis: "stated", from: long },
      { label: "Strokes", value: "Freestyle", basis: "stated" },
    ] }).facts;
    expect(out.map((fact) => [fact.label, fact.basis])).toEqual([["Pool", "record"], ["Without stopping", "stated"], ["Equipment", "stated"], ["Strokes", "stated"]]);
    expect(out.map((fact) => fact.from === null)).toEqual([true, false, false, true]);
    expect(out[1]!.from).toBe("at least 100 m");
    expect(out[2]!.from!.length).toBeLessThanOrEqual(90);
    expect(out[2]!.from).toMatch(/^I can swim at least 100 m with flip turns.*…$/);
    expect(long.startsWith(out[2]!.from!.slice(0, -1))).toBe(true);
  });

  it("says where the plan swims on days they said they cannot train, with the dates, and keeps to a few dates", () => {
    expect(view().notes).toEqual([]);
    const one = view({ notes: { absentDates: ["2026-12-18"], firstWeek: null, repeats: false } }).notes;
    expect(one).toHaveLength(1);
    expect(one[0]).toContain("Fri 12-18");
    const many = view({ notes: { absentDates: ["2026-12-01", "2026-12-04", "2026-12-08", "2026-12-11", "2026-12-15", "2026-12-18"], firstWeek: null, repeats: false } }).notes;
    expect(many).toHaveLength(1);
    expect(many[0]).toContain("Tue 12-01, Fri 12-04, Tue 12-08, Fri 12-11");
    expect(many[0]).toContain("2 more");
    expect(many[0]).not.toContain("12-15");
  });

  it("says when several of the swims are the same, and says nothing when they are not", () => {
    expect(view({ notes: { absentDates: [], firstWeek: null, repeats: false } }).notes).toEqual([]);
    expect(view({ notes: { absentDates: [], firstWeek: null, repeats: true } }).notes).toHaveLength(1);
  });

  it("says when the first week is more swimming than the athlete's last weeks, with both figures, and nothing when it is not", () => {
    expect(view({ notes: { absentDates: [], firstWeek: null, repeats: false } }).notes).toEqual([]);
    const out = view({ notes: { absentDates: [], firstWeek: { metres: 2300, recentMetres: 1700 }, repeats: false } }).notes;
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("2300 m");
    expect(out[0]).toContain("1700 m");
  });

  it("shows a proposed longest swim that falls short of its season progression with both distances", () => {
    const notes = view({ notes: { absentDates: [], firstWeek: null, repeats: false, roadmapSwimTargetShortfalls: [{ weekStart: "2026-12-01", targetMetres: 2000, proposedMetres: 1750 }] } }).notes;
    expect(notes).toEqual(["Week of 12-01: longest swim is 1750 m; season target is 2000 m."]);
  });

  it("says that the swims are smaller than the athlete's last ones, with both distances", () => {
    expect(view({ smaller: { plannedMetres: 900, recentMetres: 1500 } }).notes).toEqual(["These swims are about 900 m. Your last swims were about 1500 m."]);
  });

  it("says that accepting the plan replaces the swim plan that is over, with the day it ended, and says nothing when it replaces none", () => {
    expect(view().replaces).toBeNull();
    expect(view({ replaces: { endedOn: "2026-11-29" } }).replaces).toBe("Replaces your swim plan that ended 11-29.");
  });

  it("says that accepting the plan replaces the swim plan that is running, with the pool it was written for, and not a day it ended", () => {
    expect(view({ replaces: { endedOn: "2026-12-20", poolM: 50 } }).replaces).toBe("Replaces your swim plan for a 50 m pool.");
    expect(view({ replaces: { endedOn: "2026-12-20", poolM: 22.86 } }).replaces).toBe("Replaces your swim plan for a 25 yd pool.");
  });

  it("carries the reasons, the figures that matched nothing and the status as they are, apart from the plan it was made from", () => {
    const stored = plan({ reasons: ["One.", "Two."], unmatched: ["1500 m"] });
    const out = swimPlanView(stored, "accepted", day);
    expect(out).toMatchObject({ reasons: ["One.", "Two."], unmatched: ["1500 m"], status: "accepted" });
    out.reasons.push("Three.");
    expect(stored.reasons).toEqual(["One.", "Two."]);
  });

  it("gives each question an id of its own, in the order asked, and says which of the form's questions it is", () => {
    expect(swimAskView(["Which days can you swim?", STROKES_QUESTION])).toEqual({
      questions: [{ id: "q0", text: "Which days can you swim?" }, { id: "q1", text: STROKES_QUESTION, field: "strokes" }], status: "open",
    });
    expect(swimAskView([COMFORTABLE_QUESTION, STROKES_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION]).questions.map((question) => question.field)).toEqual(["distance", "strokes", "equipment", "level"]);
  });
});

describe("what the page does with the answer to the form about how they swim", () => {
  it("goes on planning when the answers were kept, and says in a line what stopped it when they were not", () => {
    expect(swimAnswerOutcomeOf(200, { kind: "kept" })).toEqual({ kept: true, notice: null });
    expect(swimAnswerOutcomeOf(401, { kind: "signed_out" })).toEqual({ kept: false, notice: { tone: "warn", text: "Sign in again." } });
    expect(swimAnswerOutcomeOf(404, { kind: "no_coach" })).toEqual({ kept: false, notice: { tone: "warn", text: "There's no coach here." } });
    for (const [status, body] of [[400, { kind: "invalid" }], [200, { kind: "failed" }], [200, { kind: "stopped" }], [500, null]] as const) {
      expect(swimAnswerOutcomeOf(status, body), JSON.stringify(body)).toEqual({ kept: false, notice: { tone: "warn", text: "Couldn't save that. Try again." } });
    }
  });
});

describe("what the page does with the answer to a request for a swimming plan", () => {
  const out = (status: number, body: unknown) => swimOutcomeOf(status, body, "1 Dec");
  const failed = { refresh: false, notice: { tone: "warn", text: "Couldn't plan the swims. Try again." } };

  it("shows what the server kept when a plan was made, questions were asked in place of one, one was already there, and the athlete has not chosen to share", () => {
    for (const body of [{ kind: "made" }, { kind: "asked" }, { kind: "already", status: "pending" }, { kind: "stopped", reason: "not_shared" }]) expect(out(200, body), JSON.stringify(body)).toEqual({ refresh: true, notice: null });
  });

  it("says in a line what stopped it: what the plan needs from the season and the watch, each apart", () => {
    const reasons = ["no_roadmap", "no_season", "no_swim", "no_pool", "too_short", "not_available", "yard_pool", "data_not_fresh"];
    const lines = reasons.map((reason) => out(200, { kind: "stopped", reason }));
    for (const outcome of lines) expect(outcome).toMatchObject({ refresh: false, notice: { tone: "warn" } });
    expect(new Set(lines.map((outcome) => outcome.notice?.text)).size).toBe(reasons.length);
    expect(lines.map((outcome) => outcome.notice?.text)).not.toContain(failed.notice.text);
  });

  it("says plainly that they have a swim plan, and shows the page for it", () => {
    expect(out(200, { kind: "stopped", reason: "has_plan" })).toEqual({ refresh: true, notice: { tone: "plain", text: "You already have a swim plan." } });
  });

  it("names the limit and the day it lifts, and a call that took too long, apart from the rest", () => {
    expect(out(200, { kind: "failed", code: "over_budget" }).notice).toMatchObject({ tone: "warn", text: expect.stringContaining("1 Dec") });
    const slow = out(200, { kind: "failed", code: "timeout" });
    expect(slow.refresh).toBe(false);
    expect(slow.notice?.text).not.toBe(failed.notice.text);
  });

  it("says one line with a way forward for a plan that was refused or could not be kept, and for an answer that cannot be read, and leaves the page as it was", () => {
    for (const body of [{ kind: "failed" }, { kind: "failed", code: "error" }, { kind: "refused" }, { kind: "stopped", reason: "surprise" }, { kind: "surprise" }, null, "garbage"]) {
      expect(out(200, body), JSON.stringify(body)).toEqual(failed);
    }
    expect(out(500, null)).toEqual(failed);
  });

  it("says to sign in again for a signed-out answer, and that the coach is not there when it is not", () => {
    expect(out(401, { kind: "signed_out" })).toEqual({ refresh: false, notice: { tone: "warn", text: "Sign in again." } });
    for (const kind of ["not_set_up", "no_coach"]) expect(out(200, { kind })).toMatchObject({ refresh: false, notice: { tone: "warn" } });
  });
});

describe("what the page does with the swimming plan asked for before the week", () => {
  const first = (status: number, body: unknown) => swimFirstOf(status, body, "1 Dec");

  it("waits for the athlete when the coach asked questions in place of a plan", () => {
    expect(first(200, { kind: "asked" })).toEqual({ next: "wait", notice: { tone: "plain", text: "Answer the swim questions to plan the week." } });
  });

  it("goes on to the week when the plan is made or one is already there, since the plan is the week's, and when none could be made, whatever the reason: a season or a watch without what it needs, a plan refused, a call that failed or took too long", () => {
    const bodies = [
      { kind: "made" }, { kind: "already", status: "pending" },
      ...["no_roadmap", "no_season", "no_swim", "no_pool", "too_short", "not_available", "yard_pool", "has_plan", "not_shared", "data_not_fresh", "surprise"].map((reason) => ({ kind: "stopped", reason })),
      { kind: "refused" }, { kind: "failed" }, { kind: "failed", code: "timeout" }, { kind: "failed", code: "error" }, { kind: "surprise" }, null, "garbage",
    ];
    for (const body of bodies) expect(first(200, body), JSON.stringify(body)).toEqual({ next: "week" });
    expect(first(500, null)).toEqual({ next: "week" });
  });

  it("stops where every request would: signed out, no coach or none connected, and the month's limit, each with its line", () => {
    expect(first(401, { kind: "signed_out" })).toEqual({ next: "stop", notice: { tone: "warn", text: "Sign in again." } });
    expect(first(200, { kind: "not_set_up" })).toEqual({ next: "stop", notice: { tone: "warn", text: "The coach isn't connected." } });
    expect(first(200, { kind: "no_coach" })).toEqual({ next: "stop", notice: { tone: "warn", text: "There's no coach here." } });
    expect(first(200, { kind: "failed", code: "over_budget" })).toMatchObject({ next: "stop", notice: { tone: "warn", text: expect.stringContaining("1 Dec") } });
  });
});

describe("planning the week", () => {
  it("completes a due review before allocating pool visits and planning workouts", async () => {
    const asked: string[] = [];
    const result = await planTheWeek({ swimFirst: true, reviewDue: true, resumes: "1 Dec", post: async (url) => {
      asked.push(url);
      return { status: 200, body: { kind: url === "/api/coach/note" ? "written" : "made" } };
    } });
    expect(asked).toEqual(["/api/coach/note", "/api/coach/swim", "/api/coach/week"]);
    expect(result).toEqual({ refresh: true, notice: null });
  });

  it.each([{ kind: "already", status: "running" }, { kind: "failed", code: "over_budget" }])("stops before planning on %j and keeps the original command unsent", async (body) => {
    const asked: string[] = [];
    const post = async (url: string) => {
      asked.push(url);
      return { status: 200, body: url === "/api/coach/note" ? body : { kind: "stopped", reason: "week_gone_by" } };
    };
    const response = await sendCoachCommand(post, "/api/coach/tell", { text: "Change my season" }, "1 Dec");
    expect(replyOutcomeOf(response.status, response.body, "1 Dec")).toMatchObject({ sent: false, notice: { tone: "warn" } });
    expect(changeOutcomeOf(response.status, response.body, "1 Dec").done).toBe(false);
    expect(asked).toEqual(["/api/coach/tell", "/api/coach/note"]);
    asked.length = 0;
    expect((await planTheWeek({ swimFirst: true, reviewDue: true, resumes: "1 Dec", post })).notice?.tone).toBe("warn");
    expect(asked).toEqual(["/api/coach/note"]);
  });

  it.each([{ kind: "previewed" }, { kind: "failed", code: "timeout" }, { kind: "log" }, { kind: "build_stale" }])("never replays %j", async (body) => {
    const calls: string[] = [];
    await sendCoachCommand(async (url) => { calls.push(url); return { status: 200, body }; }, "/api/coach/tell", {}, "1 Dec");
    expect(calls).toEqual(["/api/coach/tell"]);
  });

  const plan = async (swimFirst: boolean, answers: Record<string, { status: number; body: unknown }>) => {
    const asked: string[] = [];
    const outcome = await planTheWeek({ swimFirst, resumes: "1 Dec", post: async (url) => { asked.push(url); return answers[url] ?? { status: 500, body: null }; } });
    return { asked, outcome };
  };
  const week = { "/api/coach/week": { status: 200, body: { kind: "made" } } };

  it("asks for the week at once when there is no swimming plan to ask for first", async () => {
    const { asked, outcome } = await plan(false, week);
    expect(asked).toEqual(["/api/coach/week"]);
    expect(outcome).toEqual({ refresh: true, notice: null });
  });

  it("asks for the swimming plan first and then for the week, which is laid out around the plan, whether the plan was made or was there already", async () => {
    for (const kind of ["made", "already"]) {
      const { asked, outcome } = await plan(true, { "/api/coach/swim": { status: 200, body: { kind } }, ...week });
      expect([kind, asked]).toEqual([kind, ["/api/coach/swim", "/api/coach/week"]]);
      expect(outcome).toEqual({ refresh: true, notice: null });
    }
  });

  it("does not ask for the week while the coach's questions about the swimming plan are waiting for the athlete", async () => {
    const { asked, outcome } = await plan(true, { "/api/coach/swim": { status: 200, body: { kind: "asked" } }, ...week });
    expect(asked).toEqual(["/api/coach/swim"]);
    expect(outcome).toMatchObject({ refresh: true, notice: { tone: "plain" } });
  });

  it("asks for the week after a swimming plan that could not be made, and shows how the week went and not the plan", async () => {
    for (const body of [{ kind: "stopped", reason: "no_pool" }, { kind: "refused" }, { kind: "failed", code: "timeout" }]) {
      const { asked, outcome } = await plan(true, { "/api/coach/swim": { status: 200, body }, ...week });
      expect(asked, JSON.stringify(body)).toEqual(["/api/coach/swim", "/api/coach/week"]);
      expect(outcome).toEqual({ refresh: true, notice: null });
    }
  });

  it("asks for nothing more when the swimming plan's request stops them all, and says so", async () => {
    const { asked, outcome } = await plan(true, { "/api/coach/swim": { status: 401, body: null }, ...week });
    expect(asked).toEqual(["/api/coach/swim"]);
    expect(outcome).toEqual({ refresh: false, notice: { tone: "warn", text: "Sign in again." } });
  });

  it("is the week's own answer when the week is asked for: a week that could not be laid out is said so", async () => {
    const { outcome } = await plan(false, { "/api/coach/week": { status: 200, body: { kind: "failed", code: "timeout" } } });
    expect(outcome).toMatchObject({ refresh: false, notice: { tone: "warn" } });
  });
});

describe("a watch swim as the card draws it", () => {
  const candidate = { activityId: "1", workoutId: "w1", workoutRevision: 2, startedAt: "2027-01-19T07:00:00Z", swumOn: "2027-01-19", plannedOn: "2027-01-19", lengths: 16, metres: 400, plannedLengths: 18, timeMs: 520_000, clear: true };

  it("says the day it was swum, the lengths and metres the watch recorded and the time spent swimming, and the planned lengths without a day when it is the day it was swum", () => {
    expect(swimResultView(candidate, day)).toEqual({ activityId: "1", workoutId: "w1", dayLabel: "Tue 01-19", done: "16 lengths \u00b7 400 m \u00b7 8:40", planned: "Planned 18 lengths" });
  });

  it("names the day of the swim of the plan when it is another day, and rounds metres and the time to the whole", () => {
    const view = swimResultView({ ...candidate, plannedOn: "2027-01-18", metres: 365.76, timeMs: 3_725_600 }, day);
    expect(view.planned).toBe("Planned Mon 01-18, 18 lengths");
    expect(view.done).toBe("16 lengths \u00b7 366 m \u00b7 62:06");
  });
});

describe("what the page does with the answer to recording a watch swim", () => {
  it("reads the thread again, and says a swim was recorded and that one changed, and nothing for one put aside", () => {
    expect(swimResultOutcomeOf(200, { kind: "recorded" })).toEqual({ refresh: true, notice: { tone: "plain", text: "Swim recorded." } });
    expect(swimResultOutcomeOf(200, { kind: "declined" })).toEqual({ refresh: true, notice: null });
    expect(swimResultOutcomeOf(409, { kind: "changed" })).toEqual({ refresh: true, notice: { tone: "warn", text: "That swim changed." } });
  });

  it("says what the swimming module says when it refuses the swim, and a line with a way forward for anything else, and leaves the page as it was", () => {
    expect(swimResultOutcomeOf(422, { kind: "refused", message: "Clear your limitation first." })).toEqual({ refresh: false, notice: { tone: "warn", text: "Clear your limitation first." } });
    const failed = { refresh: false, notice: { tone: "warn", text: "Couldn't record that swim. Try again." } };
    for (const body of [{ kind: "failed" }, { kind: "refused" }, { kind: "refused", message: "" }, { kind: "surprise" }, null, "garbage"]) expect(swimResultOutcomeOf(500, body), JSON.stringify(body)).toEqual(failed);
    expect(swimResultOutcomeOf(0, null)).toEqual(failed);
  });

  it("says to sign in again for a signed-out answer, and that the coach is not connected when it is not", () => {
    expect(swimResultOutcomeOf(401, { kind: "signed_out" })).toEqual({ refresh: false, notice: { tone: "warn", text: "Sign in again." } });
    expect(swimResultOutcomeOf(503, { kind: "not_set_up" })).toEqual({ refresh: false, notice: { tone: "warn", text: "The coach isn't connected." } });
  });
});

describe("the week of swims just ended as the card draws it", () => {
  const proposalFacts = (over: Partial<Extract<SwimProgressionFacts, { kind: "proposal" }>> = {}): SwimProgressionFacts => ({
    kind: "proposal", planId: "p1", proposalId: "0123456789abcdef0123456789abcdef", week: 2, weekStart: "2027-01-18", nextStart: "2027-01-25", decision: "progress",
    reasons: ["completed_as_prescribed", "effort_comfortable"],
    done: { swims: 2, planned: 2, plannedDistance: "1750 yd", doneDistance: "1750 yd" }, effort: { mean: 4.33, swims: 3 },
    rules: { easyRpe: 6.5, highRpe: 7.5, strongCompletion: 0.95, capFraction: 0.2 },
    changes: [{ date: "2027-01-25", before: "875 yd", after: "925 yd" }], ...over,
  });

  it("is the question when no effort is known: the week, and each swim with its day and distance", () => {
    expect(swimProgressionView({ kind: "effort", planId: "p1", week: 2, weekStart: "2027-01-18", swims: [{ date: "2027-01-18", distance: "875 yd" }, { date: "2027-01-21", distance: "400 m" }] }, day)).toEqual({
      kind: "effort", planId: "p1", week: 2, weekLabel: "Week of 01-18", swims: ["Mon 01-18 \u00b7 875 yd", "Thu 01-21 \u00b7 400 m"],
    });
  });

  it("says what is recommended for the week ahead, what was done and the effort with where each comes from, the rule it was read with, and what changes", () => {
    expect(swimProgressionView(proposalFacts(), day)).toEqual({
      kind: "proposal", planId: "p1", proposalId: "0123456789abcdef0123456789abcdef", weekLabel: "Week of 01-18", verdict: "Add to the week of 01-25",
      facts: [
        { label: "Done", value: "2 of 2 swims \u00b7 1750\u00a0yd of 1750\u00a0yd", basis: "record" },
        { label: "Effort", value: "4.3 of 10 across 3 swims", basis: "stated" },
        { label: "Rule", value: "A completed week at effort 6.5 or lower adds one step.", basis: "default" },
      ],
      changes: [{ dayLabel: "Mon 01-25", before: "875 yd", after: "925 yd" }], apply: "Apply", keep: "Keep as planned",
    });
  });

  it("says a week that stays as planned as that, with one button, and no change to show", () => {
    const held = swimProgressionView(proposalFacts({ decision: "hold", reasons: ["completed_as_prescribed"], changes: [], effort: { mean: 7, swims: 1 } }), day);
    expect(held).toMatchObject({ verdict: "Keep the week of 01-25 as planned", changes: [], apply: "Keep as planned", keep: null });
    expect(held.kind === "proposal" && held.facts.map((fact) => [fact.label, fact.value])).toEqual([["Done", "2 of 2 swims \u00b7 1750\u00a0yd of 1750\u00a0yd"], ["Effort", "7 of 10"], ["Rule", "A completed week above effort 6.5 stays as planned."]]);
  });

  it("says an easier week as that, and the rule that applied with the thresholds the module read the week with, and leaves out an effort that was not given", () => {
    const eased = swimProgressionView(proposalFacts({ decision: "reduce", reasons: ["missed_sessions"], effort: null, done: { swims: 1, planned: 2, plannedDistance: "1750 yd", doneDistance: "875 yd" } }), day);
    expect(eased).toMatchObject({ verdict: "Ease the week of 01-25", apply: "Apply", keep: "Keep as planned" });
    expect(eased.kind === "proposal" && eased.facts.map((fact) => fact.label)).toEqual(["Done", "Rule"]);
    const rule = (reasons: SwimProposalReason[], rules?: Partial<Extract<SwimProgressionFacts, { kind: "proposal" }>["rules"]>) => {
      const view = swimProgressionView(proposalFacts({ reasons, rules: { easyRpe: 6.5, highRpe: 7.5, strongCompletion: 0.95, capFraction: 0.2, ...rules } }), day);
      return view.kind === "proposal" ? view.facts.find((fact) => fact.label === "Rule")?.value : undefined;
    };
    expect(rule(["missed_sessions", "effort_high"])).toBe("Two missed swims, or one with effort 7.5 or higher, ease the next week.");
    expect(rule(["missed_sessions"], { highRpe: 8 })).toBe("Two missed swims, or one with effort 8 or higher, ease the next week.");
    expect(rule(["effort_high"], { highRpe: 8 })).toBe("Effort of 8 or higher eases the next week.");
    expect(rule(["partial_completion"], { strongCompletion: 0.9 })).toBe("Under 90% of the planned lengths keeps the next week as planned.");
    expect(rule(["completed_as_prescribed", "effort_comfortable", "minimum_increment_exceeds_cap"], { capFraction: 0.25 })).toBe("The smallest step is over 25% of a swim, so the next week stays as planned.");
    expect(rule(["already_at_minimum", "effort_high"])).toBe("Effort of 7.5 or higher eases the next week.");
    expect(rule(["already_at_minimum"])).toBe("The main set is already as short as it goes.");
    expect(rule(["no_settled_work"])).toBe("No swim of the week counts toward the next.");
    expect(rule(["effort_comfortable", "completed_as_prescribed"], { easyRpe: 6 })).toBe("A completed week at effort 6 or lower adds one step.");
    expect(rule(["unobserved_work"])).toBeUndefined();
  });

  it("says a single swim as one", () => {
    const view = swimProgressionView(proposalFacts({ done: { swims: 1, planned: 1, plannedDistance: "875 yd", doneDistance: "875 yd" }, effort: { mean: 5, swims: 1 } }), day);
    expect(view.kind === "proposal" && view.facts.map((fact) => fact.value).slice(0, 2)).toEqual(["1 of 1 swim \u00b7 875\u00a0yd of 875\u00a0yd", "5 of 10"]);
  });
});

describe("what the page does with the answer to the week of swims just ended", () => {
  it("reads the thread again for an effort, a question put aside and a week kept as planned, and says when the next week's swims were changed", () => {
    for (const kind of ["effort", "skipped", "kept"]) expect(swimProgressionOutcomeOf(200, { kind }), kind).toEqual({ refresh: true, notice: null });
    expect(swimProgressionOutcomeOf(200, { kind: "applied" })).toEqual({ refresh: true, notice: { tone: "plain", text: "Next week's swims updated." } });
    expect(swimProgressionOutcomeOf(409, { kind: "changed" })).toEqual({ refresh: true, notice: { tone: "warn", text: "That week changed." } });
  });

  it("says what the swimming module says when it refuses, and a line with a way forward for anything else, and leaves the page as it was", () => {
    expect(swimProgressionOutcomeOf(422, { kind: "refused", message: "Add a reason for the different pool." })).toEqual({ refresh: false, notice: { tone: "warn", text: "Add a reason for the different pool." } });
    const failed = { refresh: false, notice: { tone: "warn", text: "Couldn't save that. Try again." } };
    for (const body of [{ kind: "failed" }, { kind: "refused" }, { kind: "refused", message: "" }, { kind: "surprise" }, null, "garbage"]) expect(swimProgressionOutcomeOf(500, body), JSON.stringify(body)).toEqual(failed);
    expect(swimProgressionOutcomeOf(401, { kind: "signed_out" })).toEqual({ refresh: false, notice: { tone: "warn", text: "Sign in again." } });
    expect(swimProgressionOutcomeOf(503, { kind: "not_set_up" })).toEqual({ refresh: false, notice: { tone: "warn", text: "The coach isn't connected." } });
  });

  it("sends the week or recommendation and the effort as they are", () => {
    expect(swimProgressionRequestOf({ action: "effort", planId: "p", week: 2, rpe: 6 })).toEqual({ action: "effort", planId: "p", week: 2, rpe: 6 });
    expect(swimProgressionRequestOf({ action: "keep", planId: "p", proposalId: "abc" })).toEqual({ action: "keep", planId: "p", proposalId: "abc" });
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

  it("builds the view of an accepted week and swimming plan with the offer to take it back only when it was accepted and can be taken back", () => {
    for (const status of ["open", "accepted", "dismissed"] as const) {
      expect(weekLayoutView(layout, { warnings: [], unmatched: [], undoable: true }, status, day).undoable, status).toBe(status === "accepted" ? true : undefined);
      expect(weekLayoutView(layout, { warnings: [], unmatched: [] }, status, day)).not.toHaveProperty("undoable");
    }
    expect(weekLayoutView(layout, { warnings: [], unmatched: [], undoable: false }, "accepted", day)).not.toHaveProperty("undoable");
  });

  it("is the seven days in order, each with its date in the athlete's format, and the days with nothing in them kept", () => {
    expect(view().days.map((entry) => [entry.day, entry.dateLabel, entry.sessions.length])).toEqual([["Mon", "01-18", 1], ["Tue", "01-19", 0], ["Wed", "01-20", 1], ["Thu", "01-21", 2], ["Fri", "01-22", 0], ["Sat", "01-23", 0], ["Sun", "01-24", 0]]);
    expect(view().title).toBe("Week of 01-18");
  });

  it("carries each session's kind, its label, minutes, hardness, whether someone else sets it and its note, and no figures of the week", () => {
    expect(view().days[0]!.sessions[0]).toEqual({ modality: "strength", label: "Strength", title: "Lift", minutes: 60, intensity: "moderate", held: false, setBy: null, note: "Heavy.", told: null, detail: null });
    expect(view().days[2]!.sessions[0]).toMatchObject({ held: true, note: null });
    for (const absent of ["total", "planned", "hardDays"]) expect(view()).not.toHaveProperty(absent);
    for (const entry of view().days) for (const session of entry.sessions) expect(session).not.toHaveProperty("place");
  });

  it("says the block the week is one of: how many weeks from which day, where this week is in it, its weeks by kind with this one marked, what rises, and the lifts by name", () => {
    const block: Block = {
      weeks: [{ weekStart: "2027-01-11", kind: "build" }, { weekStart: "2027-01-18", kind: "build" }, { weekStart: "2027-01-25", kind: "return" }, { weekStart: "2027-02-01", kind: "deload" }, { weekStart: "2027-02-08", kind: "taper" }, { weekStart: "2027-02-15", kind: "recovery" }],
      levers: [{ modality: "strength", lever: "Top sets of the bench rise." }, { modality: "bike", lever: "The long ride grows." }],
      lifts: ["bench-press-flat", "back-squat-high-bar"],
    };
    const built = weekLayoutView(layout, { warnings: [], unmatched: [], block }, "open", day, (slug) => (slug === "bench-press-flat" ? "Bench press" : undefined)).block;
    expect(built).toEqual({
      title: "Block of 6 weeks from 01-11", position: "Week 2 of 6",
      weeks: [["Build", false], ["Build", true], ["Return", false], ["Lighter", false], ["Taper", false], ["Recovery", false]].map(([label, current]) => ({ label, current })),
      levers: [{ label: "Strength", text: "Top sets of the bench rise." }, { label: "Cycling", text: "The long ride grows." }],
      lifts: "Bench press, Back squat high bar",
    });
    expect(weekLayoutView(layout, { warnings: [], unmatched: [] }, "open", day)).not.toHaveProperty("block");
  });

  it("says no place in a block that does not have the week, and no lifts when the block has none", () => {
    const block: Block = { weeks: [{ weekStart: "2027-02-01", kind: "build" }, { weekStart: "2027-02-08", kind: "deload" }], levers: [], lifts: [] };
    expect(weekLayoutView(layout, { warnings: [], unmatched: [], block }, "open", day).block).toEqual({ title: "Block of 2 weeks from 02-01", position: null, weeks: [{ label: "Build", current: false }, { label: "Lighter", current: false }], levers: [], lifts: null });
  });

  it("says a swim is the swimming plan's, with its lines, and no other held session is", () => {
    const planned: WeekLayout = { ...layout, days: { ...layout.days, Tue: [{ modality: "swim", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", held: true, setBy: "swim_plan", steps: ["Warm-up: 100 m freestyle"] }] } };
    const built = weekLayoutView(planned, { warnings: [], unmatched: [] }, "open", day);
    expect(built.days[1]!.sessions[0]).toMatchObject({ held: true, setBy: "swim_plan", detail: { kind: "steps", lines: ["Warm-up: 100 m freestyle"] } });
    expect(built.days[2]!.sessions[0]).toMatchObject({ held: true, setBy: null, detail: null });
  });

  it("shows the days that were gone when it was made as what the athlete had done on them, each session on its own, and as nothing logged when they had done nothing, and counts what they did in the week's minutes", () => {
    const midweek: WeekLayout = { ...layout, days: { ...layout.days, Mon: [] } };
    const made = (from: string) => weekLayoutView(midweek, { warnings: [], unmatched: [], done: { from, days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 63 }, { modality: "run", minutes: 25 }, { modality: "run", minutes: 43 }] }] } }, "open", day);
    expect(made("2027-01-20").days.map((entry) => entry.done)).toEqual([
      [{ modality: "strength", label: "Strength", minutes: 63, detail: null }, { modality: "run", label: "Running", minutes: 25, detail: null }, { modality: "run", label: "Running", minutes: 43, detail: null }], [], null, null, null, null, null,
    ]);
    // Varying one input: from the day they did it there is nothing gone, and from the week's start nothing either; a layout kept without what they did draws no day as gone.
    expect(made("2027-01-18").days.every((entry) => entry.done === null)).toBe(true);
    expect(weekLayoutView(midweek, { warnings: [], unmatched: [] }, "open", day).days.every((entry) => entry.done === null)).toBe(true);
  });

  describe("what the record holds of a session they did", () => {
    const midweek: WeekLayout = { ...layout, days: { ...layout.days, Mon: [], Tue: [] } };
    const viewOf = (sessions: DoneSession[], name?: (slug: string) => string | undefined) =>
      weekLayoutView(midweek, { warnings: [], unmatched: [], done: { from: "2027-01-20", days: [{ date: "2027-01-18", sessions }] } }, "open", day, name).days[0]!.done![0]!;
    const sets = (...entries: { reps?: number; kg?: number; seconds?: number; n?: number }[]) => entries;

    it("distinguishes a logged distance from a station with only a confirmed load", () => {
      const station = viewOf([{ modality: "hyrox", minutes: 30, detail: { exercises: [
        { slug: "sled-pull", sets: [{ kg: 80, n: 2 }, { kg: 70, metres: 15 }] },
      ] } }], () => "Sled pull");
      expect(station.detail).toEqual({ kind: "steps", lines: ["Sled pull: 2 sets at 80 kg, 1 × 15 m at 70 kg"] });
    });

    it("is each exercise with its sets, the same sets counted together, by the name the library gives it and else by its slug", () => {
      const lifted = viewOf([{ modality: "strength", minutes: 63, detail: { exercises: [
        { slug: "bench-press-flat", sets: sets({ reps: 5, kg: 90, n: 3 }, { reps: 4, kg: 92.5 }) },
        { slug: "pull-up-weighted", sets: sets({ reps: 4, n: 3 }) },
        { slug: "plank", sets: sets({ seconds: 45, n: 2 }) },
      ] } }], (slug) => (slug === "bench-press-flat" ? "Bench Press (flat)" : undefined));
      expect(lifted.detail).toEqual({ kind: "steps", lines: ["Bench Press (flat): 3 × 5 at 90 kg, 1 × 4 at 92.5 kg", "Pull up weighted: 3 × 4", "Plank: 2 × 45 s"] });
    });

    it("is the distance, the pace and the heart rate of a run, with the pace per kilometre; a swim in metres with the pace per 100 m; and a ride with no pace", () => {
      const cardio = (modality: DoneSession["modality"], figures: { distanceM?: number; seconds?: number; avgHr?: number }) => viewOf([{ modality, minutes: 40, detail: { cardio: figures } }]).detail;
      expect(cardio("run", { distanceM: 5080, seconds: 1900, avgHr: 146 })).toEqual({ kind: "steps", lines: ["5.1 km at 6:14 /km", "Average heart rate 146 bpm"] });
      expect(cardio("swim", { distanceM: 1500, seconds: 1800 })).toEqual({ kind: "steps", lines: ["1500 m at 2:00 /100 m"] });
      expect(cardio("bike", { distanceM: 20000, seconds: 3600, avgHr: 130 })).toEqual({ kind: "steps", lines: ["20 km", "Average heart rate 130 bpm"] });
      expect(cardio("run", { distanceM: 800, seconds: 300 })).toEqual({ kind: "steps", lines: ["800 m at 6:15 /km"] });
      expect(cardio("run", { avgHr: 150 })).toEqual({ kind: "steps", lines: ["Average heart rate 150 bpm"] });
      expect(cardio("run", { seconds: 1900 })).toBeNull();
    });

    it("is nothing for a session the record holds nothing of, and lets the week's details be opened when only what they did has any", () => {
      expect(viewOf([{ modality: "strength", minutes: 63 }]).detail).toBeNull();
      const withDetail = weekLayoutView(midweek, { warnings: [], unmatched: [], done: { from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 63, detail: { exercises: [{ slug: "bench-press-flat", sets: sets({ reps: 5, kg: 90 }) }] } }] }] } }, "open", day);
      expect(withDetail.hasDetail).toBe(true);
      expect(detailKeysOf(withDetail)).toEqual(["Mon-done-0"]);
      const without = weekLayoutView(midweek, { warnings: [], unmatched: [], done: { from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength", minutes: 63 }] }] } }, "open", day);
      expect(without.hasDetail).toBe(false);
      expect(detailKeysOf(without)).toEqual([]);
    });
  });

  it("gives a run someone else sets what the athlete told of it, on the day of it, and no other session", () => {
    const withTold = (toldRuns: { date: string; text: string }[]) => weekLayoutView(layout, { warnings: [], unmatched: [], toldRuns }, "open", day);
    const toldOf = (week: ReturnType<typeof withTold>) => week.days.flatMap((entry) => entry.sessions.map((session) => [entry.day, session.told] as const)).filter(([, told]) => told !== null);
    // The same layout with and without what they told.
    expect(toldOf(withTold([]))).toEqual([]);
    expect(toldOf(withTold([{ date: "2027-01-20", text: "2 km easy, 6 \u00d7 400 m" }]))).toEqual([["Wed", "2 km easy, 6 \u00d7 400 m"]]);
    // A run told for another day is on no session of this week, and a session that is not a run someone else sets is given nothing on the day told.
    expect(toldOf(withTold([{ date: "2027-01-27", text: "next week" }, { date: "2027-01-17", text: "last week" }, { date: "2027-01-21", text: "a swim day" }, { date: "2027-01-18", text: "a lifting day" }]))).toEqual([]);
    const own: WeekLayout = { ...layout, days: { ...layout.days, Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "easy" }, { modality: "strength", title: "Class", minutes: 45, intensity: "easy", held: true }] } };
    expect(toldOf(weekLayoutView(own, { warnings: [], unmatched: [], toldRuns: [{ date: "2027-01-20", text: "2 km easy" }] }, "open", day))).toEqual([]);
  });

  it("shows the coach's reasons as they are kept, and all of what the conventions said, the figures not matched and the status it is given", () => {
    expect(view().reasons).toEqual(["One.", "Two.", "Three."]);
    expect(view().warnings).toEqual(["W."]);
    expect(view().unmatched).toEqual(["40"]);
    expect(view("accepted").status).toBe("accepted");
    expect(view("dismissed").status).toBe("dismissed");
  });
});

describe("what a session of the week is, as the card draws it", () => {
  const ctx = { day, name: (slug: string) => ({ "bench-press-flat": "Bench press" })[slug as "bench-press-flat"] };
  const rows = (parts: Parameters<typeof partRowsOf>[0], over: Partial<Parameters<typeof partRowsOf>[1]> = {}) => partRowsOf(parts, { ...ctx, ...over });

  it("has no 'last' figure on a warm-up set, which is not what the athlete last did of the movement at its working weight (varying only the role)", () => {
    const done = { "goblet-squat": { on: "2027-01-11", sets: 3, reps: 8, topKg: 24, heaviestKg: 24 } };
    const lastOf = (role: "warmup" | "accessory") => (rows([
      { kind: "movement", slug: "goblet-squat", role, sets: 2, reps: 8, load: "RIR 3" },
      { kind: "movement", slug: "back-squat-high-bar", role: "main", sets: 3, reps: 3, load: "97.5 kg" },
    ], { lastDone: done })[0] as { last: string | null }).last;
    expect(lastOf("warmup")).toBeNull();
    expect(lastOf("accessory")).toBe("3 × 8 at 24 kg, 01-11");
  });

  it("does not draw the ramp of a lift the session has a main part of, which the application adds, and draws a warm-up of another movement (varying only the movement)", () => {
    const done = { "bench-press-flat": { on: "2027-01-11", sets: 3, reps: 8, topKg: 97.5, heaviestKg: 97.5 } };
    const lift = (slug: string, role: "warmup" | "main" | "accessory"): CoachPart => ({ kind: "movement", slug, role, sets: 3, reps: 4 });
    const view = (parts: CoachPart[]) => sectionsOf(rows(parts, { lastDone: done }) as PartRowView[]).map((section) => [section.label, section.rows.map((row) => `${(row as { name: string }).name}${(row as { last: string | null }).last ? "*" : ""}`)]);
    const week = [lift("scapular-push-up", "warmup"), lift("bench-press-flat", "warmup"), lift("bench-press-flat", "main"), lift("pull-up-overhand", "warmup"), lift("weighted-pull-up", "main"), lift("seated-overhead-press", "accessory")];
    expect(view(week)).toEqual([
      ["Warm-up", ["Scapular push up", "Pull up overhand"]], ["Main lifts", ["Bench press*", "Weighted pull up"]], ["Accessories", ["Seated overhead press"]],
    ]);
    // The same session with its ramp of the bench left as an accessory, as a layout kept from before warm-ups were marked has it, is what it was marked.
    expect(view([lift("bench-press-flat", "main"), lift("bench-press-flat", "accessory")])).toEqual([["Main lifts", ["Bench press*"]], ["Accessories", ["Bench press*"]]]);
  });

  describe("in sections", () => {
    const move = (name: string, role: MovementRowViewRole): PartRowView => ({ kind: "movement", name, dose: "3 × 5", load: null, rest: null, role, note: null, last: null });
    const cardio: PartRowView = { kind: "cardio", name: "Row erg", intensity: "Zone 2", repeats: 1, note: null, intervals: [{ label: "Warm-up", effort: "easy", length: "5 min" }] };
    const circuit: PartRowView = { kind: "circuit", name: "Carry", rounds: 3, rows: [] };
    const names = (sections: ReturnType<typeof sectionsOf>) => sections.map((section) => [section.label, section.rows.map((row) => row.name)]);

    it("puts warm-up, main lifts and accessories under their headings, each in the order the coach wrote it, even when the coach interleaved them", () => {
      const sections = sectionsOf([move("Scap push-up", "warmup"), move("Bench ramp", "warmup"), move("Bench", "main"), move("Pull-up ramp", "warmup"), move("Weighted pull-up", "main"), move("Row", "accessory"), move("Calf raise", "tendon")]);
      expect(names(sections)).toEqual([
        ["Warm-up", ["Scap push-up", "Bench ramp", "Pull-up ramp"]], ["Main lifts", ["Bench", "Weighted pull-up"]], ["Accessories", ["Row", "Calf raise"]],
      ]);
    });

    it("leaves out a heading for what the session has none of, and has no headings for a session of one kind, which stays in the coach's order", () => {
      expect(names(sectionsOf([move("Bench", "main"), move("Row", "accessory")]))).toEqual([["Main lifts", ["Bench"]], ["Accessories", ["Row"]]]);
      expect(names(sectionsOf([move("Scap push-up", "warmup"), move("Bench", "main")]))).toEqual([["Warm-up", ["Scap push-up"]], ["Main lifts", ["Bench"]]]);
      expect(sectionsOf([move("Row", "accessory"), move("Curl", "accessory")])).toEqual([{ label: null, rows: [move("Row", "accessory"), move("Curl", "accessory")] }]);
      expect(sectionsOf([move("Bench", "main"), circuit])).toEqual([{ label: null, rows: [move("Bench", "main"), circuit] }]);
      expect(sectionsOf([])).toEqual([]);
    });

    it("keeps a circuit or a cardio part with the exercise before it, and one at the start with the exercise after it", () => {
      expect(names(sectionsOf([cardio, move("Bench ramp", "warmup"), move("Bench", "main"), move("Row", "accessory"), circuit]))).toEqual([
        ["Warm-up", ["Row erg", "Bench ramp"]], ["Main lifts", ["Bench"]], ["Accessories", ["Row", "Carry"]],
      ]);
    });
  });

  it("is a movement with its dose, load, rest, role and note, named from the catalog, and from its slug when the catalog has no name", () => {
    expect(rows([
      { kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "80 kg", restSeconds: 180, notes: "Pause on the chest." },
      { kind: "movement", slug: "pull-up-overhand", sets: "3", reps: "6-8", load: "RIR 2", restSeconds: 90 },
      { kind: "movement", slug: "dead-hang", sets: 3, seconds: 30, load: "bodyweight" },
      { kind: "movement", slug: "sled-drag-light", sets: 2, metres: 40, load: "60 kg" },
    ])).toEqual([
      { kind: "movement", name: "Bench press", dose: "4 × 5", load: "80 kg", rest: "3 min", role: "main", note: "Pause on the chest.", last: null },
      { kind: "movement", name: "Pull up overhand", dose: "3 × 6–8", load: "RIR 2", rest: "90 s", role: "accessory", note: null, last: null },
      { kind: "movement", name: "Dead hang", dose: "3 × 30 s", load: null, rest: null, role: "accessory", note: null, last: null },
      { kind: "movement", name: "Sled drag light", dose: "2 × 40 m", load: "60 kg", rest: null, role: "accessory", note: null, last: null },
    ]);
  });

  it("is what the record shows they last did of the movement, with the day in their own date format, and nothing for one they have no record of", () => {
    const done = { "bench-press-flat": { on: "2027-01-11", sets: 3, reps: 8, topKg: 32.5, heaviestKg: 35 }, "dead-hang": { on: "2027-01-12", sets: 1, topKg: 20, heaviestKg: 20 } };
    const [bench, hang, other] = rows([
      { kind: "movement", slug: "bench-press-flat", sets: 3, reps: 8, load: "35 kg" },
      { kind: "movement", slug: "dead-hang", sets: 3, seconds: 30, load: "20 kg" },
      { kind: "movement", slug: "face-pull", sets: 3, reps: 12 },
    ], { lastDone: done }) as { last: string | null }[];
    expect([bench!.last, hang!.last, other!.last]).toEqual(["3 × 8 at 32.5 kg, 01-11", "1 set at 20 kg, 01-12", null]);
    // A slug that is an object's own property is no record.
    expect((rows([{ kind: "movement", slug: "constructor", sets: 1, reps: 1 }], { lastDone: done })[0] as { last: string | null }).last).toBeNull();
  });

  it("is a circuit with its rounds and a row for each station, whose dose is the work and not sets", () => {
    expect(rows([{ kind: "circuit", name: "Stations", rounds: 3, movements: [{ slug: "sled-push-heavy", metres: 20, load: "100 kg" }, { slug: "burpee", seconds: 45 }, { slug: "walking-lunge-db", reps: 12, load: "16 kg", restSeconds: 30 }, { slug: "x", reps: 1 }] }])).toEqual([{
      kind: "circuit", name: "Stations", rounds: 3, rows: [
        { kind: "movement", name: "Sled push heavy", dose: "20 m", load: "100 kg", rest: null, role: "accessory", note: null, last: null },
        { kind: "movement", name: "Burpee", dose: "45 s", load: null, rest: null, role: "accessory", note: null, last: null },
        { kind: "movement", name: "Walking lunge db", dose: "12 reps", load: "16 kg", rest: "30 s", role: "accessory", note: null, last: null },
        { kind: "movement", name: "X", dose: "1 rep", load: null, rest: null, role: "accessory", note: null, last: null },
      ],
    }]);
  });

  it("is a cardio part with its intensity, an interval for each length of time or distance, and how many times it is repeated", () => {
    expect(rows([{ kind: "cardio", slug: "row-erg", intensity: "threshold", repeats: 4, intervals: [{ label: "Row", effort: "hard", metres: 500 }, { label: "Easy", effort: "recovery", seconds: 90 }, { label: "Settle", effort: "easy", seconds: 360 }], notes: "Same split." }, { kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Run", effort: "easy", metres: 5000 }] }])).toEqual([
      { kind: "cardio", name: "Row erg", intensity: "Threshold", repeats: 4, note: "Same split.", intervals: [{ label: "Row", effort: "hard", length: "500 m" }, { label: "Easy", effort: "recovery", length: "90 s" }, { label: "Settle", effort: "easy", length: "6 min" }] },
      { kind: "cardio", name: "Run easy z2", intensity: "Zone 2", repeats: 1, note: null, intervals: [{ label: "Run", effort: "easy", length: "5 km" }] },
    ]);
  });

  it("reads lengths of time and of distance as a person says them", () => {
    expect([30, 60, 90, 120, 150, 360].map(durationText)).toEqual(["30 s", "1 min", "90 s", "2 min", "2 min 30 s", "6 min"]);
    expect([400, 1000, 1500, 1550].map(distanceText)).toEqual(["400 m", "1 km", "1.5 km", "1550 m"]);
  });

  describe("on a layout", () => {
    const layout: WeekLayout = {
      weekStart: "2027-01-18", reasons: [],
      days: {
        Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "bench-press-flat", sets: 4, reps: "5", load: "80 kg" }] }],
        Tue: [{ modality: "swim", title: "Swim", minutes: 30, intensity: "easy", steps: ["200 m easy", "6 × 50 m, 20 s rest"] }, { modality: "mobility", title: "Mobility", minutes: 20, intensity: "easy" }],
        Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "easy", held: true }], Thu: [], Fri: [], Sat: [], Sun: [],
      },
    };
    const built = weekLayoutView(layout, { warnings: [], unmatched: [] }, "open", day, ctx.name);

    it("gives a session its exercises or its steps, and none to one that has neither, such as one someone else sets", () => {
      expect(built.days[0]!.sessions[0]!.detail).toMatchObject({ kind: "parts", rows: [{ name: "Bench press", dose: "4 × 5", load: "80 kg" }] });
      expect(built.days[1]!.sessions.map((session) => session.detail)).toEqual([{ kind: "steps", lines: ["200 m easy", "6 × 50 m, 20 s rest"] }, null]);
      expect(built.days[2]!.sessions[0]).toMatchObject({ held: true, detail: null });
      expect(built.hasDetail).toBe(true);
      expect(weekLayoutView({ ...layout, days: { ...layout.days, Mon: [], Tue: [] } }, { warnings: [], unmatched: [] }, "open", day).hasDetail).toBe(false);
    });

    it("is opened one session at a time and all together, by the day and the place of the session in it", () => {
      const keys = detailKeysOf(built);
      expect(keys).toEqual(["Mon-0", "Tue-0"]);
      const one = toggleKey(new Set(), "Mon-0");
      expect([...one]).toEqual(["Mon-0"]);
      expect([...toggleKey(one, "Mon-0")]).toEqual([]);
      expect([...toggleAll(one, keys)]).toEqual(keys);
      expect([...toggleAll(new Set(keys), keys)]).toEqual([]);
      expect([...toggleAll(new Set(), [])]).toEqual([]);
    });
  });
});

describe("what the page does with the answer to applying a change", () => {
  const apply = (status: number, body: unknown) => applyOutcomeOf(status, body);

  it("says Applied only when it was, and otherwise shows what the server kept", () => {
    expect(apply(200, { kind: "applied" })).toEqual({ applied: true, undoable: false, notice: null });
    expect(apply(200, { kind: "applied", undoable: true })).toEqual({ applied: true, undoable: true, notice: null });
    for (const kind of ["stale", "decided", "gone"]) expect(apply(200, { kind }), kind).toEqual({ applied: false, notice: null });
    expect(apply(200, { kind: "blocked" })).toEqual({ applied: false, notice: null });
  });

  it("says in one line when it could not be applied", () => {
    const warn = (text: string) => ({ applied: false, notice: { tone: "warn", text } });
    expect(apply(503, { kind: "failed", code: "export" })).toEqual(warn("Couldn't read your training. Try again."));
    expect(apply(503, { kind: "failed", code: "not_written" })).toEqual(warn("Couldn't add that to your schedule. Try again."));
    expect(apply(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    expect(apply(200, { kind: "blocked", reason: WEEK_GONE_BY })).toEqual(warn(WEEK_GONE_BY));
    for (const answer of [null, "x", { kind: "surprise" }]) expect(apply(500, answer)).toEqual(warn("Couldn't apply that. Try again."));
  });

  it("holds an accepted week that asks first as not applied, with what to confirm, and reads nothing else into it", () => {
    const revision = "a".repeat(32);
    const asks = { kind: "review", revision, replaces: "Hybrid block", replacesBlockId: "b1", overlaps: [{ date: "2027-01-19", title: "Easy swim" }, { date: 4, title: "x" }, "nope"] };
    expect(apply(200, asks)).toEqual({ applied: false, notice: null, review: { revision, replaces: "Hybrid block", replacesBlockId: "b1", overlaps: [{ date: "2027-01-19", title: "Easy swim" }] } });
    expect(apply(200, { kind: "review", revision, overlaps: [] })).toEqual({ applied: false, notice: null, review: { revision, replaces: null, replacesBlockId: null, overlaps: [] } });
    // Without the schedule it was read from there is nothing to confirm against.
    expect(apply(200, { kind: "review", replaces: "Hybrid block" })).toEqual({ applied: false, notice: { tone: "warn", text: "Couldn't add that to your schedule. Try again." } });
  });

  it("carries what an accepted week added to the schedule, and takes only the kinds the plan has", () => {
    const written = { added: [{ date: "2027-01-19", title: "Lift" }], notAdded: [{ modality: "run", count: 2 }, { modality: "tennis", count: 1 }, { modality: "swim" }] };
    expect(apply(200, { kind: "applied", written })).toEqual({ applied: true, undoable: false, notice: null, written: { added: [{ date: "2027-01-19", title: "Lift" }], notAdded: [{ modality: "run", count: 2 }] } });
    expect(apply(200, { kind: "applied", written: { added: null, notAdded: [] } })).toMatchObject({ written: { added: null, notAdded: [] } });
    expect(apply(200, { kind: "applied", written: "x" })).not.toHaveProperty("written");
  });
});

describe("what the page does with the answer to putting a change back", () => {
  const warn = (text: string) => ({ undone: false, notice: { tone: "warn", text } });

  it("says it is undone only when it was", () => {
    expect(undoOutcomeOf(200, { kind: "undone" })).toEqual({ undone: true, notice: null });
    // A workout that came back as a card says so; anything else in its place is not a card.
    expect(undoOutcomeOf(200, { kind: "undone", returned: "p2" })).toEqual({ undone: true, returned: true, notice: null });
    for (const returned of [undefined, null, 3, true]) expect(undoOutcomeOf(200, { kind: "undone", returned })).not.toHaveProperty("returned");
    for (const kind of ["changed", "cannot", "failed", "surprise"]) expect(undoOutcomeOf(200, { kind }).undone, kind).toBe(false);
  });

  it("says in one line why it was not: the plan has moved on, there is nothing to put back, or it did not work", () => {
    expect(undoOutcomeOf(200, { kind: "changed" })).toEqual(warn("The plan has changed since, so this can't be undone."));
    expect(undoOutcomeOf(200, { kind: "cannot" })).toEqual(warn("This can't be undone."));
    expect(undoOutcomeOf(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    for (const answer of [null, "x", { kind: "failed", code: "not_kept" }, { kind: "surprise" }]) expect(undoOutcomeOf(503, answer)).toEqual(warn("Couldn't undo that. Try again."));
  });
});

describe("what the page does with the answer to a change made with a form", () => {
  const out = (body: unknown, status = 200) => changeOutcomeOf(status, body, "1 Dec");
  const warn = (...texts: string[]) => ({ done: false, lines: texts.map((text) => ({ tone: "warn", text })), undoId: null });

  it("says Saved when it was, with the week that moved most and what the athlete is warned of, and the id to put it back", () => {
    expect(out({ kind: "applied", proposalId: "p1", undoable: true, lines: [], fact: null })).toEqual({ done: true, lines: [{ tone: "ok", text: "Saved" }], undoId: "p1" });
    expect(out({ kind: "applied", proposalId: "p1", undoable: true, lines: [{ tone: "warn", text: "The first week changes by 20%." }, { tone: "ask", text: "never shown" }, "x"], fact: { label: "Week of 14 Dec", value: "480 \u2192 360 min" } })).toEqual({
      done: true, lines: [{ tone: "ok", text: "Saved" }, { tone: "ok", text: "Week of 14 Dec: 480 \u2192 360 min" }, { tone: "warn", text: "The first week changes by 20%." }], undoId: "p1",
    });
  });

  it("offers nothing to put back when the change cannot be, or has no id to put it back by", () => {
    expect(out({ kind: "applied", proposalId: "p1", undoable: false, lines: [] }).undoId).toBeNull();
    expect(out({ kind: "applied", undoable: true, lines: [] }).undoId).toBeNull();
  });

  it("says why it was not saved, in the athlete's lines and not in the server's words", () => {
    expect(out({ kind: "refused", lines: [{ tone: "ok", text: "Hours a week: between 3 and 40." }] })).toEqual(warn("Hours a week: between 3 and 40."));
    expect(out({ kind: "refused", lines: [] })).toEqual(warn("That doesn't change anything."));
    expect(out({ kind: "blocked", reason: "This week's note isn't written yet." })).toEqual(warn("This week's note isn't written yet."));
    expect(out({ kind: "stopped", reason: "week_gone_by" })).toEqual(warn(WEEK_GONE_BY));
    expect(out({ kind: "stopped", reason: "not_shared" })).toEqual(warn("The coach is off."));
    for (const kind of ["stale", "decided", "gone"]) expect(out({ kind }), kind).toEqual(warn("The plan changed while saving. Try again."));
    expect(out({ kind: "failed", code: "timeout" })).toEqual(warn("That took too long. Try again."));
    expect(out({ kind: "signed_out" }, 401)).toEqual(warn("Sign in again."));
    for (const answer of [null, "x", { kind: "surprise" }]) expect(out(answer, 503)).toEqual(warn("Couldn't save that. Try again."));
  });
});

describe("a workout the athlete told the coach, as the card shows it", () => {
  const set = (reps: number | null, kg: number | null, over: Record<string, number | null> = {}) => ({ reps, kg, seconds: null, metres: null, rpe: null, ...over });
  const view = (over: Partial<Parameters<typeof workoutLogView>[0]> = {}, status: "open" | "removed" | "dismissed" | "saved" = "open", context: Partial<Parameters<typeof workoutLogView>[3]> = {}) => workoutLogView(
    { date: "2026-11-30", time: null, title: "Lower body", exercises: [{ slug: "back-squat-high-bar", sets: [set(5, 100), set(5, 100), set(5, 100)] }], cardio: [], notes: null, ...over },
    { unmatched: ["zercher squats 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["A warning."] }, status, { today: "2026-11-30", day: (ymd) => `on ${ymd.slice(5)}`, name: (slug) => (slug === "back-squat-high-bar" ? "Back squat" : undefined), ...context },
  );

  it("reads equal sets as a count, sets of one load that differ as doses, and sets of other loads each with its own", () => {
    expect(setsText([set(5, 100), set(5, 100), set(5, 100)])).toBe("3 \u00d7 5 \u00b7 100 kg");
    expect(setsText([set(5, 100)])).toBe("5 \u00b7 100 kg");
    expect(setsText([set(5, 100), set(5, 100), set(4, 100)])).toBe("2 \u00d7 5, 4 \u00b7 100 kg");
    expect(setsText([set(5, 100), set(5, 100), set(3, 110)])).toBe("2 \u00d7 5 \u00b7 100 kg, 3 \u00b7 110 kg");
    expect(setsText([set(5, 100), set(5, 110)])).toBe("5 \u00b7 100 kg, 5 \u00b7 110 kg");
    expect(setsText([set(5, null), set(5, null), set(4, null)])).toBe("2 \u00d7 5, 4");
    expect(setsText([set(5, 82.5)])).toBe("5 \u00b7 82.5 kg");
  });

  it("reads a time or a distance where there are no reps, and the effort as a figure or a range", () => {
    expect(setsText([set(null, null, { seconds: 45 }), set(null, null, { seconds: 45 })])).toBe("2 \u00d7 45 s");
    expect(setsText([set(null, 60, { metres: 20 })])).toBe("20 m \u00b7 60 kg");
    expect(setsText([set(null, null, { seconds: 120 })])).toBe("2 min");
    expect(rpeText([set(5, 100)])).toBeNull();
    expect(rpeText([set(5, 100, { rpe: 8 }), set(5, 100, { rpe: 8 })])).toBe("RPE 8");
    expect(rpeText([set(5, 100, { rpe: 7 }), set(5, 100), set(5, 100, { rpe: 9 })])).toBe("RPE 7\u20139");
  });

  it("has a row for each exercise under the name the app gives it and for each cardio entry, the day as Today or as it is read, and what is not saved and what the checks said", () => {
    const shown = view({ cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }, { slug: "run-easy-z2", modality: "run", minutes: 31.5, km: null }] });
    expect(shown).toEqual({
      title: "Lower body", dateLabel: "Today", status: "open", watch: null, notInLibrary: ["zercher squats 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["A warning."],
      rows: [
        { kind: "exercise", name: "Back squat", sets: "3 \u00d7 5 \u00b7 100 kg", rpe: null }, { kind: "cardio", name: "Bike outdoor easy", text: "20 min \u00b7 7.4 km" }, { kind: "cardio", name: "Run easy z2", text: "31.5 min" },
      ],
      edit: {
        date: "2026-11-30", earliest: "2026-11-16", latest: "2026-11-30",
        exercises: [{ name: "Back squat", sets: [0, 1, 2].map(() => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: null })) }],
        cardio: [{ name: "Bike outdoor easy", minutes: 20, km: 7.4 }, { name: "Run easy z2", minutes: 31.5, km: null }],
      },
    });
    expect(view({ date: "2026-11-27" }).dateLabel).toBe("on 11-27");
  });

  it("holds what the card's fields start from only while the workout is open, with the days it can be moved to, a swim named as the card names it, and the effort kept", () => {
    const open = view({ exercises: [{ slug: "back-squat-high-bar", sets: [set(5, 100, { rpe: 8 })] }], cardio: [{ slug: null, modality: "swim", minutes: 32, km: 1.5 }] });
    expect(open.edit).toEqual({
      date: "2026-11-30", earliest: "2026-11-16", latest: "2026-11-30",
      exercises: [{ name: "Back squat", sets: [{ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 }] }], cardio: [{ name: "Swim", minutes: 32, km: 1.5 }],
    });
    for (const status of ["saved", "removed", "dismissed"] as const) expect(view({}, status).edit, status).toBeUndefined();
    expect(view({ date: "2026-11-27" }).edit).toMatchObject({ date: "2026-11-27", earliest: "2026-11-16", latest: "2026-11-30" });
  });

  it("says how a change of a card came out: the changed card takes its place, nothing changed leaves it, and a figure that is refused is the one thing said", () => {
    const warn = (text: string) => ({ result: "failed", notice: { tone: "warn", text } });
    expect(editOutcomeOf(200, { kind: "edited", proposalId: "p2" })).toEqual({ result: "replaced", notice: null });
    expect(editOutcomeOf(200, { kind: "edited", proposalId: "p2", already: true, status: "approved" })).toEqual({ result: "replaced", notice: { tone: "plain", text: "That workout is already saved." } });
    expect(editOutcomeOf(200, { kind: "edited", proposalId: "p2", already: true, status: "pending" })).toEqual({ result: "replaced", notice: { tone: "plain", text: "That workout is already above." } });
    for (const kind of ["unchanged", "decided", "gone"]) expect(editOutcomeOf(200, { kind }), kind).toEqual({ result: "unchanged", notice: null });
    expect(editOutcomeOf(200, { kind: "refused" })).toEqual(warn("Check the figures and try again."));
    expect(editOutcomeOf(401, { kind: "signed_out" })).toEqual(warn("Sign in again."));
    for (const answer of [null, "x", { kind: "failed", code: "not_kept" }, { kind: "surprise" }]) expect(editOutcomeOf(503, answer)).toEqual(warn("Couldn't update that. Try again."));
  });

  it("is a row named Swim for a swim, with its minutes and distance like the other cardio, and a watch swim is named as one", () => {
    const shown = view({ exercises: [], cardio: [{ slug: null, modality: "swim", minutes: 32, km: 1.5 }, { slug: "run-easy-z2", modality: "run", minutes: 30, km: 5 }] });
    expect(shown.rows).toEqual([{ kind: "cardio", name: "Swim", text: "32 min \u00b7 1.5 km" }, { kind: "cardio", name: "Run easy z2", text: "30 min \u00b7 5 km" }]);
    expect(view({}, "saved", { watch: { modality: "swim", startedAt: "2026-11-30T17:32:00.000Z", minutes: 40 } }).watch).toBe("swim 17:32, 40 min");
  });

  it("says what the watch said of a saved workout, on the athlete's own clock, and nothing when it said none", () => {
    const watch = { modality: "strength", startedAt: "2026-11-30T17:32:00.000Z", minutes: 58 };
    expect(view({}, "saved", { watch, time: () => "5:32 PM" }).watch).toBe("strength 5:32 PM, 58 min");
    expect(view({}, "saved", { watch }).watch).toBe("strength 17:32, 58 min");
    expect(view({}, "saved", { watch: { ...watch, modality: "bike" } }).watch).toBe("ride 17:32, 58 min");
    expect(view({}, "saved", { watch: null }).watch).toBeNull();
    expect(view({}, "saved").watch).toBeNull();
  });

  it("can be removed again only when it is saved and the page knows it can", () => {
    expect(view({}, "saved", { undoable: true })).toMatchObject({ status: "saved", undoable: true });
    for (const shown of [view({}, "saved"), view({}, "saved", { undoable: false }), view({}, "open", { undoable: true }), view({}, "dismissed", { undoable: true })]) expect(shown).not.toHaveProperty("undoable");
  });

  it("is told by the page that a workout told twice is already above or already saved", () => {
    const out = (body: unknown) => replyOutcomeOf(200, body, "1 Dec");
    expect(out({ kind: "log" })).toEqual({ sent: true, notice: null });
    const above = out({ kind: "log", already: true, status: "pending" });
    const saved = out({ kind: "log", already: true, status: "approved" });
    for (const outcome of [above, saved]) expect(outcome).toMatchObject({ sent: true, notice: { tone: "plain", text: expect.any(String) } });
    expect(above.notice!.text).not.toBe(saved.notice!.text);
  });

  it("is told by the page that it could not be saved, with a way forward, and that it is saved when it is", () => {
    expect(applyOutcomeOf(200, { kind: "applied" })).toEqual({ applied: true, undoable: false, notice: null });
    expect(applyOutcomeOf(503, { kind: "failed", code: "not_kept" })).toMatchObject({ applied: false, notice: { tone: "warn", text: expect.any(String) } });
    expect(applyOutcomeOf(200, { kind: "decided", status: "approved" })).toEqual({ applied: false, notice: null });
  });
});

describe("what the week is before or has in it, as the card says it", () => {
  const layout: WeekLayout = { weekStart: "2027-01-18", reasons: ["Your race is on Sunday."], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
  const kept: KeptWhy = { kind: "taper", objective: "Keep a brief reminder of station pace.", event: { name: "Doubles", date: "2027-01-24", inWeek: true } };
  const why = (own: Partial<KeptWhy> = {}, today?: string) => weekWhyOf({ ...kept, ...own }, day, today);

  it("says the event with its day and whether it is this week's, and how far away it is when the day is known", () => {
    expect(why()).toEqual({ event: "Doubles is this week, Sun 01-24" });
    const later = { name: "Doubles", date: "2027-01-24", inWeek: false };
    expect(why({ event: later }, "2027-01-12")).toEqual({ event: "Doubles is in 12 days, Sun 01-24" });
    expect(why({ event: later }, "2027-01-23").event).toBe("Doubles is tomorrow, Sun 01-24");
    expect(why({ event: later }, "2027-01-24").event).toBe("Doubles is today, Sun 01-24");
    expect(why({ event: later }, "2027-01-04").event).toBe("Doubles is in 20 days, Sun 01-24");
    expect(why({ event: later }, "2026-12-27").event).toBe("Doubles is in 4 weeks, Sun 01-24");
    expect(why({ event: later }, "2026-12-20").event).toBe("Doubles is in 5 weeks, Sun 01-24");
    // With no day to count from, or an event that has gone, it is named with its day and nothing is counted.
    expect(why({ event: later }).event).toBe("Doubles, Sun 01-24");
    expect(why({ event: later }, "2027-02-01").event).toBe("Doubles, Sun 01-24");
    expect(why({ event: { date: "2027-01-24", inWeek: true } }).event).toBe("Event is this week, Sun 01-24");
    expect(why({ event: null })).toEqual({ event: null });
  });

  it("says nothing of the kind of week, the phase's objective, figures, limits, studies or priorities: only the event", () => {
    expect(Object.keys(why())).toEqual(["event"]);
    expect(JSON.stringify(why())).not.toMatch(/Next:|week\b.*taper|priority|studies|usual|asked for|came to|plan \d/i);
  });

  it("is on the week's view only when the plan kept it for the week, and the coach's reasons stay the layout's", () => {
    const built = weekLayoutView(layout, { warnings: [], unmatched: [], why: kept, today: "2027-01-12" }, "open", day);
    expect(built.why).toEqual({ event: "Doubles is this week, Sun 01-24" });
    expect(built.reasons).toEqual(["Your race is on Sunday."]);
    expect(weekLayoutView(layout, { warnings: [], unmatched: [] }, "open", day)).not.toHaveProperty("why");
  });
});

describe("the runs and rides to rate", () => {
  const day = (ymd: string) => ymd.slice(5);
  const ask = (id: string, date: string, over: Partial<EffortAsk> = {}): EffortAsk => ({ activityId: id, date, modality: "run", minutes: 48, startedAt: `${date}T07:00:00Z`, ...over });

  it("is a row for each in the order given: its day, sport and length in a line, and the day and sport as a chip's name says them", () => {
    expect(effortView([ask("2", "2027-01-21", { modality: "bike", minutes: 95 }), ask("1", "2027-01-19")], day).rows).toEqual([
      { activityId: "2", label: "Thu 01-21 \u00b7 Ride \u00b7 95 min", name: "Thursday's ride" },
      { activityId: "1", label: "Tue 01-19 \u00b7 Run \u00b7 48 min", name: "Tuesday's run" },
    ]);
    expect(effortView([], day).rows).toEqual([]);
  });

  it("tells two of one sport on one day apart by their length, and a run and a ride on one day by their sport", () => {
    expect(effortView([ask("1", "2027-01-19", { minutes: 48 }), ask("2", "2027-01-19", { minutes: 31 })], day).rows.map((row) => row.name)).toEqual(["Tuesday's run of 48 min", "Tuesday's run of 31 min"]);
    expect(effortView([ask("1", "2027-01-19"), ask("2", "2027-01-19", { modality: "bike" })], day).rows.map((row) => row.name)).toEqual(["Tuesday's run", "Tuesday's ride"]);
  });

  it("is sent as a rating of one run or ride, or the ones shown put aside, as they are", () => {
    expect(effortRequestOf({ action: "rate", activityId: "1", rpe: 7 })).toEqual({ action: "rate", activityId: "1", rpe: 7 });
    expect(effortRequestOf({ action: "skip", activityIds: ["1", "2"] })).toEqual({ action: "skip", activityIds: ["1", "2"] });
  });

  it("is told by what the server answered: a rating is shown and the thread is not read again, the ones put aside leave it, and what failed says so in a line", () => {
    expect(effortOutcomeOf(200, { kind: "rated" })).toEqual({ saved: true, refresh: false, notice: null });
    expect(effortOutcomeOf(200, { kind: "skipped" })).toEqual({ saved: true, refresh: true, notice: null });
    expect(effortOutcomeOf(409, { kind: "changed" })).toEqual({ saved: false, refresh: true, notice: { tone: "warn", text: "That session changed." } });
    expect(effortOutcomeOf(503, { kind: "not_set_up" })).toEqual({ saved: false, refresh: false, notice: { tone: "warn", text: "The coach isn't connected." } });
    expect(effortOutcomeOf(401, { kind: "signed_out" })).toEqual({ saved: false, refresh: false, notice: { tone: "warn", text: "Sign in again." } });
    for (const [status, body] of [[500, { kind: "failed" }], [400, { kind: "failed" }], [0, null], [200, {}]] as const) {
      expect(effortOutcomeOf(status, body), `${status}`).toEqual({ saved: false, refresh: false, notice: { tone: "warn", text: "Couldn't save that. Try again." } });
    }
  });
});
