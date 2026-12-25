import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS } from "./effort-facts";
import { EFFORT_MIN_SESSIONS, higherReportedEffort, medianRating } from "./effort-ratings";
import { eventLegs } from "./events";
import { AHEAD_WEEKS, revisionForWeek } from "./lived-vs-roadmap";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import type { LoadWeek } from "./load-fusion";
import type { ModalityProgress } from "./modality-progress";
import { MODALITIES } from "./progression-eval";
import { datedWeeksByModality } from "./skeleton-plan";
import { materialWeekGap, nearOrAboveTime } from "./week-read";
import { unavailableShare } from "./limits";

type Response = Pick<ModalityProgress, "ratings" | "lifts" | "swim" | "response" | "crossTraining">;
const MIN_BENCHMARK_ATTEMPTS = 2;

/** Keep actual combinations together. Independent best weeks in each sport
 * cannot be added together to estimate what this athlete can sustain. */
export function athleteProfile(history: readonly LoadWeek[], progress: Response, asOf: string) {
  const last = mondayOfYmd(addDaysToYmd(asOf, -6));
  const byDate = new Map(datedWeeksByModality(history, asOf).map((week) => [week.weekStart, week.minutes]));
  const periods = Array.from({ length: Math.floor(EFFORT_WEEKS / EFFORT_RECENT_WEEKS) }, (_, i) => {
    const back = EFFORT_WEEKS - (i + 1) * EFFORT_RECENT_WEEKS;
    const end = addDaysToYmd(last, -7 * back);
    const from = addDaysToYmd(end, -7 * (EFFORT_RECENT_WEEKS - 1));
    const through = addDaysToYmd(end, 6);
    const weeks = Array.from({ length: EFFORT_RECENT_WEEKS }, (_, i) => byDate.get(addDaysToYmd(from, 7 * i)));
    const observed = weeks.filter((week) => week !== undefined);
    const sports = MODALITIES.flatMap((modality) => {
      const minutes = observed.map((week) => week[modality]);
      const ratings = progress.ratings?.sessions.filter((s) => s.modality === modality && s.date >= from && s.date <= through) ?? [];
      if (!minutes.some(Boolean) && !ratings.length) return [];
      return [{ modality, weeksLogged: minutes.filter(Boolean).length,
        meanWeeklyMinutes: observed.length === weeks.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / weeks.length) : null,
        rated: ratings.length, medianStatedEffort: ratings.length >= EFFORT_MIN_SESSIONS ? medianRating(ratings.map((s) => s.rpe)) : null }];
    });
    return { from, through, coveredWeeks: observed.length, sports };
  });
  if (!periods.some((period) => period.sports.length)) return undefined;
  const lifts = progress.lifts.map((lift) => ({
    lift: lift.slug, reading: lift.reading, through: lift.weeks.at(-1)?.weekStart,
    bestWeek: lift.best?.weekStart, weeksSinceBest: lift.weeksSinceBest,
    weeklyEstimatesKg: lift.weeks.filter((week) => week.weekStart >= periods[0]!.from && week.weekStart <= last)
      .map(({ weekStart, e1rmKg }) => ({ weekStart, e1rmKg })),
  }));
  const benchmarks = progress.response?.bestEfforts.map(({ modality, effort, reading, efforts }) => ({ modality, effort, reading, efforts }));
  return { asOf, basis: "derived from logged weeks and stated effort; tolerance and recovery unknown", periods,
    lifts, benchmarks, performanceWindows: progress.response?.windows, poolPace: progress.swim?.pace ?? null };
}

/** Review prompts, not prescriptions. Only compare consecutive covered weeks
 * against the plan in force then, never a later revision of that plan. */
