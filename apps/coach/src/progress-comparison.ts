import { clock } from "./execution";
import { demand } from "./recall";
import { distance, duration, fullDate } from "./record";
import type { Evidence } from "./training";

type Workout = Evidence["history"][number];
type Goal = Evidence["goals"][number];
type Comparison = { finding: string; basis: string[]; implication?: string | undefined };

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
    const dose = `${reps} reps at ${kg} kg`;
    return {
      finding: before === now ? `${exercise}: you repeated ${now === 1 ? dose : `${now} × ${reps} at ${kg} kg`}.`
        : `${exercise}: you logged ${now} ${now === 1 ? "set" : "sets"} of ${dose}, compared with ${before} before.`,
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
  if (w.minutes) return { seconds: Math.round(w.minutes * 60), basis: "logged time" };
  return undefined;
}

/** A comparison describes logged work, not readiness, causation or an inferred test result. */
export function progressComparison(history: Workout[], goal: Goal, sport: string): Comparison | undefined {
  const work = history.filter(w => w.sport === sport);
  if (sport === "strength") return liftComparison(work);
  const target = demand(goal, sport)?.metres;
  const latest = target ? work.findLast(w => w.metres === target && timing(w)) ?? work.findLast(w => timing(w))
    : work.findLast(w => timing(w));
  if (!latest?.metres) return;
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
  const change = !diff ? "took the same time" : `took ${amount} ${now.seconds < before.seconds ? "less" : "more"}`;
  const pace = goal.eventRecord?.paceSecPerKm;
  const recordedPace = Math.round(now.seconds * 1000 / latest.metres);
  const detail = (row: Workout, seconds: number) => [
    fullDate(row.date), clock(seconds), `Effort ${row.effort}/10`,
    row.watch?.ascentM !== undefined && `${row.watch.ascentM} m ascent`,
    row.watch?.averageWatts && `${row.watch.averageWatts} W`, now.pool && `${now.pool} m pool`,
  ].filter(Boolean).join(" · ");
  return {
    finding: `${distance(latest.metres, sport)} ${change} at the same reported effort (${latest.effort}/10)${now.pool ? ", comparing moving time" : ""}.`,
    basis: [detail(prior, before.seconds), detail(latest, now.seconds)],
    implication: pace && target === latest.metres && sport === "run"
      ? `That’s ${clock(recordedPace)}/km, ${pace === recordedPace ? "on target" : `${Math.abs(pace - recordedPace)} s/km ${recordedPace > pace ? "slower" : "faster"} than your target`}.`
      : undefined,
  };
}
