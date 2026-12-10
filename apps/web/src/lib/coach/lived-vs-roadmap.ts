import { addDaysISO } from "@hta/domain";
import type { Revision } from "./accepted-roadmap";
import type { LoadWeek } from "./load-fusion";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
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
  const weeks: LivedWeek[] = completeWeeks(revision, asOf)
    .map((week) => {
      const did = lived.get(week.weekStart) ?? (Object.fromEntries(MODALITIES.map((key) => [key, 0])) as ModalityMinutes);
      return { weekStart: week.weekStart, kind: week.kind, planned: week.minutes, lived: did, plannedTotal: total(week.minutes), livedTotal: total(did) };
    });
  return { asOf, weeks, plannedTotal: weeks.reduce((sum, week) => sum + week.plannedTotal, 0), livedTotal: weeks.reduce((sum, week) => sum + week.livedTotal, 0) };
}

const LABEL: Record<keyof ModalityMinutes, string> = { strength: "strength", run: "running", hyrox: "HYROX", swim: "swimming", mobility: "mobility", bike: "cycling" };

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
