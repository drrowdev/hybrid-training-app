import { formatPoolLengthInput, parsePoolCourse, type PoolCourse } from "@hta/domain";

/**
 * What the athlete holds true of their swimming, kept with them and not with a plan (`profiles.swim_profile`, migration 0177): the pool they swim in, the strokes they know, the kit they have, how
 * they would call their experience and the distance they swim without stopping. Each fact is its own and carries the day it was given, so that one never given stays unknown and an old one says so.
 * The swimming setup and the coach read it and neither asks for it again; a plan keeps what it was set up with. Free of anything the server alone holds.
 */
export const SWIM_STROKES = ["freestyle", "backstroke", "breaststroke", "butterfly"] as const;
export type SwimStrokeFact = (typeof SWIM_STROKES)[number];
export const SWIM_KIT = ["kickboard", "pull_buoy", "fins", "paddles", "snorkel"] as const;
export type SwimKitFact = (typeof SWIM_KIT)[number];
/** As the setup asks it: beginner, returning, a regular swimmer, experienced. */
export const SWIM_EXPERIENCE = ["beginner", "returning", "regular", "trained"] as const;
export type SwimExperienceFact = (typeof SWIM_EXPERIENCE)[number];

export const STROKE_LABEL: Record<SwimStrokeFact, string> = { freestyle: "Freestyle", backstroke: "Backstroke", breaststroke: "Breaststroke", butterfly: "Butterfly" };
export const KIT_LABEL: Record<SwimKitFact, string> = { kickboard: "Kickboard", pull_buoy: "Pull buoy", fins: "Fins", paddles: "Paddles", snorkel: "Snorkel" };
export const EXPERIENCE_LABEL: Record<SwimExperienceFact, string> = { beginner: "Beginner", returning: "Returning", regular: "Regular swimmer", trained: "Experienced" };

/** The experience a plan's setup holds, for the one the athlete chose, and back. */
export const SETUP_EXPERIENCE = { beginner: "learning", returning: "returning", regular: "recreational", trained: "trained" } as const;
export const experienceOfSetup = (setup: "learning" | "returning" | "recreational" | "trained"): SwimExperienceFact =>
  (Object.entries(SETUP_EXPERIENCE).find(([, value]) => value === setup)?.[0] ?? "beginner") as SwimExperienceFact;

export const COMFORTABLE_METRES_MAX = 1_000_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type SwimProfile = {
  version: 1;
  pool?: { numerator: number; denominator: number; unit: "m" | "yd"; on: string };
  strokes?: { value: SwimStrokeFact[]; on: string };
  equipment?: { value: SwimKitFact[]; on: string };
  experience?: { value: SwimExperienceFact; on: string };
  comfortableMetres?: { value: number; on: string };
};

/** What a change sets: a fact given, or null to take it away; a fact left out is not touched. */
export type SwimFactsChange = {
  pool?: PoolCourse | null;
  strokes?: readonly SwimStrokeFact[] | null;
  equipment?: readonly SwimKitFact[] | null;
  experience?: SwimExperienceFact | null;
  comfortableMetres?: number | null;
};

/** One change of the facts and the day it is given. */
export type SwimFactsStep = { change: SwimFactsChange; on: string };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const isDay = (value: unknown): value is string => typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const inOrder = <T extends string>(order: readonly T[], values: readonly string[]): T[] => order.filter((item) => values.includes(item));
const listOf = <T extends string>(order: readonly T[], value: unknown): T[] | null => (Array.isArray(value) && value.every((item) => order.includes(item as T)) ? inOrder(order, value as string[]) : null);

/** The facts that are what a fact is, and none that are not: a value that cannot be read is left out and is unknown, never repaired. Null when nothing is left. */
export function parseSwimProfile(value: unknown): SwimProfile | null {
  if (!isRow(value)) return null;
  const out: SwimProfile = { version: 1 };
  const pool = value["pool"];
  if (isRow(pool) && isDay(pool["on"]) && (pool["unit"] === "m" || pool["unit"] === "yd")) {
    const course = parsePoolCourse({ lengthNumerator: Number(pool["numerator"]), lengthDenominator: Number(pool["denominator"]), unit: pool["unit"] });
    if (course.ok) out.pool = { numerator: course.value.numerator, denominator: course.value.denominator, unit: course.value.unit, on: pool["on"] };
  }
  const strokes = isRow(value["strokes"]) ? listOf(SWIM_STROKES, value["strokes"]["value"]) : null;
  if (strokes && isRow(value["strokes"]) && isDay(value["strokes"]["on"])) out.strokes = { value: strokes, on: value["strokes"]["on"] };
  const kit = isRow(value["equipment"]) ? listOf(SWIM_KIT, value["equipment"]["value"]) : null;
  if (kit && isRow(value["equipment"]) && isDay(value["equipment"]["on"])) out.equipment = { value: kit, on: value["equipment"]["on"] };
  const experience = value["experience"];
  if (isRow(experience) && SWIM_EXPERIENCE.some((entry) => entry === experience["value"]) && isDay(experience["on"])) out.experience = { value: experience["value"] as SwimExperienceFact, on: experience["on"] };
  const comfortable = value["comfortableMetres"];
  if (isRow(comfortable) && typeof comfortable["value"] === "number" && Number.isInteger(comfortable["value"]) && comfortable["value"] >= 0 && comfortable["value"] <= COMFORTABLE_METRES_MAX && isDay(comfortable["on"])) {
    out.comfortableMetres = { value: comfortable["value"], on: comfortable["on"] };
  }
  return Object.keys(out).length > 1 ? out : null;
}

