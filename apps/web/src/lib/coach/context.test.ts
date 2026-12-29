import { describe, expect, it } from "vitest";
import { assembleCoachContext, statedTwoADays, type CoachContextInput } from "./context";

function input(overrides: Partial<CoachContextInput> = {}): CoachContextInput {
  return {
    today: "2026-11-21",
    limitations: { read: "ok", active: 1 },
    goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
    programs: [{ endsOn: "2027-01-10" }],
    upcoming: [],
    sessions: [{ id: "a", date: "2026-11-18", completed: true }],
    sessionsWithLoggedWork: new Set(["a"]),
    loggedRows: 40,
    rowCap: 1000,
    swim: { plans: 1 },
    ...overrides,
  };
}

const codes = (context: ReturnType<typeof assembleCoachContext>) => context.questions.map((entry) => entry.code);

describe("coach context", () => {
  it("DC-V1 asks nothing when every input is present and current", () => {
    expect(assembleCoachContext(input()).questions).toEqual([]);
  });

  it("DC-V1 treats no recorded limitations as unconfirmed, and an unreadable record as a safety block", () => {
    const empty = assembleCoachContext(input({ limitations: { read: "ok", active: 0 } }));
    expect(empty.limitations.status).toBe("unverified");
    expect(empty.questions).toContainEqual({ code: "confirm_limitations", blocks: "safety" });
    const failed = assembleCoachContext(input({ limitations: { read: "error", active: 0 } }));
    expect(failed.limitations.status).toBe("missing");
    expect(failed.questions).toContainEqual({ code: "limitations_unreadable", blocks: "safety" });
    expect(codes(failed)).not.toContain("confirm_limitations");
  });

  it("DC-V1 takes the athlete's dated report that nothing restricts them as the confirmation, however old, and never over a recorded limitation or a later report that something does", () => {
    const report = (reportedOn: string, restricted = false) => [{ id: `s-${reportedOn}`, kind: "statement" as const, topic: "limitation_status", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: { restricted, reportedOn } }];
    const empty = input({ limitations: { read: "ok", active: 0 } });
    const confirmed = assembleCoachContext(empty, report("2026-11-20"));
    expect(confirmed.limitations).toEqual({ status: "known", value: { active: 0 } });
    expect(codes(confirmed)).not.toContain("confirm_limitations");
    expect(assembleCoachContext(empty, report("2026-01-01")).limitations).toEqual({ status: "known", value: { active: 0 } });
    expect(codes(assembleCoachContext(empty, report("2026-01-01")))).not.toContain("confirm_limitations");
    expect(assembleCoachContext(empty, report("2026-11-20", true)).limitations.status).toBe("unverified");
    expect(assembleCoachContext(empty, [...report("2026-01-01"), ...report("2026-11-20", true)]).limitations.status).toBe("unverified");
    expect(assembleCoachContext(input({ limitations: { read: "ok", active: 2 } }), report("2026-11-20")).limitations).toEqual({ status: "known", value: { active: 2 } });
    expect(assembleCoachContext(input({ limitations: { read: "error", active: 0 } }), report("2026-11-20")).limitations.status).toBe("missing");
  });

  it("knows two-a-days only from what the athlete said: with nothing said it is unknown, whatever the app or a program holds", () => {
    const said = (allowsTwoADays: boolean) => [{ id: "t", kind: "statement" as const, topic: "schedule", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: { allowsTwoADays } }];
    const schedule = (memory: Parameters<typeof assembleCoachContext>[1]) => (assembleCoachContext(input(), memory).schedule as { status: string; value: { twoADays: boolean | null } });
    expect(schedule([])).toMatchObject({ status: "known", value: { twoADays: null } });
    expect(schedule(said(true)).value.twoADays).toBe(true);
    expect(schedule(said(false)).value.twoADays).toBe(false);
    expect(Object.keys(schedule([]).value).sort()).toEqual(["daysUntilProgramEnds", "twoADays", "upcomingWorkouts"]);
    expect(statedTwoADays(said(true), "2026-11-21")).toBe(true);
    expect(statedTwoADays([], "2026-11-21")).toBeNull();
  });

  it("does not count free-text notes as a structured goal", () => {
    const context = assembleCoachContext(input({ goals: { priorityEvents: 0, seasons: 0, unstructuredNotes: true } }));
    expect(context.goals.status).toBe("unverified");
    expect(codes(context)).toContain("set_goal");
  });

  it("knows the goals and swimming the athlete stated, marks them as not recorded, and does not ask again", () => {
    const memory = [
      { id: "g", kind: "statement" as const, topic: "goal", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: {} },
      { id: "r", kind: "statement" as const, topic: "race", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: {} },
      { id: "s", kind: "statement" as const, topic: "swim", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: {} },
    ];
    const bare = input({
      programs: [{ endsOn: "2026-11-28" }], goals: { priorityEvents: 0, seasons: 0, unstructuredNotes: false }, swim: { plans: 0 },
    });
    expect(codes(assembleCoachContext(bare))).toEqual(expect.arrayContaining(["set_goal", "next_block", "swim_setup"]));
    const told = assembleCoachContext(bare, memory);
    expect(told.goals).toEqual({ status: "unverified", value: { events: 1, seasons: 0 }, why: "stated_not_recorded" });
    expect(told.swim).toEqual({ status: "unverified", value: { plans: 0 }, why: "stated_not_recorded" });
    expect(codes(told)).not.toEqual(expect.arrayContaining(["set_goal"]));
    expect(codes(told)).not.toContain("next_block");
    expect(codes(told)).not.toContain("swim_setup");
  });

  it("DC-K4 does not let a coach's guess or a stated limitation stand in for the app's own limitation record", () => {
    const guess = [{ id: "g", kind: "hypothesis" as const, topic: "goal", source: "coach" as const, recordedAt: "2026-11-21", data: {} }];
    const bare = input({ goals: { priorityEvents: 0, seasons: 0, unstructuredNotes: false }, limitations: { read: "ok", active: 0 } });
    expect(assembleCoachContext(bare, guess).goals.status).toBe("missing");
    const stated = [{ id: "l", kind: "statement" as const, topic: "limitation", source: "athlete" as const, recordedAt: "2026-11-21", standing: true, data: {} }];
    expect(assembleCoachContext(bare, stated).limitations.status).toBe("unverified");
    expect(codes(assembleCoachContext(bare, stated))).toContain("confirm_limitations");
  });

  it("flags history as unverified when completed work has no rows or the row cap was reached", () => {
    const unlinked = assembleCoachContext(input({ sessionsWithLoggedWork: new Set() }));
    expect(unlinked.history).toMatchObject({ status: "unverified", value: { completedWithoutLoggedWork: 1 } });
    const capped = assembleCoachContext(input({ loggedRows: 1000 }));
    expect(capped.history.status).toBe("unverified");
    expect(assembleCoachContext(input({ loggedRows: 1000, rowCap: null })).history.status).toBe("known");
    expect(assembleCoachContext(input({ loggedRows: 1000, rowCap: null, sessionsWithLoggedWork: new Set() })).history.status)
      .toBe("unverified");
    expect(assembleCoachContext(input({ loggedRows: 1219 })).history.status).toBe("known");
    expect(assembleCoachContext(input({
      sessions: [{ id: "old", date: "2026-09-01", completed: true }], sessionsWithLoggedWork: new Set(),
    })).history.status).toBe("known");
  });

  it("asks what follows a program that ends within two weeks, unless a season already covers it", () => {
    const noSeason = { priorityEvents: 1, seasons: 0, unstructuredNotes: false };
    const ending = input({ programs: [{ endsOn: "2026-11-28" }], goals: noSeason });
    expect(codes(assembleCoachContext(ending))).toContain("next_block");
    expect(codes(assembleCoachContext(input({ programs: [{ endsOn: "2026-11-28" }] })))).not.toContain("next_block");
    expect(codes(assembleCoachContext(input({ programs: [{ endsOn: "2026-12-05" }], goals: noSeason })))).toContain("next_block");
    expect(codes(assembleCoachContext(input({ programs: [{ endsOn: "2026-12-06" }], goals: noSeason })))).not.toContain("next_block");
  });

  it("requires swim setup before a swim prescription and never infers one from other sports", () => {
    const context = assembleCoachContext(input({ swim: { plans: 0 } }));
    expect(context.swim.status).toBe("missing");
    expect(context.questions).toContainEqual({ code: "swim_setup", blocks: "prescription" });
  });
});
