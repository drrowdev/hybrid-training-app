import type { LastDoneMap } from "./last-done";
import type { CoachPart, PartInterval, PartMovement } from "./session-parts";

/** The most parts a session of a layout may have, and the most stations all its circuits may have between them: what the athlete is shown is a session and not a program, and the layout is kept whole in one row. */
export const MAX_PARTS = 14;
export const MAX_STATIONS = 30;
/** The most lines of what to do a swim, ride, mobility session or run that is not someone else's has. */
export const MAX_STEPS = 8;
export const STEP_CHARS = 100;
export const PART_NOTE_CHARS = 200;
const NAME_CHARS = 60;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const RANGE = /^\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?(?:\s*\/\s*(?:side|leg))?$/;
const ROLES = ["warmup", "main", "accessory", "tendon"] as const;
const INTENSITIES = ["z2", "threshold", "vo2", "alactic"] as const;
const EFFORTS = ["easy", "steady", "hard", "recovery"] as const;

/** A slug as a name to read, for a movement the catalog does not name. */
export function readableSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words === "" ? slug : words.charAt(0).toUpperCase() + words.slice(1);
}

/** The lines of what to do the coach wrote for a session: none given, or a list of non-empty lines of at most 8, each clipped; anything else is reported and not repaired. */
export function readSteps(raw: unknown): { steps: string[] | undefined } | { error: string } {
  if (raw === undefined || raw === null) return { steps: undefined };
  if (!Array.isArray(raw)) return { error: "steps is not a list." };
  if (raw.length > MAX_STEPS) return { error: `steps are more than ${MAX_STEPS}.` };
  const steps: string[] = [];
  for (const entry of raw) {
    const line = typeof entry === "string" ? entry.trim() : "";
    if (line === "") return { error: "a step is not text." };
    steps.push(line.length > STEP_CHARS ? cutAtWord(line, STEP_CHARS) : line);
  }
  return { steps };
}

/** A line cut to the length asked for at the last space, so that a figure at its end is never cut in two. */
function cutAtWord(text: string, max: number): string {
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd();
}

const clip = (value: string, max: number): string => (value.length > max ? value.slice(0, max).trimEnd() : value);
const absent = (value: unknown): boolean => value === undefined || value === null;
const amount = (value: unknown, max: number): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null);
/** Sets or reps: a number of at least one, or the range the app reads ("8-10"). */
const count = (value: unknown): number | string | null => {
  if (typeof value === "number") return value >= 1 ? amount(value, 500) : null;
  return typeof value === "string" && value.trim().length <= 12 && RANGE.test(value.trim()) && Number.parseFloat(value.trim()) >= 1 ? value.trim() : null;
};

function movementOf(raw: unknown, needSets: boolean): PartMovement | null {
  if (!isRow(raw) || typeof raw["slug"] !== "string" || !SLUG.test(raw["slug"])) return null;
  const out: PartMovement = { slug: raw["slug"] };
  if (!absent(raw["sets"])) { const sets = count(raw["sets"]); if (sets === null) return null; out.sets = sets; }
  else if (needSets) return null;
  if (!absent(raw["reps"])) { const reps = count(raw["reps"]); if (reps === null) return null; out.reps = reps; }
  if (!absent(raw["seconds"])) { const seconds = amount(raw["seconds"], 36_000); if (seconds === null) return null; if (seconds > 0) out.seconds = seconds; }
  if (!absent(raw["metres"])) { const metres = amount(raw["metres"], 100_000); if (metres === null) return null; if (metres > 0) out.metres = metres; }
  if (out.reps === undefined && out.seconds === undefined && out.metres === undefined) return null;
  if (!absent(raw["load"])) { if (typeof raw["load"] !== "string" || raw["load"].length > 24) return null; if (raw["load"].trim() !== "") out.load = raw["load"].trim(); }
  if (!absent(raw["restSeconds"])) { const rest = amount(raw["restSeconds"], 3600); if (rest === null || !Number.isInteger(rest)) return null; out.restSeconds = rest; }
  if (!absent(raw["role"])) { if (!(ROLES as readonly unknown[]).includes(raw["role"])) return null; out.role = raw["role"] as (typeof ROLES)[number]; }
  if (!absent(raw["notes"])) { if (typeof raw["notes"] !== "string") return null; if (raw["notes"].trim() !== "") out.notes = clip(raw["notes"].trim(), PART_NOTE_CHARS); }
  return out;
}

