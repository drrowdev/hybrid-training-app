import { z } from "zod/v4";
import { addDaysISO, daysBetweenISO } from "../../../packages/domain/src/swimming";
import { keySessionLosses, progressionMargin, sessionLimitOn } from "../../../packages/domain/src/training-schedule";
import { ProposalError } from "./proposal-repair";
import { demand, sportPractice, trainingHistory } from "./recall";
import { fullDate } from "./record";
import { analysisWeeks, approvedMargin, blockedWeeks, booked, bridgeTerms, eventWeeks, goalSports, historyWeeks, labels, openings,
  optionsForDay, outside, placeable, relevantGoals, sessionDate, sports, weeklyTime, weekOf,
  type Evidence, type ExampleRow, type Journal, type Outlook, type Plan } from "./training";

type Sport = keyof typeof labels;

export const SEASON_GUIDANCE = `Use preparation as a stress test, not a schedule. Compare dated practice with each event's demands, time left and competing goals. Address the weakest leg and what gives way if a build is lost. Check terrain, pool vs open water, or station transitions where relevant. No catch-up or readiness verdict.
comparisonStart assumes the longest session of a recent representative week; lastRecordedWeek and recentLongest are the records. A short latest week is not lost capacity, and neither is a current limit: weigh each session's purpose and any gap, and say when the start is uncertain.
atRecordedPace is arithmetic from one recording, not a prediction or training target. Its setting "not stated" is not proof of outdoors, and indoor or virtual rides and runs are left out. Course, surface, stops, supplies and cutoffs are unknown unless stated. weeklyLimit covers training weeks, not event time. Estimates and reachable minutes are not recorded work.
spareWeeksIfBlockedWeeksWereEasier is optimistic: not being able to train is not evidence of recovery or a taper. Rely on it only if the athlete's account shows the week was or will be easy.
afterEvent and beforeEvent mark open weeks beside an event. Decide which go to recovery, repeating a load or taper, and count them in easierWeeks.
Fit checkpoints to the sport when records allow: run pace, effort and terrain; continuous swim distance apart from the session total; ride power or time; strength sets, reps and load; mixed-race stations and late run splits.
Use regularDays for later weeks and availableDays for this one. A path without approvedSteps has no checked progression, and unchecked goals have no checked path: call such estimates uncertain. In approvedSteps, negative spareWeeks means too few weeks; zero leaves no margin. reachableMinutes short of the estimate needs a stated fallback and what gives way, never reassurance. limitedToMinutes is an optimistic ceiling under dated limits and the chosen step. Compare free days with includingBookings only if bookedWeeksToCheck could cover the work. Bookings aren't free days or completed sessions; their minutes are estimates. Elapsed weeks need not have been easier. In an active phase, restarting from the last recorded week is hypothetical. Check earlier comparable work: a lighter week alone doesn't show lost fitness.
For a specific step size or easier weeks as a sport's longest session increases from the previous phase, or in the first phase from the last recorded week, give the limiting sport in outlook.bridge. Use positive whole step minutes and zero or more weeks without a rise. Otherwise use null. Leave the arithmetic to the app.`;

export const bridge = bridgeTerms.nullable().optional().describe("Increase in the longest outing using open weeks outside events. Easier, recovery, repeated and taper weeks add no increase. Null for strength.");

/** Assumptions, not measures of capacity: how many recorded weeks speak for a sport's usual long outing,
 * and how old a week may be beside the latest one before a gap makes it history. */
export const BASELINE_WEEKS = 3;
export const BASELINE_SPAN_WEEKS = 6;
const BASELINE_BASIS = "longest timed session in a representative recent week";

type Outing = { week: string; value: number };

/** Where each sport's longest session starts from: the last recorded week, unless the middle of the last
 * few recorded weeks was longer, so one short week doesn't stand for a sustained change. With only two,
 * neither outweighs the other and the longer stays the comparison. Lifting isn't measured by minutes. */
