import { addDaysISO, daysBetweenISO } from "../../../packages/domain/src/swimming";
import { booked, labels, linkedWorkout, observations, outside, possibleRecords, sessionDate, skipped, weeklyTime, weekOf, withTimes, workoutLink, type Evidence, type Journal, type Plan, type RecordedSet, type Session } from "./training";
import { liftDose } from "./strength";
import { clock } from "./execution";
import type { Live } from "./live";

export const distance = (metres: number, sport?: string) => metres >= 1000 && sport !== "swim" ? `${metres / 1000} km` : `${metres} m`;
export const goalDistance = (km: number, sport: string) => sport === "swim" ? distance(Number((km * 1000).toPrecision(12)), sport) : `${km} km`;
export function goalTitle({ title, sport, distanceKm }: Evidence["goals"][number]) {
  if (sport !== "swim" || !distanceKm) return title;
  const suffix = ` — ${distanceKm} km`;
  return title.endsWith(suffix) ? `${title.slice(0, -suffix.length)} — ${goalDistance(distanceKm, sport)}` : title;
}
export function duration(minutes: number, estimated = false) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${estimated ? "~" : ""}${!hours ? `${minutes} min` : rest ? `${hours} h ${rest} min` : `${hours} h`}`;
}

export const setDetails = (set: RecordedSet) => [
  set.reps !== undefined && `${set.reps} reps`, set.kg !== undefined && `${set.kg} kg`,
  set.seconds !== undefined && `${set.seconds} s`, set.metres !== undefined && distance(set.metres),
  set.rpe !== undefined && `RPE ${set.rpe}`,
].filter(Boolean).join(" · ");

export const stamp = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export const fullDate = (iso: string) => `${stamp(iso)} ${iso.slice(0, 4)}`;
export const dateRange = (start: string, end: string) => {
  if (start === end) return fullDate(end);
  const from = start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(-2))
    : start.slice(0, 4) === end.slice(0, 4) ? stamp(start) : fullDate(start);
  return `${from}–${fullDate(end)}`;
};

export function seasonTimeline(plan: Plan, preview: Journal, athlete: Evidence) {
  const goals = athlete.goals.toSorted(byGoalDate);
  const anchor = athlete.asOf >= preview.week && athlete.asOf <= sessionDate(preview.week, "Sun") ? athlete.asOf : preview.week;
  const first = plan.phases[0]!;
  let start = preview.week;
  for (const week of preview.archive.toReversed()) {
    const index = week.plan.phases.findIndex(p => p.through === first.through && p.focus === first.focus);
    if (index < 0) break;
    const preceding = week.plan.phases[index - 1];
    start = preceding ? addDaysISO(preceding.through, 1) : week.week;
    if (preceding) break;
  }
  return plan.phases.map((phase, i) => {
    const prior = plan.phases[i - 1];
    const from = prior ? addDaysISO(prior.through, 1) : start <= phase.through ? start : undefined;
    const featured = (!prior || prior.through < anchor) && phase.through >= anchor;
    const weekNumber = (date: string) => 1 + daysBetweenISO(weekOf(from ?? anchor), weekOf(date)) / 7;
    const position = featured && from ? `Week ${weekNumber(anchor)} of ${weekNumber(phase.through)}` : undefined;
    return { phase, from, featured, position, goals: goals.filter(g => {
      const end = g.date ?? g.blockThrough;
      return end && (!prior || end > prior.through) && end <= phase.through && (!from || end >= from);
    }) };
  });
}
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
export const sportName = (sport: string) => Object.entries(labels).find(([key]) => key === sport)?.[1] ?? capital(sport.replaceAll("_", " "));

export function visiblePrescription(sport: string | undefined, date: string, started: boolean, pool: ReadonlySet<string>) {
  return started || sport !== "swim" || !pool.has(date);
}

type Booking = Evidence["bookings"][number];
export type NativeSwim = NonNullable<Live["nativeSwims"]>[number];
type Log = Evidence["history"][number];
export type WeekEntry = {
  date: string; sport: string; title: string; minutes: number | null;
  item?: Session; booking?: Booking; actual?: Log | undefined; missed?: boolean;
};

/** A date can establish a pool reservation but never a completed workout.
 * Only a unique source link consumes a log. Extra logs count toward time,
 * not toward the number of prescriptions completed. */
export function weeklyView(recorded: Evidence, state: Journal, week: string, items: Session[], swims: NativeSwim[] = []) {
  const athlete = withTimes(recorded, state);
  const logs = observations(athlete, week);
  const remaining = new Set(logs);
  const entries: WeekEntry[] = [];
  const fixed = booked(athlete, week);
  for (const booking of fixed) entries.push({ ...booking, booking });
  for (const booking of swims) {
    if (weekOf(booking.date) !== week || (booking.id && fixed.some(b => b.id === booking.id))) continue;
    const matches = booking.status === "completed" && booking.ref
      ? logs.filter(w => w.sport === booking.sport && w.refs?.includes(booking.ref!)) : [];
    const actual = matches.length === 1 ? matches[0] : undefined;
    if (actual && !remaining.delete(actual)) continue;
    entries.push({ ...booking, booking, actual, missed: booking.status === "skipped" });
  }
  const pool = new Set(entries.filter(e => e.sport === "swim" && !e.missed).map(e => e.date));
  for (const item of items) {
    const date = sessionDate(week, item.day);
    const actual = linkedWorkout(athlete, state, week, item);
    const same = actual && entries.find(e => e.booking && e.actual === actual);
    if (same) {
      same.item = item;
      continue;
    }
    if (athlete.live && !visiblePrescription(item.sport, date, !!workoutLink(state, item), pool)) continue;
    if (actual) remaining.delete(actual);
    entries.push({ date, sport: item.sport, title: item.title, minutes: item.minutes, item, actual, missed: !!skipped(state, item) });
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  const extra = [...remaining];
  const accounted = new Map<string, number>();
  // A log that may be a planned workout already accounts for its time.
  const upcoming = entries.filter(e => !e.missed && !e.actual && e.date >= athlete.asOf &&
    !(athlete.live && e.item && !e.booking && possibleRecords(athlete, state, week, e.item).length));
  const work = [...logs, ...upcoming];
  for (const w of work) accounted.set(w.sport, (accounted.get(w.sport) ?? 0) + (w.minutes ?? 0));
  const external = outside(athlete, state);
  const budget = weeklyTime(accounted, external, athlete.fixedMinutes);
  const estimated = logs.some(w => w.mayBeSetSpan) || upcoming.some(w => w.booking && w.minutes && w.booking.timeBasis !== "stated");
  const unknown = work.some(w => w.minutes === null) || external.some(e => e.minutes === null);
  const logged = logs.reduce((sum, w) => sum + (w.minutes ?? 0), 0);
  const time = `${duration(budget.minutes, estimated)}${unknown ? " + untimed" : ""}`;
  // A planned time counts toward the week but is never shown as what was logged.
  const shown = withTimes(recorded, state, false).history;
  const recordedAs = new Map(athlete.history.map((log, i) => [log, shown[i]!]));
  const show = (log: typeof logs[number]) => recordedAs.get(log) ?? log;
  return {
    entries: entries.map(e => e.actual ? { ...e, actual: show(e.actual) } : e), extra: extra.map(show), logs: logs.map(show),
    ...budget, estimated, unknown, logged, time,
    overrun: athlete.weeklyLimit !== null && logged > athlete.weeklyLimit,
    sessions: entries.flatMap(e => e.item && !e.booking ? [e.item] : []),
    completed: entries.filter(e => e.actual).length,
  };
}

export function unmatchedWorkouts(athlete: Evidence, state: Journal, week: string, items: Session[]) {
  const matched = new Set(items.map(s => linkedWorkout(athlete, state, week, s)));
  return observations(athlete, week).filter(work => !matched.has(work));
}

export function workoutSteps(item: Session) {
  let elapsed = 0;
  return item.steps.map((step, i) => {
    const minutes = item.stepMinutes?.[i];
    if (!minutes) return { step, range: undefined };
    const from = elapsed;
    elapsed += minutes * 60;
    return { step, range: `${clock(from)}–${clock(elapsed)}` };
  });
}

export function workoutInstructions(date: string, item: Session) {
  const sport = labels[item.sport];
  return [
    `${fullDate(date)} · ${sport} · ${duration(item.minutes)}`,
    item.title !== sport && item.title,
    item.purpose,
    item.lifts?.map(l => `${l.exercise}: ${liftDose(l)} · ${l.kg} kg`).join("\n"),
    workoutSteps(item).map(({ step, range }, i) => range ? `${range} · ${step}` : `${i + 1}. ${step}`).join("\n"),
  ].filter(Boolean).join("\n\n");
}

function period(from?: string, until?: string) {
  if (from && until) return from === until ? fullDate(from) : `${fullDate(from)} – ${fullDate(until)}`;
  return from ? `From ${fullDate(from)}` : until ? `Until ${fullDate(until)}` : "";
}

export function byGoalDate(a: Evidence["goals"][number], b: Evidence["goals"][number]) {
  const first = (g: typeof a) => g.startsOn ?? g.date ?? g.blockThrough ?? "undated";
  return first(a).localeCompare(first(b));
}

export function goalDates({ date, startsOn, blockThrough, targetOnly }: Evidence["goals"][number]) {
  if (blockThrough) return `Fitness block ${startsOn ? period(startsOn, blockThrough) : `to ${fullDate(blockThrough)}`}`;
  const end = date ? `${targetOnly ? "Target" : "Event"} ${fullDate(date)}` : startsOn ? "" : "No date";
  return [period(startsOn), end].filter(Boolean).join(" · ");
}

export const priorityLabels = { A: "Main goal", B: "Secondary goal", C: "Participation" };
export function goalDetails(goal: Evidence["goals"][number]) {
  const { sport, statedPriority, statedExpectedMinutes: minutes, eventRecord: event } = goal;
  const priority = statedPriority ?? event?.priority;
  const priorities = statedPriority && event?.priority && statedPriority !== event.priority
    ? `${priorityLabels[statedPriority]} in Coach · ${priorityLabels[event.priority]} in Events` : priority && priorityLabels[priority];
  const expected = minutes && duration(minutes);
  const lifts = event?.targetLiftsKg;
  const heading = ` ${goalTitle(goal).toLowerCase()} `;
  const targets = [
    event?.targetDistanceKm && goalDistance(event.targetDistanceKm, sport), event?.targetTime,
    event?.paceSecPerKm && `${clock(event.paceSecPerKm)}/km`, event?.avgPowerW && `${event.avgPowerW} W`,
    event?.targetTotalKg && `${event.targetTotalKg} kg total`, lifts?.squat && `Squat ${lifts.squat} kg`,
    lifts?.bench && `Bench ${lifts.bench} kg`, lifts?.deadlift && `Deadlift ${lifts.deadlift} kg`,
  ].filter(value => typeof value === "string" && !heading.includes(` ${value.toLowerCase()} `)).join(" · ");
  return [[priorities, expected && `Expected time ${expected}`].filter(Boolean).join(" · "), targets && `Target: ${targets}`].filter(Boolean);
}

export const limitText = ({ modality, maxMinutes, days, from, until }: Evidence["limits"][number]) =>
  [capital(sportName(modality)), `up to ${maxMinutes} min`, days?.join(", "), period(from, until)].filter(Boolean).join(" · ");

export const absenceText = ({ modality, from, until }: Evidence["absences"][number]) =>
  `${modality ? capital(sportName(modality)) : "All training"} · ${period(from, until)}`;
