import { clock } from "./execution";
import { goalLift, type GoalLift, type Live } from "./live";
import { demand } from "./recall";
import { distance, duration, fullDate } from "./record";
import { changedGoals, goalSports, relevantGoals, remainingConflict, seasonConflict, weekOf, type Evidence, type Journal, type RecordedSet } from "./training";

type Workout = Evidence["history"][number];
type Goal = Evidence["goals"][number];
type Comparison = { finding: string; change: string; basis: string[]; implication?: string | undefined };

export const liftNames: Record<GoalLift, string> = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" };

// Resolve positions against the full snapshot before narrowing or ordering the history.
export function liftIndex(history: Workout[], targets: Live["liftTargets"]) {
  const index = new Map<RecordedSet, GoalLift>();
  for (const { workout, set, lift } of targets ?? []) {
    const entry = history[workout]?.sets?.[set];
    if (entry?.kg && entry.reps && !entry.seconds && !entry.metres) index.set(entry, lift);
  }
  return index;
}

export function targetLifts(goal: Goal) {
  const targets = goal.sport === "strength" && goal.eventRecord?.targetLiftsKg;
  return targets ? goalLift.options.flatMap(lift => targets[lift] ? [{ lift, kg: targets[lift] }] : []) : [];
}

function liftComparison(work: Workout[]): Comparison | undefined {
  const latest = work.at(-1);
  if (!latest) return;
  const loaded = (latest.sets ?? []).flatMap(({ reps, kg, seconds, metres }) =>
    reps && kg && !seconds && !metres ? [{ reps, kg }] : []);
  const count = (w: Workout, reps: number, kg: number) => w.sets?.filter(s => s.reps === reps && s.kg === kg).length ?? 0;
  const line = (w: Workout, reps: number, kg: number) => `${fullDate(w.date)} · ${count(w, reps, kg)} × ${reps} at ${kg} kg`;
  for (const { reps, kg } of loaded) {
    const prior = work.findLast(w => w.date < latest.date && count(w, reps, kg));
    if (!prior) continue;
    const before = count(prior, reps, kg), now = count(latest, reps, kg);
    return {
      finding: `${now} × ${reps} at ${kg} kg`,
      change: before === now ? "Same sets, reps and load" : `Previously ${before} ${before === 1 ? "set" : "sets"} at the same reps and load`,
      basis: [line(prior, reps, kg), line(latest, reps, kg)],
    };
  }
  // A different load at the same reps still compares, without saying anything about effort.
  for (const { reps, kg } of loaded.sort((a, b) => b.kg - a.kg)) {
    const heaviest = (w: Workout) => Math.max(0, ...(w.sets ?? []).flatMap(s => s.reps === reps && s.kg && !s.seconds && !s.metres ? [s.kg] : []));
    const prior = work.findLast(w => w.date < latest.date && heaviest(w));
    if (!prior) continue;
    const before = heaviest(prior);
    return {
      finding: `${count(latest, reps, kg)} × ${reps} at ${kg} kg`,
      change: `${Number(Math.abs(kg - before).toFixed(2))} kg ${kg > before ? "heavier" : "lighter"} than before at ${reps} reps`,
      basis: [line(prior, reps, before), line(latest, reps, kg)],
    };
  }
  return undefined;
}

export function liftPractice(history: Workout[], index: ReadonlyMap<RecordedSet, GoalLift>, lift: GoalLift) {
  const matches = history.flatMap(row => {
    const sets = row.sets?.filter(s => index.get(s) === lift);
    return sets?.length ? [{ row, sets }] : [];
  });
  const last = matches.at(-1);
  return { row: last?.row, sets: last?.sets, target: undefined,
    comparison: liftComparison(matches.map(({ row, sets }) => ({ ...row, sets }))) };
}

/** Assumptions for reading two recordings side by side, not measures of fitness. */
export const SIMILAR_DISTANCE = 0.05;
/** Ascent per kilometre within this counts as a like course profile. */
export const SIMILAR_ASCENT_M_PER_KM = 5;

export const nearDistance = (metres: number | undefined, other: number) =>
  !!metres && Math.abs(metres - other) <= other * SIMILAR_DISTANCE;

/** Recordings made under different conditions are never set against each other. */
function conditions(w: Workout) {
  return JSON.stringify([w.setting, w.watch?.openWater, w.watch?.poolLengthM, w.reportedResult?.competition]);
}

const rated = (w: Workout) => w.effort !== undefined && w.effort >= 1 && w.effort <= 10 ? w.effort : undefined;

function effortNote(latest: Workout, prior: Workout) {
  const now = rated(latest), before = rated(prior);
  if (now === undefined || before === undefined) return "effort not recorded";
  return now === before ? undefined : `effort ${now}/10, previously ${before}/10`;
}

function timing(w: Workout) {
  if (w.mayBeSetSpan || w.watch?.intervals || !w.metres) return;
  if (w.sport === "swim") {
    if (!w.watch?.poolLengthM || w.watch.openWater || !w.watch.movingSeconds) return;
    return { seconds: Math.round(w.watch.movingSeconds), basis: "moving time" };
  }
  if (w.sport !== "run" && w.sport !== "bike") return;
  if (w.watch?.recordedSeconds) return { seconds: Math.round(w.watch.recordedSeconds), basis: "recorded time" };
  if (!w.watch?.movingSeconds && w.minutes) return { seconds: Math.round(w.minutes * 60), basis: "logged time" };
  return undefined;
}

function ascentNote(latest: Workout, prior: Workout) {
  const now = latest.watch?.ascentM, before = prior.watch?.ascentM;
  if (now === undefined && before === undefined) return;
  if (now === undefined || before === undefined) return "ascent not recorded for both";
  const climb = (metres: number, w: Workout) => metres * 1000 / w.metres!;
  return Math.abs(climb(now, latest) - climb(before, prior)) > SIMILAR_ASCENT_M_PER_KM ? "different ascent" : undefined;
}

