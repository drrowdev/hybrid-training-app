import { authoredRange, isSystemLoadMovementSlug } from "@hta/domain";
import { MAX_WORKOUT_ITEMS } from "../planner/authored-warmups";
import { MAX_WARMUP_SETS } from "../planner/warmups";
import { KM, METRES, MINUTES, REPS, SECONDS } from "./log-bounds";
import type { LastDoneMap } from "./last-done";
import type { CoachPart, PartInterval, PartMovement } from "./session-parts";

export const MAX_SETS_OR_ROUNDS = 20;
export const MAX_CARDIO_REPEATS = 50;
/** The most lines of what to do a swim, ride, mobility session or run that is not someone else's has. */
export const MAX_STEPS = 8;
export const STEP_CHARS = 100;
/** Session and cardio cues can end in a condition for starting or stopping. */
export const WORKOUT_CUE_CHARS = 500;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const RANGE = /^\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?(?:\s*\/\s*(?:side|leg))?$/;
const ROLES = ["warmup", "main", "accessory", "tendon"] as const;
const INTENSITIES = ["z2", "threshold", "vo2", "alactic"] as const;
const EFFORTS = ["easy", "steady", "hard", "recovery"] as const;
const WHOLE_OR_RANGE = "a number from 1 or a range such as 8-10";
const LOAD_FORMS = 'write "80 kg" or "RIR 2"';

export function perImplementLoad(value: string) {
  const match = /^(\d+(?:[.,]\d+)?)\s*kg(?:\s+(?:per|each)\s+|\s*\/\s*)(hand|dumbbell|kettlebell)$/i.exec(value.trim());
  return match ? { load: `${match[1]} kg`, cue: `Load per ${match[2]!.toLowerCase()}` } : null;
}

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
  if (typeof value === "number") return value >= 1 ? amount(value, REPS.max) : null;
  return typeof value === "string" && value.trim().length <= 12 && RANGE.test(value.trim()) && Number.parseFloat(value.trim()) >= 1 ? value.trim() : null;
};

