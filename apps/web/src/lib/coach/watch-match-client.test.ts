import { describe, expect, it, vi } from "vitest";
import { ASK_EVERY_MS, askWhenOpened, dueToAsk, linkedIn, syncedIn } from "./watch-match-client";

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

describe("what the answer says of the sync", () => {
  it("is that Garmin was asked, when it went through and when it did not, with whatever else the answer says", () => {
    expect(syncedIn({ kind: "none", swims: 0, sync: "ok" })).toBe(true);
    expect(syncedIn({ kind: "none", swims: 0, sync: "failed" })).toBe(true);
    expect(syncedIn({ kind: "matched", linked: 0, failed: 0, swims: 0, sync: "ok" })).toBe(true);
    expect(syncedIn({ kind: "failed", sync: "failed" })).toBe(true);
  });

  it("is nothing when the answer does not say, and nothing for any other word", () => {
    expect(syncedIn({ kind: "none", swims: 0 })).toBe(false);
    for (const sync of ["skipped", "OK", "", true, 1, null, undefined, {}]) expect(syncedIn({ kind: "none", sync }), String(sync)).toBe(false);
    expect(syncedIn(null)).toBe(false);
    expect(syncedIn("ok")).toBe(false);
    expect(syncedIn(undefined)).toBe(false);
  });
});

describe("asking when the app is opened and when it is returned to", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const setup = (answer: unknown = { kind: "matched", linked: 1, failed: 0, swims: 0 }) => {
    const listeners = new Set<() => void>();
    const page = {
      visibilityState: "visible" as DocumentVisibilityState,
      addEventListener: (_type: string, listener: () => void) => void listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => void listeners.delete(listener),
    };
    let now = 1_000_000;
    const post = vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; });
    const show = vi.fn();
    const stop = askWhenOpened({ storage: memory(), now: () => now, page: page as unknown as Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">, post, show });
    return { page, listeners, post, show, stop, later: (ms: number) => { now += ms; }, back: () => listeners.forEach((listener) => listener()) };
  };

  it("asks when the app is opened, and shows the plan again when the answer says something was marked done", async () => {
    const { post, show } = setup();
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when nothing was marked done, and when the answer cannot be had", async () => {
    const none = setup({ kind: "none", swims: 0 });
    await settle();
    expect(none.post).toHaveBeenCalledTimes(1);
    expect(none.show).not.toHaveBeenCalled();
    const failing = setup(new Error("offline"));
    await settle();
    expect(failing.post).toHaveBeenCalledTimes(1);
    expect(failing.show).not.toHaveBeenCalled();
  });

  it("shows the page again when the sync ran and nothing was marked done, whether it went through or failed, so that its status and the week are current", async () => {
    for (const answer of [{ kind: "none", swims: 0, sync: "ok" }, { kind: "none", swims: 0, sync: "failed" }, { kind: "matched", linked: 0, failed: 1, swims: 0, sync: "ok" }, { kind: "failed", sync: "failed" }]) {
      const ran = setup(answer);
      await settle();
      expect(ran.show, JSON.stringify(answer)).toHaveBeenCalledTimes(1);
    }
  });

  it("shows the page once, not twice, when the sync ran and something was marked done", async () => {
    const both = setup({ kind: "matched", linked: 1, failed: 0, swims: 0, sync: "ok" });
    await settle();
    expect(both.show).toHaveBeenCalledTimes(1);
  });

  it("does not show the page when the sync was left alone within the gap: the answer says nothing of it", async () => {
    const skipped = setup({ kind: "none", swims: 0 });
    await settle();
    expect(skipped.show).not.toHaveBeenCalled();
  });

  it("asks again when the app is returned to after the time between asks, and not sooner", async () => {
    const { post, later, back } = setup();
    await settle();
    later(ASK_EVERY_MS - 1);
    back();
    expect(post).toHaveBeenCalledTimes(1);
    later(1);
    back();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("does not ask when the app goes out of view", async () => {
    const { page, post, later, back } = setup();
    await settle();
    later(ASK_EVERY_MS);
    page.visibilityState = "hidden";
    back();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("stops asking, and showing, once it is stopped", async () => {
    const { listeners, post, show, stop, later, back } = setup();
    expect(listeners.size).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
    await settle();
    expect(show).not.toHaveBeenCalled();
    later(ASK_EVERY_MS);
    back();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
