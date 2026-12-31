import { clock } from "./execution";
import { demand, goalSports } from "./recall";
import { distance, duration, fullDate } from "./record";
import { changedGoals, relevantGoals, remainingConflict, seasonConflict, weekOf, type Evidence, type Journal } from "./training";

type Workout = Evidence["history"][number];
type Goal = Evidence["goals"][number];
type Comparison = { finding: string; change: string; basis: string[]; implication?: string | undefined };

function liftComparison(work: Workout[]): Comparison | undefined {
  const latest = work.at(-1);
  if (!latest) return;
  for (const set of latest.sets ?? []) {
    const { exercise, reps, kg } = set;
    if (!reps || !kg || set.seconds || set.metres) continue;
    const count = (w: Workout) => w.sets?.filter(s => s.exercise === exercise && s.reps === reps &&
      s.kg === kg && !s.seconds && !s.metres).length ?? 0;
    const prior = work.findLast(w => w.date < latest.date && count(w));
    if (!prior) continue;
    const before = count(prior), now = count(latest);
    return {
      finding: `${exercise} · ${now} × ${reps} at ${kg} kg`,
      change: before === now ? "Same sets, reps and load" : `Previously ${before} ${before === 1 ? "set" : "sets"} at the same reps and load`,
      basis: [prior, latest].map(w => `${fullDate(w.date)} · ${count(w)} × ${reps} at ${kg} kg`),
    };
  }
  return undefined;
}

function timing(w: Workout) {
  if (w.mayBeSetSpan || w.watch?.intervals || !w.metres || w.effort === undefined || w.effort < 1 || w.effort > 10) return;
  if (w.sport === "swim") {
    if (!w.watch?.poolLengthM || w.watch.openWater || !w.watch.movingSeconds) return;
    return { seconds: Math.round(w.watch.movingSeconds), basis: "moving time", pool: w.watch.poolLengthM };
  }
  if (w.sport !== "run" && w.sport !== "bike") return;
  if (w.watch?.recordedSeconds) return { seconds: Math.round(w.watch.recordedSeconds), basis: "recorded time" };
  if (!w.watch?.movingSeconds && w.minutes) return { seconds: Math.round(w.minutes * 60), basis: "logged time" };
  return undefined;
}

function timedComparison(work: Workout[], latest: Workout, goal: Goal, target: number | undefined): Comparison | undefined {
  const sport = latest.sport;
  if (!latest.metres) return;
  const now = timing(latest);
  if (!now) return;
  const prior = work.findLast(w => {
    if (w.date >= latest.date || w.metres !== latest.metres || w.effort !== latest.effort ||
      w.watch?.ascentM !== latest.watch?.ascentM || w.watch?.averageWatts !== latest.watch?.averageWatts ||
      w.reportedResult?.competition !== latest.reportedResult?.competition) return false;
    const previous = timing(w);
    return previous?.basis === now.basis && previous.pool === now.pool;
  });
  if (!prior) return;
  const before = timing(prior)!;
  const diff = Math.abs(now.seconds - before.seconds);
  const amount = [diff >= 60 && duration(Math.floor(diff / 60)), diff % 60 && `${diff % 60} s`].filter(Boolean).join(" ");
  const change = !diff ? "Same time" : `${amount} ${now.seconds < before.seconds ? "faster" : "slower"}`;
  const pace = goal.eventRecord?.paceSecPerKm;
  const recordedPace = Math.round(now.seconds * 1000 / latest.metres);
  const detail = (row: Workout, seconds: number) => [
    fullDate(row.date), clock(seconds), `Effort ${row.effort}/10`,
    row.watch?.ascentM !== undefined && `${row.watch.ascentM} m ascent`,
    row.watch?.averageWatts && `${row.watch.averageWatts} W`, now.pool && `${now.pool} m pool`,
  ].filter(Boolean).join(" · ");
  return {
    finding: `${distance(latest.metres, sport)} in ${clock(now.seconds)}${now.pool ? " moving time" : ""}`,
    change: `${change} at the same effort (${latest.effort}/10)`,
    basis: [detail(prior, before.seconds), detail(latest, now.seconds)],
    implication: pace && target === latest.metres && sport === "run"
      ? `${clock(recordedPace)}/km · ${pace === recordedPace ? "At target pace" : `${Math.abs(pace - recordedPace)} s/km ${recordedPace > pace ? "slower" : "faster"} than target`}`
      : undefined,
  };
}

/** Keep a single log at the requested distance even if a different distance has a comparable pair. */
export function goalPractice(history: Workout[], goal: Goal, sport: string) {
  const work = history.filter(w => w.sport === sport);
  if (sport === "strength") {
    const targets = goal.eventRecord?.targetLiftsKg;
    // The log has exercise names, not event lift IDs. Never infer lift variants from the title.
    if (!targets) return { row: work.at(-1), comparison: undefined, sets: undefined };
    const matches = work.flatMap(row => {
      const sets = row.sets?.filter(s => Object.hasOwn(targets, s.exercise.toLowerCase()) && s.kg && s.reps && !s.seconds && !s.metres);
      return sets?.length ? [{ row, sets }] : [];
    });
    const last = matches.at(-1);
    return { row: last?.row, sets: last?.sets, comparison: liftComparison(matches.map(({ row, sets }) => ({ ...row, sets }))) };
  }
  const required = demand(goal, sport)?.metres;
  const target = required && Number(required.toPrecision(12));
  const row = (target && work.findLast(w => w.metres === target)) || work.at(-1);
  return { row, target, sets: undefined, comparison: row && timedComparison(work, row, goal, target) };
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
