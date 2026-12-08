import type { Day } from "./plan-eval";
import { readParts } from "./session-parts";
import type { LayoutSession } from "./week-layout";

/** Where a session of an accepted week is found afterwards: on the athlete's schedule, or only on the week's card. */
export type Place = "schedule" | "card";

/** What the schedule holds of one day of an accepted week, and how much of a session's title it keeps: the limits `weekToRows` writes by. */
export const SCHEDULE_DAY_LIMIT = 2;
export const SCHEDULE_TITLE_CHARS = 100;

/** The title a session has on the schedule. */
export const scheduleTitle = (session: Pick<LayoutSession, "title" | "modality">, day: Day): string =>
  session.title.trim().slice(0, SCHEDULE_TITLE_CHARS) || `${day} ${session.modality}`;

/**
 * Where each session of a day goes when its week is accepted, worked out the way `weekToRows` writes them: a swim the swimming plan sets is on the schedule with the plan, a run someone else sets gets a place on its day, a session with
 * exercises or a ride's cardio part is written, and the rest (a run, a ride or a mobility session with steps, a swim of the coach's, a day that has gone) is only on the card. A day holds at most `SCHEDULE_DAY_LIMIT` written sessions.
 */
export function placesOfDay(sessions: readonly LayoutSession[], date: string, today: string): Place[] {
  let written = 0;
  return sessions.map((session) => {
    if (session.setBy === "swim_plan") return "schedule";
    const read = readParts(session.parts);
    const writable = session.held === true
      ? session.modality === "run" && date >= today
      : session.modality !== "swim" && date >= today && read.problems.length === 0 && read.parts.length > 0;
    if (!writable || written >= SCHEDULE_DAY_LIMIT) return "card";
    written++;
    return "schedule";
  });
}
