import { addDaysISO } from "@hta/domain";
import { absentWeek, unavailableShare, type Unavailable } from "./limits";
import { DAYS, type CoachPlan, type Modality, type PlanPhase, type PlanSession } from "./plan-eval";
import { RISE_WARN_NOTE } from "./rise";

/**
 * Whether a plan builds the athlete's load progressively and sustainably, and whether two plans for the same athlete say
 * the same thing. Pure: reads plans and numbers, never a model. The audit judges a schedule; this judges its trajectory.
 */

export const MODALITIES: readonly Modality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];
export type ModalityMinutes = Record<Modality, number>;
export type WeekProfile = { weekStart: string; minutes: ModalityMinutes; total: number; hardSessions: number; hardMinutes: number; race: boolean };

const empty = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
const sessionsOf = (week: CoachPlan["detailedWeeks"][number]): PlanSession[] => DAYS.flatMap((day) => week.days[day] ?? []);

export function weekProfiles(plan: Pick<CoachPlan, "detailedWeeks">): WeekProfile[] {
  return [...plan.detailedWeeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map((week) => {
    const minutes = empty();
    let hardSessions = 0;
    let hardMinutes = 0;
    let race = false;
    for (const session of sessionsOf(week)) {
      if (session.race) { race = true; continue; }
      minutes[session.modality] += session.minutes;
      if (session.intensity === "hard") { hardSessions++; hardMinutes += session.minutes; }
    }
    return { weekStart: week.weekStart, minutes, total: MODALITIES.reduce((sum, key) => sum + minutes[key], 0), hardSessions, hardMinutes, race };
  });
}

export type ProgressionFinding = { level: "fail" | "warn" | "info"; scope: "macro" | "meso" | "modality"; code: string; detail: string };
export type ProgressionContext = {
  /** The athlete's recent whole weeks of training, oldest first, in minutes: what the plan has to continue from. */
  priorWeeklyMinutes: readonly number[];
  /** The same by modality, for the weeks in `priorWeeklyMinutes`, when known. */
  priorByModality?: readonly Partial<Record<Modality, number>>[];
  races: readonly { date: string }[];
  /** Exclude affected weeks from total comparisons, but keep comparing sports that are available. */
  unavailable?: readonly Unavailable[];
  /** From this rise on a week fails, in place of the fixed rises below; those then only warn. */
  riseFail?: number;
  /** Minutes a week of a modality that someone else sets, such as a class or the runs another coach programs: the plan cannot go below them, so a rise is read from at least that. */
  held?: Partial<Record<Modality, number>>;
};

const RAMP = { run: { warn: 1.1, fail: 1.25, floor: 10 }, other: { warn: 1.15, fail: 1.3, floor: 20 } };
const TOTAL_RAMP = { warn: 1.15, fail: 1.3, floor: 30 };
const ACUTE_CHRONIC_WARN = 1.3;
const HARD_MINUTES_WARN = 1.25;
const HARD_MINUTES_FLOOR = 15;
const DIP = 0.9;
/** A week below this share of the athlete's usual week is rebuilding. Their usual week is the median of their last twelve, so a few weeks of illness do not lower it. */
const REBUILDING_SHARE = 0.9;
const USUAL_WEEKS = 12;
const MAX_BUILD_WEEKS = 4;
const MAX_BUILD_PHASE_WEEKS = 7;
const FLAT_PHASE_SPREAD = 0.1;
const FLAT_MIN_WEEKS = 12;
const PEAK_EARLY_PHASES = 3;
/** A deload phase should be clearly lighter than the build before it; a taper has its own rule in the audit. */
export const DELOAD_MAX_SHARE = 0.85;
/** A build of this many weeks or more should leave the athlete clearly above where it started. */
const WEAK_BUILD_MIN_WEEKS = 12;
const WEAK_BUILD_SHARE = 1.1;
const recovery = (phase: PlanPhase) => /recover|taper|deload|return|race week/i.test(phase.name);
const weeksIn = (phase: PlanPhase) => Math.max(1, Math.round((Date.parse(`${addDaysISO(phase.endDate, 1)}T00:00:00Z`) - Date.parse(`${phase.startDate}T00:00:00Z`)) / (7 * 86_400_000)));
const mean = (values: readonly number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
const pct = (ratio: number) => `${Math.round((ratio - 1) * 100)}%`;
/** What a ramp finding says of the guideline it warned at: a convention, so that it is not read as evidence. Nothing is said of a fail. */
const guideline = (level: "fail" | "warn", warnAt: number) => (level === "warn" ? `; the ${pct(warnAt)} guideline is ${RISE_WARN_NOTE}` : "");

/** The plan's volume over time, per modality and in total, against what the athlete was doing and what a sensible build looks like. */
export function evaluateProgression(plan: CoachPlan, context: ProgressionContext): ProgressionFinding[] {
  const out: ProgressionFinding[] = [];
  const add = (level: ProgressionFinding["level"], scope: ProgressionFinding["scope"], code: string, detail: string) => { out.push({ level, scope, code, detail }); };
  const all = weekProfiles(plan);
  const unavailable = context.unavailable ?? [];
  // The weeks the athlete could train in on every day, in order: what a week is read against.
  const weeks = all.filter((week) => !absentWeek(unavailable, week.weekStart));
  const raced = (week: WeekProfile) => week.race || context.races.some((race) => race.date >= week.weekStart && race.date <= addDaysISO(week.weekStart, 6));

  // Totals and modalities against the larger of the two weeks before, the prior weeks of the athlete included.
  const priorTotals = context.priorWeeklyMinutes.slice(-2);
  weeks.forEach((week, index) => {
    if (raced(week)) return;
    const before = [...priorTotals, ...weeks.slice(0, index).map((entry) => entry.total)].slice(-2);
    const reference = before.length === 0 ? null : Math.max(...before);
    if (reference && reference > 0) {
      const ratio = week.total / reference;
      if (ratio > TOTAL_RAMP.warn && week.total - reference > TOTAL_RAMP.floor) {
        const level = ratio > (context.riseFail ?? TOTAL_RAMP.fail) ? "fail" : "warn";
        add(level, "meso", "total_ramp", `${week.weekStart}: ${week.total} min, ${pct(ratio)} above the larger of the two weeks before (${reference})${guideline(level, TOTAL_RAMP.warn)}.`);
      }
    }
    const priorHard = weeks[index - 1]?.hardMinutes;
    if (priorHard !== undefined && !weeks[index - 1]!.race && week.hardMinutes > priorHard * HARD_MINUTES_WARN && week.hardMinutes - priorHard > HARD_MINUTES_FLOOR) {
      add("warn", "meso", "hard_ramp", `${week.weekStart}: ${week.hardMinutes} min of hard sessions against ${priorHard} the week before.`);
    }
  });

  // A missed swim does not hide a rise in running that week.
  for (const week of all) {
    if (raced(week)) continue;
    for (const modality of ["strength", "run", "hyrox", "swim", "bike"] as const) {
      if (unavailableShare(unavailable, modality, week.weekStart) > 0) continue;
      const earlier = [
        ...(context.priorByModality ?? []).slice(-2).map((entry) => entry[modality] ?? 0),
        ...all.filter((entry) => entry.weekStart < week.weekStart && unavailableShare(unavailable, modality, entry.weekStart) === 0).map((entry) => entry.minutes[modality]),
      ].slice(-2);
      if (earlier.length === 0) continue;
      // What is held is in every week whatever the athlete did the week before, so it is where a rise starts from at the least.
      const base = Math.max(...earlier, context.held?.[modality] ?? 0);
      const limits = modality === "run" ? RAMP.run : RAMP.other;
      const now = week.minutes[modality];
      // From nothing, any amount is a start and not a ramp; the athlete's own history decides whether a start is sensible.
      if (base <= 0) continue;
      const ratio = now / base;
      if (ratio > limits.warn && now - base > limits.floor) {
        const level = ratio > (context.riseFail ?? limits.fail) ? "fail" : "warn";
        add(level, "modality", `${modality}_ramp`, `${week.weekStart}: ${modality} ${now} min, ${pct(ratio)} above the larger of the two weeks before (${base})${guideline(level, limits.warn)}.`);
      }
    }
  }

  // Acute against chronic load: a week against the mean of the four before it, the athlete's own history first.
  weeks.forEach((week, index) => {
    if (raced(week)) return;
    const chronic = mean([...context.priorWeeklyMinutes, ...weeks.slice(0, index).map((entry) => entry.total)].slice(-4));
    if (chronic && week.total / chronic > ACUTE_CHRONIC_WARN) add("warn", "meso", "acute_chronic", `${week.weekStart}: ${week.total} min is ${(week.total / chronic).toFixed(2)} times the mean of the four weeks before (${Math.round(chronic)}); the ${ACUTE_CHRONIC_WARN} guideline reads the four weeks before it, more strictly than the team-sport studies it comes from, which put the week in the four.`);
  });

  // An easier week: not more than four building weeks in a row among the detailed weeks. It is judged against the larger of the two weeks
  // before, as the ramp rules are, so the week after a taper and a race week counts when it is lighter than the taper.
  // A week below what the athlete usually does is a week of rebuilding, not of building, and does not count towards the run.
  let run = 0;
  const earlier = context.priorWeeklyMinutes.slice(-2);
  const usual = context.priorWeeklyMinutes.length === 0 ? null : [...context.priorWeeklyMinutes.slice(-USUAL_WEEKS)].sort((a, b) => a - b)[Math.floor(Math.min(USUAL_WEEKS, context.priorWeeklyMinutes.length) / 2)]!;
  for (const week of all) {
    const reference = earlier.length === 0 ? null : Math.max(...earlier);
    const dipped = reference !== null && week.total <= reference * DIP;
    // A week the athlete could not train in part is a rest if it is one, and is not what the next is read against.
    if (absentWeek(unavailable, week.weekStart)) { if (dipped) run = 0; continue; }
    const rebuilding = usual !== null && week.total < usual * REBUILDING_SHARE;
    run = dipped || rebuilding || raced(week) ? 0 : run + 1;
    if (run > MAX_BUILD_WEEKS) { add("warn", "meso", "no_easier_week", `${run} weeks in a row without a week at least 10% lighter, ending ${week.weekStart}; the limit of ${MAX_BUILD_WEEKS} is ${RISE_WARN_NOTE}.`); break; }
    earlier.push(week.total);
    if (earlier.length > 2) earlier.shift();
  }

  // Macro: the phases, in order.
  const phases = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const building = phases.filter((phase) => !recovery(phase));
  let stretch = 0;
  for (const phase of phases) {
    stretch = recovery(phase) ? 0 : stretch + weeksIn(phase);
    if (stretch > MAX_BUILD_PHASE_WEEKS) { add("warn", "macro", "no_lighter_phase", `${stretch} weeks of building up to the end of ${phase.name} with no recovery, deload or taper phase.`); break; }
  }
  if (building.length >= 2) {
    const totalWeeks = building.reduce((sum, phase) => sum + weeksIn(phase), 0);
    const hours = building.map((phase) => phase.weeklyHours);
    const spread = (Math.max(...hours) - Math.min(...hours)) / Math.min(...hours);
    if (totalWeeks >= FLAT_MIN_WEEKS && spread < FLAT_PHASE_SPREAD) add("warn", "macro", "flat_volume", `${totalWeeks} weeks of building phases within ${Math.round(spread * 100)}% of each other: no progressive overload across the phases.`);
    // The last of any phases within 5% of the highest, so a later build that nearly matches an earlier peak, as after a race part-way
    // through, is not a peak that came too early.
    const highest = Math.max(...hours);
    const peakIndex = hours.findLastIndex((value) => value >= highest * 0.95);
    if (building.length - 1 - peakIndex >= PEAK_EARLY_PHASES) add("warn", "macro", "peak_too_early", `The highest phase (${building[peakIndex]!.name}, ${hours[peakIndex]} h) is ${building.length - 1 - peakIndex} phases before the end of the build.`);
    const first = context.priorWeeklyMinutes.length > 0 ? (mean(context.priorWeeklyMinutes.slice(-4)) ?? 0) / 60 : hours[0]!;
    add("info", "macro", "net_growth", `Weekly hours from ${first.toFixed(1)} (recent) to a peak of ${Math.max(...hours).toFixed(1)} over ${totalWeeks} building weeks.`);
  }
  phases.forEach((phase, index) => {
    if (!/deload|recover/i.test(phase.name) || index === 0) return;
    let at = index - 1;
    while (at >= 0 && recovery(phases[at]!)) at--;
    const reference = phases[at];
    if (reference && phase.weeklyHours > reference.weeklyHours * DELOAD_MAX_SHARE) add("warn", "macro", "shallow_deload", `${phase.name} is ${phase.weeklyHours} h against ${reference.weeklyHours} h before it, only ${Math.round((1 - phase.weeklyHours / reference.weeklyHours) * 100)}% lighter; the ${Math.round((1 - DELOAD_MAX_SHARE) * 100)}% guideline is ${RISE_WARN_NOTE}.`);
  });
  if (building.length >= 2) {
    const buildWeeks = building.reduce((sum, phase) => sum + weeksIn(phase), 0);
    const recent = context.priorWeeklyMinutes.length > 0 ? (mean(context.priorWeeklyMinutes.slice(-4)) ?? 0) / 60 : null;
    const peak = Math.max(...building.map((phase) => phase.weeklyHours));
    if (recent && buildWeeks >= WEAK_BUILD_MIN_WEEKS && peak < recent * WEAK_BUILD_SHARE) add("warn", "macro", "weak_build", `${buildWeeks} building weeks peak at ${peak} h, ${Math.round((peak / recent - 1) * 100)}% above the recent ${recent.toFixed(1)} h: the volume barely progresses.`);
  }

  // The weeks the plan details against the phase that holds them.
  const gaps = weeks.flatMap((week) => {
    const phase = phases.find((entry) => entry.startDate <= week.weekStart && week.weekStart <= entry.endDate);
    return phase && !raced(week) ? [Math.abs(week.total / (phase.weeklyHours * 60) - 1)] : [];
  });
  const gap = mean(gaps);
  if (gap !== null && gap > 0.15) add("warn", "macro", "phases_disagree_with_weeks", `The detailed weeks differ from their phases' weekly hours by ${Math.round(gap * 100)}% on average.`);
  add("info", "macro", "no_modality_targets", "Phases carry weekly hours and emphasis text only, so per-modality progression is checked only inside the detailed weeks.");
  return out;
}

export type PlanSimilarity = {
  phases: { counts: [number, number]; boundaryOverlap: number; hoursMeanAbsDiff: number | null };
  weeks: { totalMeanAbsPct: number | null; byModalityMeanAbsPct: Record<string, number | null> };
  /** Share of (week, day, modality, intensity) slots that appear in both plans, of all that appear in either. */
  slotOverlap: number;
  sameTitleShare: number;
};

const slots = (plan: Pick<CoachPlan, "detailedWeeks">) => new Set(plan.detailedWeeks.flatMap((week) => DAYS.flatMap((day) => (week.days[day] ?? []).map((session) => `${week.weekStart}|${day}|${session.modality}|${session.intensity}`))));
const titles = (plan: Pick<CoachPlan, "detailedWeeks">) => new Set(plan.detailedWeeks.flatMap((week) => DAYS.flatMap((day) => (week.days[day] ?? []).map((session) => `${week.weekStart}|${day}|${session.title.trim().toLowerCase()}`))));
const jaccard = (a: Set<string>, b: Set<string>) => { const both = [...a].filter((key) => b.has(key)).length; const either = new Set([...a, ...b]).size; return either === 0 ? 1 : both / either; };

/** How far two plans written for the same athlete from the same data agree. 1 is identical; the figures are what a person would notice. */
export function comparePlans(a: CoachPlan, b: CoachPlan): PlanSimilarity {
  const boundaries = (plan: CoachPlan) => new Set(plan.phases.flatMap((phase) => [phase.startDate, phase.endDate]));
  const hoursByStart = new Map(b.phases.map((phase) => [phase.startDate, phase.weeklyHours]));
  const matched = a.phases.flatMap((phase) => (hoursByStart.has(phase.startDate) ? [Math.abs(phase.weeklyHours - hoursByStart.get(phase.startDate)!)] : []));
  const weeksB = new Map(weekProfiles(b).map((week) => [week.weekStart, week]));
  const common = weekProfiles(a).flatMap((week) => (weeksB.has(week.weekStart) ? [[week, weeksB.get(week.weekStart)!] as const] : []));
  const diff = (pick: (week: WeekProfile) => number) => {
    const rows = common.filter(([x, y]) => Math.max(pick(x), pick(y)) > 0);
    return rows.length === 0 ? null : mean(rows.map(([x, y]) => Math.abs(pick(x) - pick(y)) / Math.max(pick(x), pick(y))));
  };
  return {
    phases: { counts: [a.phases.length, b.phases.length], boundaryOverlap: jaccard(boundaries(a), boundaries(b)), hoursMeanAbsDiff: mean(matched) },
    weeks: { totalMeanAbsPct: diff((week) => week.total), byModalityMeanAbsPct: Object.fromEntries(MODALITIES.map((modality) => [modality, diff((week) => week.minutes[modality])])) },
    slotOverlap: jaccard(slots(a), slots(b)), sameTitleShare: jaccard(titles(a), titles(b)),
  };
}
