import type { Revision } from "./accepted-roadmap";
import { SPORT, sportLabel } from "./focus";
import { eventIdOf, eventLegs, isOngoingGoal, plannedEvents, racedEvents } from "./events";
import { MODALITIES } from "./progression-eval";
import { weekChanges, type WeekChange } from "./revision-reader";
import { buildBalance, buildDistribution, buildWindows, eventPreparation, preparationWeeks } from "./season-account";
import { longestSwimByWeek, stableId, writerPhase, type RoadmapCandidate } from "./roadmap-candidate";
import { PHASE_LABEL } from "@/components/coach/coach-view";
import { unavailableShare } from "./limits";
import type { SpecialistBrief } from "./outbound";
import { detailPhases, planningHorizon, planningWindow } from "./planning-horizon";
import { commitments, decisionsFor, decisionWarnings, missingDecisions, pausedIn, phaseChecks, shortfall, weeklyAdjustment, type WeeklyAdjustment, type DecisionCheck } from "./coach-decisions";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { decisionGaps, improves, type Gap } from "./correction-quality";
import { materialWeekGap } from "./week-read";

/** Compare concurrent work, not the biggest ride and biggest week on different dates. */
export function eventProgressionGaps(after: Revision) {
  const { detailUntil } = planningHorizon(after.facts.start);
  const gaps: { weekStart: string; warning: string }[] = [];
  for (const leg of eventPreparation(after.skeleton, after.facts.events, after.doses ?? [])) {
    if (after.facts.externalPrograms?.some((p) => p.modality === leg.modality)) continue;
    if (leg.modality === "bike" && leg.rides?.length) {
      const peak = leg.rides.reduce((a, b) => b.longRide >= a.longRide ? b : a);
      if (peak.weekStart > detailUntil) continue;
      const guide = leg.guide?.comparisons.find((entry) => entry.measure === "peakWeekMinutes")?.minimum;
      if (guide && peak.longRide + peak.supportMinutes < guide) {
        gaps.push({ weekStart: peak.weekStart, warning: `The ${peak.longRide} min long ride leaves ${peak.supportMinutes} min of other riding. That week is ${guide - peak.longRide - peak.supportMinutes} min below the ${leg.guide!.basis} cycling estimate for ${leg.event}.` });
      }
    }
    if (leg.modality !== "hyrox") continue;
    const event = after.facts.events.find((entry) => entry.date === leg.event && entry.kind === "hyrox");
    if (!event || event.goal) continue;
    const last = after.skeleton.weeks.findLast((week) => week.kind === "build" && !week.race && week.minutes.hyrox > 0 &&
      week.weekStart < mondayOfYmd(event.date) && (!event.from || week.weekStart >= event.from));
    if (!last || last.weekStart > detailUntil) continue;
    const phase = after.intents.find((item) => item.from <= last.weekStart && item.until >= last.weekStart);
    if (phase && !after.skeleton.weeks.some((week) => week.weekStart >= phase.from && week.weekStart <= last.weekStart &&
      week.minutes.hyrox > 0 && decisionsFor([phase], week.weekStart).some((check) => check.modality === "hyrox" &&
        (check.metric === "movement" || check.metric === "sequence")))) {
      gaps.push({ weekStart: last.weekStart, warning: `The final build before ${event.date} includes HYROX time but no station or transition check.` });
    }
  }
  return gaps;
}

/** JSONB can reorder object keys. Compare an ordered projection of the actual prescription. */
export function scheduleKey(revision: Revision, lines: readonly { text: string; material?: true }[] = [], adjustment?: WeeklyAdjustment) {
  const swims = longestSwimByWeek(revision.intents, revision.skeleton.weeks, revision.facts.swimming);
  const weeks = revision.skeleton.weeks.map((week) =>
    [week.weekStart, week.kind, week.race, week.longRide, swims.get(week.weekStart), ...MODALITIES.map((key) => week.minutes[key])]);
  const direction = revision.intents.map(({ from, until, objective, raceFocus }) =>
    [from, until, objective, raceFocus?.source, raceFocus?.quote, raceFocus?.why]);
  const checks = revision.intents.map((phase) => commitments.parse(phase.commitments ?? []));
  const material = lines.filter((line) => line.material).map((line) => line.text);
  const reviews = revision.intents.flatMap((phase) => (phase.followUps ?? []).map(({ modality, weekStart, criterion }) =>
    [phase.from, modality, weekStart, criterion]));
  if (adjustment) return stableId([weeks, direction, checks, material, reviews, weeklyAdjustment.parse(adjustment)]);
  if (reviews.length) return stableId([weeks, direction, checks, material, reviews]);
  if (material.length) return stableId([weeks, direction, checks, material]);
  return stableId(checks.some((items) => items.length) ? [weeks, direction, checks] : [weeks, direction]);
}

