import { z } from "zod";
import { expandFigureText } from "@hta/domain";
import type { SpecialistBrief } from "./outbound";
import type { ModalityProgress } from "./modality-progress";
import type { ModalityMinutes } from "./progression-eval";
import type { recentCardioForReply } from "./recent-cardio";
import { KIND_WORD, minutesText } from "./week-words";
import { formatMinutesToClock } from "../cardio/units";

const figure = z.object({
  metric: z.string().min(1), value: z.number().finite(), unit: z.enum(["min", "%", "ratio", "days", "kg", "m", "seconds", "watts"]),
  period: z.string().min(1), basis: z.enum(["measured", "derived", "stated"]), premise: z.string().min(1), phrase: z.string().min(1).max(240),
});
export type Figure = z.infer<typeof figure>;
export type Evidence = Figure & { field: string };
export function rideRecordFigures(history?: Pick<import("./riding").RidingHistory, "longestOnRecord" | "longest" | "asOf">): Figure[] {
  if (!history) return [];
  return [history.longestOnRecord, history.longest[0]].flatMap((ride, index) => {
    if (!ride) return [];
    const period = index === 0 ? "on record" : `in the year ending ${history.asOf}`;
    return [{ metric: index === 0 ? "recordRide" : "yearRide", value: ride.minutes, unit: "min" as const,
      basis: "measured" as const, period: ride.date, premise: `longest recorded duration ${period}`,
      phrase: `your longest ride by time ${period} (${ride.minutes} min${ride.km === null ? "" : `, ${ride.km} km`} on ${ride.date})` }];
  });
}
const MAX_REFERENCES = 24;
// Match the long-form text budget of an outbound training plan. Validate
// the final text, not just the difference introduced by figure expansion.
export const EXPLANATION_CHARS = 3000;
export const storedEvidence = z.array(figure.extend({ field: z.string().min(1) })).max(MAX_REFERENCES);
// The final review combines three independently authored responses.
// Preserve the per-writer limit when validating them together.
function sourceStage(field: string) {
  if (["assessment.strengths", "assessment.priorities", "assessment.reasoning"].includes(field)) return "athlete";
  return field.startsWith("assessment.") ? "strategy" : "programme";
}
export const storedSeasonEvidence = storedEvidence.element.array().max(3 * MAX_REFERENCES).refine((rows) =>
  ["athlete", "strategy", "programme"].every((stage) => rows.filter((row) => sourceStage(row.field) === stage).length <= MAX_REFERENCES));

/** Never slide an older baseline into the previous period when a week is missing. */
export function workloadFigures(profile: ModalityProgress["athleteProfile"]): Figure[] {
  if (!profile) return [];
  return profile.periods.slice().reverse().flatMap(({ from, through, sports }, index) =>
    sports.flatMap(({ modality, meanWeeklyMinutes }): Figure[] => meanWeeklyMinutes === null ? [] : [{
      metric: `${modality}Mean${index}`, value: meanWeeklyMinutes, unit: "min", period: `${from} to ${through}`,
      basis: "derived", premise: `mean logged ${KIND_WORD[modality]} minutes per week`,
      phrase: `${meanWeeklyMinutes} min of ${KIND_WORD[modality]} per week (${from} to ${through})`,
    }]));
}

export function plannedFigures(weeks: readonly { weekStart: string; minutes: Partial<ModalityMinutes>; optional?: readonly (keyof ModalityMinutes)[] }[]) {
  return weeks.slice(0, 2).flatMap(({ weekStart, minutes, optional: sports }, index) =>
    Object.entries(KIND_WORD).flatMap(([key, sport]): Figure[] => {
      const modality = key as keyof ModalityMinutes;
      const value = minutes[modality];
      const optional = sports?.includes(modality);
      return value && value > 0 ? [{
        metric: `${key}Plan${index}`, value, unit: "min", period: weekStart, basis: "derived", premise: `accepted ${sport} ${optional ? "option" : "week"}`,
        phrase: `${minutesText(value)} ${optional ? `available for optional ${sport}` : `of ${sport} planned`} for the week of ${weekStart}`,
      }] : [];
    }));
}

export function liftFigures(progress?: ModalityProgress | null): Figure[] {
  return (progress?.lifts ?? []).slice(0, 6).flatMap(({ best, slug, frame }, i) => best ? [{
    metric: `liftEstimate${i}`, value: best.e1rmKg, unit: "kg", period: best.weekStart, basis: "derived",
    premise: `${slug}: ${best.set.kg} kg for ${best.set.reps} reps (${frame})`,
    phrase: `an estimated ${best.e1rmKg} kg${frame === "bodyweight-plus" ? " including body weight" : ""} for ${slug.replaceAll("-", " ")} the week of ${best.weekStart}`,
  }] : []);
}

