import { z } from "zod/v4";
import { addDaysISO, daysBetweenISO } from "../../../packages/domain/src/swimming";
import { keySessionLosses } from "../../../packages/domain/src/training-schedule";
import { ProposalError } from "./proposal-repair";
import { goalSports, trainingHistory } from "./recall";
import { historyWeeks, labels, optionsForDay, outside, relevantGoals, session, sessionDate, sports, weekOf,
  type Evidence, type Journal, type Outlook, type Plan } from "./training";

type Sport = keyof typeof labels;
type Goal = Evidence["goals"][number];
type Phase = Plan["phases"][number];

export const SEASON_GUIDANCE = `Use preparation as a stress test, not a schedule. Compare dated practice with each event's demands, time left and competing goals. Address the weakest leg and what gives way if a build is lost. Check terrain, pool vs open water, or station transitions where relevant. No catch-up or readiness verdict.
For a specific step size or easier weeks between consecutive longest-session estimates, declare the limiting sport in outlook.bridge; otherwise null. Leave the arithmetic to the app.`;

export const bridge = z.strictObject({
  sport: session.shape.sport, maxStepMinutes: z.int().positive(), easierWeeks: z.int().nonnegative(),
}).nullable().optional().describe("Increase in the longest outing using open weeks outside events after the previous phase. An easier week adds no increase. Null for the first phase.");

// Analysis window only: never shorten the athlete's season or allocate training outside it.
const analysisWeeks = 104;
function openings(athlete: Evidence, state: Journal) {
  const external = outside(athlete, state);
  const events = new Set(athlete.goals.flatMap(g => g.date && !g.targetOnly ? [weekOf(g.date)] : []));
  const calendar = new Map<string, ReadonlySet<Sport>>();
  const choicesFor = (week: string, day: Journal["available"][number]) => {
    const date = sessionDate(week, day);
    const cached = calendar.get(date);
    if (cached) return cached;
    const target = week === state.week ? state :
      { ...state, week, available: state.regularDays ?? state.available, accepted: null, results: [] };
    const choices = new Set(optionsForDay(athlete, target, day));
    calendar.set(date, choices);
    return choices;
  };
  return (sport: Sport, from: string, through: string) => {
    if (daysBetweenISO(state.week, through) >= 7 * analysisWeeks || external.some(e => e.sport === sport)) return null;
    const weeks: string[] = [];
    const first = from > state.week ? from : state.week;
    const monday = weekOf(first);
    const span = daysBetweenISO(monday, through);
    for (let offset = 0; offset <= span; offset += 7) {
      const week = addDaysISO(monday, offset);
      if (events.has(week)) continue;
      const available = week === state.week ? state.available : state.regularDays ?? state.available;
      const open = available.some(day => {
        const date = sessionDate(week, day);
        return date >= first && date <= through && choicesFor(week, day).has(sport);
      });
      if (open) weeks.push(week);
    }
    return weeks;
  };
}

/** Test only the coach's own explicit arithmetic, never a preferred rate of progression. */
export function checkBridge(value: z.infer<typeof bridge>, previous: Phase | undefined, through: string,
  outlook: Outlook, index: number, athlete: Evidence, state: Journal) {
  if (!value) return;
  const { sport, maxStepMinutes, easierWeeks } = value;
  const from = previous?.outlook?.sports.find(row => row.sport === sport)?.longestMinutes;
  const to = outlook.sports.find(row => row.sport === sport)?.longestMinutes;
  const path = ["proposal", "milestones", index, "outlook"];
  if (!previous || !from || !to || to <= from)
    throw new ProposalError("season_review", "Use null bridge unless the same sport's longest session increases from the previous phase.", path);
  const weeks = openings(athlete, state)(sport, addDaysISO(weekOf(previous.through), 7), through);
  if (!weeks)
    throw new ProposalError("season_review", "Use null bridge for outside training or an unverified calendar window.", path);
  const steps = Math.ceil((to - from) / maxStepMinutes);
  if (steps + easierWeeks > weeks.length)
    throw new ProposalError("season_review",
      `${labels[sport]}: ${from} to ${to} min needs ${steps} increases at ${maxStepMinutes} min plus ${easierWeeks} easier weeks; ${weeks.length} open weeks outside events. Reconcile the estimate or leave the progression open.`, path);
  return `${labels[sport]}: from ${from} to ${to} min in steps of up to ${maxStepMinutes} min${easierWeeks ? `, with ${easierWeeks} easier ${easierWeeks === 1 ? "week" : "weeks"}` : ""}.`;
}

