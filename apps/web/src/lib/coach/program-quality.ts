import { isSystemLoadMovementSlug } from "@hta/domain";
import { DAYS, type CoachPlan, type Day, type PlanPhase, type PlanSession, type PlanWeek } from "./plan-eval";
import { predictedRir, type LiftHistory } from "./lift-history";
import { readParts, type CatalogMovement, type PartMovement } from "./session-parts";

export type QualityArea = "intensity" | "load" | "structure" | "balance" | "progression" | "specificity";
export type QualityFinding = { level: "fail" | "warn" | "info"; area: QualityArea; code: string; where: string; detail: string };

export type QualityContext = {
  catalog: readonly CatalogMovement[];
  history: ReadonlyMap<string, LiftHistory>;
  races: { date: string; name: string }[];
  /** Movements prescribed by a clinician: their dose is not the coach's to judge as too light or too heavy. */
  protectedSlugs?: readonly string[];
  bodyweightKg?: number;
  /** The weeks to judge; the plan's other detailed weeks are left alone. */
  weekStarts?: readonly string[];
};

/** Nobody can tell how many reps they have left beyond about four. */
const RIR_MAX = 4;
/** A working set at 4 reps in reserve or more is a warm-up in all but name. */
const RIR_LOOSE = 4;
/** Reps in reserve a set would have by the athlete's own best, to one or two reps. */
const PREDICTED_BEYOND = -1.5;
const PREDICTED_NEAR_LIMIT = 0;
const PREDICTED_TOO_LIGHT = 6;
const RAMP_FROM_SHARE = 0.85;
/** The last lighter set before a working set is at least this share of its weight. */
const RAMP_STEP_MIN = 0.7;
/** A carry the athlete has never logged may start at this share of bodyweight per hand. */
const CARRY_START_SHARE = 0.3;
const NOTE_MAX = 110;
const MAIN_REST_MIN = 120;
const ACCESSORY_REST_MIN = 45;
const REST_MAX = 360;
const SETS_PER_MOVEMENT_MAX = 8;
const SETS_PER_SESSION_MAX = 30;
const REPS_MAX = 20;
const MAIN_REPS_MAX = 12;
const JUMP_WARN = 1.05;
const JUMP_FAIL = 1.1;
const FIRST_WEEK_OVER_LAST = 1.075;
const STAGNANT_WEEKS = 3;
/** Working reps of a lift in a week against the week before; small totals jump by a rep or two without meaning anything. */
const VOLUME_JUMP_WARN = 1.2;
const VOLUME_JUMP_FAIL = 1.4;
const VOLUME_JUMP_MIN_REPS = 8;
/** Things that rise together in one week before it counts as stacking. */
const STACKED_INCREASES = 3;
const MIN_STATIONS = 4;
/** Station practice is expected in the weeks close to a race; far from it the build is base work. */
const STATION_HORIZON_WEEKS = 8;
const HEAVY_LEG_SETS = 6;
const LONG_RUN_MINUTES = 60;
/** A lift logged in this many sets over the last weeks is one the athlete is following. */
const CONTINUITY_SETS = 6;
const CONTINUITY_DAYS = 56;
const RECOVERY = /recover|taper|deload|return|race week/i;
const ARITHMETIC = /\b(set-?up|total)\b|\b\d+\s*s(ec)?\b[^.]*\b\d+\s*min\b/i;

/** The eight HYROX stations by the catalog movements that stand in for them. */
const STATIONS: [string, RegExp][] = [
  ["ski", /^ski-erg/], ["sled push", /^sled-push/], ["sled pull", /^sled-(drag|pull)/], ["burpee jump", /^(burpee|broad-jump)/],
  ["row", /^row-erg/], ["farmer carry", /^farmer-carry/], ["sandbag or lunge", /^(carry-sandbag|carry-bear-hug-sandbag|walking-lunge)/],
  ["wall ball", /^(thruster|wall-ball|med-ball)/],
];

type Located = { week: PlanWeek; day: Day; index: number; session: PlanSession; where: string };

const sessionsOf = (week: PlanWeek): Located[] => DAYS.flatMap((day) => (week.days[day] ?? []).map((session, index) => ({
  week, day, index, session, where: `${week.weekStart} ${day}${(week.days[day]?.length ?? 0) > 1 ? ` #${index + 1}` : ""} ${session.modality}`,
})));
const minutesOf = (week: PlanWeek) => sessionsOf(week).reduce((sum, entry) => sum + entry.session.minutes, 0);

