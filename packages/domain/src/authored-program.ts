import { authoredLinkGroups, defaultLinkName } from "./authored-links";
import type { BlockProgramKind } from "./program-ownership";
import type { ProgramLoadBasis } from "./program-load-basis";
import { resolveTargetLoadKg } from "./target-load";
import { isSystemLoadMovementSlug } from "./movement-load-identity";

export type ProgramActivity = BlockProgramKind;

export type MovementDose =
  | { kind: "reps"; reps: number | string }
  | { kind: "hold"; seconds: number }
  | { kind: "distance"; metres: number };

export type AuthoredLoad = { kind: "pct" | "kg" | "rir"; value: number | string };
export type AuthoredTestAfter = "updateFromLoggedSet" | "fixedIncrease" | "keep";
/** What a logged test set does to the account 1RM. "keep" is never marked. */
export type AuthoredTestRule = { after: "updateFromLoggedSet" } | { after: "fixedIncrease"; stepKg: number; lowerStepKg?: number };

export interface AuthoredWeek {
  type: "Build" | "Deload" | "Test";
  sets: string;
  reps: string;
  pct: number;
  fewer?: boolean;
  after?: AuthoredTestAfter;
  stepKg?: number;
  lowerStepKg?: number;
}
export interface AuthoredMovementOverride {
  sets?: string;
  reps?: string;
  load?: AuthoredLoad | null;
}

export interface AuthoredMovement {
  id: string;
  movementId: string;
  role: "main" | "accessory" | "tendon";
  sets: number | string;
  dose: MovementDose;
  weightKg?: number;
  load?: AuthoredLoad | null;
  overrides?: Record<string, AuthoredMovementOverride>;
  restSeconds: number;
  notes: string;
}

export interface AuthoredInterval {
  id: string;
  label: string;
  target: { kind: "time"; seconds: number } | { kind: "distance"; metres: number };
  effort: "easy" | "steady" | "hard" | "recovery";
}

export type AuthoredWorkoutPart =
  | { id: string; kind: "movement"; movement: AuthoredMovement; linkNext?: boolean }
  | { id: string; kind: "rehab"; protocolId: string }
  | {
      id: string; kind: "circuit"; name: string; rounds: number; movements: AuthoredMovement[];
      weeks?: { rounds: number; runMetres?: number }[];
      runMovementId?: string;
    }
  | {
      id: string;
      kind: "cardio";
      movementId: string;
      modality: "run" | "bike" | "row" | "ski";
      intensity: "z2" | "threshold" | "vo2" | "alactic";
      repeats: number;
      intervals: AuthoredInterval[];
      notes: string;
      duration?: string;
      effort?: string;
    };

export type AuthoredSlot = "am" | "pm";

export interface AuthoredWorkout {
  id: string;
  name: string;
  weekday: number;
  /** Time of day, set only when the weekday holds two workouts. */
  slot?: AuthoredSlot;
  parts: AuthoredWorkoutPart[];
}

const oppositeSlot = (slot: AuthoredSlot): AuthoredSlot => (slot === "am" ? "pm" : "am");

/**
 * A weekday with two workouts gives them one AM and one PM; a weekday with one has no slot.
 * Slots already chosen are kept, and the first workout is AM when neither has chosen.
 */
export function normalizeAuthoredSlots(workouts: readonly AuthoredWorkout[]): AuthoredWorkout[] {
  const byDay = new Map<number, AuthoredWorkout[]>();
  for (const workout of workouts) byDay.set(workout.weekday, [...(byDay.get(workout.weekday) ?? []), workout]);
  const slots = new Map<string, AuthoredSlot | undefined>();
  for (const day of byDay.values()) {
    if (day.length !== 2) {
      for (const workout of day) slots.set(workout.id, day.length === 1 ? undefined : workout.slot);
      continue;
    }
    const [first, second] = day as [AuthoredWorkout, AuthoredWorkout];
    const firstSlot = first.slot ?? (second.slot ? oppositeSlot(second.slot) : "am");
    slots.set(first.id, firstSlot);
    slots.set(second.id, second.slot && second.slot !== firstSlot ? second.slot : oppositeSlot(firstSlot));
  }
  return workouts.map((workout) => {
    const { slot: _slot, ...rest } = workout;
    const slot = slots.get(workout.id);
    return slot ? { ...rest, slot } : rest;
  });
}

