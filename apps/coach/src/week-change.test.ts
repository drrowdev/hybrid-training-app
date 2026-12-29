import { describe, expect, it } from "vitest";
import { context } from "./head-coach";
import { weekChange } from "./recall";
import { example, walkthrough } from "./sample";
import { total, type Evidence, type Journal } from "./training";

// Invented records. 2027-02-10 is a Wednesday: the last week that has ended starts 2027-02-01.
const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10", history: [
  { date: "2027-01-31", sport: "run", minutes: 500 },
  { date: "2027-02-01", sport: "run", minutes: 40 },
  { date: "2027-02-07", sport: "bike", minutes: 60 },
  { date: "2027-02-08", sport: "run", minutes: 25 },
] };
const state: Journal = { ...walkthrough(), week: "2027-02-15" };
const planned = (data: Evidence) => total(data, state, state.accepted!);
const compare = (data: Evidence) => weekChange(data, state.week, planned(data));

describe("planned week against the last week that ended (ADR 0123, DC-K4)", () => {
  it("gives the planner the same dated baseline as review and separates commitments from logged work", () => {
    const held = { ...athlete, fixedMinutes: { swim: 60 },
      bookings: [{ date: "2027-02-17", sport: "swim", title: "Pool", minutes: 45 }] };
    const brief = context(held, state);
    expect(brief).toMatchObject({
      committedMinutes: 60, lastEndedWeek: { week: "2027-02-01", logged: 100, untimed: 0, estimated: false },
    });
    const unknown = context({ ...held, history: [...held.history, { date: "2027-02-03", sport: "row", minutes: null }] }, state);
    expect(unknown).toMatchObject({ lastEndedWeek: { logged: 100, untimed: 1 } });
    const estimated = context({ ...held, history: [{ date: "2027-02-06", sport: "strength", minutes: 39, mayBeSetSpan: true }] }, state);
    expect(estimated).toMatchObject({ lastEndedWeek: { logged: 39, estimated: true } });
    expect(context({ ...held, history: [] }, state)).toMatchObject({ lastEndedWeek: { sessions: 0, logged: null } });
  });

  it("measures the change from that week alone, not the unfinished one", () => {
    expect(planned(athlete).minutes).toBe(195);
    expect(compare(athlete)).toMatchObject({ week: "2027-02-01", logged: 100, difference: 95, includesLogged: false });
    expect(weekChange(athlete, "2027-02-08", planned(athlete)))
      .toMatchObject({ week: "2027-02-01", includesLogged: true });
  });

  it("counts fixed and booked work once in the planned total", () => {
    const held: Evidence = { ...athlete, fixedMinutes: { swim: 60 },
      bookings: [{ date: "2027-02-17", sport: "swim", title: "Club swim", minutes: 45 }] };
    expect(compare(held).difference).toBe(95 + 60);
  });

  it("states a fall as well as a rise", () => {
    const busy: Evidence = { ...athlete, history: [{ date: "2027-02-03", sport: "row", minutes: 240 }] };
    expect(compare(busy).difference).toBe(-45);
  });

  it.each<[string, Partial<Evidence>]>([
    ["nothing was logged", { history: [{ date: "2027-02-09", sport: "row", minutes: 45 }] }],
    ["a session has no duration", { history: [...athlete.history, { date: "2027-02-04", sport: "row", minutes: null }] }],
    ["a duration is estimated", { history: [...athlete.history,
      { date: "2027-02-04", sport: "row", minutes: 30, mayBeSetSpan: true }] }],
    ["held work in the planned week has no duration",
      { bookings: [{ date: "2027-02-17", sport: "swim", title: "Club swim", minutes: null }] }],
  ])("gives no difference when %s", (_, change) => {
    expect(compare({ ...athlete, ...change }).difference).toBeNull();
  });
});