function parseLoad(load: string | undefined): { rir?: number; kg?: number } {
  const text = (load ?? "").trim();
  const rir = /^RIR\s+(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?$/i.exec(text);
  if (rir) return { rir: Number((rir[2] ?? rir[1])!.replace(",", ".")) };
  const kg = /^(\d+(?:[.,]\d+)?)\s*kg$/i.exec(text);
  return kg ? { kg: Number(kg[1]!.replace(",", ".")) } : {};
}

function repsOf(reps: number | string | undefined): { low: number; high: number } | null {
  const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(String(reps ?? "").trim());
  return match ? { low: Number(match[1]), high: Number(match[2] ?? match[1]) } : null;
}

type Movement = PartMovement & { circuit: boolean };
const movementsOf = (session: PlanSession): Movement[] => readParts(session.parts).parts.flatMap((part): Movement[] =>
  part.kind === "movement" ? [{ ...part, circuit: false }] : part.kind === "circuit" ? part.movements.map((entry) => ({ ...entry, circuit: true })) : []);

function checkSession(entry: Located, context: QualityContext, out: QualityFinding[]): void {
  const { session, where } = entry;
  const add = (level: QualityFinding["level"], area: QualityArea, code: string, detail: string) => out.push({ level, area, code, where, detail });
  const movements = movementsOf(session);
  const maxKg = new Map<string, number>();
  for (const movement of movements) {
    const kg = parseLoad(movement.load).kg;
    if (kg !== undefined) maxKg.set(movement.slug, Math.max(maxKg.get(movement.slug) ?? 0, kg));
  }

  let workingSets = 0;
  for (const movement of movements) {
    const { rir, kg } = parseLoad(movement.load);
    const sets = movement.circuit ? 1 : Number(movement.sets ?? 1);
    const reps = repsOf(movement.reps);
    const history = context.history.get(movement.slug);
    const isRamp = movement.role === "warmup" || (kg !== undefined && ((maxKg.get(movement.slug) ?? 0) > kg || movements.some((other) => other.slug === movement.slug && parseLoad(other.load).rir !== undefined)));
    if (!isRamp && !movement.circuit) workingSets += Number.isFinite(sets) ? sets : 0;

    if (rir !== undefined && rir > RIR_MAX) add("fail", "intensity", "rir_too_far", `${movement.slug}: RIR ${rir}. Nobody can judge more than ${RIR_MAX} reps in reserve; give a weight for a ramp or warm-up set.`);
    else if (rir !== undefined && rir >= RIR_LOOSE && movement.role === "main") add("warn", "intensity", "rir_loose", `${movement.slug}: a main lift at RIR ${rir}.`);
    if (rir !== undefined && (movement.seconds !== undefined || context.catalog.find((item) => item.slug === movement.slug)?.pattern === "plyometric")) {
      add("warn", "intensity", "rir_on_hold_or_jump", `${movement.slug}: reps in reserve means nothing for a timed hold or a jump; give the time, or a few contacts and the height.`);
    }

    if (kg !== undefined && !isSystemLoadMovementSlug(movement.slug)) {
      const startingCarry = context.catalog.find((item) => item.slug === movement.slug)?.pattern === "carry" && context.bodyweightKg !== undefined && kg <= context.bodyweightKg * CARRY_START_SHARE;
      if (!history && !startingCarry) add("fail", "load", "kg_without_history", `${movement.slug}: ${kg} kg, and the athlete has no logged sets of it. Use RIR 3 or 4 and say to find the weight${context.bodyweightKg !== undefined ? "; a carry may start at up to a quarter of bodyweight per hand" : ""}.`);
      else if (history && reps) {
        const atLow = predictedRir(kg, reps.low, history.bestE1rmKg);
        const atHigh = predictedRir(kg, reps.high, history.bestE1rmKg);
        if (atHigh < PREDICTED_BEYOND) add("fail", "load", "load_beyond_history", `${movement.slug}: ${kg} kg for ${movement.reps} is about ${Math.abs(Math.round(atHigh))} reps beyond what the athlete has lifted (best estimate ${history.bestE1rmKg} kg).`);
        else if (atHigh < PREDICTED_NEAR_LIMIT) add("warn", "load", "load_near_limit", `${movement.slug}: ${kg} kg for ${movement.reps} is at the athlete's limit (best estimate ${history.bestE1rmKg} kg).`);
        else if (!isRamp && movement.role === "main" && atLow > PREDICTED_TOO_LIGHT && !context.protectedSlugs?.includes(movement.slug)) add("warn", "load", "load_too_light", `${movement.slug}: ${kg} kg for ${movement.reps} leaves about ${Math.round(atLow)} reps in reserve for a main lift (best estimate ${history.bestE1rmKg} kg).`);
        if (!isRamp && movement.role === "main" && kg >= history.bestE1rmKg * RAMP_FROM_SHARE && !movements.some((other) => other !== movement && other.slug === movement.slug && (parseLoad(other.load).kg ?? Infinity) < kg)) {
          add("warn", "structure", "no_ramp", `${movement.slug}: ${kg} kg with no lighter set before it.`);
        }
      }
      if (!isRamp && movement.role === "main") {
        const lighter = movements.filter((other) => other !== movement && other.slug === movement.slug).map((other) => parseLoad(other.load).kg).filter((value): value is number => value !== undefined && value < kg);
        if (lighter.length > 0 && Math.max(...lighter) < kg * RAMP_STEP_MIN) add("warn", "structure", "ramp_gap", `${movement.slug}: the last lighter set is ${Math.max(...lighter)} kg and the working set ${kg} kg, a jump of ${Math.round((1 - Math.max(...lighter) / kg) * 100)}%.`);
      }
    }

    if (reps && (reps.high > REPS_MAX || (movement.role === "main" && reps.high > MAIN_REPS_MAX))) add("warn", "structure", "reps_out_of_range", `${movement.slug}: ${movement.reps} reps${movement.role === "main" ? " for a main lift" : ""}.`);
    if (!movement.circuit && Number(movement.sets) > SETS_PER_MOVEMENT_MAX) add("warn", "structure", "many_sets", `${movement.slug}: ${movement.sets} sets.`);
    if (movement.restSeconds !== undefined && !isRamp && ((movement.role === "main" && movement.restSeconds < MAIN_REST_MIN) || (!movement.circuit && movement.role !== "main" && movement.restSeconds < ACCESSORY_REST_MIN) || movement.restSeconds > REST_MAX)) add("warn", "structure", "rest_implausible", `${movement.slug}: rest ${movement.restSeconds} s.`);
    if (movement.notes && (movement.notes.length > NOTE_MAX || ARITHMETIC.test(movement.notes))) add("warn", "structure", "note_not_a_cue", `${movement.slug}: "${movement.notes.slice(0, 70)}".`);
  }

  if (session.modality === "strength" && movements.length >= 3) {
    const mains = new Set(movements.filter((movement) => movement.role === "main").map((movement) => movement.slug)).size;
    if (mains === 0) add("warn", "structure", "no_main_lift", "No lift is marked main.");
    if (mains > 2) add("warn", "structure", "many_main_lifts", `${mains} lifts are marked main.`);
  }
  if (workingSets > SETS_PER_SESSION_MAX) add("warn", "structure", "session_volume", `${workingSets} working sets.`);
}

const recoveryWeeks = (weeks: readonly PlanWeek[], phases: readonly PlanPhase[], context: QualityContext): Set<string> => {
  const flagged = new Set<string>();
  weeks.forEach((week, index) => {
    const end = new Date(`${week.weekStart}T00:00:00Z`).getTime() + 6 * 86_400_000;
    const phase = phases.find((entry) => entry.startDate <= week.weekStart && week.weekStart <= entry.endDate);
    const raced = context.races.some((race) => race.date >= week.weekStart && new Date(`${race.date}T00:00:00Z`).getTime() <= end);
    const previous = weeks[index - 1];
    if ((phase && RECOVERY.test(phase.name)) || raced || (previous && minutesOf(week) <= minutesOf(previous) * 0.85)) flagged.add(week.weekStart);
  });
  return flagged;
};

function checkProgression(weeks: readonly PlanWeek[], recovery: ReadonlySet<string>, context: QualityContext, out: QualityFinding[]): void {
  type Top = { kg: number; sets: number; reps: number };
  const bySlug = new Map<string, Map<string, Top>>();
  const volume = new Map<string, Map<string, number>>();
  for (const week of weeks) {
    for (const entry of sessionsOf(week)) {
      const movements = movementsOf(entry.session);
      const heaviest = new Map<string, number>();
      for (const movement of movements) heaviest.set(movement.slug, Math.max(heaviest.get(movement.slug) ?? 0, parseLoad(movement.load).kg ?? 0));
      for (const movement of movements) {
        const { kg } = parseLoad(movement.load);
        const reps = repsOf(movement.reps);
        if (movement.circuit || !reps) continue;
        if (kg === undefined || kg === heaviest.get(movement.slug)) {
          const weekly = volume.get(movement.slug) ?? new Map<string, number>();
          weekly.set(week.weekStart, (weekly.get(week.weekStart) ?? 0) + Number(movement.sets ?? 1) * reps.low);
          volume.set(movement.slug, weekly);
        }
        if (kg === undefined || isSystemLoadMovementSlug(movement.slug)) continue;
        if (kg < (heaviest.get(movement.slug) ?? 0) || movements.some((other) => other.slug === movement.slug && parseLoad(other.load).rir !== undefined)) continue;
        const weeksOf = bySlug.get(movement.slug) ?? new Map<string, Top>();
        const current = weeksOf.get(week.weekStart);
        if (!current || kg > current.kg) weeksOf.set(week.weekStart, { kg, sets: Number(movement.sets ?? 1), reps: reps.low });
        bySlug.set(movement.slug, weeksOf);
      }
    }
  }
  for (const [slug, byWeek] of volume) {
    let reference: { weekStart: string; reps: number } | null = null;
    for (const week of weeks) {
      const reps = byWeek.get(week.weekStart);
      if (reps === undefined || recovery.has(week.weekStart)) continue;
      if (reference && reps - reference.reps >= VOLUME_JUMP_MIN_REPS && reps / reference.reps > VOLUME_JUMP_WARN) {
        const ratio = reps / reference.reps;
        out.push({ level: ratio > VOLUME_JUMP_FAIL ? "fail" : "warn", area: "progression", code: "volume_jump", where: week.weekStart, detail: `${slug}: ${reps} working reps against ${reference.reps} the week before (${reference.weekStart}), up ${Math.round((ratio - 1) * 100)}%.` });
      }
      reference = { weekStart: week.weekStart, reps };
    }
  }
  for (const [slug, byWeek] of bySlug) {
    let reference: { weekStart: string; kg: number } | null = null;
    let identical = 0;
    let previous: Top | null = null;
    for (const week of weeks) {
      const top = byWeek.get(week.weekStart);
      if (!top) continue;
      if (!recovery.has(week.weekStart)) {
        if (reference) {
          const ratio = top.kg / reference.kg;
          if (ratio > JUMP_WARN) out.push({ level: ratio > JUMP_FAIL ? "fail" : "warn", area: "progression", code: "load_jump", where: week.weekStart, detail: `${slug}: ${reference.kg} kg to ${top.kg} kg from ${reference.weekStart}, up ${Math.round((ratio - 1) * 100)}%.` });
        } else {
          const last = context.history.get(slug);
          if (last && top.kg / last.lastWeightKg > FIRST_WEEK_OVER_LAST) out.push({ level: "warn", area: "progression", code: "load_jump_from_history", where: week.weekStart, detail: `${slug}: ${top.kg} kg against ${last.lastWeightKg} kg last time.` });
        }
        reference = { weekStart: week.weekStart, kg: top.kg };
        identical = previous && previous.kg === top.kg && previous.sets === top.sets && previous.reps === top.reps ? identical + 1 : 1;
        previous = top;
        if (identical === STAGNANT_WEEKS) out.push({ level: "warn", area: "progression", code: "no_progression", where: week.weekStart, detail: `${slug} is ${top.sets} × ${top.reps} at ${top.kg} kg for ${STAGNANT_WEEKS} build weeks in a row.` });
      }
    }
  }
  checkStacking(weeks, recovery, volume, bySlug, out);
}

/** Several things rising in the same week is how an overload sneaks in: weight, reps, running minutes, hard minutes. */
function checkStacking(weeks: readonly PlanWeek[], recovery: ReadonlySet<string>, volume: ReadonlyMap<string, ReadonlyMap<string, number>>, tops: ReadonlyMap<string, ReadonlyMap<string, { kg: number }>>, out: QualityFinding[]): void {
  const reps = (week: PlanWeek) => [...volume.values()].reduce((sum, byWeek) => sum + (byWeek.get(week.weekStart) ?? 0), 0);
  const run = (week: PlanWeek) => sessionsOf(week).filter((entry) => entry.session.modality === "run").reduce((sum, entry) => sum + entry.session.minutes, 0);
  const hard = (week: PlanWeek) => sessionsOf(week).filter((entry) => entry.session.intensity === "hard").reduce((sum, entry) => sum + entry.session.minutes, 0);
  const heavier = (week: PlanWeek, reference: PlanWeek) => [...tops.values()].some((byWeek) => {
    const now = byWeek.get(week.weekStart)?.kg;
    const before = byWeek.get(reference.weekStart)?.kg;
    return now !== undefined && before !== undefined && now > before * 1.02;
  });
  let reference: PlanWeek | null = null;
  for (const week of weeks) {
    if (recovery.has(week.weekStart)) continue;
    if (reference) {
      const rising = [
        reps(reference) > 0 && reps(week) >= reps(reference) * 1.1 && reps(week) - reps(reference) >= VOLUME_JUMP_MIN_REPS ? "working reps" : null,
        run(reference) > 0 && run(week) >= run(reference) * 1.1 ? "running minutes" : null,
        hard(week) >= hard(reference) * 1.25 && hard(week) - hard(reference) >= 5 ? "hard minutes" : null,
        heavier(week, reference) ? "a lift's weight" : null,
      ].filter((entry): entry is string => entry !== null);
      if (rising.length >= STACKED_INCREASES) out.push({ level: "warn", area: "progression", code: "stacked_increases", where: week.weekStart, detail: `${rising.join(", ")} all rise in the same week.` });
    }
    reference = week;
  }
}

function checkBalance(week: PlanWeek, context: QualityContext, out: QualityFinding[]): void {
  const strength = sessionsOf(week).filter((entry) => entry.session.modality === "strength");
  if (strength.length < 2) return;
  const patterns = new Set(strength.flatMap((entry) => movementsOf(entry.session).map((movement) => context.catalog.find((item) => item.slug === movement.slug)?.pattern ?? "")));
  const missing = [["lower body", ["squat", "hinge"]], ["a press", ["press"]], ["a pull", ["pull"]]] as const;
  for (const [label, wanted] of missing) {
    if (!wanted.some((pattern) => patterns.has(pattern))) out.push({ level: "warn", area: "balance", code: "pattern_missing", where: week.weekStart, detail: `${strength.length} strength sessions and none has ${label}.` });
  }
}

function checkSpecificity(weeks: readonly PlanWeek[], recovery: ReadonlySet<string>, context: QualityContext, out: QualityFinding[]): void {
  const race = context.races.filter((entry) => /hyrox/i.test(entry.name) && entry.date >= (weeks[0]?.weekStart ?? "")).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!race) return;
  const lastWeek = weeks.at(-1)!.weekStart;
  const weeksToRace = Math.round((new Date(`${race.date}T00:00:00Z`).getTime() - new Date(`${lastWeek}T00:00:00Z`).getTime()) / (7 * 86_400_000));
  const near = weeksToRace <= STATION_HORIZON_WEEKS;
  const build = weeks.filter((week) => !recovery.has(week.weekStart));
  const covered = new Set<string>();
  let runAfterStation = false;
  for (const week of build) {
    for (const entry of sessionsOf(week)) {
      const slugs = readParts(entry.session.parts).parts.flatMap((part) => part.kind === "movement" ? [part.slug] : part.kind === "circuit" ? part.movements.map((item) => item.slug) : [part.slug]);
      for (const [label, pattern] of STATIONS) if (slugs.some((slug) => pattern.test(slug))) covered.add(label);
      if (slugs.some((slug) => /^run-/.test(slug)) && slugs.some((slug) => STATIONS.some(([, pattern]) => pattern.test(slug) && !/^row-erg|^ski-erg/.test(slug)))) runAfterStation = true;
    }
  }
  if (build.length === 0) return;
  const short = covered.size < MIN_STATIONS;
  const detail = `${covered.size} of ${STATIONS.length} stations in the build weeks (${[...covered].join(", ") || "none"}); ${weeksToRace} weeks to ${race.name}.`;
  out.push({ level: near && short ? "warn" : "info", area: "specificity", code: near && short ? "few_stations" : "stations_covered", where: "plan", detail });
  if (near && !runAfterStation) out.push({ level: "warn", area: "specificity", code: "no_running_with_stations", where: "plan", detail: "No session puts running and station work together in the build weeks." });
}

