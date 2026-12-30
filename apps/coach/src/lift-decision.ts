import { compareSetLoads, ESTIMATED_SET_SECONDS } from "../../../packages/domain/src/strength-evidence";
import { trainingHistory } from "./recall";
import { liftPosition, liftProgress, type Evidence, type Journal } from "./training";
import { prescribeLifts, type Lift, type LiftChoice } from "./strength";

export function strengthChoices(athlete: Evidence, state: Journal, names: string[]) {
  const history = trainingHistory(athlete, state);
  const rows = names.map(exercise => {
    const progress = liftProgress(athlete, state, exercise);
    const dose = (choice: LiftChoice) => prescribeLifts(athlete.maxes, [exercise], liftPosition(progress, choice))[0]!;
    const next = dose("continue");
    const comparable = history.flatMap(row => row.sets?.flatMap(set =>
      set.exercise === exercise && set.kg !== undefined && set.reps === next.repsMin
        ? [{ date: row.date, kg: set.kg, reps: set.reps, rpe: set.rpe }] : []) ?? []);
    return {
      next, lighter: dose("lighter"), repeat: progress.previous && dose("repeat"),
      comparison: { exercise, ...progress, ...compareSetLoads(comparable, next.kg) },
    };
  });
  return { continue: rows.map(row => row.next), lighter: rows.map(row => row.lighter),
    repeat: rows.flatMap(row => row.repeat ? [row.repeat] : []), comparisons: rows.map(row => row.comparison),
    estimatedSecondsPerSet: ESTIMATED_SET_SECONDS };
}

export function liftDecision(lift: Lift, progress: ReturnType<typeof liftProgress>, choice: LiftChoice) {
  const reason = choice === "lighter" ? "Use lighter work and save the next step"
    : choice === "repeat" && progress.basis === "completed" ? "Repeat the completed step"
    : progress.basis === "completed" ? "Advance after completing the prescribed work"
    : progress.basis === "not_confirmed" ? "Repeat because completion was not confirmed"
    : progress.basis === "lighter" ? "Resume after lighter work"
    : progress.basis === "approved" ? "Use this week’s working step" : "Start with submaximal work";
  return `${reason}: ${lift.kg} kg (${lift.percent}% of your saved ${lift.maxKg} kg max, rounded).`;
}

/** Rest between required sets is clock time. Work duration and optional
 * sets are estimates, not additional gates. */
export function liftTime(lift: Lift, restSeconds: number) {
  const rest = (lift.setsMin - 1) * restSeconds;
  return { rest, estimate: rest + lift.setsMin * ESTIMATED_SET_SECONDS };
}