function recordedLongest(athlete: Evidence, state: Journal) {
  const from = addDaysISO(state.week, -7 * historyWeeks);
  const bySport = new Map<string, Map<string, number>>();
  for (const s of trainingHistory(athlete, state)) {
    if (s.sport === "strength" || !s.minutes || s.mayBeSetSpan || s.date < from || s.date >= addDaysISO(state.week, 7) || s.date > athlete.asOf) continue;
    const weeks = bySport.get(s.sport) ?? new Map<string, number>();
    const week = weekOf(s.date);
    bySport.set(s.sport, weeks.set(week, Math.max(weeks.get(week) ?? 0, s.minutes)));
  }
  // A week still under way can show more than before, never less.
  const underWay = athlete.asOf < addDaysISO(weekOf(athlete.asOf), 6) ? weekOf(athlete.asOf) : undefined;
  return new Map([...bySport].map(([sport, weeks]) => {
    const dated: Outing[] = [...weeks].map(([week, value]) => ({ week, value })).sort((a, b) => b.week.localeCompare(a.week));
    const ended = dated.filter(row => row.week !== underWay);
    const partial = dated.find(row => row.week === underWay);
    const usual = usualOuting(ended);
    const shown = partial && (!usual || partial.value > usual.baseline.value)
      ? { baseline: partial, latest: partial, recent: [partial, ...usual?.recent ?? []] } : usual!;
    return [sport, shown] as const;
  }));
}

function usualOuting(dated: Outing[]) {
  const latest = dated[0];
  if (!latest) return;
  const recent = dated.filter(row => row.week >= addDaysISO(latest.week, -7 * BASELINE_SPAN_WEEKS)).slice(0, BASELINE_WEEKS);
  const middle = recent.toSorted((a, b) => b.value - a.value || b.week.localeCompare(a.week))[Math.floor((recent.length - 1) / 2)]!;
  return { baseline: middle.value > latest.value ? middle : latest, latest, recent };
}

/** The first week a step from a recorded start can still use. */
const stepsFrom = (state: Journal, baseline: Outing) => baseline.week >= state.week ? addDaysISO(state.week, 7) : state.week;

/** Says so wherever a start other than the latest recorded week is shown. */
function latestShorter(recorded: ReturnType<ReturnType<typeof recordedLongest>["get"]>) {
  return recorded && recorded.latest.week !== recorded.baseline.week
    ? ` The latest recorded week, ${fullDate(recorded.latest.week)}, reached ${recorded.latest.value} min.` : "";
}