export function decisionChecks(roadmap: AcceptedRoadmap, head: Revision, history: readonly LoadWeek[], asOf: string, progress?: Response | null) {
  const next = head.skeleton.weeks.slice(0, EFFORT_RECENT_WEEKS);
  if (!next.length || next[0]!.kind !== "build" || next[0]!.race) return [];
  const historyByDate = new Map(datedWeeksByModality(history, asOf).map((row) => [row.weekStart, row.minutes]));
  const from = addDaysToYmd(next[0]!.weekStart, -7 * AHEAD_WEEKS);
  const recent = Array.from({ length: AHEAD_WEEKS }, (_, i) => {
    const date = addDaysToYmd(from, i * 7);
    const revision = revisionForWeek(roadmap, date);
    const planned = revision?.skeleton.weeks.find((week) => week.weekStart === date);
    const logged = historyByDate.get(date);
    return revision && planned && logged && !planned.race && (planned.kind === "build" || planned.kind === "return")
      ? { date, planned, logged, discretionary: discretionarySports(decisionsFor(revision.intents, date)), unavailable: revision.unavailable } : null;
  });
  if (recent.some((row) => !row)) return [];
  const covered = recent.filter((row) => row !== null);
  const builds = next.filter((week) => week.kind === "build" && !week.race);
  const priorities = head.facts.events.filter((event) => event.priority !== "C" && event.kind !== "general"
    && event.date >= next[0]!.weekStart && (!event.from || event.from <= next[0]!.weekStart));
  return MODALITIES.flatMap((modality) => {
    const until = head.facts.focusUntil?.[modality];
    const focus = until && until < next[0]!.weekStart ? undefined : head.facts.focus?.[modality];
    if (focus === "pause" || focus === "maintain" || head.facts.externalPrograms?.some((entry) => entry.modality === modality)
      || unavailableShare(head.unavailable, modality, next[0]!.weekStart) > 0) return [];
    const planned = covered.map((row) => row.planned.minutes[modality]);
    const logged = covered.map((row) => row.logged[modality]);
    const future = builds.map((week) => week.minutes[modality]);
    const objectives = priorities.filter((event) => eventLegs(event).some((leg) => leg === modality));
    const relevant = focus === "build" || objectives.length > 0;
    const missed = planned.every((minutes, i) => !covered[i]!.discretionary.has(modality) &&
      !unavailableShare(covered[i]!.unavailable, modality, covered[i]!.date) &&
      logged[i]! < minutes && materialWeekGap(logged[i]!, minutes));
    const met = planned.every((minutes, i) => nearOrAboveTime(logged[i]!, minutes));
    const flat = future.every((minutes) => minutes <= logged.at(-1)!);
    const noExposure = relevant && !future.some(Boolean);
    const reduced = relevant && flat && covered.some((row) => row.planned.kind === "return") && met;
    const falling = modality === "strength" && progress?.lifts.some((lift) =>
      lift.weeks.at(-1)?.weekStart === covered.at(-1)!.date && lift.reading === "falling");
    const performance = met && progress?.response?.bestEfforts.some((effort) => effort.modality === modality && effort.reading === "no better"
        && Math.min(effort.efforts.recent, effort.efforts.before) >= MIN_BENCHMARK_ATTEMPTS);
    const effort = higherReportedEffort(progress, modality);
    if (!noExposure && !effort && (modality === "strength" ? !falling : !missed && !performance && !(relevant && met && flat))) return [];
    return [{ modality, from, through: covered.at(-1)!.date, planned, logged, upcomingBuildMinutes: future,
      objectives: objectives.map(({ name, date, goal }) => ({ name, date, goal })),
      reason: noExposure ? "priority absent from upcoming builds" : falling ? "falling lift estimate" : effort ? "higher reported session effort" : missed ? "repeated shortfall" :
        reduced ? "return level persists" : performance ? "near or above planned time without clear benchmark improvement" : "no increase in planned time",
      basis: "derived from accepted weeks and training log; check intensity, skill, response and constraints before changing" }];
  });
}

export const PROFILE_GUIDANCE = "Compare athleteProfile periods with dated performance, reported recovery and contrary observations. Completed volume is not capacity. Treat patterns as hypotheses and revise them when evidence changes. Missing feedback is unknown.";
