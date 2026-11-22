import { describe, expect, it } from "vitest";
import { authorize, DEFAULT_POLICY, type AuthorityPolicy } from "./authority";

const grant: AuthorityPolicy = {
  auto: [{ kind: "move_future_swim", maxShiftDays: 2, sameWeekOnly: true }],
  maxAutoChangesPerWeek: 2,
};

describe("coach authority", () => {
  it("DC-K4 makes nothing automatic until the athlete grants it", () => {
    expect(authorize({ kind: "move_future_swim", shiftDays: 1, sameWeek: true }, DEFAULT_POLICY, 0)).toBe("ask");
    expect(authorize({ kind: "start_next_block" }, DEFAULT_POLICY, 0)).toBe("ask");
  });

  it("allows only what a grant names, within its bounds", () => {
    expect(authorize({ kind: "move_future_swim", shiftDays: 2, sameWeek: true }, grant, 0)).toBe("auto");
    expect(authorize({ kind: "move_future_swim", shiftDays: -2, sameWeek: true }, grant, 0)).toBe("auto");
    expect(authorize({ kind: "move_future_swim", shiftDays: 3, sameWeek: true }, grant, 0)).toBe("ask");
    expect(authorize({ kind: "move_future_swim", shiftDays: 1, sameWeek: false }, grant, 0)).toBe("ask");
    expect(authorize({ kind: "move_future_swim", sameWeek: true }, grant, 0)).toBe("ask");
    expect(authorize({ kind: "swap_accessory" }, grant, 0)).toBe("ask");
  });

  it("stops automatic changes once the weekly cap is reached, so small changes cannot accumulate", () => {
    const move = { kind: "move_future_swim", shiftDays: 1, sameWeek: true } as const;
    expect(authorize(move, grant, 1)).toBe("auto");
    expect(authorize(move, grant, 2)).toBe("ask");
    expect(authorize(move, { ...grant, maxAutoChangesPerWeek: 0 }, 0)).toBe("ask");
  });

  it("always asks about a clinician-prescribed item, even under a grant that covers it", () => {
    const swap: AuthorityPolicy = { auto: [{ kind: "swap_accessory" }], maxAutoChangesPerWeek: 5 };
    expect(authorize({ kind: "swap_accessory" }, swap, 0)).toBe("auto");
    expect(authorize({ kind: "swap_accessory", protectedItem: true }, swap, 0)).toBe("ask");
  });

  it("never lets a policy delegate editing started or completed work or deleting history", () => {
    const everything: AuthorityPolicy = {
      auto: [{ kind: "edit_started_or_completed_workout" }, { kind: "delete_history" }],
      maxAutoChangesPerWeek: 99,
    };
    expect(authorize({ kind: "edit_started_or_completed_workout" }, everything, 0)).toBe("forbidden");
    expect(authorize({ kind: "delete_history" }, everything, 0)).toBe("forbidden");
  });
});
