import { describe, expect, it } from "vitest";
import { overviewFixture } from "@/app/dev/coach-preview/overview-fixture";
import { leadOf, monthsOf, planNowOf } from "./overview-model";

const day = (ymd: string): string => `${Number(ymd.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(ymd.slice(5, 7)) - 1]}`;
const weeks = (kinds: string[], from = "2026-11-23") => kinds.map((kind, index) => ({ weekStart: new Date(Date.parse(`${from}T00:00:00Z`) + index * 7 * 86_400_000).toISOString().slice(0, 10), kind: kind as "build" | "taper" | "recovery" | "return" | "deload" }));

describe("what the card leads with", () => {
  it("says when the kind of week the athlete is in next changes, and when the plan ends when it does not", () => {
    expect(leadOf(weeks(["build", "build", "taper", "recovery"]), "2026-11-24", day)).toBe("Taper starts 7 Dec");
    expect(leadOf(weeks(["build", "build", "build"]), "2026-11-24", day)).toBe("Build until 13 Dec");
    expect(leadOf(weeks(["build", "taper"]), "2026-12-05", day)).toBe("Taper until 6 Dec");
    expect(leadOf(weeks(["build", "taper"]), "2026-12-20", day)).toBeNull();
  });
});

describe("what the plan does around an event", () => {
  it("names the week its taper begins, and the kind of week the event falls in when there is no taper", () => {
    const plan = weeks(["build", "taper", "taper", "recovery"]);
    expect(planNowOf(plan, "2026-12-06", day)).toBe("Taper from 30 Nov");
    expect(planNowOf(plan, "2026-12-13", day)).toBe("Taper from 30 Nov");
    expect(planNowOf(weeks(["build", "build"]), "2026-12-02", day)).toBe("Build week");
    expect(planNowOf(plan, "2027-03-01", day)).toBeNull();
  });
});

describe("the months along a ribbon", () => {
  it("labels the first month and each that begins inside it, with the year at the start and at a January", () => {
    expect(monthsOf("2026-11-02", 12).map((month) => [month.label, month.year])).toEqual([["Nov", "2026"], ["Dec", null], ["Jan", "2027"]]);
  });

  it("lets a month that begins within two weeks stand in for the first", () => {
    expect(monthsOf("2026-10-26", 8).map((month) => month.label)).toEqual(["Nov", "Dec"]);
  });
});

describe("the Coach view", () => {
  it("is as of the last day the record reaches, and says what the watch has not reached as not known", () => {
    const synced = overviewFixture("synced");
    expect(synced.asOf).toBe("As of 24 Nov");
    expect(synced.garmin).toBeNull();
    const stopped = overviewFixture("garmin");
    expect(stopped.asOf).toBe("As of 21 Nov");
    expect(stopped.garmin).toContain("Garmin hasn't synced since 21 Nov");
    // The days after the record's end are not days of doing nothing.
    expect(stopped.now.week[0]!.pills.map((pill) => pill.state)).toEqual(["unknown"]);
    expect(synced.now.week[0]!.pills.map((pill) => [pill.sport, pill.state])).toEqual([["strength", "done"], ["bike", "done"]]);
    expect(stopped.now.matrix.rows[0]!.cells.at(-1)!.dots).toEqual(["unknown"]);
  });

  it("leads with when the plan next changes and the sports that are behind, and each sport's standing rests on the weeks it names", () => {
    const view = overviewFixture("synced");
    expect(view.card.lead).toBe("Taper starts 7 Dec");
    expect(view.card.sub).toBe("HYROX Doubles in 26 days. Behind on HYROX and cycling.");
    expect(view.now.verdict.lead).toBe("Behind on HYROX and cycling. Lifting, swimming and running are on plan.");
    expect(view.now.verdict.basis).toBe("The last 3 full weeks in the record, 2 Nov to 22 Nov, against the plan.");
    expect(view.now.matrix.rows.filter((row) => row.behind).map((row) => row.sport)).toEqual(["hyrox", "bike"]);
  });

  it("holds no minutes: what the athlete reads of the week, the weeks and the trends is sessions, sets and kilometres", () => {
    const view = overviewFixture("synced");
    for (const part of [view.card, view.now, view.next]) expect(JSON.stringify(part)).not.toMatch(/minutes/i);
    expect(view.now.trends.map((trend) => trend.unit)).toEqual(["sets", "km", "km", "sessions", "km"]);
  });

  it("has nothing to compare, and no questions, when nothing was recorded and no note was written", () => {
    const view = overviewFixture("empty");
    expect(view.asOf).toBe("No record yet");
    expect(view.now.verdict.lead).toBe("Nothing to compare with the plan yet.");
    expect(view.now.stands.filter((stand) => stand.sport !== null)).toEqual([]);
    expect(view.next.questions).toEqual([]);
    expect(view.now.suggestion).toBeNull();
    expect(view.card.questions).toBe(0);
  });

  it("shows a question as answered once the athlete has answered it, with their words, and counts only the open ones", () => {
    const open = overviewFixture("synced");
    expect(open.next.questions.map((question) => question.answer)).toEqual([null, null]);
    expect(open.card.questions).toBe(2);
    const answered = overviewFixture("synced", { answered: true });
    expect(answered.next.questions.map((question) => question.answer)).toEqual(["One-off", null]);
    expect(answered.card.questions).toBe(1);
    const together = overviewFixture("synced", { grouped: true });
    expect(together.next.questions.map((question) => question.answer)).toEqual(["One-off", "Normal hours"]);
    expect(together.card.questions).toBe(0);
  });

  it("holds a week's sessions by sport from the layout the athlete accepted, with what someone else sets named as they named it", () => {
    const view = overviewFixture("synced");
    const wednesday = view.now.week.find((entry) => entry.weekday === "Wed")!;
    expect(wednesday.pills).toEqual([{ sport: "run", label: "Running", state: "plan", tag: "Runna" }]);
    expect(view.now.week.find((entry) => entry.weekday === "Thu")!.pills.map((pill) => pill.label)).toEqual(["Lifting", "HYROX"]);
  });

  it("keeps what the athlete told of an event, so that editing its date or priority loses nothing", () => {
    const view = overviewFixture("synced");
    expect(view.season.events.map((event) => [event.name, event.keeps])).toEqual([
      ["HYROX Doubles", { eventKind: "hyrox" }], ["HYROX Open", { eventKind: "hyrox" }], ["300 km ride", { eventKind: "ride" }],
    ]);
    expect(view.season.events[0]).toMatchObject({ away: 26, month: "Dec", dayOfMonth: 20, priority: "B" });
  });

  it("holds the next five weeks, the one the athlete is in first, with the day of an event named in its week", () => {
    const view = overviewFixture("synced");
    expect(view.next.weeks).toHaveLength(5);
    expect(view.next.weeks.map((week) => [week.label, week.current])).toEqual([["23 Nov", true], ["30 Nov", false], ["7 Dec", false], ["14 Dec", false], ["21 Dec", false]]);
    expect(view.next.weeks[3]!.flag).toBe("HYROX Doubles Sun 20 Dec");
  });

  it("shows the phases from the one the athlete is in", () => {
    const view = overviewFixture("synced");
    expect(view.season.phases[0]).toMatchObject({ current: true });
    expect(view.season.phases.every((phase) => phase.current || phase.rangeLabel !== "")).toBe(true);
  });
});