/** A heavy leg session the day before a hard run, or a long one, leaves the run with tired legs. */
function checkInterference(week: PlanWeek, nextWeek: PlanWeek | undefined, context: QualityContext, out: QualityFinding[]): void {
  const heavyLegs = (entry: Located) => entry.session.modality === "strength" && movementsOf(entry.session).reduce((sum, movement) => {
    const pattern = context.catalog.find((item) => item.slug === movement.slug)?.pattern;
    return !movement.circuit && (pattern === "squat" || pattern === "hinge") && movement.role !== "accessory" && movement.role !== "warmup" ? sum + Number(movement.sets ?? 0) : sum;
  }, 0) >= HEAVY_LEG_SETS;
  const demanding = (entry: Located) => entry.session.modality === "run" && (entry.session.intensity === "hard" || entry.session.minutes >= LONG_RUN_MINUTES);
  DAYS.forEach((day, index) => {
    const sessions = (week.days[day] ?? []).map((session, position) => ({ week, day, index: position, session, where: `${week.weekStart} ${day}` }));
    if (!sessions.some(heavyLegs)) return;
    const next = index === 6 ? nextWeek?.days.Mon : week.days[DAYS[index + 1]!];
    if ((next ?? []).some((session) => demanding({ week, day, index: 0, session, where: "" }))) out.push({ level: "warn", area: "structure", code: "legs_before_hard_run", where: `${week.weekStart} ${day}`, detail: "Heavy leg lifting the day before a hard or long run." });
  });
}