/** Test only the coach's own explicit arithmetic, never a preferred rate of progression. */
export function checkBridge(value: z.infer<typeof bridge>, previous: { through: string; outlook: Outlook } | undefined, through: string,
  outlook: Outlook, index: number, athlete: Evidence, state: Journal) {
  if (!value) return;
  const { sport, maxStepMinutes, easierWeeks } = value;
  const recorded = previous ? undefined : recordedLongest(athlete, state).get(sport);
  const from = previous ? previous.outlook?.sports.find(row => row.sport === sport)?.longestMinutes
    : recorded?.baseline.value;
  const to = outlook.sports.find(row => row.sport === sport)?.longestMinutes;
  const path = ["proposal", "milestones", index, "outlook"];
  if (sport === "strength" || !from || !to || to <= from)
    throw new ProposalError("season_review", "Use null bridge unless the same sport's longest session increases from the previous phase or recorded week.", path);
  const after = previous?.through ?? addDaysISO(recorded ? stepsFrom(state, recorded.baseline) : state.week, -1);
  const start = addDaysISO(weekOf(after), 7);
  const weeks = openings(athlete, state)(sport, start, through);
  if (!weeks)
    throw new ProposalError("season_review", "Use null bridge for outside training or an unverified calendar window.", path);
  const caps = weeks.map(w => w.maxMinutes);
  const blocked = blockedWeeks(athlete, state.week, start, through, weeks);
  const { increases: steps, spareWeeks, limitedToMinutes } = progressionMargin(value, from, to, caps, 0, blocked);
  if (limitedToMinutes !== undefined)
    throw new ProposalError("season_review",
      `${labels[sport]}: from ${from} min, the stated limits and steps of up to ${maxStepMinutes} min allow at most ${limitedToMinutes} min on free days, not ${to}. Reconcile the estimate or leave the progression open.`, path);
  if (spareWeeks < 0)
    throw new ProposalError("season_review",
      `${labels[sport]}: ${from} to ${to} min needs ${steps} increases at ${maxStepMinutes} min plus ${easierWeeks} easier weeks; ${weeks.length} open weeks outside events. Reconcile the estimate or leave the progression open.`, path);
  // Which week goes matters under dated limits, so state the worst one.
  const afterLoss = spareWeeks === 0 ? caps.reduce<number | undefined>((worst, _, lost) => {
    const left = progressionMargin(value, from, to, caps.toSpliced(lost, 1)).reachableMinutes;
    return left === undefined ? worst : Math.min(worst ?? left, left);
  }, undefined) : undefined;
  return { terms: { ...value, after, fromMinutes: from },
    summary: `${labels[sport]}: from ${from} to ${to} min in steps of up to ${maxStepMinutes} min${easierWeeks ? `, with ${easierWeeks} easier ${easierWeeks === 1 ? "week" : "weeks"}` : ""}.${
      afterLoss === undefined ? "" : ` No week to spare: losing one leaves about ${afterLoss} min.`}${latestShorter(recorded)}` };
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
  const recorded = recordedLongest(athlete, state);
  const goals = relevantGoals(athlete.goals, state.week);
  const eventWeeks = new Set(athlete.goals.flatMap(g => g.date && !g.targetOnly ? [weekOf(g.date)] : []));
  const events = goals.flatMap((goal, goalIndex) => {
    const through = goal.date ?? goal.blockThrough;
    if (!through || through < state.week) return [];
    return sports.flatMap(sport => {
      if (!goalSports(goal).includes(sport)) return [];
      const opportunities = open(sport, goal.startsOn ?? state.week, through);
      const { farthest, longest } = sportPractice(recent, sport);
      const goalDistance = demand(goal, sport);
      const afterEvent = opportunities?.flatMap(w => eventWeeks.has(addDaysISO(w.week, -7)) ? [w.week] : []);
      const beforeEvent = opportunities?.flatMap(w => eventWeeks.has(addDaysISO(w.week, 7)) ? [w.week] : []);
      // A trainer or treadmill distance says nothing about speed over a course.
      const paced = sport === "bike" || sport === "run"
        ? sportPractice(recent.filter(s => s.setting !== "indoor"), sport).farthest : farthest;
      const seconds = paced && !paced.mayBeSetSpan &&
        (paced.watch?.movingSeconds ?? (paced.minutes ? paced.minutes * 60 : 0));
      return [{
        goalIndex, through, sport, openWeeks: opportunities?.length ?? null,
        ...(opportunities?.length && { first: opportunities[0]?.week, last: opportunities.at(-1)?.week }),
        ...(afterEvent?.length && { afterEvent }), ...(beforeEvent?.length && { beforeEvent }),
        ...(goalDistance && { goalDistance }),
        farthest: farthest ? { date: farthest.date, metres: farthest.metres, effort: farthest.effort,
          setting: farthest.setting, watch: farthest.watch } : null,
        ...(goalDistance && paced?.metres && seconds && {
          atRecordedPace: { minutes: Math.round(goalDistance.metres / paced.metres * seconds / 60), from: paced.date,
            setting: paced.setting ?? "not stated" } }),
        ...(sport !== "strength" && {
          longest: longest ? { date: longest.date, minutes: longest.minutes, effort: longest.effort } : null,
          lastRecordedWeek: recorded.get(sport)?.latest ?? null,
          comparisonStart: recorded.get(sport)?.baseline ?? null,
          recentLongest: recorded.get(sport)?.recent ?? [],
        }),
      }];
    });
  });
  // A step the approved terms can no longer reach lowers where the next phase starts.
  const short = new Map<string, number>();
  const paths = carry.flatMap((phase, index) => (phase.outlook?.sports ?? []).flatMap(row => {
    if (row.sport === "strength") return [];
    const previous = carry[index - 1];
    const prior = previous?.outlook?.sports.find(s => s.sport === row.sport);
    const fallback = short.get(row.sport);
    const baseline = previous ? prior && { week: weekOf(previous.through), value: fallback ?? prior.longestMinutes }
      : recorded.get(row.sport)?.baseline;
    short.delete(row.sport);
    if (!baseline || baseline.value >= row.longestMinutes) return [];
    const weeks = open(row.sport, previous ? addDaysISO(baseline.week, 7) : stepsFrom(state, baseline), phase.through);
    if (!weeks) return [];
    const terms = phase.outlook?.bridge;
    const approvedSteps = terms?.sport === row.sport
      ? approvedMargin(athlete, state, terms, baseline.value, row.longestMinutes, phase.through, weeks) : undefined;
    const steps = approvedSteps?.includingBookings ?? approvedSteps;
    const reachable = steps?.reachableMinutes;
    if (reachable !== undefined && reachable < row.longestMinutes)
      short.set(row.sport, reachable);
    return [{ sport: row.sport, through: phase.through,
      basis: !previous ? BASELINE_BASIS
        : fallback === undefined ? "phase estimate" : "reachable after an earlier shortfall",
      lastRecordedWeek: recorded.get(row.sport)?.latest ?? null,
      ...(approvedSteps && { approvedSteps }),
      ...(row.sport === "bike" && { supportingMinutes: row.minutes - row.longestMinutes }),
      ...stressTest(weeks.map(w => w.week), baseline, row.longestMinutes) }];
  }));
  // No date or block end ahead, or no sport the app schedules: nothing here checks these.
  const unchecked = goals.flatMap((_, goalIndex) => events.some(e => e.goalIndex === goalIndex) ? [] : [goalIndex]);
  const crowded = crowdedLines(athlete, state, carry, shortSports(paths));
  return { basis: "Open weeks exclude event weeks and need a free day, not proof of capacity. Events and paths count each sport alone; crowded lists phases whose example week or build weeks don't fit together. Even steps are hypothetical. Null means unknown, external or beyond the analysis window.",
    recentSince: from, events, paths, ...(unchecked.length && { unchecked }), ...(crowded.length && { crowded }) };
}

