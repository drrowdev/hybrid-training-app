import { TB_RECOVERY_WEEK } from "./program";
import { getTbTemplate } from "./templates";

export interface SubmaximalWeek {
  percent: number;
  setsMin: number;
  setsMax: number;
  repsMin: number;
  repsMax: number;
}

/** A week of the standard main-lift wave, against the true 1RM. Its max test is never prescribed: that week repeats the heaviest submaximal load before it. */
export function submaximalWeek(blockWeek: number, recovery: boolean): SubmaximalWeek {
  if (recovery) {
    const sets = TB_RECOVERY_WEEK.setOffsets.length;
    const repsMin = TB_RECOVERY_WEEK.reps;
    return { percent: TB_RECOVERY_WEEK.topPercent, setsMin: sets, setsMax: sets, repsMin, repsMax: TB_RECOVERY_WEEK.repsMax ?? repsMin };
  }
  const template = getTbTemplate("operator");
  const wave = template?.waves.find((entry) => entry.id === "main");
  if (!template || !wave) throw new Error("Missing standard strength progression");
  const peak = wave.percents.findIndex((percent) => percent >= 1);
  const index = Math.min(blockWeek - 1, (peak < 0 ? wave.percents.length : peak) - 1);
  const percent = wave.percents[index];
  const scheme = template.setsReps[index];
  if (percent === undefined || !scheme) throw new Error("Missing strength progression week");
  return { percent: Math.round(percent * 100), setsMin: scheme.setsMin, setsMax: scheme.setsMax, repsMin: scheme.reps, repsMax: scheme.reps };
}