function demand(goal: Goal, sport: Sport) {
  const course = goal.course;
  if (course && goal.sport === "triathlon") {
    const metres = sport === "swim" ? course.swimMetres : 1000 * (sport === "run" ? course.runKm : course.rideKm);
    return { metres, basis: course.from };
  }
  const target = goal.eventRecord?.targetDistanceKm;
  return target && goal.sport === sport ? { metres: target * 1000, basis: "event target" } : null;
}

/** Even steps are a comparison only. Never turn a missed week into catch-up work. */
function stressTest(weeks: string[], baseline: { week: string; value: number }, target: number) {
  const points = weeks.map((week, i) => ({ week, value: Math.round(baseline.value + (target - baseline.value) * (i + 1) / weeks.length) }));
  const losses = keySessionLosses([baseline, ...points]).slice(1);
  let losingOneWeek: { omitted: string; between: string[]; riseMinutes: number } | undefined;
  for (const [i, { previous, next, rise }] of losses.entries()) {
    if (previous && next && rise !== undefined && rise > (losingOneWeek?.riseMinutes ?? 0))
      losingOneWeek = { omitted: weeks[i]!, between: [previous.week, next.week], riseMinutes: rise };
  }
  return {
    openWeeks: weeks.length, from: baseline, toMinutes: target,
    evenStepMinutes: weeks.length ? Math.ceil((target - baseline.value) / weeks.length) : null,
    ...(losingOneWeek && { losingOneWeek }),
    withoutLastMinutes: points.at(-2)?.value ?? baseline.value,
  };
}

export function seasonBrief(athlete: Evidence, state: Journal, carry: Plan["phases"]) {
  const open = openings(athlete, state);
  const from = addDaysISO(state.week, -7 * historyWeeks);
  const recent = trainingHistory(athlete, state).filter(row => row.date >= from && row.date < state.week && row.date <= athlete.asOf);
  const events = relevantGoals(athlete.goals, state.week).flatMap((goal, goalIndex) => {
    const through = goal.date ?? goal.blockThrough;
    if (!through || through < state.week) return [];
    return sports.flatMap(sport => {
      if (!goalSports(goal).includes(sport)) return [];
      const opportunities = open(sport, goal.startsOn ?? state.week, through);
      const practice = recent.filter(s => s.sport === sport);
      const farthest = practice.filter(s => s.metres).sort((a, b) => (b.metres ?? 0) - (a.metres ?? 0))[0];
      const longest = practice.filter(s => s.minutes && !s.mayBeSetSpan).sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))[0];
      const goalDistance = demand(goal, sport);
      return [{
        goalIndex, through, sport, openWeeks: opportunities?.length ?? null,
        ...(opportunities?.length && { first: opportunities[0], last: opportunities.at(-1) }),
        ...(goalDistance && { goalDistance }),
        farthest: farthest ? { date: farthest.date, metres: farthest.metres, effort: farthest.effort } : null,
        longest: longest ? { date: longest.date, minutes: longest.minutes, effort: longest.effort } : null,
      }];
    });
  });
  const lastWeek = new Map<string, { week: string; value: number }>();
  for (const s of recent) {
    if (!s.minutes || s.mayBeSetSpan) continue;
    const week = weekOf(s.date);
    const prior = lastWeek.get(s.sport);
    if (!prior || prior.week < week || s.minutes > prior.value) lastWeek.set(s.sport, { week, value: s.minutes });
  }
  const paths = carry.flatMap((phase, index) => (phase.outlook?.sports ?? []).flatMap(row => {
    const previous = carry[index - 1];
    const prior = previous?.outlook?.sports.find(s => s.sport === row.sport);
    const baseline = previous ? prior && { week: weekOf(previous.through), value: prior.longestMinutes }
      : lastWeek.get(row.sport);
    if (!baseline || baseline.value >= row.longestMinutes) return [];
    const weeks = open(row.sport, previous ? addDaysISO(baseline.week, 7) : state.week, phase.through);
    if (!weeks) return [];
    return [{ sport: row.sport, through: phase.through, basis: previous ? "phase estimate" : "longest timed session in last recorded week",
      ...(row.sport === "bike" && { supportingMinutes: row.minutes - row.longestMinutes }),
      ...stressTest(weeks, baseline, row.longestMinutes) }];
  }));
  return { basis: "Open weeks exclude event weeks and need a free day, not proof of capacity. Even steps are hypothetical. Null means unknown, external or beyond the analysis window.",
    recentSince: from, events, paths };
}
