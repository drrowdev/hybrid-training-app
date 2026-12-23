import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { resultsOf } from "./activity-result";
import { SPORT } from "./focus";
import { watchRulesFromIntake } from "./intake";
import { unavailableShare } from "./limits";
import { prescribedFor } from "./lived-vs-roadmap";
import { fusedSessionsWithSources, type LoadWeek } from "./load-fusion";
import { completedWork, MIN_LIFT_WEEKS, strengthComparison, type scheduledStrength } from "./strength-work";
import { DETAIL_WEEKS } from "./planning-horizon";
import { MODALITIES } from "./progression-eval";
import { BASELINE_WEEKS } from "./progression-skeleton";
import { datedWeeksByModality } from "./skeleton-plan";
import { poolWorkoutsInWeeks } from "./swim-facts";
import { materialWeekGap } from "./week-read";

// Review defaults, not readiness thresholds or training ceilings.
const RECOVERY_WEEKS = 1;
const REDUCED_WEEKS = 2;
const MIN_OBSERVED_WEEKS = 3;

export const RETURN_GUIDANCE = "When postRace is present, use its baseline as a comparison, not a target. Keep the first week after a race lighter by default. From returnFrom, aim for usual work or a prompt return to it, separately by sport. Distinguish volume from intensity and impact. Use dated feedback, symptoms, performance, upcoming events and actual availability; a race result or a quiet week proves neither readiness nor lost capacity. If uncertain give conditional alternatives. For a sustained reduction name the sport-specific reason and when to reconsider. Compare issued workouts with demonstrated ability; an existing plan is not evidence that its dose is appropriate. Recommend revising it when warranted, never silently replace it.";

/** Only a reported competition establishes participation. Do not use a
 * planned race, taper, recovery week or missing sync as the new normal. */
