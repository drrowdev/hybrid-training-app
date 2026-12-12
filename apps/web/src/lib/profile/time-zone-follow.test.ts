import { describe, expect, it, vi } from "vitest";
import { followComputerZone } from "./time-zone-follow";

function memory(entries: Record<string, string> = {}) {
  const held = new Map(Object.entries(entries));
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) };
}

describe("a profile that follows the computer's time zone", () => {
  it("is moved to the computer's zone when it is on another", () => {
    const save = vi.fn(async () => ({ ok: true as const }));
    expect(followComputerZone({ stored: "UTC", computer: "Europe/Helsinki", storage: memory(), save })).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("Europe/Helsinki");
  });

  it("is left alone when it is already on the computer's zone, or the computer reports none that is known", () => {
    const save = vi.fn(async () => ({ ok: true as const }));
    expect(followComputerZone({ stored: "Europe/Helsinki", computer: "Europe/Helsinki", storage: memory(), save })).toBe(false);
    expect(followComputerZone({ stored: "UTC", computer: null, storage: memory(), save })).toBe(false);
    expect(followComputerZone({ stored: "UTC", computer: "Not/AZone", storage: memory(), save })).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("tries a zone once in a tab, so a write that failed is not repeated on every page, but tries a different zone", () => {
    const save = vi.fn(async () => ({ ok: false as const, error: "Couldn't save. Try again." }));
    const storage = memory();
    expect(followComputerZone({ stored: "UTC", computer: "Europe/Helsinki", storage, save })).toBe(true);
    expect(followComputerZone({ stored: "UTC", computer: "Europe/Helsinki", storage, save })).toBe(false);
    expect(followComputerZone({ stored: "UTC", computer: "America/Chicago", storage, save })).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("does not try in a tab that cannot remember, and does not throw when the write rejects", async () => {
    const save = vi.fn(async () => { throw new Error("offline"); });
    const forgetful = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(followComputerZone({ stored: "UTC", computer: "Europe/Helsinki", storage: forgetful, save })).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(followComputerZone({ stored: "UTC", computer: "Europe/Helsinki", storage: memory(), save })).toBe(true);
    await Promise.resolve();
  });
});
