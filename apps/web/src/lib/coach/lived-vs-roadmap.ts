import { addDaysISO } from "@hta/domain";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import type { LoadWeek } from "./load-fusion";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { SkeletonWeek } from "./progression-skeleton";
import { datedWeeksByModality } from "./skeleton-plan";

/** One week gone by: the minutes the roadmap had in it by modality and the minutes the athlete's record shows they did. */
export type LivedWeek = { weekStart: string; kind: string; planned: ModalityMinutes; lived: ModalityMinutes; plannedTotal: number; livedTotal: number };
export type LivedAccount = { asOf: string; weeks: LivedWeek[]; plannedTotal: number; livedTotal: number };

const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

/**
 * What the athlete did against the weeks the roadmap had for them, for the complete weeks since the revision began. Measured from their record (the app and the
 * watch together), so it says what happened and nothing about why. A week the roadmap does not hold, or one not yet over, is left out.
 */
/** The weeks of the plan that are over on `asOf`: from where it starts, those whose seventh day has gone by. A note is written of these, and while there are none there is nothing to write. */
export function completeWeeks(revision: Pick<Revision, "skeleton" | "facts">, asOf: string) {
  return revision.skeleton.weeks.filter((week) => week.weekStart >= revision.facts.start && addDaysISO(week.weekStart, 6) <= asOf);
}

export function livedAgainstRoadmap(revision: Pick<Revision, "skeleton" | "facts">, load: readonly LoadWeek[], asOf: string): LivedAccount {
  const lived = new Map(datedWeeksByModality(load, asOf).map((week) => [week.weekStart, week.minutes]));
  const first = lived.keys().next().value;
  const unavailable = new Set(load.filter((week) => week.unavailable).map((week) => week.weekStart));
  const weeks: LivedWeek[] = completeWeeks(revision, asOf)
    .filter((week) => first !== undefined && week.weekStart >= first && !unavailable.has(week.weekStart))
    .map((week) => {
      const did = lived.get(week.weekStart) ?? (Object.fromEntries(MODALITIES.map((key) => [key, 0])) as ModalityMinutes);
      return { weekStart: week.weekStart, kind: week.kind, planned: week.minutes, lived: did, plannedTotal: total(week.minutes), livedTotal: total(did) };
    });
  return { asOf, weeks, plannedTotal: weeks.reduce((sum, week) => sum + week.plannedTotal, 0), livedTotal: weeks.reduce((sum, week) => sum + week.livedTotal, 0) };
}

const LABEL: Record<keyof ModalityMinutes, string> = { strength: "strength", run: "running", hyrox: "HYROX", swim: "swimming", mobility: "classes", bike: "cycling" };

/**
 * How many complete weeks in a row, how far above the plan and by how many minutes a modality has to be before it is said to be ahead of the plan. Heuristic, no source: a convention, which
 * the coach is told is one, and which a week of rest, a taper or an easy week breaks, since an athlete who does what they like in an easy week is not ahead of the plan.
 */
export const AHEAD_WEEKS = 3;
export const AHEAD_SHARE = 0.15;
export const AHEAD_MIN_MINUTES = 20;

/** The modalities the athlete has done more of than the plan had in each of the last `weeks` complete weeks, with the plan's minutes a week and theirs, as means. */
export type AheadOfPlan = { weeks: number; since: string; modalities: { modality: keyof ModalityMinutes; planned: number; did: number }[] };

/**
 * What the athlete has been doing above the plan, week after week: the last `AHEAD_WEEKS` complete weeks, all of them building weeks following one another, in which a modality the plan held was
 * above it by `AHEAD_SHARE` and by `AHEAD_MIN_MINUTES` in every one. Each week is read against what the roadmap held for it when it was lived (`prescribedFor`), and not against the revision it is at now: a
 * weekly review carries the roadmap forward from the week just gone, so the revision at the head holds one complete week and never three. Measured from their record. Null when there is none, and when the weeks
 * are not enough, are not all building weeks or were not in the plan.
 * The weeks ahead are never raised by the application for it, which only lets them fall to what the athlete can do. A modality in `except`, one whose response has fallen, is left out: more than the plan
 * with a response that has fallen is not an athlete who is ahead.
 */
