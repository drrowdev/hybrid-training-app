/**
 * Where a weekly note says the watch's record ended. One place owns the words of the line a note keeps for a week the record does not cover, and the reading of the day back out of them,
 * so that a note kept before it carried the day itself (`StoredNote.recordEnds`) is read the same way as one that does.
 */

const OPEN = "Week of ";
const MIDDLE = ": the watch's record ends on ";
const CLOSE = ", so what they did in it is not known.";

const YMD = "\\d{4}-\\d{2}-\\d{2}";
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LINE = new RegExp(`^${literal(OPEN)}${YMD}${literal(MIDDLE)}(${YMD})${literal(CLOSE)}$`);
const DAY = new RegExp(`^${YMD}$`);

/** The line a note keeps for a week that starts on `weekStart` and that the record, which ends on `recordEnds`, does not cover. */
export const unseenWeekLine = (weekStart: string, recordEnds: string): string => `${OPEN}${weekStart}${MIDDLE}${recordEnds}${CLOSE}`;

/** A day as `YYYY-MM-DD`, which is how the note keeps the day the record ends. */
export const isRecordDay = (value: unknown): value is string => typeof value === "string" && DAY.test(value);

/**
 * The day the watch's record ended when the note was written, or null when it did not say. A note written with the day has it; one kept before that has it only in the lines it kept for the weeks the record did not cover.
 * When more than one line names a day, the latest.
 */
export function recordEndsOf(note: { recordEnds?: unknown; lived: readonly string[] }): string | null {
  if (isRecordDay(note.recordEnds)) return note.recordEnds;
  let latest: string | null = null;
  for (const line of note.lived) {
    const day = LINE.exec(line)?.[1];
    if (day !== undefined && (latest === null || day > latest)) latest = day;
  }
  return latest;
}
