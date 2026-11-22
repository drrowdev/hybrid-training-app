export type MemoryKind = "statement" | "observation" | "hypothesis" | "proposal" | "decision" | "action";

export type MemoryEntry = {
  id: string;
  kind: MemoryKind;
  topic: string;
  source: "athlete" | "app" | "coach";
  recordedAt: string;
  validFrom?: string;
  validUntil?: string;
  standing?: boolean;
  supersedes?: string;
  data: unknown;
};

export type MemoryLedger = readonly MemoryEntry[];

/** Only what the athlete said or the app recorded can bind a plan; coach inference and proposals cannot. */
const BINDING: ReadonlySet<MemoryKind> = new Set(["statement", "observation"]);

/**
 * Append-only: entries are never edited or removed. Replaying the same entry is a no-op;
 * reusing an id for different content, a standing entry with an end date, or a
 * correction of an unknown or other-topic entry is rejected.
 */
export function appendMemory(ledger: MemoryLedger, entry: MemoryEntry): MemoryLedger {
  const existing = ledger.find((candidate) => candidate.id === entry.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(entry)) throw new Error("Memory id already used for different content.");
    return ledger;
  }
  if (entry.standing && entry.validUntil !== undefined) throw new Error("A standing entry cannot expire.");
  if (entry.validFrom !== undefined && entry.validUntil !== undefined && entry.validUntil < entry.validFrom) {
    throw new Error("A memory cannot end before it starts.");
  }
  if (entry.supersedes !== undefined) {
    const target = ledger.find((candidate) => candidate.id === entry.supersedes);
    if (!target || target.topic !== entry.topic) throw new Error("A correction must replace an earlier entry on the same topic.");
  }
  return [...ledger, entry];
}

export function isSuperseded(ledger: MemoryLedger, id: string): boolean {
  return ledger.some((entry) => entry.supersedes === id);
}

/** Binding entries in effect on `today`: not corrected, not expired, and (unless `includeUpcoming`) already started. */
export function activeMemory(
  ledger: MemoryLedger, today: string, topic?: string, options: { includeUpcoming?: boolean } = {},
): MemoryEntry[] {
  return ledger.filter((entry) =>
    BINDING.has(entry.kind) && (topic === undefined || entry.topic === topic) &&
    !isSuperseded(ledger, entry.id) &&
    (options.includeUpcoming || entry.validFrom === undefined || entry.validFrom <= today) &&
    (entry.validUntil === undefined || entry.validUntil >= today));
}

export function memoryHistory(ledger: MemoryLedger, topic: string): MemoryEntry[] {
  return ledger.filter((entry) => entry.topic === topic);
}
