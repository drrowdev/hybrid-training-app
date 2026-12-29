import { z } from "zod/v4";
import { DEFAULT_ROUNDING_KG, resolveTargetLoadKg } from "../../../packages/domain/src/target-load";
import { submaximalWeek } from "../../../packages/tacticalbarbell/src/loading";
import { roundToIncrement } from "../../../packages/tacticalbarbell/src/rounding";

const count = z.number().int().positive();
/** Which week of the main-lift wave a plan uses, and whether it is a lighter week that leaves it unused. */
export const loading = z.strictObject({ week: z.number().int().min(1).max(6), recovery: z.boolean() });
export type Loading = z.infer<typeof loading>;
export const lift = z.strictObject({
  exercise: z.string().min(1), setsMin: count, setsMax: count, repsMin: count, repsMax: count,
  percent: z.number().positive(), kg: z.number().positive(), maxKg: z.number().positive(),
});
export type Lift = z.infer<typeof lift>;

type Max = { exercise: string; kg: number; loadable?: true | undefined };

const plate = (kg: number) => roundToIncrement(kg, DEFAULT_ROUNDING_KG);

/**
 * Only a plain external-load max whose name picks out one saved lift can be turned into a bar weight,
 * and only if even the lighter week's share of it does not round to nothing.
 */
export function loadableMaxes<T extends Max>(maxes: T[]) {
  const { percent } = submaximalWeek(1, true);
  return maxes.filter(m => m.loadable && plate(m.kg * percent / 100) > 0 &&
    maxes.filter(o => o.exercise === m.exercise).length === 1);
}

/** At least the fewest prescribed sets, each with the reps and weight asked for. Unknown values don't count. */
export function liftDone(item: Lift, sets: { exercise: string; reps?: number | undefined; kg?: number | undefined }[]) {
  return sets.filter(s => s.exercise === item.exercise && s.reps !== undefined && s.reps >= item.repsMin &&
    s.kg !== undefined && s.kg >= item.kg).length >= item.setsMin;
}

export function prescribeLifts(maxes: Max[], names: string[], { week, recovery }: Loading): Lift[] {
  const { percent, ...dose } = submaximalWeek(week, recovery);
  const available = loadableMaxes(maxes);
  return [...new Set(names)].map(name => {
    const max = available.find(m => m.exercise === name);
    const kg = max && resolveTargetLoadKg({ percentTm: percent }, {
      tmKg: max.kg, isSystemLoad: false, bodyweightKg: null, roundKg: plate,
    });
    if (!max || kg === null || kg === undefined) throw Error(`There is no usable saved max for ${name}.`);
    return { exercise: max.exercise, ...dose, percent, kg, maxKg: max.kg };
  });
}

export const sameLifts = (a: Lift[] = [], b: Lift[] = []) => a.length === b.length &&
  a.every((item, i) => lift.keyof().options.every(key => item[key] === b[i]![key]));

const range = (min: number, max: number) => min === max ? `${min}` : `${min}–${max}`;
export const liftDose = (item: Lift) => `${range(item.setsMin, item.setsMax)} × ${range(item.repsMin, item.repsMax)}`;