export function aheadOfPlan(roadmap: Pick<AcceptedRoadmap, "revisions">, load: readonly LoadWeek[], asOf: string, except: ReadonlySet<keyof ModalityMinutes> = new Set()): AheadOfPlan | null {
  const lastSunday = addDaysISO(asOf, -new Date(`${asOf}T00:00:00Z`).getUTCDay());
  const starts = Array.from({ length: AHEAD_WEEKS }, (_, index) => addDaysISO(lastSunday, -6 - (AHEAD_WEEKS - 1 - index) * 7));
  const recent = starts.map((weekStart) => prescribedFor(roadmap, weekStart));
  if (recent.some((week) => week === undefined)) return null;
  const weeks = recent as SkeletonWeek[];
  if (weeks.some((week) => week.kind !== "build" && week.kind !== "return")) return null;
  const lived = new Map(datedWeeksByModality(load, asOf).map((week) => [week.weekStart, week.minutes]));
  const did = weeks.map((week) => lived.get(week.weekStart));
  if (did.some((minutes) => minutes === undefined)) return null;
  const mean = (values: readonly number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  const modalities = MODALITIES.filter((modality) => modality !== "strength" && !except.has(modality)).flatMap((modality) => {
    const planned = weeks.map((week) => week.minutes[modality]);
    const done = did.map((minutes) => minutes![modality]);
    const ahead = planned.every((minutes, index) => minutes > 0 && done[index]! >= minutes * (1 + AHEAD_SHARE) && done[index]! - minutes >= AHEAD_MIN_MINUTES);
    return ahead ? [{ modality, planned: mean(planned), did: mean(done) }] : [];
  });
  return modalities.length > 0 ? { weeks: AHEAD_WEEKS, since: weeks[0]!.weekStart, modalities } : null;
}

/**
 * The week the roadmap held for a week of the plan when it was lived: from the last revision that began on or before the week and was made by the end of it. A revision made later does not change what the athlete was
 * shown then. Undefined when no revision held the week.
 */
export function revisionForWeek(roadmap: Pick<AcceptedRoadmap, "revisions">, weekStart: string) {
  const end = addDaysISO(weekStart, 6);
  return roadmap.revisions.filter((revision) => revision.facts.start <= weekStart && revision.at <= end).at(-1);
}

export function prescribedFor(roadmap: Pick<AcceptedRoadmap, "revisions">, weekStart: string): SkeletonWeek | undefined {
  return revisionForWeek(roadmap, weekStart)?.skeleton.weeks.find((week) => week.weekStart === weekStart);
}

/** The account as lines for the athlete: each week, what was planned and what they did, and the modalities that differ. */
export function describeLived(account: LivedAccount): string[] {
  if (account.weeks.length === 0) return ["No complete week of the plan has gone by yet."];
  const share = (did: number, planned: number) => (planned > 0 ? ` (${Math.round((did / planned) * 100)}%)` : "");
  const lines = account.weeks.map((week) => {
    const differing = MODALITIES.filter((key) => week.planned[key] !== week.lived[key]).map((key) => `${LABEL[key]} ${week.lived[key]} of ${week.planned[key]}`);
    return `Week of ${week.weekStart} (${week.kind}): planned ${week.plannedTotal} min, did ${week.livedTotal}${share(week.livedTotal, week.plannedTotal)}${differing.length > 0 ? `; ${differing.join(", ")}` : ""}.`;
  });
  return [...lines, `Together: planned ${account.plannedTotal} min, did ${account.livedTotal}${share(account.livedTotal, account.plannedTotal)}.`];
}
