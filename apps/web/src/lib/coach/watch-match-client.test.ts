import { describe, expect, it } from "vitest";
import { ASK_EVERY_MS, dueToAsk, linkedIn } from "./watch-match-client";

const memory = () => {
  const held = new Map<string, string>();
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) };
};

describe("when a tab asks whether the watch recorded a planned session", () => {
  it("asks the first time, and again only after the time between", () => {
    const storage = memory();
    expect(dueToAsk(storage, 1_000_000)).toBe(true);
    expect(dueToAsk(storage, 1_000_000 + ASK_EVERY_MS - 1)).toBe(false);
    expect(dueToAsk(storage, 1_000_000 + ASK_EVERY_MS)).toBe(true);
  });

  it("does not ask when the tab cannot remember that it did", () => {
    const refusing = { getItem: () => null, setItem: () => { throw new Error("blocked"); } };
    expect(dueToAsk(refusing, ASK_EVERY_MS + 5)).toBe(false);
  });

  it("asks again when what it remembered is not a time", () => {
    const storage = { getItem: () => "never", setItem: () => undefined };
    expect(dueToAsk(storage, 5)).toBe(true);
  });
});

describe("what the answer says was marked done", () => {
  it("is the number of planned sessions linked and of watch swims recorded, and nothing for any other answer", () => {
    expect(linkedIn({ kind: "matched", linked: 2, failed: 0 })).toBe(2);
    expect(linkedIn({ kind: "matched", linked: 0, failed: 1 })).toBe(0);
    expect(linkedIn({ kind: "none" })).toBe(0);
    expect(linkedIn({ kind: "failed", linked: 3 })).toBe(0);
    expect(linkedIn(null)).toBe(0);
    expect(linkedIn("matched")).toBe(0);
  });

  it("counts the swims recorded, with the planned sessions or alone, so that the page is shown again for either", () => {
    expect(linkedIn({ kind: "matched", linked: 2, failed: 0, swims: 1 })).toBe(3);
    expect(linkedIn({ kind: "none", swims: 2 })).toBe(2);
    expect(linkedIn({ kind: "matched", linked: 0, failed: 0, swims: 1 })).toBe(1);
    expect(linkedIn({ kind: "none", swims: 0 })).toBe(0);
    // Only a count that is a number above none is counted.
    for (const swims of [-1, NaN, Infinity, "2", null, undefined, {}]) expect(linkedIn({ kind: "none", swims }), String(swims)).toBe(0);
    expect(linkedIn({ kind: "failed", swims: 3 })).toBe(0);
    expect(linkedIn({ swims: 3 })).toBe(0);
  });
});
