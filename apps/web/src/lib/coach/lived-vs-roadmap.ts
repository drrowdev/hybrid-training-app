import { addDaysISO } from "@hta/domain";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import { unavailableShare } from "./limits";
import { weekAheadStart } from "./note-start";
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
  // An observed empty week has its own row. Missing rows have no measured total.
  const weeks = completeWeeks(revision, asOf).flatMap((week) => {
    const did = lived.get(week.weekStart);
    return did ? [{ weekStart: week.weekStart, kind: week.kind, planned: week.minutes, lived: did, plannedTotal: total(week.minutes), livedTotal: total(did) }] : [];
  });
  return { asOf, weeks, plannedTotal: weeks.reduce((sum, week) => sum + week.plannedTotal, 0), livedTotal: weeks.reduce((sum, week) => sum + week.livedTotal, 0) };
}

const LABEL: Record<keyof ModalityMinutes, string> = { strength: "strength", run: "running", hyrox: "HYROX", swim: "swimming", mobility: "classes", bike: "cycling" };

/** Review conventions, not training targets. */
export const AHEAD_WEEKS = 3;
export const AHEAD_SHARE = 0.15;
export const AHEAD_MIN_MINUTES = 20;

/** A calendar comparison ends at the first missing date, not the last row returned. */
export function continuousHistory(load: readonly LoadWeek[], asOf: string, nextWeek: string) {
  const rows = datedWeeksByModality(load, asOf).filter((row) => row.weekStart < nextWeek);
  return rows.slice(rows.findLastIndex((row, index) =>
    addDaysISO(row.weekStart, 7) !== (rows[index + 1]?.weekStart ?? nextWeek)) + 1);
}

export function reviewExclusion(revision: Revision, weekStart: string, modality: keyof ModalityMinutes) {
  const { facts } = revision;
  if (facts.externalPrograms?.some((p) => p.modality === modality)) return "external";
  if (facts.externalPrograms === undefined && facts.held?.[modality]) return "held";
  const until = facts.focusUntil?.[modality];
  const focus = !until || until >= weekStart ? facts.focus?.[modality] : undefined;
  if (focus === "pause" || focus === "maintain") return focus;
  const due = decisionsFor(revision.intents, weekStart);
  if (due.some((d) => d.modality === modality && d.metric === "pause")) return "pause";
  if (discretionarySports(due).has(modality)) return "optional";
  if (revision.unavailable.length && unavailableShare(revision.unavailable, modality, weekStart)) return "stated absence";
}

/** Look back at most two comparison windows. Easy weeks are context, not
 * missed builds; never reach through a gap in observation or plan coverage. */
export function observedTraining(roadmap: Pick<AcceptedRoadmap, "revisions">, load: readonly LoadWeek[], asOf: string, start: string,
  layout?: (weekStart: string) => Partial<ModalityMinutes> | undefined) {
  const history = continuousHistory(load, asOf, start);
  const rows = [];
  let builds = 0;
  for (const { weekStart, minutes: logged } of history.slice(-2 * AHEAD_WEEKS).reverse()) {
    const revision = revisionForWeek(roadmap, weekStart);
    const week = revision?.skeleton.weeks.find((entry) => entry.weekStart === weekStart);
    if (!revision || !week) break;
    const comparable = !week.race && (week.kind === "build" || week.kind === "return");
    if (comparable) builds++;
    const excluded: Partial<Record<keyof ModalityMinutes, ReturnType<typeof reviewExclusion>>> = {};
    for (const sport of MODALITIES) {
      const why = reviewExclusion(revision, weekStart, sport);
      if (why) excluded[sport] = why;
    }
    rows.push({ weekStart, kind: week.kind, comparable, planned: week.minutes, acceptedLayout: layout?.(weekStart), logged, excluded });
    if (builds === AHEAD_WEEKS) break;
  }
  return rows.reverse();
}

export type ObservedTraining = ReturnType<typeof observedTraining>;
export type AheadOfPlan = { weeks: number; since: string; weekStarts?: string[]; modalities: { modality: keyof ModalityMinutes; planned: number; did: number }[] };

export const acceptedMinutes = (week: ObservedTraining[number], modality: keyof ModalityMinutes) =>
  week.acceptedLayout ? week.acceptedLayout[modality] ?? 0 : week.planned[modality];

/** More than planned is a comparison, not permission to raise the plan. */
export function aheadOfPlan(roadmap: Pick<AcceptedRoadmap, "revisions">, load: readonly LoadWeek[], asOf: string, except: ReadonlySet<keyof ModalityMinutes> = new Set(),
  observed = observedTraining(roadmap, load, asOf, weekAheadStart(asOf))): AheadOfPlan | null {
  const weeks = observed.filter((week) => week.comparable);
  if (weeks.length !== AHEAD_WEEKS) return null;
  const mean = (values: readonly number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  const modalities = MODALITIES.filter((modality) => modality !== "strength" && !except.has(modality)).flatMap((modality) => {
    if (observed.some((row) => row.excluded[modality])) return [];
    const planned = weeks.map((week) => acceptedMinutes(week, modality));
    const done = weeks.map((week) => week.logged[modality]);
    const ahead = planned.every((minutes, index) => minutes > 0 && done[index]! >= minutes * (1 + AHEAD_SHARE) && done[index]! - minutes >= AHEAD_MIN_MINUTES);
    return ahead ? [{ modality, planned: mean(planned), did: mean(done) }] : [];
  });
  return modalities.length > 0 ? { weeks: AHEAD_WEEKS, since: weeks[0]!.weekStart, weekStarts: weeks.map((week) => week.weekStart), modalities } : null;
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
