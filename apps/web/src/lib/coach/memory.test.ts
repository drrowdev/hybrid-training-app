import { describe, expect, it } from "vitest";
import { activeMemory, appendMemory, memoryHistory, type MemoryEntry, type MemoryLedger } from "./memory";

function entry(overrides: Partial<MemoryEntry> & { id: string }): MemoryEntry {
  return { kind: "statement", topic: "pool", source: "athlete", recordedAt: "2026-11-21", data: {}, ...overrides };
}
const ids = (ledger: MemoryLedger, today: string, topic?: string) => activeMemory(ledger, today, topic).map((item) => item.id);

describe("coach memory", () => {
  it("DC-K4 keeps a temporary statement active only through its end date", () => {
    const ledger = appendMemory([], entry({ id: "closed", validFrom: "2026-11-23", validUntil: "2026-12-06" }));
    expect(ids(ledger, "2026-11-22")).toEqual([]);
    expect(ids(ledger, "2026-11-23")).toEqual(["closed"]);
    expect(ids(ledger, "2026-12-06")).toEqual(["closed"]);
    expect(ids(ledger, "2026-12-07")).toEqual([]);
  });

  it("can include a statement that has not started yet when planning ahead", () => {
    const ledger = appendMemory([], entry({ id: "closed", validFrom: "2026-11-23", validUntil: "2026-12-06" }));
    expect(activeMemory(ledger, "2026-11-21", "pool", { includeUpcoming: true }).map((item) => item.id)).toEqual(["closed"]);
    expect(activeMemory(ledger, "2026-12-07", "pool", { includeUpcoming: true })).toEqual([]);
  });

  it("keeps a standing statement until the athlete corrects it", () => {
    const ledger = appendMemory([], entry({ id: "knee", topic: "limitation", standing: true }));
    expect(ids(ledger, "2030-01-01")).toEqual(["knee"]);
    expect(() => appendMemory([], entry({ id: "bad", standing: true, validUntil: "2026-12-01" }))).toThrow();
    const corrected = appendMemory(ledger, entry({ id: "knee-2", topic: "limitation", standing: true, supersedes: "knee" }));
    expect(ids(corrected, "2030-01-01")).toEqual(["knee-2"]);
    expect(memoryHistory(corrected, "limitation")).toHaveLength(2);
  });

  it("never lets a coach hypothesis or proposal act as a constraint", () => {
    let ledger: MemoryLedger = [];
    for (const kind of ["hypothesis", "proposal", "decision", "action"] as const) {
      ledger = appendMemory(ledger, entry({ id: kind, kind, source: "coach" }));
    }
    expect(ids(ledger, "2026-11-21")).toEqual([]);
    expect(memoryHistory(ledger, "pool")).toHaveLength(4);
  });

  it("rejects a correction of an unknown or different-topic entry", () => {
    const ledger = appendMemory([], entry({ id: "a" }));
    expect(() => appendMemory(ledger, entry({ id: "b", supersedes: "missing" }))).toThrow();
    expect(() => appendMemory(ledger, entry({ id: "c", topic: "other", supersedes: "a" }))).toThrow();
    expect(() => appendMemory(ledger, entry({ id: "d", validFrom: "2026-12-02", validUntil: "2026-12-01" }))).toThrow();
  });

  it("treats a replay as a no-op and rejects an id reused for other content", () => {
    const first = entry({ id: "a", data: { weekday: 2 } });
    const ledger = appendMemory([], first);
    expect(appendMemory(ledger, first)).toBe(ledger);
    expect(() => appendMemory(ledger, { ...first, data: { weekday: 3 } })).toThrow();
  });
});
