import type { Modality } from "./plan-eval";
import type { Skeleton } from "./progression-skeleton";

/**
 * What the athlete wants of a sport across the season, in their words: to build it, to keep it where it is, or to put it down. It is theirs to say and the
 * coach's to plan from; nothing here says how a sport is built, which is the season's. Free of anything the server alone holds.
 */
export const STANCES = ["build", "maintain", "pause"] as const;
export type Stance = (typeof STANCES)[number];
export const STANCE_LABEL: Record<Stance, string> = { build: "Build", maintain: "Maintain", pause: "Pause" };

/** The stance by sport that the season is worked out from. A sport left out is the coach's to decide. */
export type FocusFacts = Partial<Record<Modality, Stance>>;
/** The last day a stance holds, by sport, for the ones the athlete gave one for. After it the sport is the coach's to decide again. */
export type FocusUntil = Partial<Record<Modality, string>>;
/** A stance the athlete told the coach, with the day they said it and the last day it holds when they gave one. */
export type Focus = { modality: Modality; stance: Stance; on: string; until?: string };

export const SPORT: Record<Modality, string> = { strength: "strength", run: "running", hyrox: "HYROX", swim: "swimming", mobility: "mobility", bike: "cycling" };
export const sportLabel = (modality: Modality): string => `${SPORT[modality][0]!.toUpperCase()}${SPORT[modality].slice(1)}`;

const MODALITY_KEYS: readonly string[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The stances the athlete reported, newest telling of a sport standing. */
export function focusFromIntake(intake: Record<string, unknown>): Focus[] {
  const out = new Map<Modality, Focus>();
  for (const entry of Array.isArray(intake["focus"]) ? intake["focus"] : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const row = entry as Record<string, unknown>;
    if (row["provenance"] !== "reported" || !MODALITY_KEYS.includes(row["modality"] as string) || !STANCES.some((stance) => stance === row["stance"])) continue;
    const until = typeof row["until"] === "string" && DAY.test(row["until"]) && row["stance"] !== "build" ? row["until"] : undefined;
    out.set(row["modality"] as Modality, { modality: row["modality"] as Modality, stance: row["stance"] as Stance, on: typeof row["reportedOn"] === "string" ? row["reportedOn"] : "", ...(until ? { until } : {}) });
  }
  return [...out.values()];
}

export const focusFactsOf = (intake: Record<string, unknown>): FocusFacts => Object.fromEntries(focusFromIntake(intake).map((focus) => [focus.modality, focus.stance]));
export const focusUntilOf = (intake: Record<string, unknown>): FocusUntil => Object.fromEntries(focusFromIntake(intake).flatMap((focus) => (focus.until ? [[focus.modality, focus.until]] : [])));

/** A stance as a sentence in what the athlete has told the coach. */
export const describeFocus = (focus: Pick<Focus, "modality" | "stance" | "until">): string => {
  const until = focus.until ? ` until ${focus.until}` : "";
  return focus.stance === "build" ? `the athlete wants to build ${SPORT[focus.modality]}` : focus.stance === "maintain" ? `the athlete wants to keep ${SPORT[focus.modality]} where it is${until}` : `the athlete wants to pause ${SPORT[focus.modality]}${until}`;
};

/** A change in weekly minutes smaller than this is not one an athlete would notice: the same bar a week changed by the application is noted at. */
export const NOTICEABLE_MINUTES = 10;

/** What the plan does with a sport from a week on: the minutes of its first week, the most of any week after, and the week that is. With `until`, only the weeks up to that day are looked at. */
export type SportPlan = { now: number; peak: number; peakWeek: string | null };

export function sportPlanOf(skeleton: Skeleton, modality: Modality, from: string, until?: string): SportPlan {
  const weeks = skeleton.weeks.filter((week) => week.weekStart >= from && (until === undefined || week.weekStart <= until));
  if (weeks.length === 0) return { now: 0, peak: 0, peakWeek: null };
  const now = weeks[0]!.minutes[modality];
  let best = weeks[0]!;
  for (const week of weeks) if (week.minutes[modality] > best.minutes[modality]) best = week;
  return { now, peak: best.minutes[modality], peakWeek: best.minutes[modality] - now >= NOTICEABLE_MINUTES ? best.weekStart : null };
}

export type SportOutcome = { text: string; /** The plan does not do what they asked. */ misses: boolean };

/** The sports they asked to build that the plan does not build, as the athlete reads it. */
export function unbuiltFocus(facts: FocusFacts | undefined, skeleton: Skeleton, from: string): string[] {
  return (Object.entries(facts ?? {}) as [Modality, Stance][]).flatMap(([modality, stance]) => {
    if (stance !== "build") return [];
    const plan = sportPlanOf(skeleton, modality, from);
    return plan.peakWeek === null ? [`${sportLabel(modality)} stays at ${plan.peak} min a week, though you asked to build it.`] : [];
  });
}

/** What the plan comes to for a sport, said plainly, and whether it is what they asked. `held` is what is fixed in their week whatever they say; `until` is the day a pause or keeping it where it is runs to, said in the athlete's own format, and `plan` is then of the weeks up to it. */
export function outcomeOf(stance: Stance | null, plan: SportPlan, held: number, day: (ymd: string) => string, until?: string): SportOutcome {
  const rises = plan.peakWeek !== null;
  const to = until ? ` until ${day(until)}` : "";
  if (stance === "pause") {
    if (plan.peak <= 0) return { text: `None planned${to}`, misses: false };
    return plan.peak <= held ? { text: `Only the ${held} min a week that is fixed in your week${to}`, misses: false } : { text: `${plan.peak} min a week${to}`, misses: true };
  }
  if (rises) return { text: `${plan.now} \u2192 ${plan.peak} min a week by ${day(plan.peakWeek!)}`, misses: stance === "maintain" };
  return { text: `Stays at ${plan.peak} min a week${stance === "maintain" ? to : ""}`, misses: stance === "build" };
}
