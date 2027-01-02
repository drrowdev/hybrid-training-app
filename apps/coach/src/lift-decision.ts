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
    const exposures = history.flatMap(({ date, effort, sets }) => {
      const actual = sets?.filter(set => set.exercise === exercise && !("accessory" in set && set.accessory));
      return actual?.length ? [{ date, workoutEffort: effort, sets: actual }] : [];
    });
    const recorded = exposures.flatMap(row => row.sets.flatMap(set => set.kg !== undefined && set.reps !== undefined
      ? [{ date: row.date, kg: set.kg, reps: set.reps, rpe: set.rpe }] : []));
    const matching = (reps: number) => recorded.filter(row => row.reps === reps);
    const last = exposures.at(-1);
    const lastSet = last?.sets.at(-1);
    const lastExposure = last && {
      date: last.date, workoutEffort: last.workoutEffort,
      sets: last.sets.map(({ kg, reps, rpe }) => ({ kg, reps, rpe })),
      ...(lastSet?.reps !== undefined && lastSet.kg !== undefined && {
        comparison: compareSetLoads(matching(lastSet.reps)),
      }),
    };
    return {
      next, lighter: dose("lighter"), repeat: progress.previousStep && dose("repeat"),
      comparison: { exercise, ...progress, lastExposure, ...compareSetLoads(matching(next.repsMin), next.kg) },
    };
  });
  return { continue: rows.map(row => row.next), lighter: rows.map(row => row.lighter),
    repeat: rows.flatMap(row => row.repeat ? [row.repeat] : []), comparisons: rows.map(row => row.comparison),
    estimatedSecondsPerSet: ESTIMATED_SET_SECONDS };
}

export function liftDecisions() {
  const groups = new Map<string, Map<string, string>>();
  function add(lift: Lift, progress: ReturnType<typeof liftProgress>, choice: LiftChoice) {
    const lighter = progress.consecutiveLighter + (progress.basis === "approved" && progress.recovery ? 0 : 1);
    const reason = choice === "lighter" ? (lighter > 1 ? `Lighter work (${lighter} consecutive prescriptions)` : "Lighter work")
      : choice === "repeat" && (progress.basis === "completed" || progress.basis === "athlete_stated") ? "Repeat the completed step"
      : progress.basis === "completed" ? `Wave step ${progress.week} after completing the prescribed work`
      : progress.basis === "athlete_stated" ? `Wave step ${progress.week} after you marked the prescribed work done`
      : progress.basis === "not_confirmed" ? "Repeat because completion was not confirmed"
      : progress.basis === "missed" ? "Repeat because the prescribed work wasn’t completed"
      : progress.basis === "lighter" ? "Resume after lighter work"
      : progress.basis === "approved" ? "Use this week’s working step" : "Start with submaximal work";
    const group = groups.get(reason) ?? new Map<string, string>();
    group.set(lift.exercise, `${lift.exercise}: ${lift.kg} kg (${lift.percent}% of your saved ${lift.maxKg} kg max, rounded)`);
    groups.set(reason, group);
  }
  return { add, lines: () => [...groups].map(([reason, lifts]) => `${reason} — ${[...lifts.values()].join("; ")}.`) };
}

/** Rest between required sets is clock time. Work duration and optional
 * sets are estimates, not additional gates. */
export function liftTime(lift: Lift, restSeconds: number) {
  const rest = (lift.setsMin - 1) * restSeconds;
  return { rest, estimate: rest + lift.setsMin * ESTIMATED_SET_SECONDS };
}