function intervalOf(raw: unknown): PartInterval | null {
  if (!isRow(raw) || typeof raw["label"] !== "string" || raw["label"].trim() === "" || !(EFFORTS as readonly unknown[]).includes(raw["effort"])) return null;
  const out: PartInterval = { label: clip(raw["label"].trim(), NAME_CHARS), effort: raw["effort"] as PartInterval["effort"] };
  if (!absent(raw["seconds"])) { const seconds = amount(raw["seconds"], 36_000); if (seconds === null) return null; if (seconds > 0) out.seconds = seconds; }
  if (!absent(raw["metres"])) { const metres = amount(raw["metres"], 100_000); if (metres === null) return null; if (metres > 0) out.metres = metres; }
  return out.seconds === undefined && out.metres === undefined ? null : out;
}

function partOf(raw: unknown): CoachPart | null {
  if (!isRow(raw)) return null;
  if (raw["kind"] === "movement") { const movement = movementOf(raw, true); return movement ? { kind: "movement", ...movement } : null; }
  if (raw["kind"] === "circuit") {
    const rounds = raw["rounds"];
    if (typeof raw["name"] !== "string" || raw["name"].trim() === "" || typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > 20 || !Array.isArray(raw["movements"]) || raw["movements"].length === 0) return null;
    const movements = raw["movements"].map((station) => movementOf(station, false));
    return movements.every((station): station is PartMovement => station !== null) ? { kind: "circuit", name: clip(raw["name"].trim(), NAME_CHARS), rounds, movements } : null;
  }
  if (raw["kind"] === "cardio") {
    if (typeof raw["slug"] !== "string" || !SLUG.test(raw["slug"]) || !(INTENSITIES as readonly unknown[]).includes(raw["intensity"]) || !Array.isArray(raw["intervals"]) || raw["intervals"].length === 0 || raw["intervals"].length > 20) return null;
    const intervals = raw["intervals"].map(intervalOf);
    if (!intervals.every((interval): interval is PartInterval => interval !== null)) return null;
    const out: CoachPart = { kind: "cardio", slug: raw["slug"], intensity: raw["intensity"] as "z2", intervals };
    if (!absent(raw["repeats"])) { if (typeof raw["repeats"] !== "number" || !Number.isInteger(raw["repeats"]) || raw["repeats"] < 1 || raw["repeats"] > 50) return null; out.repeats = raw["repeats"]; }
    if (!absent(raw["notes"])) { if (typeof raw["notes"] !== "string") return null; if (raw["notes"].trim() !== "") out.notes = clip(raw["notes"].trim(), PART_NOTE_CHARS); }
    return out;
  }
  return null;
}

/**
 * A session's parts as the layout keeps them: only the fields a part has, each of the kind it must be. Reports the first part that is not in that form, and the caps on parts and stations, and repairs nothing.
 * What is kept is therefore what can be drawn, and no more than what was asked for.
 */
export function cleanParts(raw: readonly unknown[]): { parts: CoachPart[] } | { problem: string } {
  const parts: CoachPart[] = [];
  for (const [index, entry] of raw.entries()) {
    const part = partOf(entry);
    if (!part) return { problem: `part ${index + 1} is not in the form asked for` };
    parts.push(part);
  }
  if (parts.length > MAX_PARTS) return { problem: `${parts.length} parts, at most ${MAX_PARTS}` };
  const stations = parts.reduce((sum, part) => sum + (part.kind === "circuit" ? part.movements.length : 0), 0);
  if (stations > MAX_STATIONS) return { problem: `${stations} circuit movements, at most ${MAX_STATIONS}` };
  return { parts };
}

/** Every movement of a session's parts that is given a dose: its movement parts and the stations of its circuits. */
export function movementsOf(parts: readonly CoachPart[]): PartMovement[] {
  return parts.flatMap((part) => (part.kind === "movement" ? [part] : part.kind === "circuit" ? part.movements : []));
}

