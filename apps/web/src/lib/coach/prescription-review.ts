import type { Revision } from "./accepted-roadmap";
import { sportLabel } from "./focus";
import { MODALITIES } from "./progression-eval";
import { weekChanges, type WeekChange } from "./revision-reader";
import { eventPreparation } from "./season-account";
import { longestSwimByWeek, stableId, type RoadmapCandidate } from "./roadmap-candidate";
import { PHASE_LABEL } from "@/components/coach/coach-view";
import { unavailableShare } from "./limits";
import type { SpecialistBrief } from "./outbound";

/** JSONB can reorder object keys. Compare an ordered projection of the actual prescription. */
export function scheduleKey(revision: Revision) {
  const swims = longestSwimByWeek(revision.intents, revision.skeleton.weeks, revision.facts.swimming);
  const weeks = revision.skeleton.weeks.map((week) =>
    [week.weekStart, week.kind, week.race, week.longRide, swims.get(week.weekStart), ...MODALITIES.map((key) => week.minutes[key])]);
  const direction = revision.intents.map(({ from, until, objective, raceFocus }) =>
    [from, until, objective, raceFocus?.source, raceFocus?.quote, raceFocus?.why]);
  return stableId([weeks, direction]);
}

/** A shortfall carried unchanged from an older plan is not a new trade-off. */
export function prescriptionReview(before: Revision, after: Revision, raceConflicts: string[] = []) {
  const changes = weekChanges(before.skeleton, after.skeleton, after.facts.start);
  const cuts = after.reconciled.filter((entry) => entry.proposed > entry.used
    && (entry.because === "weekly time" || entry.because === "session limit" || entry.because === "riding share")
    && !before.reconciled.some((prior) => prior.weekStart === entry.weekStart && prior.modality === entry.modality
      && prior.of === entry.of && prior.proposed === entry.proposed && prior.used === entry.used && prior.because === entry.because));
  const removed = changes.flatMap((week) => MODALITIES.flatMap((modality) => {
    const delta = week.minutes[modality];
    return delta && delta[0] > 0 && delta[1] === 0 && unavailableShare(after.unavailable, modality, week.weekStart) < 1 &&
      after.facts.focus?.[modality] !== "pause" && !after.facts.externalPrograms?.some((program) => program.modality === modality)
      ? [{ weekStart: week.weekStart, modality, before: delta[0] }] : [];
  }));
  const preparation = eventPreparation(after.skeleton, after.facts.events, after.doses ?? []);
  const earlier = eventPreparation(before.skeleton, before.facts.events, before.doses ?? []);
  const newGaps = preparation.flatMap((leg) => {
    const prior = earlier.find((item) => item.event === leg.event && item.modality === leg.modality);
    return (leg.guide?.comparisons ?? []).flatMap((measure) => {
      const old = prior?.guide?.comparisons.find((entry) => entry.measure === measure.measure);
      return measure.status === "below minimum" && measure.plan !== null && old?.plan != null && old.plan > measure.plan
        ? [{ event: leg.event, modality: leg.modality, before: old.plan, ...measure }] : [];
    });
  });
  if (!cuts.length && !removed.length && !newGaps.length && !raceConflicts.length) return null;
  return { changes, cuts, removed, newGaps, raceConflicts, weeklyLimit: after.facts.maxWeeklyMinutes,
    weeks: after.skeleton.weeks.map(({ weekStart, kind, minutes, total, longRide }) => ({ weekStart, kind, minutes, total, longRide })),
    preparation };
}

export type PlanRepair = { prescription: NonNullable<ReturnType<typeof prescriptionReview>>; previous: RoadmapCandidate };

export function correctionCause({ prescription }: PlanRepair) {
  if (prescription.raceConflicts.length) return "race";
  if (prescription.removed.length) return "removed_training";
  if (prescription.cuts.length) return "allocation";
  return "preparation_gap";
}

export function withPrescription(brief: SpecialistBrief, repair?: PlanRepair): SpecialistBrief {
  if (!repair) return brief;
  return { ...brief, training: { ...(typeof brief.training === "object" && brief.training),
    prescription: repair.prescription, firstDraft: repair.previous } };
}

export const RESOLVE_PLAN = "The first proposal has material conflicts. training.prescription contains its calculated weeks, cuts, displaced sports, preparation and before/after changes. For raceConflicts, align assessment.raceActions, the new recommendation and the final phase raceFocus for each listed source. Reconsider competing goals and feasible alternatives within stated limits. Return the full replacement for the first response against the original plan, not a patch to the draft. Fix accidental losses. For deliberate trade-offs explain exactly what gives way, when, why and when to reassess. Do not claim lost work remains scheduled. Never change a reference merely to close a gap.";

export function prescriptionWarnings(review: ReturnType<typeof prescriptionReview>) {
  if (!review) return [];
  return [...review.newGaps.map((gap) => `${gap.event}: ${gap.measure === "longestSessionMinutes" ? "Longest ride" : sportLabel(gap.modality) + " peak week"} drops from ${gap.before} to ${gap.plan} min, below the ${gap.minimum} min estimate.`),
    ...review.removed.map(({ weekStart, modality, before }) => `${weekStart}: ${sportLabel(modality)} drops from ${before} min to zero.`),
    ...review.cuts.filter((cut) => cut.used || !review.removed.some((item) => item.weekStart === cut.weekStart && item.modality === cut.modality))
      .map((cut) => `${cut.weekStart}: ${cut.of ? "Long ride" : sportLabel(cut.modality)} drops from ${cut.proposed} to ${cut.used} min to fit ${cut.because === "weekly time" ? "your weekly limit" : cut.because === "session limit" ? "your session limit" : "the planned cycling time"}.`)];
}

export function weeklyDifferences(before: Revision, after: Revision, changes: readonly WeekChange[]) {
  const targets = (revision: Revision) => longestSwimByWeek(revision.intents, revision.skeleton.weeks, revision.facts.swimming);
  const prior = targets(before);
  const next = targets(after);
  const byWeek = new Map(changes.map((change) => [change.weekStart, change]));
  const pair = (values: [number | null, number | null], unit: string) => `${values[0] ?? "–"} → ${values[1] ?? "–"} ${unit}`;
  return after.skeleton.weeks.flatMap(({ weekStart, kind }) => {
    const change = byWeek.get(weekStart);
    const lines: string[] = [];
    if (change) {
      if (change.kind[0] !== change.kind[1]) {
        const previous = before.skeleton.weeks.find((week) => week.weekStart === weekStart);
        lines.push(`${previous ? PHASE_LABEL[previous.kind] : "–"} → ${PHASE_LABEL[kind]}`);
      }
      if (change.total[0] !== change.total[1]) lines.push(`Total: ${pair(change.total, "min")}`);
      for (const key of MODALITIES) {
        const delta = change.minutes[key];
        if (delta) lines.push(`${sportLabel(key)}: ${pair(delta, "min")}`);
      }
      if (change.longRide) lines.push(`Long ride: ${pair(change.longRide, "min")}`);
    }
    const swim = next.get(weekStart) ?? null;
    const oldSwim = prior.get(weekStart) ?? null;
    if (swim !== oldSwim) lines.push(`Longest swim: ${pair([oldSwim, swim], "m")}`);
    return lines.length ? [{ weekStart, lines }] : [];
  });
}
