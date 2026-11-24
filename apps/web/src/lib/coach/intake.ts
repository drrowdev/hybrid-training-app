import { appendMemory, type MemoryEntry, type MemoryLedger } from "./memory";

type Row = Record<string, unknown>;
const pick = (source: Row, keys: string[]) => Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
const reported = (item: Row) => item["provenance"] === "reported";

/** Keeps the body region and drops a parenthesised label, which is where diagnoses tend to sit. */
const region = (area: unknown): string => String(area).replace(/\s*\([^)]*\)/g, "").trim();

/**
 * Turns an intake record into the athlete's own statements. Only what the athlete reported goes in, and
 * only functional facts about limitations: the imaging finding, the management decision and the
 * clinician's remarks are left out, so nothing downstream can send them.
 */
export function intakeToLedger(intake: Row, today: string): MemoryLedger {
  let ledger: MemoryLedger = [];
  const add = (topic: string, data: unknown) => {
    const entry: MemoryEntry = { id: `intake-${ledger.length + 1}`, kind: "statement", topic, source: "athlete", recordedAt: today, standing: true, data };
    ledger = appendMemory(ledger, entry);
  };
  const athlete = (intake["athlete"] ?? {}) as Row;
  if (reported(athlete)) {
    const birthYear = typeof athlete["birthYear"] === "number" ? athlete["birthYear"] : null;
    const year = Number(today.slice(0, 4));
    // Only an age leaves, never the birth year; without the birthday it is one of two ages, so it is given as both.
    add("athlete", { ...pick(athlete, ["sex", "heightCm", "trainingYears", "trainingBackground"]), ...(birthYear !== null ? { age: `${year - birthYear - 1} to ${year - birthYear}` } : {}) });
  }
  for (const limitation of (intake["limitations"] as Row[] | undefined ?? []).filter(reported)) {
    add("limitation", { ...pick(limitation, ["status", "aggravators", "tolerated", "mustKeep"]), area: region(limitation["area"]) });
  }
  const goals = (intake["goals"] ?? {}) as Row;
  add("goal", pick(goals, ["main", "alsoWants"]));
  for (const event of (goals["events"] as Row[] | undefined ?? []).filter(reported)) add("race", pick(event, ["name", "date", "target"]));
  for (const constraint of (goals["constraints"] as Row[] | undefined ?? []).filter(reported)) add("preference", { text: constraint["text"] });

  const swimming = (intake["swimming"] ?? {}) as Row;
  const swim: Row = {};
  for (const [key, value] of Object.entries(swimming)) {
    if (value !== null && typeof value === "object" && !Array.isArray(value) && reported(value as Row)) swim[key] = (value as Row)["value"];
  }
  if (swimming["notes"] !== undefined) swim["notes"] = swimming["notes"];
  add("swim", swim);

  const same = (intake["sameDayTraining"] ?? {}) as Row;
  if (reported(same)) add("schedule", pick(same, ["swimWithHybridWorkout", "allowsTwoADays", "athleteStatement"]));
  return ledger;
}
