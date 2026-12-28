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
  percent: z.number().positive(), kg: z.number().nonnegative(), maxKg: z.number().positive(),
});
export type Lift = z.infer<typeof lift>;

type Max = { exercise: string; kg: number; loadable?: true | undefined };

/** Only saved maxes marked as plain external-load lifts can be turned into a bar weight. */
export function loadableMaxes(maxes: Max[]) {
  return maxes.filter(m => m.loadable);
}

export function prescribeLifts(maxes: Max[], names: string[], { week, recovery }: Loading): Lift[] {
  const { percent, ...dose } = submaximalWeek(week, recovery);
  return [...new Set(names)].map(name => {
    const max = loadableMaxes(maxes).find(m => m.exercise === name);
    const kg = max && resolveTargetLoadKg({ percentTm: percent }, {
      tmKg: max.kg, isSystemLoad: false, bodyweightKg: null, roundKg: load => roundToIncrement(load, DEFAULT_ROUNDING_KG),
    });
    if (!max || kg === null || kg === undefined) throw Error(`There is no usable saved max for ${name}.`);
    return { exercise: max.exercise, ...dose, percent, kg, maxKg: max.kg };
  });
}

export const sameLifts = (a: Lift[] = [], b: Lift[] = []) => a.length === b.length &&
  a.every((item, i) => lift.keyof().options.every(key => item[key] === b[i]![key]));

const range = (min: number, max: number) => min === max ? `${min}` : `${min}–${max}`;
export const liftDose = (item: Lift) => `${range(item.setsMin, item.setsMax)} × ${range(item.repsMin, item.repsMax)}`;
