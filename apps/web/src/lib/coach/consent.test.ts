import { describe, expect, it } from "vitest";
import {
  CONSENT_VERSION, currentGarminConsent, currentHealthConsent, GARMIN_CONSENT_VERSION, grantGarminConsent, grantHealthConsent,
  healthMemoryIds, recordModelCall, withdrawGarminConsent, withdrawHealthConsent,
} from "./consent";
import { assembleCoachContext } from "./context";
import { activeMemory, appendMemory, type MemoryEntry, type MemoryLedger } from "./memory";
import { prepareModelPayload, type ModelInput } from "./outbound";

const context = assembleCoachContext({
  today: "2026-11-22",
  profile: { trainingDaysPerWeek: 5, allowsTwoADays: true },
  limitations: { read: "ok", active: 1 },
  goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
  programs: [{ endsOn: "2027-01-10" }],
  upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000,
  swim: { plans: 1 }, readiness: { latestDate: "2026-11-21" },
});

const entry = (overrides: Partial<MemoryEntry> & { id: string }): MemoryEntry =>
  ({ kind: "statement", topic: "pool", source: "athlete", recordedAt: "2026-11-22", data: {}, ...overrides });
const send = (memory: MemoryLedger, consent: boolean) => {
  const input: ModelInput = { today: "2026-11-22", context, memory, limitations: [] };
  return prepareModelPayload(input, { granted: consent });
};