type Paths = ReturnType<typeof seasonBrief>["paths"];

function shortfalls(paths: Paths) {
  return paths.flatMap(p => {
    const steps = p.approvedSteps?.includingBookings ?? p.approvedSteps;
    return steps?.reachableMinutes === undefined || steps.reachableMinutes >= p.toMinutes
      ? [] : [{ p, steps, reachable: steps.reachableMinutes }];
  });
}

/** Phase and sport pairs the step warning already covers. */
export const shortSports = (paths: Paths) => new Set(shortfalls(paths).map(({ p }) => `${p.sport}:${p.through}`));

/** The app's own statement of an approved step that no longer fits. It warns; the estimate stays (DC-K4). */
export function shortfallLines({ paths }: ReturnType<typeof seasonBrief>) {
  return shortfalls(paths).map(({ p, steps, reachable }) => {
    const recorded = p.basis === BASELINE_BASIS;
    const basis = recorded ? `recorded in the week of ${fullDate(p.from.week)}` : "estimated for the phase before";
    const shorter = recorded && p.lastRecordedWeek
      ? latestShorter({ baseline: p.from, latest: p.lastRecordedWeek, recent: [] }) : "";
    const lead = `${labels[p.sport]}: ${p.toMinutes} min by ${fullDate(p.through)} no longer fits the planned steps of up to ${steps.maxStepMinutes} min.`;
    // A past length is no promise when the weeks ahead have less room than it took.
    if (steps.roomMinutes !== null && steps.roomMinutes < p.from.value)
      return `${lead} ${steps.roomMinutes ? `No open week before then has room for more than ${steps.roomMinutes} min.` : "No open week is left before then."}`;
    return `${lead} From ${p.from.value} min ${basis}, about ${reachable} min fits.${shorter}`;
  });
}

/** An ongoing goal's first block that the proposed season stops short of. */
export function horizonLines(athlete: Evidence, state: Journal, phases: Plan["phases"]) {
  const end = phases.at(-1)?.through;
  if (!end) return [];
  return relevantGoals(athlete.goals, state.week).flatMap(g => !g.date && g.blockThrough && g.blockThrough > end
    ? [`${g.title}: this season ends ${fullDate(end)}, before the block ends ${fullDate(g.blockThrough)}.`] : []);
}

/** Each sport may reach its phase length alone while no dated week can hold them together. Warn with
 * what is short; one week that holds the whole example is enough (DC-K4). A stated build is also run
 * through its dated weeks beside the other sports as they start. */