/** Gives a workout its time of day, and the other workout on that weekday the opposite one. */
export function setAuthoredWorkoutSlot(workouts: readonly AuthoredWorkout[], id: string, slot: AuthoredSlot): AuthoredWorkout[] {
  const target = workouts.find((workout) => workout.id === id);
  if (!target) return [...workouts];
  return normalizeAuthoredSlots(workouts.map((workout) => workout.id === id ? { ...workout, slot }
    : workout.weekday === target.weekday ? { ...workout, slot: oppositeSlot(slot) } : workout));
}

/** Moves a workout to another weekday. Onto a weekday that already has a workout it becomes the PM one; a full weekday refuses it. */
export function moveAuthoredWorkout(workouts: readonly AuthoredWorkout[], id: string, weekday: number): AuthoredWorkout[] {
  if (workouts.filter((workout) => workout.id !== id && workout.weekday === weekday).length > 1) return [...workouts];
  const occupied = workouts.some((workout) => workout.id !== id && workout.weekday === weekday);
  return normalizeAuthoredSlots(workouts.map((workout) => {
    if (workout.id !== id) return workout;
    const { slot: _slot, ...rest } = workout;
    return { ...rest, weekday, ...(occupied ? { slot: "pm" as const } : {}) };
  }));
}

export interface AuthoredProgramDefinitionV1 {
  version: 1;
  activity: ProgramActivity;
  name: string;
  weeks: number;
  workouts: AuthoredWorkout[];
}

export interface AuthoredProgramDefinitionV2 extends Omit<AuthoredProgramDefinitionV1, "version" | "weeks"> {
  version: 2;
  weeks: AuthoredWeek[];
}
export type AuthoredProgramDefinition = AuthoredProgramDefinitionV1 | AuthoredProgramDefinitionV2;

export interface AuthoredCatalogMovement {
  id: string;
  slug: string;
  displayName: string;
  pattern: string;
  modality?: string | null;
}

export interface AuthoredPrescriptionItem {
  movementId: string;
  movementSlug: string;
  movementName: string;
  kind: "main" | "accessory" | "tendon" | "cardio_z2" | "cardio_vo2" | "cardio_threshold" | "cardio_alactic";
  sets?: number;
  setRange?: { min: number; max: number };
  optional?: boolean;
  reps?: number;
  repRange?: { min: number; max: number };
  holdSec?: { min: number; max: number };
  distanceM?: { min: number; max: number };
  targetWeightKg?: number;
  percentTm?: number;
  targetRir?: { min: number; max: number };
  isAmrap?: boolean;
  durationMin?: number;
  notes?: string;
  circuit?: { id: string; name: string; position: number; size: number; rounds: number; round: number };
  cardioPlan?: {
    summary: string;
    meta: string;
    segments: { label: string; detail: string }[];
    effort: string;
  };
  meta: {
    authoredPartId: string;
    authoredMovementId?: string;
    restSeconds?: number;
    intervals?: AuthoredInterval[];
    repeats?: number;
    modality?: string;
    rehab?: boolean;
    programLoadBasis?: ProgramLoadBasis;
    authoredLoadRoundingKg?: number;
    authoredReps?: string;
    authoredTest?: AuthoredTestRule;
  };
}

/** The cardio logger records an additional weight for sled stations. */
export function isLoadedStationSlug(slug: string | null | undefined): boolean {
  return typeof slug === "string" && slug.startsWith("sled-");
}

/** The cardio kinds the builder can place, from the way the movement catalog names a machine or surface. */
export function authoredCardioModality(value: unknown): "run" | "bike" | "row" | "ski" | null {
  if (value === "running" || value === "run") return "run";
  if (value === "cycling" || value === "bike") return "bike";
  if (value === "rowing" || value === "row") return "row";
  if (value === "ski-erg" || value === "ski_erg" || value === "skiing" || value === "ski") return "ski";
  return null;
}