/** A movement of a part, or what is wrong with it in a few words, so that the next answer can be written right. What it takes is what it always took. */
function movementOf(raw: unknown, needSets: boolean): PartMovement | string {
  if (!isRow(raw)) return "is not an object";
  if (typeof raw["slug"] !== "string" || !SLUG.test(raw["slug"])) return "has no catalog slug";
  const out: PartMovement = { slug: raw["slug"] };
  if (!absent(raw["sets"])) { const sets = count(raw["sets"]); if (sets === null) return `sets is not ${WHOLE_OR_RANGE}`; out.sets = sets; }
  else if (needSets) return "has no sets";
  if (!absent(raw["reps"])) {
    const given = raw["reps"];
    const reps = count(typeof given === "string" ? given.trim().replace(/\s+(?:per|each)\s+(side|leg)$/i, (_, unit: string) => `/${unit.toLowerCase()}`) : given);
    if (reps === null) return `reps is not ${WHOLE_OR_RANGE}`;
    out.reps = reps;
  }
  if (!absent(raw["seconds"])) { const seconds = amount(raw["seconds"], 36_000); if (seconds === null) return "seconds is not a number from 0 to 36000"; if (seconds > 0) out.seconds = seconds; }
  if (!absent(raw["metres"])) { const metres = amount(raw["metres"], 100_000); if (metres === null) return "metres is not a number from 0 to 100000"; if (metres > 0) out.metres = metres; }
  if (out.reps === undefined && out.seconds === undefined && out.metres === undefined) return "has none of reps, seconds or metres";
  let cue = "";
  if (!absent(raw["load"])) {
    if (typeof raw["load"] !== "string") return `load is not text: ${LOAD_FORMS}`;
    let load = raw["load"].trim();
    // A plus sign on a system lift denotes added weight. Do not interpret
    // a relative increase on another lift as an absolute target.
    if (isSystemLoadMovementSlug(out.slug)) load = load.replace(/^\+\s*(?=\d+(?:[.,]\d+)?\s*kg$)/i, "");
    const qualified = /^(body ?weight|bw|(?:[a-z]+[- ])?assisted)[,;]\s*(RIR\s+\d+(?:\s*[-–]\s*\d+)?)$/i.exec(load);
    const perHand = perImplementLoad(load);
    if (perHand) {
      load = perHand.load;
      cue = perHand.cue;
    } else if (qualified) {
      cue = qualified[1]!;
      load = qualified[2]!;
    } else if ((out.metres || out.seconds) && /^(?:easy|light|moderate|heavy)(?:;\s*[a-z][a-z '-]*)?$/i.test(load)) {
      // Preserve a qualitative station cue without inventing kilograms or RIR.
      cue = load;
      load = "";
    }
    if (load.length > 24) return `load "${clip(load, 20)}…" is over 24 characters: ${LOAD_FORMS}; words go in notes`;
    if (load) out.load = load;
  }
  if (!absent(raw["restSeconds"])) { const rest = amount(raw["restSeconds"], 3600); if (rest === null || !Number.isInteger(rest)) return "restSeconds is not a whole number from 0 to 3600"; out.restSeconds = rest; }
  if (!absent(raw["role"])) { if (!(ROLES as readonly unknown[]).includes(raw["role"])) return `role is not one of ${ROLES.join(", ")}`; out.role = raw["role"] as (typeof ROLES)[number]; }
  if (!absent(raw["notes"])) {
    if (typeof raw["notes"] !== "string") return "notes is not text";
    if (raw.notes.trim().length > WORKOUT_CUE_CHARS) return `shorten exercise notes to ${WORKOUT_CUE_CHARS} characters`;
    if (raw.notes.trim()) out.notes = raw.notes.trim();
  }
  if (cue) {
    const notes = [cue, out.notes].filter(Boolean).join(". ");
    if (notes.length > WORKOUT_CUE_CHARS) return "load cue and notes are too long to keep together";
    out.notes = notes;
  }
  return out;
}

function intervalOf(raw: unknown): PartInterval | string {
  if (!isRow(raw) || typeof raw["label"] !== "string" || raw["label"].trim() === "") return "has no label";
  if (!(EFFORTS as readonly unknown[]).includes(raw["effort"])) return `effort is not one of ${EFFORTS.join(", ")}`;
  const label = raw.label.trim();
  if (label.length > WORKOUT_CUE_CHARS) return `needs a label of at most ${WORKOUT_CUE_CHARS} characters`;
  const out: PartInterval = { label, effort: raw["effort"] as PartInterval["effort"] };
  if (!absent(raw["seconds"])) { const seconds = amount(raw["seconds"], MINUTES.max * 60); if (seconds === null) return `seconds is not a number from 0 to ${MINUTES.max * 60}`; if (seconds > 0) out.seconds = seconds; }
  if (!absent(raw["metres"])) { const metres = amount(raw["metres"], KM.max * 1000); if (metres === null) return `metres is not a number from 0 to ${KM.max * 1000}`; if (metres > 0) out.metres = metres; }
  return out.seconds === undefined && out.metres === undefined ? "has neither seconds nor metres" : out;
}

/** The first thing wrong with a list of entries read by `read`, with which entry it is in. */
const firstProblem = <T>(entries: readonly (T | string)[], name: string): string | null => {
  const at = entries.findIndex((entry) => typeof entry === "string");
  return at < 0 ? null : `${name} ${at + 1} ${entries[at] as string}`;
};

function partOf(raw: unknown): CoachPart | string {
  if (!isRow(raw)) return "is not an object";
  if (raw["kind"] === "movement") { const movement = movementOf(raw, true); return typeof movement === "string" ? movement : { kind: "movement", ...movement }; }
  if (raw["kind"] === "circuit") {
    const rounds = raw["rounds"];
    if (typeof raw["name"] !== "string" || raw["name"].trim() === "") return "circuit has no name";
    if (raw.name.trim().length > WORKOUT_CUE_CHARS) return `shorten the circuit name to ${WORKOUT_CUE_CHARS} characters`;
    if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > MAX_SETS_OR_ROUNDS) return `rounds is not a whole number from 1 to ${MAX_SETS_OR_ROUNDS}`;
    if (!Array.isArray(raw["movements"]) || raw["movements"].length === 0) return "movements is not a list with a movement in it";
    const movements = raw["movements"].map((station) => movementOf(station, false));
    const problem = firstProblem(movements, "movement");
    return problem ?? { kind: "circuit", name: raw.name.trim(), rounds, movements: movements as PartMovement[] };
  }
  if (raw["kind"] === "cardio") {
    if (typeof raw["slug"] !== "string" || !SLUG.test(raw["slug"])) return "has no catalog slug";
    if (!(INTENSITIES as readonly unknown[]).includes(raw["intensity"])) return `intensity is not one of ${INTENSITIES.join(", ")}`;
    if (!Array.isArray(raw["intervals"]) || raw["intervals"].length === 0) return "cardio needs at least one interval";
    const intervals = raw["intervals"].map(intervalOf);
    const problem = firstProblem(intervals, "interval");
    if (problem) return problem;
    const out: CoachPart = { kind: "cardio", slug: raw["slug"], intensity: raw["intensity"] as "z2", intervals: intervals as PartInterval[] };
    if (!absent(raw["repeats"])) { if (typeof raw["repeats"] !== "number" || !Number.isInteger(raw["repeats"]) || raw["repeats"] < 1 || raw["repeats"] > MAX_CARDIO_REPEATS) return `repeats is not a whole number from 1 to ${MAX_CARDIO_REPEATS}`; out.repeats = raw["repeats"]; }
    if (!absent(raw["notes"])) {
      if (typeof raw["notes"] !== "string") return "notes is not text";
      const notes = raw["notes"].trim();
      if (notes.length > WORKOUT_CUE_CHARS) return `shorten cardio notes to ${WORKOUT_CUE_CHARS} characters`;
      if (notes) out.notes = notes;
    }
    return out;
  }
  return "kind is not one of movement, circuit, cardio";
}

function wholeRange(value: string | number, max: number) {
  try {
    const range = authoredRange(value, max);
    return Number.isInteger(range.min) && Number.isInteger(range.max) && range.min >= 1 ? range : null;
  } catch {
    return null;
  }
}

/**
 * A session's parts as the layout keeps them: only the fields a part has, each of the kind it must be. Reports the first part that is not in that form.
 * What is kept is therefore what can be drawn, and no more than what was asked for.
 */
export function cleanParts(raw: readonly unknown[], fresh = false): { parts: CoachPart[] } | { problem: string } {
  const parts: CoachPart[] = [];
  for (const [index, entry] of raw.entries()) {
    const part = partOf(entry);
    if (typeof part === "string") return { problem: `part ${index + 1} is not in the form asked for: ${part}` };
    // Older layouts used the compiler's precedence (time, distance, reps)
    // and may repeat the round count. Never drop their executable parts.
    if (fresh) {
      const doses = part.kind === "cardio" ? part.intervals : part.kind === "circuit" ? part.movements : [part];
      if (doses.some((dose) => [dose.seconds, dose.metres, "reps" in dose ? dose.reps : undefined].filter((v) => v !== undefined).length > 1)) {
        return { problem: `part ${index + 1} needs just one of reps, seconds or metres per exercise or interval` };
      }
      if (part.kind === "circuit" && part.movements.some((move) => move.sets !== undefined && Number(move.sets) !== 1)) {
        return { problem: `part ${index + 1} uses circuit rounds, not separate sets` };
      }
      if (doses.some((dose) => dose.seconds !== undefined && !Number.isInteger(dose.seconds))) return { problem: `part ${index + 1} needs whole seconds` };
      if (part.kind === "cardio") {
        const metres = part.intervals.reduce((sum, interval) => sum + (interval.metres ?? 0), 0) * (part.repeats ?? 1);
        if (metres > KM.max * 1000) return { problem: `part ${index + 1} exceeds ${KM.max} km including repeats` };
      } else {
        const movements = part.kind === "movement" ? [part] : part.movements;
        if (movements.some((move) => move.reps !== undefined && !wholeRange(move.reps, REPS.max))) {
          return { problem: `part ${index + 1} needs 1 to ${REPS.max} whole reps per set` };
        }
        if (movements.some((move) => (move.seconds ?? 0) > SECONDS.max ||
          (move.metres !== undefined && (!Number.isInteger(move.metres) || move.metres > METRES.max)))) {
          return { problem: `part ${index + 1} needs at most ${SECONDS.max} seconds or ${METRES.max} whole metres per set` };
        }
      }
    }
    parts.push(part);
  }
  if (fresh) {
    // The logger indexes expanded sets, not model parts. Reserve space for the user's ramp at issuance.
    let items = 0;
    for (const part of withoutLiftRamps(parts)) {
      if (part.kind === "cardio") items++;
      else if (part.kind === "circuit") items += part.rounds * part.movements.length;
      else {
        const sets = wholeRange(part.sets!, MAX_SETS_OR_ROUNDS);
        if (!sets) return { problem: `use 1 to ${MAX_SETS_OR_ROUNDS} whole sets for ${part.slug}` };
        items += sets.max + (part.role === "main" ? MAX_WARMUP_SETS : 0);
      }
    }
    if (items > MAX_WORKOUT_ITEMS) return { problem: `at most ${MAX_WORKOUT_ITEMS} sets and cardio parts including warm-ups` };
  }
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
  if (!load) return null;
  const match = /^(\d+(?:[.,]\d+)?)\s*kg$/i.exec(perImplementLoad(load)?.load ?? load.trim());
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
