import { createHash } from "node:crypto";
import { EXPLANATION_CHARS } from "./figure";
import { EFFORT_RATED_TOPIC } from "./observation-topics";
import { statedTwoADays, type CoachContext, type CoachQuestion } from "./context";
import type { GarminSummary } from "./garmin-summary";
import { isSuperseded, type MemoryEntry, type MemoryLedger } from "./memory";
import type { BiometricSummary, TrainingSummary } from "./training-summary";
import type { Trigger } from "./triggers";

/** Topics that hold plan logistics only. Any other topic is treated as health information. */
const TRAINING_TOPICS: ReadonlySet<string> = new Set([
  "activity_result", "authority", "equipment", "goal", "pool", "preference", "program", "program_ownership", "race", "schedule", "swim",
]);

const MAX_TEXT = 500;
const MAX_ITEMS = 50;
const MAX_DEPTH = 5;

/** Records the athlete's consents and the log of model calls. They are about the coach, never for it. */
export const CONSENT_TOPIC = "health-consent";
export const GARMIN_CONSENT_TOPIC = "garmin-consent";
export const MODEL_CALL_TOPIC = "model-call";
/** Ratings travel as structured evidence, never as raw memory. */
export { EFFORT_RATED_TOPIC };
const INTERNAL_TOPICS: ReadonlySet<string> = new Set([CONSENT_TOPIC, GARMIN_CONSENT_TOPIC, MODEL_CALL_TOPIC, EFFORT_RATED_TOPIC]);

/** Memory topics that carry health information and so need consent; the rest of the ledger is internal or logistics. */
export function isHealthTopic(topic: string): boolean {
  return !TRAINING_TOPICS.has(topic) && !INTERNAL_TOPICS.has(topic);
}

export type ModelInput = {
  today: string;
  context: CoachContext;
  memory: MemoryLedger;
  limitations: readonly Trigger[];
  /** Numbers about training: load, lifts, cardio, schedule. Always sent when present. */
  training?: TrainingSummary;
  /** Body measurements. Sent only with health consent. */
  biometrics?: BiometricSummary;
  /** What the athlete's watch recorded. Sent only with Garmin consent; its heart-rate figures also need health consent. */
  garmin?: GarminSummary;
  /** Names and addresses that must not leave, such as the display name and email. */
  identity?: readonly string[];
  /** The app's movements the coach may prescribe from, as `catalogLines` writes them. Reference data, nothing about the athlete. */
  catalog?: readonly string[];
  /** The plan the coach wrote earlier, for it to review. Its own words, kept whole and scrubbed. */
  currentPlan?: unknown;
  /** What a specialist is asked to work from, computed by the application. Each tier goes only with the consent it needs. */
  brief?: SpecialistBrief;
};

/** A specialist's working data in tiers: training numbers always, watch data with Garmin consent, heart figures with Garmin and health consent. */
export type SpecialistBrief = { kind: string; training?: unknown; garmin?: unknown; health?: unknown };

export type HealthConsent = { granted: boolean };
/** Garmin-derived data has its own consent, on top of health consent for the figures that are health information. */
export type OutboundConsent = HealthConsent & { garmin?: boolean };

export type ModelPayload = {
  today: string;
  context: CoachContext;
  memory: MemoryEntry[];
  limitations: { shared: false } | { shared: true; items: Trigger[] };
  training: TrainingSummary | null;
  biometrics: BiometricSummary | null;
  garmin: GarminSummary | null;
  catalog?: string[];
  currentPlan?: unknown;
  brief?: SpecialistBrief;
};

/** What was sent, without the content itself. */
export type OutboundManifest = {
  tiers: ("training" | "health" | "garmin")[];
  fields: string[];
  memoryEntries: number;
  withheld: { limitations: boolean; memoryEntries: number; biometrics: boolean; garmin: boolean };
  sha256: string;
  bytes: number;
};

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const URL = /\b(?:https?:\/\/|www\.)\S+/gi;
const PHONE = /\+\d[\d\s().-]{7,}\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\b\d{10,}\b/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Best effort for text the athlete typed; the structure of the payload is the real boundary. */
export function scrubText(text: string, identity: readonly string[], max = MAX_TEXT): string {
  let out = text.replace(EMAIL, "[removed]").replace(URL, "[removed]").replace(PHONE, "[removed]");
  for (const term of identity) {
    const trimmed = term.trim();
    if (trimmed.length >= 2) out = out.replace(new RegExp(escapeRegExp(trimmed), "gi"), "[removed]");
  }
  return out.length > max ? out.slice(0, max) : out;
}