/** The swimming facts a profile row holds; null when it holds none or has no such column yet. */
export const swimProfileOfRow = (row: Row | null | undefined): SwimProfile | null => parseSwimProfile(row?.["swim_profile"]);

/** The course a pool fact is. */
export const courseOf = (pool: NonNullable<SwimProfile["pool"]>): PoolCourse => ({ numerator: pool.numerator, denominator: pool.denominator, unit: pool.unit });

/** The length of a pool in metres, to a centimetre; a yard pool is 0.9144 m a yard. */
export const poolMetresOf = (course: Pick<PoolCourse, "numerator" | "denominator" | "unit">): number => Math.round((course.numerator / course.denominator) * (course.unit === "yd" ? 0.9144 : 1) * 100) / 100;

/** What a person calls a pool: by length, as the setup lists them; anything else is typed. */
export const SWIM_POOLS = [{ key: "25m", label: "25 m", length: "25", unit: "m" }, { key: "33m", label: "33⅓ m", length: "100/3", unit: "m" }, { key: "50m", label: "50 m", length: "50", unit: "m" }, { key: "25yd", label: "25 yd", length: "25", unit: "yd" }] as const;

/** A pool as it is said: "25 m", "33⅓ m", "25 yd", or its length; "Not set" when none is given. */
export function poolWords(pool: Pick<NonNullable<SwimProfile["pool"]>, "numerator" | "denominator" | "unit"> | undefined): string {
  if (!pool) return "Not set";
  const preset = SWIM_POOLS.find((entry) => entry.unit === pool.unit && entry.length === (pool.denominator === 1 ? String(pool.numerator) : `${pool.numerator}/${pool.denominator}`));
  if (preset) return preset.label;
  return pool.unit === "yd" ? `${Math.round((pool.numerator / pool.denominator) * 100) / 100} yd` : `${poolMetresOf(pool)} m`;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * The facts once a change is made on `on`: each fact it sets is given that day, unless it is the fact that was already held, which keeps its own. A fact it takes away is unknown again. Pure: the profile given is not changed.
 */
export function withSwimFacts(previous: SwimProfile | null, change: SwimFactsChange, on: string): SwimProfile {
  const next: SwimProfile = { ...(previous ?? { version: 1 }), version: 1 };
  if (change.pool !== undefined) {
    const was = previous?.pool;
    if (change.pool === null) delete next.pool;
    else if (!was || was.numerator !== change.pool.numerator || was.denominator !== change.pool.denominator || was.unit !== change.pool.unit) next.pool = { numerator: change.pool.numerator, denominator: change.pool.denominator, unit: change.pool.unit, on };
  }
  if (change.strokes !== undefined) {
    const value = change.strokes === null ? null : inOrder(SWIM_STROKES, change.strokes);
    if (value === null) delete next.strokes;
    else if (!previous?.strokes || !sameList(previous.strokes.value, value)) next.strokes = { value, on };
  }
  if (change.equipment !== undefined) {
    const value = change.equipment === null ? null : inOrder(SWIM_KIT, change.equipment);
    if (value === null) delete next.equipment;
    else if (!previous?.equipment || !sameList(previous.equipment.value, value)) next.equipment = { value, on };
  }
  if (change.experience !== undefined) {
    if (change.experience === null) delete next.experience;
    else if (previous?.experience?.value !== change.experience) next.experience = { value: change.experience, on };
  }
  if (change.comfortableMetres !== undefined) {
    if (change.comfortableMetres === null) delete next.comfortableMetres;
    else if (previous?.comfortableMetres?.value !== change.comfortableMetres) next.comfortableMetres = { value: change.comfortableMetres, on };
  }
  return next;
}

/** Whether two profiles hold the same facts, each given the same day: one that holds no fact is the same as none. */
export const sameSwimProfile = (a: SwimProfile | null, b: SwimProfile | null): boolean => {
  const held = (profile: SwimProfile | null): SwimProfile | null => (profile && Object.keys(profile).length > 1 ? profile : null);
  return JSON.stringify(held(a)) === JSON.stringify(held(b));
};

/** What the swimming setup starts from: the facts the athlete gave before, and the ones they did not left as the setup's own first choices. */
export type SwimSetupDefaults = {
  pool: "25m" | "50m" | "25yd" | "custom" | null;
  customLength: string;
  customUnit: "m" | "yd";
  strokes: SwimStrokeFact[] | null;
  equipment: SwimKitFact[] | null;
  experience: SwimExperienceFact | null;
  comfortableMetres: number | null;
};

export function swimSetupDefaults(profile: SwimProfile | null): SwimSetupDefaults {
  const pool = profile?.pool;
  let preset: SwimSetupDefaults["pool"] = null;
  if (pool) preset = pool.denominator === 1 && pool.unit === "m" && pool.numerator === 25 ? "25m" : pool.denominator === 1 && pool.unit === "m" && pool.numerator === 50 ? "50m" : pool.denominator === 1 && pool.unit === "yd" && pool.numerator === 25 ? "25yd" : "custom";
  return {
    pool: preset, customLength: pool && preset === "custom" ? formatPoolLengthInput(courseOf(pool)) : "", customUnit: pool?.unit ?? "m",
    strokes: profile?.strokes?.value ?? null, equipment: profile?.equipment?.value ?? null, experience: profile?.experience?.value ?? null, comfortableMetres: profile?.comfortableMetres?.value ?? null,
  };
}