export function authoredRange(value: string | number, max = 500): { min: number; max: number } {
  const match = /^(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?(?:\s*\/\s*(?:side|leg))?$/.exec(String(value).trim());
  if (!match) throw new Error("Enter a number or range, such as 6–10.");
  const low = Number(match[1]), high = Number(match[2] ?? match[1]);
  if (low < 0 || high < low || high > max) throw new Error(`Enter a range between 0 and ${max}.`);
  return { min: low, max: high };
}

export function parseAuthoredLoad(value: string): AuthoredLoad | null {
  if (!value.trim()) return null;
  const match = /^(?:(RIR)\s+)?(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*(%|kg)?$/i.exec(value.trim());
  if (!match || (match[1] && match[3]) || (!match[1] && !match[3])) {
    throw new Error("Enter a load such as 75%, 80 kg or RIR 2.");
  }
  const kind = match[1] ? "rir" : match[3] === "%" ? "pct" : "kg";
  const text = match[2]!.replaceAll(",", ".");
  const range = authoredRange(text, kind === "rir" ? 10 : kind === "pct" ? 100 : 1000);
  if (kind !== "rir" && range.min !== range.max) throw new Error("Enter one percentage or weight.");
  return { kind, value: range.min === range.max ? range.min : text };
}

export function formatAuthoredLoad(load: AuthoredLoad | null | undefined): string {
  return !load ? "" : load.kind === "rir" ? `RIR ${load.value}` : `${load.value}${load.kind === "pct" ? "%" : " kg"}`;
}

export function authoredLoadDisplay(
  load: AuthoredLoad | null | undefined, movement: Pick<AuthoredCatalogMovement, "slug"> | undefined,
  oneRmKg?: number, bodyweightKg?: number,
): { text: string; note: string; rounded: boolean } {
  if (load?.kind !== "pct") return { text: formatAuthoredLoad(load), note: "", rounded: false };
  const system = isSystemLoadMovementSlug(movement?.slug);
  const kg = resolveTargetLoadKg({
    percentTm: Number(load.value), meta: {
      programLoadBasis: { version: 1, kind: "one-rm", percent: 100, roundingKg: null }, authoredLoadRoundingKg: 2.5,
    },
  }, { oneRmKg, bodyweightKg, isSystemLoad: system });
  if (kg === null) return { text: formatAuthoredLoad(load), note: "", rounded: false };
  const unrounded = resolveTargetLoadKg({ percentTm: Number(load.value), meta: {
    programLoadBasis: { version: 1, kind: "one-rm", percent: 100, roundingKg: null },
  } }, { oneRmKg, bodyweightKg, isSystemLoad: system });
  const text = `${system ? "+" : ""}${kg} kg`;
  return {
    text,
    rounded: unrounded !== null && Math.abs(unrounded - kg) > 0.001,
    note: system && bodyweightKg != null && oneRmKg != null
      ? `${load.value}% of ${oneRmKg} kg (${bodyweightKg} kg bodyweight + ${Math.round((oneRmKg - bodyweightKg) * 100) / 100} kg) = ${text}`
      : `${load.value}% of ${oneRmKg} kg = ${text}`,
  };
}

export function authoredWeekCount(definition: AuthoredProgramDefinition): number {
  return definition.version === 1 ? definition.weeks : definition.weeks.length;
}

/** Upgrades in memory only. Every legacy main lift retains its own fixed dose. */
export function upgradeAuthoredProgram(definition: AuthoredProgramDefinition): AuthoredProgramDefinitionV2 {
  if (definition.version === 2) return definition;
  const weeks: AuthoredWeek[] = Array.from({ length: definition.weeks }, () => ({ type: "Build", sets: "3", reps: "5", pct: 75 }));
  const movement = (entry: AuthoredMovement, followsWeek: boolean): AuthoredMovement => {
    const { weightKg, ...rest } = entry;
    const load: AuthoredLoad | null = weightKg === undefined ? null : { kind: "kg", value: weightKg };
    return {
      ...rest, sets: String(entry.sets), load,
      ...(followsWeek && entry.role === "main" ? { overrides: Object.fromEntries(weeks.map((_, index) => [index, {
        sets: String(entry.sets), ...(entry.dose.kind === "reps" ? { reps: String(entry.dose.reps) } : {}), load,
      }])) } : {}),
    };
  };
  return {
    ...definition, version: 2, weeks,
    workouts: definition.workouts.map((workout) => ({ ...workout, parts: workout.parts.map((part) =>
      part.kind === "movement" ? { ...part, movement: movement(part.movement, true) }
        : part.kind === "circuit" ? { ...part, movements: part.movements.map((entry) => movement(entry, false)),
          weeks: weeks.map(() => ({ rounds: part.rounds })) } : part) })),
  };
}

/** Whether a program of `source` activity can be copied into a new `target` program. */
export function canCopyAuthoredProgram(source: ProgramActivity, target: ProgramActivity): boolean {
  return source === target || target === "hybrid";
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Weeks and workouts of `source` with every workout, part, station and interval
 * given a fresh id, so the copy never shares identities with the original.
 */
export function copyAuthoredProgramContent(
  source: AuthoredProgramDefinition, newId: () => string,
): Pick<AuthoredProgramDefinitionV2, "weeks" | "workouts"> {
  const upgraded = upgradeAuthoredProgram(source);
  const movement = (entry: AuthoredMovement): AuthoredMovement => ({ ...clone(entry), id: newId() });
  return {
    weeks: clone(upgraded.weeks),
    workouts: upgraded.workouts.map((workout) => ({
      ...clone(workout), id: newId(),
      parts: workout.parts.map((part): AuthoredWorkoutPart => {
        if (part.kind === "movement") return { ...clone(part), id: newId(), movement: movement(part.movement) };
        if (part.kind === "circuit") return { ...clone(part), id: newId(), movements: part.movements.map(movement) };
        if (part.kind === "cardio") {
          return { ...clone(part), id: newId(), intervals: part.intervals.map((interval) => ({ ...interval, id: newId() })) };
        }
        return { ...part, id: newId() };
      }),
    })),
  };
}

export function effectiveAuthoredMovement(movement: AuthoredMovement, week?: AuthoredWeek, weekIndex = 0) {
  const followsWeek = movement.role === "main" && movement.dose.kind === "reps" && week != null;
  const override = movement.overrides?.[weekIndex] ?? {};
  let sets = followsWeek ? week.sets : String(movement.sets);
  const fewer = week?.type === "Deload" && week.fewer && movement.role === "accessory";
  if (fewer) sets = sets.replace(/\d+/g, (value) => String(Math.max(1, Number(value) - 1)));
  return {
    sets: override.sets ?? sets,
    reps: override.reps ?? (followsWeek ? week.reps : movement.dose.kind === "reps" ? String(movement.dose.reps) : ""),
    load: override.load !== undefined ? override.load : followsWeek ? { kind: "pct" as const, value: week.pct }
      : movement.load ?? (movement.weightKg === undefined ? null : { kind: "kg" as const, value: movement.weightKg }),
    overridden: Object.keys(override).length > 0,
    deload: !!fewer && override.sets === undefined,
  };
}

/** The 1RM rule a Test week attaches to its main lifts; null when nothing should be proposed. */
export function authoredTestRule(week: AuthoredWeek | undefined): AuthoredTestRule | null {
  if (week?.type !== "Test") return null;
  if (week.after === "updateFromLoggedSet") return { after: "updateFromLoggedSet" };
  if (week.after === "fixedIncrease" && typeof week.stepKg === "number" && Number.isFinite(week.stepKg) && week.stepKg > 0) {
    const lower = week.lowerStepKg;
    return { after: "fixedIncrease", stepKg: week.stepKg, ...(typeof lower === "number" && Number.isFinite(lower) && lower > 0 ? { lowerStepKg: lower } : {}) };
  }
  return null;
}

export function authoredMovementIds(definition: AuthoredProgramDefinition): string[] {
  return [...new Set(definition.workouts.flatMap((workout) => workout.parts.flatMap((part) =>
    part.kind === "rehab" ? [] : part.kind === "movement" ? [part.movement.movementId]
      : part.kind === "circuit" ? [...part.movements.map((movement) => movement.movementId), ...(part.runMovementId ? [part.runMovementId] : [])]
        : [part.movementId],
  )))];
}

export function authoredRehabProtocolIds(definition: AuthoredProgramDefinition): string[] {
  return [...new Set(definition.workouts.flatMap((workout) => workout.parts.flatMap((part) =>
    part.kind === "rehab" ? [part.protocolId] : [])))];
}

export function authoredWorkoutActivities(workout: AuthoredWorkout): ("strength" | "running")[] {
  const activities = new Set<"strength" | "running">();
  for (const part of workout.parts) {
    if (part.kind === "rehab") continue;
    if (part.kind !== "cardio") activities.add("strength");
    else if (part.modality === "run") activities.add("running");
  }

  return [...activities];
}

export function authoredWorkoutActivity(workout: AuthoredWorkout, catalog: readonly AuthoredCatalogMovement[]): ProgramActivity {
  const movements = workout.parts.flatMap((part) => part.kind === "movement" ? [part.movement]
    : part.kind === "circuit" ? part.movements : []);
  const cardio = workout.parts.some((part) => part.kind === "cardio" || part.kind === "circuit" && part.weeks?.some((week) => week.runMetres))
    || movements.some((movement) => catalog.find((entry) => entry.id === movement.movementId)?.pattern === "cardio");
  const strength = movements.some((movement) => catalog.find((entry) => entry.id === movement.movementId)?.pattern !== "cardio");
  return cardio ? strength ? "hybrid" : "running" : "strength";
}

export function formatAuthoredInterval(interval: AuthoredInterval): string {
  const target = interval.target.kind === "distance"
    ? `${interval.target.metres} m`
    : interval.target.seconds % 60 === 0
      ? `${interval.target.seconds / 60} min`
      : `${interval.target.seconds} sec`;
  return `${target} ${interval.effort}`;
}

/** Compiles only executable logger primitives; names always come from the owned catalog. */
export function compileAuthoredWorkout(
  workout: AuthoredWorkout,
  catalog: readonly AuthoredCatalogMovement[],
  compileRehab?: (protocolId: string, partId: string) => AuthoredPrescriptionItem[],
  week?: AuthoredWeek,
  weekIndex = 0,
): { items: AuthoredPrescriptionItem[]; meta: { authoredWorkout: AuthoredWorkout } } {
  const byId = new Map(catalog.map((movement) => [movement.id, movement]));
  const resolve = (id: string) => {
    const movement = byId.get(id);
    if (!movement) throw new Error("An exercise is no longer available. Choose it again from the library.");
    return movement;
  };
  const compileMovement = (
    movement: AuthoredMovement, partId: string, circuit?: Omit<NonNullable<AuthoredPrescriptionItem["circuit"]>, "round">,
        link?: Omit<NonNullable<AuthoredPrescriptionItem["circuit"]>, "round">,
      ): AuthoredPrescriptionItem[] => {
    const selected = resolve(movement.movementId);
    const effective = effectiveAuthoredMovement(movement, circuit ? undefined : week, weekIndex);
    const load = effective.load;
    const targets = load?.kind === "pct" ? { percentTm: Number(load.value), intensityLabel: `${load.value}% 1RM` }
      : load?.kind === "kg" ? { targetWeightKg: Number(load.value) }
        : load?.kind === "rir" ? { targetRir: authoredRange(load.value, 10) } : {};
    if (selected.pattern === "cardio") {
      const station = isLoadedStationSlug(selected.slug) || selected.slug === "burpee-broad-jump";
      if (movement.dose.kind !== "distance" || (!circuit && !station)) throw new Error("Add running or machine intervals as a cardio part.");
      const sets = authoredRange(circuit?.rounds ?? effective.sets, 20);
      if (!Number.isInteger(sets.max) || sets.min !== sets.max || sets.min < 1) {
        throw new Error("Give a whole number of distance sets.");
      }
      const metres = movement.dose.metres;
      const detail = [`${metres} m`, formatAuthoredLoad(load), movement.restSeconds ? `rest ${movement.restSeconds} s` : "no rest"].filter(Boolean).join(" · ");
      const segments = [{ label: selected.displayName, detail }];
      if (movement.notes) segments.push({ label: "Note", detail: movement.notes });
      return Array.from({ length: sets.max }, (_, round) => ({
        movementId: selected.id, movementSlug: selected.slug, movementName: selected.displayName,
        kind: "cardio_threshold", distanceM: { min: metres, max: metres }, ...targets,
        ...(movement.notes ? { notes: movement.notes } : {}),
        ...(circuit ? { circuit: { ...circuit, round } } : {}),
        cardioPlan: { summary: selected.displayName, meta: "", segments, effort: "" },
        // Each independent distance has its own cardio log and completion state.
        meta: { authoredPartId: circuit ? partId : `${partId}:set:${round}`, authoredMovementId: movement.id,
          restSeconds: movement.restSeconds, ...(selected.modality ? { modality: selected.modality } : {}) },
      }));
    }
    const sets = authoredRange(effective.sets, 20);
    const reps = movement.dose.kind === "reps" ? authoredRange(effective.reps) : null;
    const testRule = !circuit && movement.role === "main" && movement.dose.kind === "reps" && !effective.overridden && load?.kind === "pct"
      ? authoredTestRule(week) : null;
    return Array.from({ length: circuit?.rounds ?? sets.max }, (_, round) => ({
      movementId: selected.id, movementSlug: selected.slug, movementName: selected.displayName,
      kind: movement.role, sets: 1, isAmrap: testRule?.after === "updateFromLoggedSet",
      ...(sets.min !== sets.max && !circuit ? { setRange: sets, optional: round >= sets.min } : {}),
      ...(reps ? reps.min === reps.max ? { reps: reps.min } : { repRange: reps }
        : movement.dose.kind === "hold" ? { holdSec: { min: movement.dose.seconds, max: movement.dose.seconds } }
          : movement.dose.kind === "distance" ? { distanceM: { min: movement.dose.metres, max: movement.dose.metres } } : {}),
      ...targets,
      ...(movement.notes ? { notes: movement.notes } : {}),
      ...(circuit ? { circuit: { ...circuit, round } } : link && round < link.rounds ? { circuit: { ...link, round } } : {}),
      meta: { authoredPartId: partId, authoredMovementId: movement.id, restSeconds: movement.restSeconds,
        ...(link ? { authoredLink: true } : {}),
        ...(load?.kind === "pct" ? { programLoadBasis: { version: 1 as const, kind: "one-rm" as const, percent: 100, roundingKg: null }, authoredLoadRoundingKg: 2.5 } : {}),
        ...(reps ? { authoredReps: effective.reps } : {}),
        ...(testRule ? { authoredTest: testRule } : {}),
        ...(movement.role === "tendon" ? { rehab: true } : {}) },
    }));
  };
  const compileGroup = (group: AuthoredWorkoutPart[]): AuthoredPrescriptionItem[] => {
    const members = group.flatMap((part) => part.kind === "movement" ? [part] : []);
    if (members.length < 2) return group.flatMap(compilePart);
    // Sets beyond the shortest member fall out of the rotation and log solo.
    const rounds = Math.min(...members.map((part) => authoredRange(effectiveAuthoredMovement(part.movement, week, weekIndex).sets, 20).min));
    const link = { id: `${members[0]!.id}:link`, name: defaultLinkName(members.length), size: members.length, rounds };
    return members.flatMap((part, position) => compileMovement(part.movement, part.id, undefined, { ...link, position }));
  };
  const compilePart = (part: AuthoredWorkoutPart): AuthoredPrescriptionItem[] => {
    if (part.kind === "rehab") {
      if (!compileRehab) throw new Error("Choose an available rehab protocol from your library.");
      return compileRehab(part.protocolId, part.id);
    }
    if (part.kind === "movement") return compileMovement(part.movement, part.id);
    if (part.kind === "circuit") {
      const plan = part.weeks?.[weekIndex] ?? { rounds: part.rounds };
      if (plan.runMetres !== undefined) {
        const running = part.runMovementId ? resolve(part.runMovementId) : null;
        if (!running || running.pattern !== "cardio" || running.modality !== "run") throw new Error("Choose a running exercise for this circuit.");
        return Array.from({ length: plan.rounds }, (_, round) => {
          const station = part.movements[round % part.movements.length];
          if (!station) throw new Error("Add a circuit station.");
          const runItem: AuthoredPrescriptionItem = {
            movementId: running.id, movementSlug: running.slug, movementName: running.displayName, kind: "cardio_threshold",
            distanceM: { min: plan.runMetres!, max: plan.runMetres! },
            cardioPlan: { summary: running.displayName, meta: "", segments: [{ label: "Run", detail: `${plan.runMetres} m` }], effort: "" },
            meta: { authoredPartId: `${part.id}:run:${round}`, modality: "run" },
          };
          return [runItem, ...compileMovement(station, `${part.id}:station:${round}`, {
            id: `${part.id}:${round}`, name: part.name, position: 0, size: 1, rounds: 1,
          })];
        }).flat();
      }
      if (part.movements.some((movement) => resolve(movement.movementId).pattern === "cardio")) {
        return Array.from({ length: plan.rounds }, (_, round) =>
          part.movements.flatMap((movement, position) => compileMovement(movement, `${part.id}:${round}:${position}`, {
            id: `${part.id}:${round}:${position}`, name: part.name, position: 0, size: 1, rounds: 1,
          }))).flat();
      }
      return part.movements.flatMap((movement, position) => compileMovement(movement, part.id, {
        id: part.id, name: part.name, position, size: part.movements.length, rounds: plan.rounds,
      }));
    }
    const selected = resolve(part.movementId);
    if (selected.pattern !== "cardio" || selected.modality !== part.modality) {
      throw new Error("Choose a matching cardio activity from the library.");
    }
    const timed = part.intervals.every((interval) => interval.target.kind === "time");
    const seconds = part.intervals.reduce((sum, interval) =>
      sum + (interval.target.kind === "time" ? interval.target.seconds : 0), 0) * part.repeats;
    const duration = part.duration ? authoredRange(part.duration.replace(/\s*min$/, ""), 600) : null;
    const intervals: AuthoredInterval[] = duration ? [{ id: part.intervals[0]?.id ?? part.id,
      label: selected.displayName, effort: part.intervals[0]?.effort ?? "easy", target: { kind: "time", seconds: duration.min * 60 } }] : part.intervals;
    return [{
      movementId: selected.id, movementSlug: selected.slug, movementName: selected.displayName,
      kind: `cardio_${part.intensity}`,
      ...(duration ? { durationMin: duration.min } : timed ? { durationMin: seconds / 60 } : {}),
      ...(part.notes ? { notes: part.notes } : {}),
      cardioPlan: {
        summary: selected.displayName,
        meta: part.duration ? `${part.duration.replace(/\s*min$/, "")} min` : `${part.repeats} ${part.repeats === 1 ? "round" : "rounds"}`,
        segments: intervals.map((interval) => ({ label: interval.label, detail: duration
          ? `${part.duration!.replace(/\s*min$/, "")} min${part.effort ? ` ${part.effort}` : ""}` : formatAuthoredInterval(interval) })),
        effort: part.effort ?? "",
      },
      meta: { authoredPartId: part.id, intervals, repeats: duration ? 1 : part.repeats, modality: part.modality },
    }];
  };
  const items = authoredLinkGroups(workout.parts).flatMap(compileGroup);
  return { items, meta: { authoredWorkout: workout } };
}

/** A weekly plan starts on the selected date, not the preceding Monday. */
export function authoredProgramDates(definition: AuthoredProgramDefinition, startedOn: string) {
  const weeks = authoredWeekCount(definition);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 16) {
    throw new Error("Choose between 1 and 16 weeks.");
  }
  const start = new Date(`${startedOn}T00:00:00Z`);
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== startedOn) {
    throw new Error("Choose a valid start date.");
  }
  const startWeekday = (start.getUTCDay() + 6) % 7;
  const slotOrder = (workout: AuthoredWorkout) => (workout.slot === "pm" ? 1 : 0);
  return Array.from({ length: weeks }, (_, week) =>
    normalizeAuthoredSlots(definition.workouts).sort((a, b) => a.weekday - b.weekday || slotOrder(a) - slotOrder(b)).map((workout) => {
      const offset = (workout.weekday - startWeekday + 7) % 7 + week * 7;
      const date = new Date(start.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      return {
        date, workout, ref: `authored:${workout.id}:${week}`, authoredWeekIndex: week,
        weekIndex: Math.floor((startWeekday + offset) / 7), dayIndex: workout.weekday,
        slot: workout.slot ?? "single" as "single" | AuthoredSlot,
      };
    }),
  ).flat().sort((a, b) => a.date.localeCompare(b.date));
}

export function canChangeAuthoredStartDate(args: {
  available: boolean; scope: "program" | "workout" | "future"; hasBegunWorkout: boolean;
}): boolean {
  return args.available && args.scope === "program" && !args.hasBegunWorkout;
}

/** Reconcile an unused program by authored identity, not its previous calendar week. */
export function reconcileAuthoredStartDate(args: {
  startedOn: string;
  proposed: readonly { ref: string; date: string; weekIndex: number; dayIndex: number; slot?: string }[];
  existing: readonly {
    id: string; programRef?: string; date: string; slot: string;
    preserveContent: boolean; preserveDate: boolean;
  }[];
}) {
  const start = new Date(`${args.startedOn}T00:00:00Z`);
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== args.startedOn) {
    throw new Error("Choose a valid start date.");
  }
  const monday = start.getTime() - ((start.getUTCDay() + 6) % 7) * 86_400_000;
  const proposedByRef = new Map(args.proposed.map((row, index) => [row.ref, index]));
  if (proposedByRef.size !== args.proposed.length) throw new Error("The program has duplicate workouts. Reload before editing.");
  const matched = new Set<number>();
  const identities = new Set<string>();
  const slots = new Set<string>();
  const retained: { existingIndex: number; proposedIndex: number | undefined; date: string; weekIndex: number; dayIndex: number }[] = [];
  const deleteIndices: number[] = [];
  const insertIndices: number[] = [];
  let weeks = 1;
  const occupy = (date: string, slot: string) => {
    const instant = new Date(`${date}T00:00:00Z`);
    const offset = (instant.getTime() - monday) / 86_400_000;
    if (!Number.isInteger(offset) || instant.toISOString().slice(0, 10) !== date || offset < 0) {
      throw new Error("A saved workout falls before the new program week. Move that workout before changing the start date.");
    }
    const weekIndex = Math.floor(offset / 7), dayIndex = offset % 7;
    if (weekIndex >= 52) throw new Error("A saved workout falls outside this program. Move that workout before changing the start date.");
    const key = `${weekIndex}:${dayIndex}:${slot}`;
    if (slots.has(key)) throw new Error("The new dates overlap a moved workout. Move that workout before changing the start date.");
    slots.add(key);
    weeks = Math.max(weeks, weekIndex + 1);
    return { weekIndex, dayIndex };
  };
  args.existing.forEach((row, existingIndex) => {
    if (identities.has(row.id) || (row.programRef && identities.has(row.programRef))) {
      throw new Error("The program has duplicate workouts. Reload before editing.");
    }
    identities.add(row.id);
    if (row.programRef) identities.add(row.programRef);
    const proposedIndex = row.programRef ? proposedByRef.get(row.programRef) : undefined;
    const proposed = proposedIndex === undefined ? undefined : args.proposed[proposedIndex];
    if (!proposed && !row.preserveContent && !row.preserveDate) {
      deleteIndices.push(existingIndex);
      return;
    }
    if (proposedIndex !== undefined) matched.add(proposedIndex);
    const date = row.preserveDate || !proposed ? row.date : proposed.date;
    retained.push({ existingIndex, proposedIndex, date, ...occupy(date, row.slot) });
  });
  args.proposed.forEach((row, index) => {
    if (matched.has(index)) return;
    occupy(row.date, row.slot ?? "single");
    insertIndices.push(index);
  });
  return { retained, deleteIndices, insertIndices, weeks };
}

export interface AuthoredExecutionPart {
  id: string;
  title: string;
  kind: "movement" | "circuit" | "cardio" | "rehab";
  itemIndices: number[];
}

export function authoredExecutionParts(items: readonly {
  kind: string; movementName?: string; meta?: Record<string, unknown>;
  circuit?: { name?: string };
}[]): AuthoredExecutionPart[] {
  const parts = new Map<string, AuthoredExecutionPart>();
  items.forEach((item, index) => {
    const id = item.meta?.authoredPartId;
    if (typeof id !== "string") return;
    const part = parts.get(id);
    if (part) { part.itemIndices.push(index); return; }
    const protocolName = item.meta?.rehabProtocolName;
    const linked = item.meta?.authoredLink === true;
    parts.set(id, {
      id, title: typeof protocolName === "string" ? protocolName : linked ? item.movementName ?? "Workout part" : item.circuit?.name ?? item.movementName ?? "Workout part",
      kind: typeof protocolName === "string" ? "rehab" : item.kind.startsWith("cardio_") ? "cardio" : item.circuit && !linked ? "circuit" : "movement",
      itemIndices: [index],
    });
  });
  return [...parts.values()];
}

export function authoredPartComplete(part: AuthoredExecutionPart, setIndices: ReadonlySet<number>, cardioBlockIndices: ReadonlySet<number>): boolean {
  return part.itemIndices.every((index) => part.kind === "cardio" ? cardioBlockIndices.has(index + 1) : setIndices.has(index));
}