/**
 * The parts of a session as they are shown and written. The application adds the athlete's own warm-up ramp before every main lift at the start of a session, from their warm-up settings, and an accessory needs none, so a warm-up part of
 * a movement that the session also works is not part of the plan: the ramp is the athlete's and not the coach's, and one the coach wrote would stand in place of the one the athlete chose (or add warm-up sets to a lift whose warm-up they
 * turned off). What is left of the warm-ups is what has no work of its own in the session: a drill that gets the body ready, or an easier version of a lift that comes later (the bodyweight pull-up before the weighted one). Only what the coach
 * marked `warmup` is read as one: nothing is inferred from the order of the exercises.
 */
export function withoutLiftRamps(parts: readonly CoachPart[]): CoachPart[] {
  const worked = new Set<string>();
  for (const part of parts) if (part.kind === "movement" && part.role !== "warmup") worked.add(part.slug);
  return parts.filter((part) => !(part.kind === "movement" && part.role === "warmup" && worked.has(part.slug)));
}

/** The slugs a session's parts name, each once. */
export function slugsOfParts(parts: readonly CoachPart[]): string[] {
  return [...new Set(parts.flatMap((part) => (part.kind === "cardio" ? [part.slug] : part.kind === "movement" ? [part.slug] : part.movements.map((station) => station.slug))))];
}

/** The words the coach wrote inside a session's parts: notes, the names of circuits and the labels of intervals. */
export function partTexts(parts: readonly CoachPart[]): string[] {
  return parts.flatMap((part) => (part.kind === "movement" ? [part.notes] : part.kind === "circuit" ? [part.name, ...part.movements.map((station) => station.notes)] : [part.notes, ...part.intervals.map((interval) => interval.label)]))
    .filter((text): text is string => typeof text === "string" && text !== "");
}

/** The kilograms of a load written as "80 kg"; null for RIR, bodyweight and anything else. */
export function loadKg(load: string | undefined): number | null {
  const match = /^(\d+(?:[.,]\d+)?)\s*kg$/i.exec(load?.trim() ?? "");
  return match ? Number(match[1]!.replace(",", ".")) : null;
}

/** How many times the heaviest working set logged a load in kilograms may be before it is warned of: a load that far over is more likely a slip of the keys than a step up. A threshold with no source. */
export const LOAD_SLIP_FACTOR = 2;

const kgText = (kg: number): string => String(Math.round(kg * 100) / 100);

/** What is said of a load that is far over the heaviest set logged: both figures, and nothing of what the load should be. */
export const loadOverLine = (name: string, kg: number, heaviestKg: number, weeks: number): string => `${name} at ${kgText(kg)} kg is more than double the heaviest you've logged in the last ${weeks} weeks (${kgText(heaviestKg)} kg).`;

/**
 * The loads in kilograms that the athlete's record does not back: for each movement, its heaviest load among the parts given, when the movement has no working set logged in the window or the load is more than double
 * the heaviest set logged of it. Each line names the movement and both figures, says a load with nothing behind it is the coach's guess, and says nothing of what the load should be.
 */
export function loadWarnings(parts: readonly CoachPart[], done: LastDoneMap, name: (slug: string) => string, weeks: number, anchored?: ReadonlySet<PartMovement>): string[] {
  const heaviest = new Map<string, number>();
  for (const movement of movementsOf(parts)) {
    if (anchored?.has(movement) && !Object.hasOwn(done, movement.slug)) continue;
    const kg = loadKg(movement.load);
    if (kg !== null && kg > (heaviest.get(movement.slug) ?? 0)) heaviest.set(movement.slug, kg);
  }
  const out: string[] = [];
  for (const [slug, kg] of heaviest) {
    const last = Object.prototype.hasOwnProperty.call(done, slug) ? done[slug] : undefined;
    if (!last) out.push(`You haven't logged ${name(slug)} in the last ${weeks} weeks, so ${kgText(kg)} kg is my guess.`);
    else if (kg > last.heaviestKg * LOAD_SLIP_FACTOR) out.push(loadOverLine(name(slug), kg, last.heaviestKg, weeks));
  }
  return out;
}
