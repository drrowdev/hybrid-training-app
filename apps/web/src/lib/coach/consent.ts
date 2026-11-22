import { activeMemory, appendMemory, type MemoryEntry, type MemoryLedger } from "./memory";
import {
  CONSENT_TOPIC, GARMIN_CONSENT_TOPIC, isHealthTopic, MODEL_CALL_TOPIC, type HealthConsent, type OutboundManifest,
} from "./outbound";

/** Bump when the disclosure the athlete agrees to changes, so older agreements can be asked again. */
export const CONSENT_VERSION = 1;
export const GARMIN_CONSENT_VERSION = 1;

export type ConsentState = HealthConsent & { since: string | null; version: number | null };

function current(ledger: MemoryLedger, today: string, topic: string): MemoryEntry | undefined {
  return activeMemory(ledger, today, topic).filter((entry) => entry.source === "athlete").at(-1);
}

/** No answer means no consent. The latest agreement or withdrawal the athlete made decides. */
function stateOf(ledger: MemoryLedger, today: string, topic: string): ConsentState {
  const entry = current(ledger, today, topic);
  const data = entry?.data as { granted?: unknown; version?: unknown } | undefined;
  if (!entry || data?.granted !== true) return { granted: false, since: null, version: null };
  return { granted: true, since: entry.recordedAt, version: typeof data.version === "number" ? data.version : null };
}

export const currentHealthConsent = (ledger: MemoryLedger, today: string): ConsentState => stateOf(ledger, today, CONSENT_TOPIC);
export const currentGarminConsent = (ledger: MemoryLedger, today: string): ConsentState => stateOf(ledger, today, GARMIN_CONSENT_TOPIC);

type Choice = { id: string; today: string };

function record(ledger: MemoryLedger, choice: Choice, topic: string, data: { granted: boolean; version: number }): MemoryLedger {
  const previous = current(ledger, choice.today, topic);
  return appendMemory(ledger, {
    id: choice.id, kind: "statement", topic, source: "athlete", recordedAt: choice.today, standing: true,
    ...(previous ? { supersedes: previous.id } : {}), data,
  });
}

function grant(ledger: MemoryLedger, choice: Choice, topic: string, version: number): MemoryLedger {
  const state = stateOf(ledger, choice.today, topic);
  return state.granted && state.version === version ? ledger : record(ledger, choice, topic, { granted: true, version });
}

function withdraw(ledger: MemoryLedger, choice: Choice, topic: string, version: number): MemoryLedger {
  return stateOf(ledger, choice.today, topic).granted ? record(ledger, choice, topic, { granted: false, version }) : ledger;
}

/** Reachable only from an explicit action by the athlete in server code. */
export const grantHealthConsent = (ledger: MemoryLedger, choice: Choice, version = CONSENT_VERSION): MemoryLedger =>
  grant(ledger, choice, CONSENT_TOPIC, version);
export const withdrawHealthConsent = (ledger: MemoryLedger, choice: Choice): MemoryLedger =>
  withdraw(ledger, choice, CONSENT_TOPIC, CONSENT_VERSION);

/** Consent to send data from the athlete's Garmin account to the model, kept apart from health consent. */
export const grantGarminConsent = (ledger: MemoryLedger, choice: Choice, version = GARMIN_CONSENT_VERSION): MemoryLedger =>
  grant(ledger, choice, GARMIN_CONSENT_TOPIC, version);
export const withdrawGarminConsent = (ledger: MemoryLedger, choice: Choice): MemoryLedger =>
  withdraw(ledger, choice, GARMIN_CONSENT_TOPIC, GARMIN_CONSENT_VERSION);

/** What the athlete can ask to have erased when withdrawing: every entry that carries health information. */
export function healthMemoryIds(ledger: MemoryLedger): string[] {
  return ledger.filter((entry) => isHealthTopic(entry.topic)).map((entry) => entry.id);
}

export type ModelCallRecord = {
  id: string;
  today: string;
  tier: string;
  deployment: string;
  manifest: OutboundManifest;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  requestId: string | null;
};

/** One content-free entry per call: what kinds of data went, how much, to which model, at what cost. */
export function recordModelCall(ledger: MemoryLedger, call: ModelCallRecord): MemoryLedger {
  const { manifest } = call;
  return appendMemory(ledger, {
    id: call.id, kind: "action", topic: MODEL_CALL_TOPIC, source: "app", recordedAt: call.today,
    data: {
      tier: call.tier, deployment: call.deployment, requestId: call.requestId,
      tiers: manifest.tiers, fields: manifest.fields, memoryEntries: manifest.memoryEntries, withheld: manifest.withheld,
      sha256: manifest.sha256, bytes: manifest.bytes,
      inputTokens: call.inputTokens, outputTokens: call.outputTokens, costUsd: call.costUsd,
    },
  });
}