/** Prompt a comparison, not a requirement to spread volume evenly. A new
 * dependency is different from a compromise already in the accepted plan. */
function distributionChecks(before: Revision, after: Revision, proposed: ReturnType<typeof buildDistribution>) {
  const accepted = buildDistribution(before.skeleton, { ...before.facts, start: after.facts.start }, before.intents, before.unavailable, before.doses);
  return proposed.flatMap((leg) => {
    const prior = accepted.find((row) => row.modality === leg.modality &&
      ("event" in leg ? "event" in row && row.event === leg.event : "ongoing" in row && row.ongoing === leg.ongoing));
    const focus = after.facts.focus?.[leg.modality];
    const until = after.facts.focusUntil?.[leg.modality];
    if ((focus === "maintain" || focus === "pause") && (!until || until >= after.facts.start)) return [];
    if (leg.earlier.weeks + leg.later.weeks < 2) return [];
    const reasons = (leg.dependencies ?? []).filter((reason) => !prior?.dependencies?.includes(reason));
    if (prior && prior.peakMinutes === leg.peakMinutes && prior.withoutBusiestBuild && leg.withoutBusiestBuild) {
      const old = prior.withoutBusiestBuild;
      const next = leg.withoutBusiestBuild;
      if (next.peakMinutes < old.peakMinutes && materialWeekGap(next.peakMinutes, old.peakMinutes)) {
        reasons.push("less preparation survives the busiest week being lost");
      }
      if (leg.longestRide && prior.longestRide && prior.longestRide.minutes === leg.longestRide.minutes &&
        leg.longestRide.supportMinutes < prior.longestRide.supportMinutes &&
        materialWeekGap(leg.longestRide.supportMinutes, prior.longestRide.supportMinutes)) {
        reasons.push("less support alongside the same longest ride");
      }
      const previous = prior.oneBuildLost;
      const current = leg.oneBuildLost;
      if (previous.measure === current.measure && previous.tested === current.tested) {
        const was = previous.largestRise?.rise ?? 0;
        const now = current.largestRise?.rise ?? 0;
        const oldGap = (previous.widestGap ?? previous.largestRise)?.weeksApart;
        const newGap = (current.widestGap ?? current.largestRise)?.weeksApart;
        // A minute threshold cannot judge metres; still show the swim steps and compare spacing.
        if (oldGap && current.measure !== "longest swim metres" && now > was && materialWeekGap(now, was)) {
          reasons.push(`larger step in ${current.measure} after losing an intermediate build`);
        }
        if (oldGap && newGap && newGap > oldGap) reasons.push("wider gap between remaining builds");
        const oldSupport = previous.leastSupport?.remainingMinutes;
        const newSupport = current.leastSupport?.remainingMinutes;
        if (oldSupport != null && newSupport != null && newSupport < oldSupport && materialWeekGap(newSupport, oldSupport)) {
          reasons.push("less supporting cycling survives one lost build");
        }
      }
    }
    return reasons.length ? [{ ...("event" in leg ? { event: leg.event } : { ongoing: leg.ongoing }),
      modality: leg.modality, reasons, ...(prior && { accepted: prior }) }] : [];
  });
}