describe("coach consent and call log", () => {
  it("treats no answer as no consent, and the latest choice as the one in force", () => {
    let ledger: MemoryLedger = [];
    expect(currentHealthConsent(ledger, "2026-11-22")).toEqual({ granted: false, since: null, version: null });
    ledger = grantHealthConsent(ledger, { id: "consent-1", today: "2026-11-22" });
    expect(currentHealthConsent(ledger, "2026-11-23")).toEqual({ granted: true, since: "2026-11-22", version: CONSENT_VERSION });
    ledger = withdrawHealthConsent(ledger, { id: "consent-2", today: "2026-12-01" });
    expect(currentHealthConsent(ledger, "2026-12-01").granted).toBe(false);
    ledger = grantHealthConsent(ledger, { id: "consent-3", today: "2026-12-05" });
    expect(currentHealthConsent(ledger, "2026-12-05")).toMatchObject({ granted: true, since: "2026-12-05" });
    expect(activeMemory(ledger, "2026-12-05", "health-consent").map((item) => item.id)).toEqual(["consent-3"]);
  });

  it("keeps the history of every grant and withdrawal, written only as the athlete's own statements", () => {
    let ledger = grantHealthConsent([], { id: "c1", today: "2026-11-22" });
    ledger = withdrawHealthConsent(ledger, { id: "c2", today: "2026-11-23" });
    expect(ledger.map((item) => [item.id, item.kind, item.source, item.supersedes])).toEqual([
      ["c1", "statement", "athlete", undefined], ["c2", "statement", "athlete", "c1"],
    ]);
  });

  it("does nothing when the choice is already in force, and asks again when the disclosure changes", () => {
    const granted = grantHealthConsent([], { id: "c1", today: "2026-11-22" });
    expect(grantHealthConsent(granted, { id: "c2", today: "2026-11-23" })).toBe(granted);
    expect(withdrawHealthConsent([], { id: "c1", today: "2026-11-22" })).toEqual([]);
    const newer = grantHealthConsent(granted, { id: "c3", today: "2026-11-24" }, CONSENT_VERSION + 1);
    expect(currentHealthConsent(newer, "2026-11-24").version).toBe(CONSENT_VERSION + 1);
  });

  it("DC-K4 only lets a coach-authored or app-authored entry stand in for consent if the athlete wrote it", () => {
    const forged = appendMemory([], entry({ id: "x", topic: "health-consent", source: "coach", kind: "hypothesis", data: { granted: true, version: 1 } }));
    expect(currentHealthConsent(forged, "2026-11-22").granted).toBe(false);
    const byApp = appendMemory([], entry({ id: "y", topic: "health-consent", source: "app", kind: "observation", data: { granted: true, version: 1 } }));
    expect(currentHealthConsent(byApp, "2026-11-22").granted).toBe(false);
  });

  it("never sends consent or call-log entries to the model, even with consent, and does not count them as withheld", () => {
    let ledger = grantHealthConsent([], { id: "consent-1", today: "2026-11-22" });
    ledger = appendMemory(ledger, entry({ id: "pool-1", topic: "pool", data: { closed: "2026-11-23" } }));
    ledger = appendMemory(ledger, entry({ id: "injury-1", topic: "limitation", data: { note: "left hip" } }));
    const withConsent = send(ledger, true);
    expect(withConsent.payload.memory.map((item) => item.id)).toEqual(["pool-1", "injury-1"]);
    const without = send(ledger, false);
    expect(without.payload.memory.map((item) => item.id)).toEqual(["pool-1"]);
    expect(without.manifest.withheld.memoryEntries).toBe(1);
    expect(without.body).not.toMatch(/health-consent|consent-1/);
  });

  it("lists exactly the entries that carry health information, for erasing on withdrawal", () => {
    let ledger = grantHealthConsent([], { id: "consent-1", today: "2026-11-22" });
    ledger = appendMemory(ledger, entry({ id: "pool-1", topic: "pool" }));
    ledger = appendMemory(ledger, entry({ id: "injury-1", topic: "limitation" }));
    ledger = appendMemory(ledger, entry({ id: "mri-1", topic: "imaging" }));
    expect(healthMemoryIds(ledger)).toEqual(["injury-1", "mri-1"]);
  });

  it("keeps Garmin consent apart from health consent, so neither stands in for the other", () => {
    let ledger = grantHealthConsent([], { id: "h1", today: "2026-11-22" });
    expect(currentGarminConsent(ledger, "2026-11-22").granted).toBe(false);
    ledger = grantGarminConsent(ledger, { id: "g1", today: "2026-11-23" });
    expect(currentGarminConsent(ledger, "2026-11-23")).toEqual({ granted: true, since: "2026-11-23", version: GARMIN_CONSENT_VERSION });
    ledger = withdrawHealthConsent(ledger, { id: "h2", today: "2026-11-24" });
    expect(currentHealthConsent(ledger, "2026-11-24").granted).toBe(false);
    expect(currentGarminConsent(ledger, "2026-11-24").granted).toBe(true);
    ledger = withdrawGarminConsent(ledger, { id: "g2", today: "2026-11-25" });
    expect(currentGarminConsent(ledger, "2026-11-25").granted).toBe(false);
    expect(ledger.filter((item) => item.topic === "garmin-consent").map((item) => [item.id, item.source, item.supersedes]))
      .toEqual([["g1", "athlete", undefined], ["g2", "athlete", "g1"]]);
    expect(grantGarminConsent(ledger, { id: "g3", today: "2026-11-26" }, GARMIN_CONSENT_VERSION + 1).at(-1)!.data)
      .toEqual({ granted: true, version: GARMIN_CONSENT_VERSION + 1 });
  });

  it("only accepts a Garmin agreement the athlete wrote, and never sends it to the model or counts it as health data", () => {
    const forged = appendMemory([], entry({ id: "x", topic: "garmin-consent", source: "coach", kind: "hypothesis", data: { granted: true, version: 1 } }));
    expect(currentGarminConsent(forged, "2026-11-22").granted).toBe(false);
    let ledger = grantGarminConsent([], { id: "g1", today: "2026-11-22" });
    ledger = appendMemory(ledger, entry({ id: "pool-1", topic: "pool" }));
    const { body, manifest } = send(ledger, true);
    expect(body).not.toMatch(/garmin-consent|g1/);
    expect(manifest.withheld.memoryEntries).toBe(0);
    expect(healthMemoryIds(ledger)).toEqual([]);
  });

  it("logs each model call without content: kinds of data, counts, hash, tokens, cost", () => {
    const prepared = send([entry({ id: "injury-1", topic: "limitation", data: { note: "left hip impingement" } })], true);
    const ledger = recordModelCall([], {
      id: "call-1", today: "2026-11-22", tier: "plan", deployment: "gpt-6-2-astra", manifest: prepared.manifest,
      inputTokens: 1700, outputTokens: 11700, costUsd: 0.58, requestId: "req-1",
    });
    expect(ledger[0]).toMatchObject({ kind: "action", source: "app", topic: "model-call", id: "call-1" });
    expect(ledger[0]!.data).toMatchObject({
      tier: "plan", deployment: "gpt-6-2-astra", tiers: ["training", "health"], sha256: prepared.manifest.sha256,
      inputTokens: 1700, outputTokens: 11700, costUsd: 0.58, requestId: "req-1",
    });
    expect(JSON.stringify(ledger)).not.toMatch(/impingement|left hip/);
    expect(JSON.stringify(ledger[0]!.data).length).toBeLessThan(2000);
  });
});