const recordingLine = (row: Workout, time: string, extra?: string | false) => [
  fullDate(row.date), extra, time, rated(row) !== undefined && `Effort ${row.effort}/10`,
  row.watch?.ascentM !== undefined && `${row.watch.ascentM} m ascent`,
  row.watch?.averageWatts && `${row.watch.averageWatts} W`, row.watch?.poolLengthM && `${row.watch.poolLengthM} m pool`,
].filter(Boolean).join(" · ");

const sentence = (parts: (string | undefined)[]) => {
  const text = parts.filter(Boolean).join(" · ");
  return text && text[0]!.toUpperCase() + text.slice(1);
};

function timedComparison(work: Workout[], latest: Workout, goal: Goal, target: number | undefined): Comparison | undefined {
  const sport = latest.sport;
  const metres = latest.metres;
  const now = timing(latest);
  if (!metres || !now) return;
  const comparable = work.filter(w => w.date < latest.date && nearDistance(w.metres, metres) &&
    conditions(w) === conditions(latest) && timing(w)?.basis === now.basis);
  // The most recent like-for-like effort, whether or not its distance is identical: an old exact match says
  // less about current form than a recent one within a few percent. Otherwise the most recent, differences named.
  const prior = comparable.findLast(w => !effortNote(latest, w) && !ascentNote(latest, w))
    ?? comparable.at(-1);
  if (!prior) return;
  const before = timing(prior)!;
  const same = prior.metres === metres;
  const per = sport === "swim" ? 100 : 1000;
  const diff = same ? now.seconds - before.seconds
    : Math.round(now.seconds * per / metres) - Math.round(before.seconds * per / prior.metres!);
  const size = Math.abs(diff);
  const amount = [size >= 60 && duration(Math.floor(size / 60)), size % 60 && `${size % 60} s`].filter(Boolean).join(" ");
  const speed = !diff ? same ? "same time" : "same pace"
    : `${amount}${same ? "" : sport === "swim" ? "/100 m" : "/km"} ${diff < 0 ? "faster" : "slower"}`;
  const ascent = ascentNote(latest, prior), effort = effortNote(latest, prior);
  // Faster or slower is only said of courses alike enough to set side by side.
  const change = sentence(ascent ? [ascent, effort]
    : [effort ? speed : `${speed} at the same effort (${latest.effort}/10)`, effort]);
  const pace = goal.eventRecord?.paceSecPerKm;
  const recordedPace = Math.round(now.seconds * 1000 / metres);
  const detail = (row: Workout, seconds: number) =>
    recordingLine(row, clock(seconds), !same && distance(row.metres!, sport));
  return {
    finding: `${distance(metres, sport)} in ${clock(now.seconds)}${sport === "swim" ? " moving time" : ""}`,
    change,
    basis: [detail(prior, before.seconds), detail(latest, now.seconds)],
    implication: pace && target && nearDistance(metres, target) && sport === "run"
      ? `${clock(recordedPace)}/km · ${pace === recordedPace ? "At target pace" : `${Math.abs(pace - recordedPace)} s/km ${recordedPace > pace ? "slower" : "faster"} than target`}`
      : undefined,
  };
}

/** Without a distance only the length of the outing is set side by side. */
function durationComparison(work: Workout[], latest: Workout): Comparison | undefined {
  const plain = (w: Workout) => !w.metres && !!w.minutes && !w.mayBeSetSpan && !w.watch?.intervals;
  if (!plain(latest)) return;
  const prior = work.findLast(w => w.date < latest.date && plain(w) && conditions(w) === conditions(latest));
  if (!prior) return;
  const diff = latest.minutes! - prior.minutes!;
  return {
    finding: duration(latest.minutes!),
    change: diff ? `${duration(Math.abs(diff))} ${diff > 0 ? "longer" : "shorter"} than before` : "Same duration as before",
    basis: [prior, latest].map(w => recordingLine(w, duration(w.minutes!))),
  };
}

/** Keep a single log at the requested distance even if a different distance has a comparable pair. */
export function goalPractice(history: Workout[], goal: Goal, sport: string) {
  if (sport === "strength") return { row: undefined, target: undefined, sets: undefined, comparison: undefined };
  const work = history.filter(w => w.sport === sport);
  const required = demand(goal, sport)?.metres;
  const target = required && Number(required.toPrecision(12));
  const row = (target && work.findLast(w => nearDistance(w.metres, target))) || work.at(-1);
  return { row, target, sets: undefined,
    comparison: row && (timedComparison(work, row, goal, target) ?? durationComparison(work, row)) };
}

export function progressComparison(history: Workout[], goal: Goal, sport: string) {
  return goalPractice(history, goal, sport).comparison;
}

export function currentReview(athlete: Evidence, state: Journal) {
  const active = state.accepted;
  if (!active || state.week !== weekOf(athlete.asOf) || state.draft?.stale || athlete.limitations.length ||
      seasonConflict(athlete, state, active.phases, changedGoals(athlete, state)) || remainingConflict(athlete, state, active)) return;
  const phase = active.phases.find(p => p.through >= athlete.asOf);
  if (!phase) return;
  const sports = new Set(relevantGoals(athlete.goals, athlete.asOf).filter(g => !g.startsOn || g.startsOn <= athlete.asOf).flatMap(goalSports));
  const checkpoint = phase.outlook?.sports.some(s => sports.has(s.sport)) ? phase.outlook.checkpoint : undefined;
  return { checkpoint, reassess: active.reassess !== checkpoint ? active.reassess : undefined };
}