/** A shortfall carried unchanged from an older plan is not a new trade-off. */
export function prescriptionReview(before: Revision, after: Revision, {
  raceConflicts = [], conflicts = [], feasibility = [], redraw = false, strategy = true,
}: { raceConflicts?: string[]; conflicts?: DecisionCheck[]; feasibility?: { weekStart: string; warning: string }[]; redraw?: boolean; strategy?: boolean } = {}) {
  const window = planningWindow(after.facts.start, after.skeleton.weeks);
  const targets = longestSwimByWeek(after.intents, after.skeleton.weeks, after.facts.swimming);
  const near = { ...after, intents: detailPhases(after.intents, after.facts.start) };
  const decisions = window.weeks.flatMap((week) => phaseChecks(near, week, targets.get(week.weekStart) ?? null));
  const gaps = [...decisions, ...conflicts].filter((item) => item.weekStart <= window.detailUntil && shortfall(item));
  const changes = weekChanges(before.skeleton, after.skeleton, after.facts.start).filter((week) => week.weekStart <= window.detailUntil);
  const cuts = after.reconciled.filter((entry) => entry.weekStart <= window.detailUntil && entry.proposed > entry.used
    && (entry.because === "weekly time" || entry.because === "session limit" || entry.because === "riding share")
    && !before.reconciled.some((prior) => prior.weekStart === entry.weekStart && prior.modality === entry.modality
      && prior.of === entry.of && prior.proposed === entry.proposed && prior.used === entry.used && prior.because === entry.because));
  const removed = changes.flatMap((week) => MODALITIES.flatMap((modality) => {
    const delta = week.minutes[modality];
    const phase = after.intents.find((entry) => entry.from <= week.weekStart && week.weekStart <= entry.until);
    if (phase && pausedIn(phase, modality, week.weekStart)) return [];
    return delta && delta[0] > 0 && delta[1] === 0 && unavailableShare(after.unavailable, modality, week.weekStart) < 1 &&
      after.facts.focus?.[modality] !== "pause" && !after.facts.externalPrograms?.some((program) => program.modality === modality)
      ? [{ weekStart: week.weekStart, modality, before: delta[0] }] : [];
  }));
  const preparation = eventPreparation(after.skeleton, after.facts.events, after.doses ?? [], undefined, window.detailUntil);
  const earlier = eventPreparation(before.skeleton, before.facts.events, before.doses ?? []);
  // A new race leg can be missing without dropping any minutes from the prior
  // plan. A training horizon isn't a race deadline.
  const races = racedEvents(after.facts.events);
  const priorRaces = racedEvents(before.facts.events);
  // A new race has no accepted peak to compare against. Give the writer
  // one look at competing objectives, not a weekly retry for a distant guide.
  const newRaces = redraw && plannedEvents(after.facts.events).length > 1
    ? races.filter((race) => !priorRaces.some((prior) => eventIdOf(prior) === eventIdOf(race))) : [];
  const initialGaps = preparation.flatMap(({ event, modality, guide }) => {
    if (!newRaces.some((race) => race.date === event) ||
      after.facts.externalPrograms?.some((program) => program.modality === modality)) return [];
    return (guide?.comparisons ?? []).flatMap(({ measure, minimum, plan }) =>
      minimum !== undefined && plan !== null && plan < minimum ? [{ event, modality, measure, minimum, plan }] : []);
  });
  const missingPreparation = preparation.flatMap(({ event, modality, peakBuildMinutes }) => {
    if (peakBuildMinutes !== 0 || after.facts.externalPrograms?.some((p) => p.modality === modality)) return [];
    const objective = races.find((item) => item.date === event && item.kind !== "general" && eventLegs(item).includes(modality));
    if (!objective) return [];
    const alreadyPlanned = priorRaces.some((item) => item.kind !== "general" &&
      eventIdOf(item) === eventIdOf(objective) && eventLegs(item).includes(modality));
    if (alreadyPlanned && !before.facts.externalPrograms?.some((p) => p.modality === modality)) return [];
    const focus = after.facts.focus?.[modality];
    const until = after.facts.focusUntil?.[modality];
    const available = preparationWeeks(after.skeleton, objective).some(({ weekStart, kind, race }) => {
      if (kind !== "build" || race || unavailableShare(after.unavailable, modality, weekStart) === 1) return false;
      if ((focus === "pause" || focus === "maintain") && (!until || weekStart <= until)) return false;
      const phase = after.intents.find((p) => p.from <= weekStart && p.until >= weekStart);
      return !phase || !pausedIn(phase, modality, weekStart);
    });
    return available ? [{ event, modality }] : [];
  });
  const newGaps = preparation.flatMap((leg) => {
    const prior = earlier.find((item) => item.event === leg.event && item.modality === leg.modality);
    return (leg.guide?.comparisons ?? []).flatMap((measure) => {
      const old = prior?.guide?.comparisons.find((entry) => entry.measure === measure.measure);
      return measure.status === "below minimum" && measure.plan !== null && old?.plan != null && old.plan > measure.plan
        ? [{ event: leg.event, modality: leg.modality, before: old.plan, ...measure }] : [];
    });
  });
  // Losing a sport for a whole future phase matters; shifting it between
  // simulated weeks within that phase does not warrant another model call.
  const displaced = after.intents.flatMap((phase) => {
    if (phase.from <= window.detailUntil) return [];
    const dates = after.skeleton.weeks.filter((week) => week.weekStart >= phase.from && week.weekStart <= phase.until);
    return MODALITIES.flatMap((modality) => {
      if (!dates.length || after.facts.focus?.[modality] === "pause" || after.facts.externalPrograms?.some((p) => p.modality === modality)) return [];
      const had = before.skeleton.weeks.some((week) => week.weekStart >= phase.from && week.weekStart <= phase.until && week.minutes[modality] > 0);
      return had && dates.every((week) => !week.minutes[modality]) && dates.some((week) =>
        !pausedIn(phase, modality, week.weekStart) && unavailableShare(after.unavailable, modality, week.weekStart) < 1)
        ? [{ from: phase.from, until: phase.until, modality }] : [];
    });
  });
  const distribution = buildDistribution(after.skeleton, after.facts, after.intents, after.unavailable, after.doses);
  const brittle = strategy ? distributionChecks(before, after, distribution) : [];
  if (!brittle.length && !cuts.length && !removed.length && !newGaps.length && !initialGaps.length && !missingPreparation.length && !raceConflicts.length && !displaced.length && !gaps.length && !feasibility.length) return null;
  return { changes, cuts, removed, newGaps, raceConflicts, weeklyLimit: after.facts.maxWeeklyMinutes, detailUntil: window.detailUntil,
    simulatedBuildBalance: buildBalance(after.skeleton, after.facts.events, after.facts.start),
    buildDistribution: distribution, ...(brittle.length && { brittle }),
    ...(initialGaps.length && { initialGaps }),
    weeks: window.weeks, displaced, blocks: window.blocks, commitments: gaps, feasibility,
    preparation, ...(missingPreparation.length && { missingPreparation }) };
}

