import { addDaysISO, daysBetweenISO } from "../../../packages/domain/src/swimming";
import { labels, linkedWorkout, observations, sessionDate, weekOf, workoutLink, type Evidence, type Journal, type Plan, type RecordedSet, type Session } from "./training";
import { liftDose } from "./strength";
import { clock } from "./execution";

export const distance = (metres: number) => metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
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

/** Like the native calendar, show an issued swim instead of an overlapping prescription.
 * Retain matched results and the original approval for review. */
export function scheduledSessions(athlete: Evidence, state: Journal, week: string, items: Session[]) {
  if (!athlete.live) return items;
  const pool = new Set(athlete.bookings.filter(b => b.sport === "swim").map(b => b.date));
  return items.filter(item => item.sport !== "swim" || workoutLink(state, item) || !pool.has(sessionDate(week, item.day)));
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
    `${fullDate(date)} · ${sport} · ${item.minutes} min`,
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
export function goalDetails({ title, statedPriority, statedExpectedMinutes: minutes, eventRecord: event }: Evidence["goals"][number]) {
  const priority = statedPriority ?? event?.priority;
  const priorities = statedPriority && event?.priority && statedPriority !== event.priority
    ? `${priorityLabels[statedPriority]} in Coach · ${priorityLabels[event.priority]} in Events` : priority && priorityLabels[priority];
  const expected = minutes && duration(minutes);
  const lifts = event?.targetLiftsKg;
  const heading = ` ${title.toLowerCase()} `;
  const targets = [
    event?.targetDistanceKm && `${event.targetDistanceKm} km`, event?.targetTime,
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