export function postRaceContext(intake: Record<string, unknown>, history: readonly LoadWeek[],
  roadmap: AcceptedRoadmap, today: string, start: string, raw: Record<string, unknown>) {
  const races = resultsOf(intake).filter((result) => result.competition && result.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const race = races[0];
  if (!race) return undefined;
  const raceWeek = mondayOfYmd(race.date);
  const recoveryFrom = addDaysToYmd(raceWeek, 7);
  const returnFrom = addDaysToYmd(recoveryFrom, RECOVERY_WEEKS * 7);
  if (start < raceWeek || start >= addDaysToYmd(recoveryFrom, DETAIL_WEEKS * 7)) return undefined;
  const from = addDaysToYmd(raceWeek, -BASELINE_WEEKS * 7);
  const excluded = new Set(races.flatMap(({ date }) => [mondayOfYmd(date), addDaysToYmd(mondayOfYmd(date), 7)]));
  const weeks = datedWeeksByModality(history, addDaysToYmd(raceWeek, -1)).filter(({ weekStart }) => {
    if (weekStart < from || excluded.has(weekStart)) return false;
    const plan = prescribedFor(roadmap, weekStart);
    return !plan || (!plan.race && !["taper", "recovery", "deload"].includes(plan.kind));
  });
  const sports = MODALITIES.flatMap((modality) => {
    const logged = weeks.map((week) => week.minutes[modality]);
    const active = logged.filter((value) => value > 0).length;
    if (!active) return [];
    return [{ modality, weeksWithTraining: active, meanWeeklyMinutes: active < MIN_OBSERVED_WEEKS ? null :
      Math.round(logged.reduce((sum, value) => sum + value, 0) / logged.length) }];
  });
  const dates = weeks.map((week) => week.weekStart);
  const rules = watchRulesFromIntake(intake);
  const pool = poolWorkoutsInWeeks(raw, rules, dates);
  const work = completedWork(raw, fusedSessionsWithSources(raw, rules), dates);
  return { event: { date: race.date, modality: race.modality, basis: "reported" }, recoveryFrom, returnFrom,
    timingBasis: "assumed; recovery unknown", baseline: { basis: "derived from pre-race logs", from, weeks: dates, sports, pool, work } };
}

export type PostRace = ReturnType<typeof postRaceContext>;

/** A week label is valid for totals, not as the date of the competition. */
export function raceDateConflict(event: NonNullable<PostRace>["event"], statements: readonly string[]) {
  const monday = mondayOfYmd(event.date);
  if (monday === event.date) return false;
  const date = new Date(`${monday}T00:00:00Z`);
  const month = date.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  const day = `0?${date.getUTCDate()}(?:st|nd|rd|th)?`;
  const name = `(?:${month}|${month.slice(0, 3)}\\.?)`;
  const label = `(?:${monday}|${day} ${name}|${name} ${day})`;
  const race = "(?:race|competition|event)";
  const claim = new RegExp(`\\b(?:${race} (?:was |took place )?(?:on )?${label}|${label} ${race})\\b`, "i");
  return statements.some((text) => claim.test(text));
}

/** Look at the calculated weeks, not the end target of a multi-week phase.
 * A comparison can prompt reconsideration but never adds work by itself. */
export function returnReductions(context: PostRace, head: Revision,
  checks: readonly { weekStart: string; scheduledSwimsMetres: number[]; scheduledStrength?: ReturnType<typeof scheduledStrength> }[] = []) {
  if (!context) return [];
  const start = head.facts.start > context.returnFrom ? head.facts.start : context.returnFrom;
  const weeks = head.skeleton.weeks.filter((week) => week.weekStart >= start).slice(0, REDUCED_WEEKS);
  if (!weeks.length || weeks[0]!.weekStart !== start) return [];
  return context.baseline.sports.flatMap(({ modality, meanWeeklyMinutes }) => {
    if (!meanWeeklyMinutes || modality === "mobility" || head.facts.externalPrograms?.some((program) => program.modality === modality)) return [];
    const eligible = ({ weekStart, kind, race }: typeof weeks[number]) => {
      const focus = head.facts.focus?.[modality];
      const until = head.facts.focusUntil?.[modality];
      if ((focus === "pause" || focus === "maintain") && (!until || until >= weekStart)) return false;
      return !race && kind !== "taper" && kind !== "deload" && unavailableShare(head.unavailable, modality, weekStart) === 0;
    };
    const timeReduced = weeks.length === REDUCED_WEEKS && weeks.every((week, index) => eligible(week) &&
      week.weekStart === addDaysToYmd(start, 7 * index) && week.minutes[modality] < meanWeeklyMinutes &&
      materialWeekGap(week.minutes[modality], meanWeeklyMinutes));
    const strength = modality === "strength" ? weeks.filter(eligible).map(({ weekStart }) => ({
      weekStart, comparison: strengthComparison(context.baseline.work, checks.find((check) => check.weekStart === weekStart)?.scheduledStrength ?? null),
    })) : [];
    const fewerSets = strength.some(({ comparison }) => comparison && comparison.weeks.length >= MIN_LIFT_WEEKS &&
      comparison.comparisons.some((pattern) => pattern.fewer));
    const unknownWork = strength.some(({ comparison }) => !comparison || comparison.weeks.length < MIN_LIFT_WEEKS);
    const reduced = modality === "strength" ? fewerSets || (unknownWork && timeReduced) : timeReduced;
    const issued = modality === "swim" && start === context.returnFrom && eligible(weeks[0]!)
      ? checks.find((check) => check.weekStart === start)?.scheduledSwimsMetres : undefined;
    const longest = issued?.length ? Math.max(...issued) : null;
    const pool = context.baseline.pool;
    const latest = pool.at(-1);
    const shorterSwim = longest !== null && latest && pool.length >= MIN_OBSERVED_WEEKS && longest < latest.metres &&
      pool.filter(({ metres }) => metres > longest).length > pool.length / 2
      ? { latest, longestIssuedMetres: longest } : undefined;
    if (!reduced && !shorterSwim) return [];
    return [{ modality, weekStart: start, plannedMinutes: weeks.map((week) => week.minutes[modality]), meanWeeklyMinutes, shorterSwim,
      ...(strength.length ? { strength, fewerSets } : {}) }];
  });
}

export function returnWarnings(reductions: ReturnType<typeof returnReductions>, reasons: readonly { modality: string }[] = []) {
  return reductions.flatMap(({ modality, weekStart, meanWeeklyMinutes, shorterSwim, fewerSets }) =>
    reasons.filter((reason) => reason.modality === modality).length === 1 ? [] : [{ weekStart,
      warning: modality === "strength"
        ? fewerSets ? "Some movements have fewer working sets than in most logged pre-race weeks. The reason is unclear."
          : "There’s less time for lifting. I can’t tell whether your usual working sets will fit."
        : shorterSwim
        ? `The longest scheduled swim is ${shorterSwim.longestIssuedMetres} m versus ${shorterSwim.latest.metres} m logged on ${shorterSwim.latest.date}. The reason for the shorter swim is unclear.`
        : `The plan keeps ${SPORT[modality]} below your pre-race average of ${meanWeeklyMinutes} min a week without explaining why.` }]);
}