export function crowdedLines(athlete: Evidence, state: Journal, phases: Plan["phases"], reported: ReadonlySet<string> = new Set()) {
  const single = athlete.allowsDoubles === false;
  const external = outside(athlete, state);
  const recorded = recordedLongest(athlete, state);
  // A week partly gone can't show whether a whole week would fit.
  let start = athlete.live && athlete.asOf > state.week ? addDaysISO(state.week, 7) : state.week;
  return phases.flatMap((phase, index) => {
    if (phase.through < start) return [];
    const from = start;
    start = addDaysISO(phase.through, 1);
    const rows = phase.outlook?.sports.filter(row => row.sessions && !external.some(p => p.sport === row.sport)) ?? [];
    if (!rows.length || daysBetweenISO(state.week, phase.through) >= 7 * analysisWeeks) return [];

    // Lower bounds for a build week: the stated sport at some length, the others no bigger than they start.
    const previous = phases[index - 1]?.outlook?.sports;
    const terms = phase.outlook?.bridge;
    const built = rows.find(row => row.sport === terms?.sport);
    const length = built && terms ? Math.max(terms.fromMinutes, recorded.get(built.sport)?.baseline.value ?? 0) : 0;
    const others = !built || built.longestMinutes <= length ? [] : rows.flatMap((row): ExampleRow[] => {
      const before = previous ? previous.find(r => r.sport === row.sport) : row;
      if (row === built || !before?.sessions) return [];
      const longest = Math.min(row.longestMinutes, before.longestMinutes,
        previous ? Infinity : recorded.get(row.sport)?.baseline.value ?? Infinity);
      const sessions = Math.min(row.sessions, before.sessions);
      const minutes = Math.max(longest, Math.min(row.minutes, before.minutes));
      return [{ ...row, sessions, minutes: Math.max(sessions, Math.min(minutes, sessions * longest)), longestMinutes: longest }];
    });
    const builtBefore = others.length ? previous ? previous.find(r => r.sport === built!.sport) : built : undefined;
    const buildRow = (longest: number): ExampleRow => {
      const sessions = Math.min(built!.sessions, builtBefore!.sessions);
      const minutes = Math.max(longest, Math.min(built!.minutes, builtBefore!.minutes) - (builtBefore!.longestMinutes - longest));
      return { ...built!, sessions, minutes: Math.max(sessions, Math.min(minutes, sessions * longest)), longestMinutes: longest };
    };
    // The steps start after the week they were approved from.
    const stepsStart = terms && addDaysISO(weekOf(terms.after), 7);

    const weeks: { spare: number; free: number; needed: number; days: boolean; alone: boolean[];
      cap: { alone: number; together: number } | undefined }[] = [];
    for (let week = weekOf(from); week <= phase.through; week = addDaysISO(week, 7)) {
      if (rows.some(row => eventWeeks(athlete, row.sport).has(week))) continue;
      const target = week === state.week ? state :
        { ...state, week, available: state.regularDays ?? state.available, accepted: null, results: [] };
      const open = target.available.filter(day => {
        const date = sessionDate(week, day);
        return date >= from && date <= phase.through && optionsForDay(athlete, target, day).length > 0;
      });
      const held = booked(athlete, week);
      // A booking stands for one workout of its sport. A stated length can't stand for a longer one,
      // and the time it doesn't cover still needs a day.
      const around = (some: ExampleRow[]) => {
        const accounted = new Map<string, number>(some.map(row => [row.sport, row.minutes]));
        for (const sport of new Set(held.map(b => b.sport))) {
          const minutes = held.filter(b => b.sport === sport).reduce((sum, b) => sum + (b.minutes ?? 0), 0);
          accounted.set(sport, Math.max(accounted.get(sport) ?? 0, minutes));
        }
        const remaining = some.flatMap(row => {
          const mine = held.filter(b => b.sport === row.sport);
          if (!mine.length) return [row];
          const taken = mine.reduce((sum, b) => sum + (b.minutes ?? 0), 0);
          const stated = mine.every(b => b.timeBasis === "stated");
          const covered = mine.some(b => b.timeBasis !== "stated" || (b.minutes ?? 0) >= row.longestMinutes);
          const owed = !covered || (stated && taken < row.minutes);
          let sessions = Math.max(row.sessions - mine.length, owed ? 1 : 0);
          if (!sessions) return [];
          const minutes = Math.max(sessions, row.minutes - taken, covered ? 0 : row.longestMinutes);
          if (!covered) sessions = Math.max(sessions, Math.ceil(minutes / row.longestMinutes));
          accounted.set(row.sport, Math.max(accounted.get(row.sport)!, taken + (owed ? minutes : 0)));
          return [{ ...row, sessions, minutes, longestMinutes: covered ? Math.ceil(minutes / sessions) : row.longestMinutes }];
        });
        const total = some.reduce((sum, row) => sum + row.minutes, 0);
        const spare = athlete.weeklyLimit === null ? Infinity
          : athlete.weeklyLimit - (weeklyTime(accounted, external, athlete.fixedMinutes).minutes - total);
        return { remaining, total, spare };
      };
      const fits = (some: ExampleRow[]) => placeable(some, open, (row, day) =>
        optionsForDay(athlete, target, day).includes(row.sport)
          ? Math.floor(sessionLimitOn(athlete.limits, row.sport, day, sessionDate(week, day)) ?? Infinity) : 0, single);
      const holds = (some: ExampleRow[]) => {
        const { remaining, total, spare } = around(some);
        return total <= spare && fits(remaining);
      };
      const whole = around(rows);
      let cap: { alone: number; together: number } | undefined;
      if (builtBefore?.sessions && week >= stepsStart!) {
        // The longest the built sport can be that week, alone and beside the others.
        const longest = (beside: ExampleRow[]) => {
          let low = length - 1, high = built!.longestMinutes;
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (holds([...beside, buildRow(mid)])) low = mid;
            else high = mid - 1;
          }
          return low < length ? 0 : low;
        };
        cap = { alone: longest([]), together: longest(others) };
      }
      weeks.push({ spare: whole.spare, free: open.length, needed: whole.remaining.reduce((sum, row) => sum + row.sessions, 0),
        days: fits(whole.remaining), alone: rows.map(row => holds([row])), cap });
    }
    if (!weeks.length) return [];
    const through = fullDate(phase.through);
    // A sport that never fits by itself is named alone, unless its approved step already says so.
    const never = rows.filter((_, i) => !weeks.some(w => w.alone[i]));
    if (never.length) return never.filter(row => !reported.has(`${row.sport}:${phase.through}`))
      .map(row => `${labels[row.sport]}: the example week through ${through} doesn't fit around your days, limits and other training.`);
    if (rows.length < 2) return [];
    const lines: string[] = [];
    const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
    const names = rows.map(row => labels[row.sport]).join(" and ");
    if (!weeks.some(w => w.days && minutes <= w.spare)) {
      const spare = Math.max(...weeks.map(w => w.spare));
      const reason = spare < minutes
        ? `It needs ${minutes} min; the ${athlete.weeklyLimit}-minute weekly limit leaves at most ${Math.max(0, spare)} min beside booked and other training.`
        : single && weeks.every(w => w.needed > w.free)
          ? `It needs ${Math.min(...weeks.map(w => w.needed))} separate days; no week before then has that many free.`
          : "No week before then has both the time and the days for it.";
      lines.push(`${names}: the example week through ${through} doesn't fit together. ${reason}`);
    }
    const caps = weeks.flatMap(w => w.cap ? [w.cap] : []);
    if (!caps.length || reported.has(`${built!.sport}:${phase.through}`)) return lines;
    const elapsed = Math.max(0, Math.floor(daysBetweenISO(stepsStart!, state.week) / 7));
    const reach = (by: "alone" | "together") => progressionMargin(terms!, length, built!.longestMinutes,
      caps.map(c => c[by]), elapsed).reachableMinutes;
    const together = reach("together");
    // What the sport can't reach by itself is its own step warning.
    if (together !== undefined && reach("alone") === undefined) {
      const unstated = rows.filter(row => row !== built
        && row.longestMinutes > (previous?.find(r => r.sport === row.sport)?.longestMinutes
          ?? recorded.get(row.sport)?.baseline.value ?? Infinity));
      lines.push(`${names}: together, the ${labels[built!.sport]} steps reach about ${together} min by ${through}, not ${built!.longestMinutes}.${
        unstated.length ? ` ${unstated.map(row => labels[row.sport]).join(" and ")} has no stated steps, so that rise is unchecked.` : ""}`);
    }
    return lines;
  });
}