export function needsCorrection(review: ReturnType<typeof prescriptionReview>, accepted?: Revision) {
  if (!review) return false;
  if (review.brittle?.length || review.raceConflicts.length || review.cuts.length || review.removed.length || review.displaced.length || review.missingPreparation?.length || review.initialGaps?.length ||
    review.feasibility.length || review.commitments.some((check) => !check.decision.tradeoff) ||
    review.newGaps.some((gap) => gap.event <= review.detailUntil)) return true;
  // A rationale written before interpolation cannot establish that the
  // writer saw this shortfall. Don't retry an unchanged accepted compromise.
  const gaps = decisionGaps(review.commitments.filter((check) => check.basis === "calculated"));
  if (!accepted || !gaps.length) return false;
  const swims = longestSwimByWeek(accepted.intents, accepted.skeleton.weeks, accepted.facts.swimming);
  const prior = accepted.skeleton.weeks.filter((week) => week.weekStart <= review.detailUntil)
    .flatMap((week) => phaseChecks(accepted, week, swims.get(week.weekStart) ?? null)).filter(shortfall);
  const previous = new Map(decisionGaps(prior).map(({ key, amount }) => [key, amount]));
  return gaps.some(({ key, amount }) => amount > (previous.get(key) ?? 0));
}

export type PlanRepair = { prescription: NonNullable<ReturnType<typeof prescriptionReview>>; previous: RoadmapCandidate };

function planGaps(review: ReturnType<typeof prescriptionReview>): Gap[] {
  if (!review) return [];
  const gaps = decisionGaps(review.commitments);
  for (const check of review.commitments) {
    if (!check.decision.tradeoff) {
      for (const gap of decisionGaps([check])) gaps.push({ key: `unexplained:${gap.key}`, amount: 1 });
    }
  }
  for (const gap of review.cuts) gaps.push({ key: `cut:${gap.weekStart}:${gap.modality}:${gap.of ?? ""}`, amount: gap.proposed - gap.used });
  for (const gap of review.removed) gaps.push({ key: `lost:${gap.weekStart}:${gap.modality}`, amount: 1 });
  for (const gap of review.displaced) {
    for (let date = gap.from; date <= gap.until; date = addDaysToYmd(date, 7)) {
      gaps.push({ key: `lost:${date}:${gap.modality}`, amount: 1 });
    }
  }
  for (const gap of review.newGaps) gaps.push({ key: `event:${gap.event}:${gap.modality}:${gap.measure}`,
    amount: gap.plan === null ? Infinity : gap.before - gap.plan });
  for (const gap of review.initialGaps ?? []) gaps.push({ key: `initial:${gap.event}:${gap.modality}:${gap.measure}`, amount: gap.minimum - gap.plan });
  for (const gap of review.missingPreparation ?? []) gaps.push({ key: `missing:${gap.event}:${gap.modality}`, amount: 1 });
  for (const gap of review.feasibility) gaps.push({ key: `fit:${gap.weekStart}:${gap.warning}`, amount: 1 });
  for (const race of review.raceConflicts) gaps.push({ key: `race:${race}`, amount: 1 });
  return gaps;
}

