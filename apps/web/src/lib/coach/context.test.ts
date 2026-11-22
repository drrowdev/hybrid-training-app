import { describe, expect, it } from "vitest";
import { assembleCoachContext, type CoachContextInput } from "./context";

function input(overrides: Partial<CoachContextInput> = {}): CoachContextInput {
  return {
    today: "2026-11-21",
    profile: { trainingDaysPerWeek: 5, allowsTwoADays: false },
    limitations: { read: "ok", active: 1 },
    goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
    programs: [{ endsOn: "2027-01-10" }],
    upcoming: [],
    sessions: [{ id: "a", date: "2026-11-18", completed: true }],
    sessionsWithLoggedWork: new Set(["a"]),
    loggedRows: 40,
    rowCap: 1000,
    swim: { plans: 1 },
    readiness: { latestDate: "2026-11-20" },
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

  it("ages out readiness after two weeks", () => {
    expect(assembleCoachContext(input({ readiness: { latestDate: "2026-11-07" } })).readiness.status).toBe("known");
    expect(assembleCoachContext(input({ readiness: { latestDate: "2026-11-06" } })).readiness.status).toBe("unverified");
    expect(assembleCoachContext(input({ readiness: { latestDate: null } })).readiness.status).toBe("missing");
  });
});