export function performanceFigures(progress?: ModalityProgress | null) {
  const response = progress?.response;
  const windows = response?.windows;
  const garmin: Figure[] = [];
  const health: Figure[] = [];
  if (windows && response) {
    for (const { modality, changePct, reading, measure } of response.efficiency) {
      if (changePct == null || (reading !== "rising" && reading !== "falling")) continue;
      health.push({
        metric: `${modality}Efficiency`, value: changePct, unit: "%", period: windows.recent, basis: "derived",
        premise: `median ${measure} vs ${windows.before}`,
        phrase: `${KIND_WORD[modality]} efficiency ${Math.abs(changePct)}% ${changePct < 0 ? "below" : "above"} the earlier median (${windows.recent} vs ${windows.before})`,
      });
    }
    response.bestEfforts.forEach((effort, i) => {
      for (const window of ["recent", "before"] as const) {
        const value = effort[window];
        if (value == null) continue;
        garmin.push({
          metric: `${window}Best${i}`, value, unit: effort.unit, period: windows[window], basis: "measured",
          premise: `${effort.modality}: ${effort.effort} in watch record`,
          phrase: `${effort.effort} of ${effort.unit === "seconds" ? formatMinutesToClock(value / 60) : `${value} ${effort.unit}`} (${windows[window]})`,
        });
      }
    });
  }
  return { garmin, health };
}

export function swimFigures(weeks: readonly { weekStart: string; swims: number; metres: number }[] = []): Figure[] {
  return weeks.filter((week) => week.swims > 0 && week.metres > 0).slice(-3).map(({ weekStart, metres }, i) => ({
    metric: `swimDistance${i}`, value: metres, unit: "m", period: weekStart, basis: "measured", premise: "watch swims, weekly total",
    phrase: `${metres} m swum in the week of ${weekStart}`,
  }));
}

export function distanceFigures(workouts: ReturnType<typeof recentCardioForReply>["training"]["sessions"], source: "app" | "watch"): Figure[] {
  return workouts.slice(0, 6).flatMap(({ date, modality, scope, distanceM, loggedDistanceM }, i) => {
    const value = distanceM ?? loggedDistanceM;
    if (!value || value <= 0) return [];
    const sport = modality === "row" ? "rowing" : KIND_WORD[modality];
    const record = source === "app" || distanceM == null ? "training log" : "watch";
    return [{
      metric: `${source}Distance${i}`, value, unit: "m", period: date, basis: "measured",
      premise: `${record}: ${sport} ${scope ?? "session"}`, phrase: `${value} m of ${sport}${scope ? " within a mixed workout" : ""} on ${date} in your ${record}`,
    }];
  });
}

export function figures(entries: Figure[]) {
  const available = entries.filter((entry) => figure.safeParse(entry).success).slice(0, MAX_REFERENCES);
  return available.length ? { figures: Object.fromEntries(available.map((entry) => [entry.metric, entry])) } : {};
}

export const figurePrompt = (fields: string) =>
  `In ${fields}, use {{key}} for figures listed in the brief's figures tables. Each expands to a whole phrase. Never add units, direction or citations. Name the basis and premise of other claims. Targets don't prove ability.`;

const row = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Resolve only application-built entries in the exact consent-filtered brief sent to this writer. */
export function renderer(brief?: SpecialistBrief, mode: "single" | "staged" = "single") {
  const training = brief?.training;
  const tables = [training, brief?.garmin, brief?.health, row(training) ? training.weekly : null]
    .flatMap((tier) => row(tier) && row(tier.figures) ? [tier.figures] : []);
  const evidence: Evidence[] = [];
  const counts = new Map<string, number>();
  const errors: string[] = [];
  const stageOf = (field: string) => mode === "staged" ? sourceStage(field) : "single";
  function render(text: string, field: string, limit = Infinity) {
    const stage = stageOf(field);
    const expanded = expandFigureText(text, (key) => {
      const entries = tables.filter((table) => Object.hasOwn(table, key));
      const parsed = figure.safeParse(entries.length === 1 ? entries[0]![key] : undefined);
      const count = counts.get(stage) ?? 0;
      if (!parsed.success || parsed.data.metric !== key || count >= MAX_REFERENCES) {
        errors.push("Invalid figure reference.");
        return "";
      }
      counts.set(stage, count + 1);
      evidence.push({ ...parsed.data, field });
      return parsed.data.phrase;
    });
    if (/[{}]/.test(expanded)) errors.push("Invalid figure phrase.");
    if (expanded !== text && expanded.length > limit) errors.push(`Shorten the explanation to ${limit} characters including expanded figures.`);
    return expanded;
  }
  // A claim stands or falls as a whole. Never keep the surrounding
  // advice, evidence or reference cost of a line we could not substantiate.
  function tryRender(text: string, field: string, limit = EXPLANATION_CHARS) {
    if (text.length > limit) return undefined;
    const stage = stageOf(field);
    const count = counts.get(stage) ?? 0;
    const before = errors.length;
    const size = evidence.length;
    const expanded = render(text, field, limit);
    if (errors.length === before) return expanded;
    errors.length = before;
    evidence.length = size;
    counts.set(stage, count);
    return undefined;
  }
  return { render, tryRender, errors, evidence };
}