/** A correction is optional. Don't prefer a better peak if the new draft
 * quietly loses another leg, including after a fitness block has ended. */
export function losesPreparation(first: Revision, revised: Revision) {
  const { events, start } = revised.facts;
  const before = buildWindows(first.skeleton, events, start);
  const now = buildWindows(revised.skeleton, events, start);
  return plannedEvents(events).some((event) => event.kind !== "general" && eventLegs(event).some((sport) => {
    const trained = ({ weeks }: (typeof before)[number]) => weeks.some((week) => week.minutes[sport] > 0 &&
      (!event.from || week.weekStart >= event.from) && (isOngoingGoal(event) || week.weekStart < mondayOfYmd(event.date)));
    return before.some((window, i) => trained(window) && !trained(now[i]!));
  }));
}

export function improvesPlan(first: PlanRepair, next: ReturnType<typeof prescriptionReview>, revised: Revision, options?: { allowEqual: boolean }) {
  return !missingDecisions(detailPhases(first.previous.phases, revised.facts.start), revised.intents).length &&
    improves(planGaps(first.prescription), planGaps(next), options);
}

export function correctionCause({ prescription }: PlanRepair) {
  if (prescription.raceConflicts.length) return "race";
  if (prescription.removed.length || prescription.displaced?.length) return "removed_training";
  if (prescription.cuts.length) return "allocation";
  if (prescription.commitments?.length || prescription.feasibility?.length) return "commitments";
  return "preparation_gap";
}

export function withPrescription(brief: SpecialistBrief, repair?: PlanRepair): SpecialistBrief {
  if (!repair) return brief;
  const { phases, doses, assumptions, tradeoffs } = repair.previous;
  return { ...brief, training: { ...(typeof brief.training === "object" && brief.training),
    prescription: repair.prescription, firstDraft: { phases: phases.map(writerPhase), doses, assumptions, tradeoffs } } };
}

export const RESOLVE_PLAN = "Review training.prescription against the calculated first draft. For brittle, compare its buildDistribution with the accepted mix and a feasible alternative even when peaks match. A dependency is not a fault: retain it with a reason or redistribute within limits. Correct mismatches against the actual allocation. Retain commitments; if one cannot fit, include its tradeoff and review trigger rather than deleting it or lowering its minimum. For raceConflicts, align assessment.raceActions, the new recommendation and the final phase raceFocus for each listed source. Return the full replacement for the first response against the original plan, not a patch to the draft. Fix accidental losses. For deliberate trade-offs explain exactly what gives way, when, why and when to reassess. Do not claim lost work remains scheduled. Never change a reference merely to close a gap.";

export function prescriptionWarnings(review: ReturnType<typeof prescriptionReview>) {
  if (!review) return [];
  return [...decisionWarnings(review.commitments), ...review.newGaps.map((gap) => {
    const measure = gap.measure === "longestSessionMinutes" ? "Longest ride" : `${sportLabel(gap.modality)} peak week`;
    return gap.event <= review.detailUntil
      ? `${gap.event}: ${measure} drops from ${gap.before} to ${gap.plan} min, below the ${gap.minimum} min estimate.`
      : `${gap.event}: ${measure} decreases and is below the preparation estimate.`;
  }),
    ...(review.missingPreparation ?? []).map(({ event, modality }) => `The plan has no ${SPORT[modality]} in the build weeks before ${event}.`),
    ...review.displaced.map(({ from, until, modality }) => `${from} to ${until}: ${sportLabel(modality)} drops out of this phase.`),
    ...review.removed.map(({ weekStart, modality, before }) => `${weekStart}: ${sportLabel(modality)} drops from ${before} min to zero.`),
    ...review.cuts.filter((cut) => cut.used || !review.removed.some((item) => item.weekStart === cut.weekStart && item.modality === cut.modality))
      .map((cut) => `${cut.weekStart}: ${cut.of ? "Long ride" : sportLabel(cut.modality)} drops from ${cut.proposed} to ${cut.used} min to fit ${cut.because === "weekly time" ? "your weekly limit" : cut.because === "session limit" ? "your session limit" : "the planned cycling time"}.`)];
}

export function detailedDifferences(start: string, differences: ReturnType<typeof weeklyDifferences>) {
  const { detailUntil } = planningHorizon(start);
  return differences.filter((week) => week.weekStart >= start && week.weekStart <= detailUntil);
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