const scrub = scrubText;

// Older ledgers and embedded briefs can predate the intake projection.
const sharedEntries = (value: object, limit: number) => Object.entries(value).filter(([key]) => key !== "mustKeep").slice(0, limit);

function clean(value: unknown, identity: readonly string[], depth = 0): unknown {
  if (typeof value === "string") return scrub(value, identity);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (depth >= MAX_DEPTH || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((entry) => clean(entry, identity, depth + 1)).filter((entry) => entry !== undefined);
  }
  const entries: [string, unknown][] = [];
  for (const [key, entry] of sharedEntries(value, MAX_ITEMS)) {
    const cleaned = clean(entry, identity, depth + 1);
    if (cleaned !== undefined) entries.push([scrub(key, identity), cleaned]);
  }
  return Object.fromEntries(entries);
}

/**
 * A plan the coach wrote is nested deeper than typed text ever is, so it gets its own limits: every
 * string is scrubbed, but sessions, parts and stations are kept whole.
 */
const PLAN_DEPTH = 12;
const PLAN_ITEMS = 200;
const PLAN_TEXT = EXPLANATION_CHARS;
function sharePlan(value: unknown, identity: readonly string[], depth = 0): unknown {
  if (typeof value === "string") return scrub(value, identity, PLAN_TEXT);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (depth >= PLAN_DEPTH || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.slice(0, PLAN_ITEMS).map((entry) => sharePlan(entry, identity, depth + 1)).filter((entry) => entry !== undefined);
  const entries: [string, unknown][] = [];
  for (const [key, entry] of sharedEntries(value, PLAN_ITEMS)) {
    const shared = sharePlan(entry, identity, depth + 1);
    if (shared !== undefined) entries.push([scrub(key, identity), shared]);
  }
  return Object.fromEntries(entries);
}

function strings(values: readonly string[] | undefined, identity: readonly string[]): string[] | undefined {
  return values?.slice(0, MAX_ITEMS).map((entry) => scrub(entry, identity));
}

function shareBrief(brief: SpecialistBrief, consent: OutboundConsent, identity: readonly string[]): SpecialistBrief {
  const shared: SpecialistBrief = { kind: scrub(brief.kind, identity) };
  if (brief.training !== undefined) shared.training = sharePlan(brief.training, identity);
  if (brief.garmin !== undefined && consent.garmin === true) shared.garmin = sharePlan(brief.garmin, identity);
  if (brief.health !== undefined && consent.garmin === true && consent.granted) shared.health = sharePlan(brief.health, identity);
  return shared;
}

function shareLimitation(trigger: Trigger, identity: readonly string[]): Trigger {
  const shared: Trigger = { label: scrub(trigger.label, identity) };
  if (trigger.patterns) shared.patterns = strings(trigger.patterns, identity);
  if (trigger.slugs) shared.slugs = strings(trigger.slugs, identity);
  if (trigger.muscles) shared.muscles = strings(trigger.muscles, identity);
  if (trigger.regions) shared.regions = strings(trigger.regions, identity);
  if (trigger.except) shared.except = strings(trigger.except, identity);
  return shared;
}

function shareMemory(entry: MemoryEntry, identity: readonly string[]): MemoryEntry {
  const shared: MemoryEntry = {
    id: entry.id, kind: entry.kind, topic: entry.topic, source: entry.source,
    recordedAt: entry.recordedAt, data: entry.topic === "activity_result" ? sharePlan(entry.data, identity) : clean(entry.data, identity),
  };
  if (entry.validFrom !== undefined) shared.validFrom = entry.validFrom;
  if (entry.validUntil !== undefined) shared.validUntil = entry.validUntil;
  if (entry.standing !== undefined) shared.standing = entry.standing;
  if (entry.supersedes !== undefined) shared.supersedes = entry.supersedes;
  return shared;
}

/** The two-a-days value the coach reads is the athlete's own statement when there is one, as in the context. */
function withStatedSchedule(training: TrainingSummary, memory: MemoryLedger, today: string): TrainingSummary {
  const stated = statedTwoADays(memory, today);
  return stated === null ? training : { ...training, schedule: { ...training.schedule, twoADays: stated } };
}

function withoutHealth(context: CoachContext): CoachContext {
  const kept = context.questions.filter((question) =>
    question.code !== "confirm_limitations" && question.code !== "limitations_unreadable");
  const safety: CoachQuestion = { code: "limitations_unreadable", blocks: "safety" };
  return { ...context, limitations: { status: "missing", why: "not_shared" }, questions: [safety, ...kept] };
}

export type PreparedPayload = { payload: ModelPayload; body: string; manifest: OutboundManifest };

const PREPARED = new WeakSet<object>();

/** True only for an object this module built, so a provider can refuse anything assembled elsewhere. */
export function isPrepared(value: object): boolean {
  return PREPARED.has(value);
}

/** Heart rate and training effect are health information, and so is what is read from them; the rest is training. */
function shareGarmin(garmin: GarminSummary, consent: OutboundConsent, identity: readonly string[]): GarminSummary {
  const health = consent.granted;
  const shared: GarminSummary = {
    ...garmin,
    activities: garmin.activities.map((activity) => {
      if (health) return activity;
      const withheld = { ...activity, heart: null };
      delete withheld.kind;
      return withheld;
    }),
  };
  return clean(shared, identity) as GarminSummary;
}

/**
 * Builds the only thing a model provider receives. The payload is assembled field by field, so
 * nothing on the input that is not named here can leave; it carries no identifier at all. Health
 * information goes only with consent, and without it the coach is told limitations are unknown,
 * which keeps every change that depends on them blocked. Data from the athlete's Garmin account
 * goes only with its own consent.
 */
export function prepareModelPayload(input: ModelInput, consent: OutboundConsent): PreparedPayload {
  const identity = input.identity ?? [];
  const inEffect = input.memory.filter((entry) =>
    !isSuperseded(input.memory, entry.id) && !INTERNAL_TOPICS.has(entry.topic) &&
    (entry.validUntil === undefined || entry.validUntil >= input.today));
  const allowed = inEffect.filter((entry) => consent.granted || TRAINING_TOPICS.has(entry.topic));
  const garminShared = consent.garmin === true && input.garmin !== undefined;
  // A brief can carry Garmin-derived facts of its own, which go with the same consent: the manifest counts them as Garmin data sent or withheld.
  const garminInBrief = input.brief?.garmin !== undefined;
  const garminSent = consent.garmin === true && (input.garmin !== undefined || garminInBrief);

  const payload: ModelPayload = {
    today: input.today,
    context: consent.granted ? input.context : withoutHealth(input.context),
    memory: allowed.map((entry) => shareMemory(entry, identity)),
    limitations: consent.granted
      ? { shared: true, items: input.limitations.map((trigger) => shareLimitation(trigger, identity)) }
      : { shared: false },
    training: input.training ? clean(withStatedSchedule(input.training, input.memory, input.today), identity) as TrainingSummary : null,
    biometrics: consent.granted && input.biometrics ? clean(input.biometrics, identity) as BiometricSummary : null,
    garmin: garminShared ? shareGarmin(input.garmin!, consent, identity) : null,
    ...(input.catalog ? { catalog: [...input.catalog] } : {}),
    ...(input.currentPlan !== undefined ? { currentPlan: sharePlan(input.currentPlan, identity) } : {}),
    ...(input.brief ? { brief: shareBrief(input.brief, consent, identity) } : {}),
  };
  const body = JSON.stringify(payload);

  const prepared: PreparedPayload = {
    payload,
    body,
    manifest: {
      tiers: [...(consent.granted ? ["training", "health"] as const : ["training"] as const), ...(garminSent ? ["garmin" as const] : [])],
      fields: Object.keys(payload),
      memoryEntries: payload.memory.length,
      withheld: {
        limitations: !consent.granted && input.limitations.length > 0,
        memoryEntries: inEffect.length - allowed.length,
        biometrics: !consent.granted && input.biometrics !== undefined,
        garmin: !garminSent && (input.garmin !== undefined || garminInBrief),
      },
      sha256: createHash("sha256").update(body).digest("hex"),
      bytes: Buffer.byteLength(body),
    },
  };
  PREPARED.add(prepared);
  return prepared;
}