/** Words in a movement's name that say little about which movement it is. */
const GENERIC_WORDS = new Set(["press", "squat", "row", "curl", "raise", "standing", "seated", "single", "barbell", "dumbbell", "supported", "reverse", "flat", "weighted"]);

/** A lift the athlete has been logging does not vanish from the plan without a reason the plan gives. */
function checkContinuity(plan: CoachPlan, weeks: readonly PlanWeek[], context: QualityContext, out: QualityFinding[]): void {
  const first = weeks[0]?.weekStart;
  if (!first) return;
  const since = new Date(new Date(`${first}T00:00:00Z`).getTime() - CONTINUITY_DAYS * 86_400_000).toISOString().slice(0, 10);
  const planned = new Set(weeks.flatMap((week) => sessionsOf(week).flatMap((entry) => movementsOf(entry.session).map((movement) => movement.slug))));
  const reasoning = [plan.goalAssessment, ...plan.assumptions, ...plan.questions, ...plan.lifestyle, ...plan.monitoring].join("\n").toLowerCase();
  for (const lift of context.history.values()) {
    if (lift.sets < CONTINUITY_SETS || lift.lastOn < since || planned.has(lift.slug) || isSystemLoadMovementSlug(lift.slug)) continue;
    const named = lift.slug.split("-").filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word)).some((word) => reasoning.includes(word));
    out.push({
      level: named ? "info" : "warn", area: "structure", code: named ? "logged_lift_left_out" : "logged_lift_dropped", where: "plan",
      detail: `${lift.slug} is a lift the athlete logs (${lift.sets} sets, last on ${lift.lastOn}) and no detailed week has it${named ? "; the plan says why" : ""}.`,
    });
  }
}

/**
 * Judges a plan as a program rather than a schedule: whether the intensities can be followed, the
 * weights are ones this athlete can lift, the sessions hold together, and the weeks progress.
 */
export function evaluateProgram(plan: CoachPlan, context: QualityContext): QualityFinding[] {
  const out: QualityFinding[] = [];
  const weeks = [...plan.detailedWeeks].filter((week) => !context.weekStarts || context.weekStarts.includes(week.weekStart))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const recovery = recoveryWeeks(weeks, plan.phases, context);
  weeks.forEach((week, index) => {
    for (const entry of sessionsOf(week)) if (!entry.session.race && entry.session.parts?.length) checkSession(entry, context, out);
    checkBalance(week, context, out);
    checkInterference(week, weeks[index + 1], context, out);
  });
  checkProgression(weeks, recovery, context, out);
  checkSpecificity(weeks, recovery, context, out);
  checkContinuity(plan, weeks, context, out);
  return out;
}

export function summariseQuality(findings: readonly QualityFinding[]): { fail: number; warn: number; info: number } {
  return { fail: findings.filter((entry) => entry.level === "fail").length, warn: findings.filter((entry) => entry.level === "warn").length, info: findings.filter((entry) => entry.level === "info").length };
}
