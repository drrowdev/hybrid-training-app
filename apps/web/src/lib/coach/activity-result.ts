import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { activityIdOf } from "./effort-ask";
import { localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, garminModality, isLeftOut, type GarminModality, type WatchRule } from "./garmin-modality";

type Row = Record<string, unknown>;
const sport = z.enum(["run", "bike", "swim", "row", "strength", "walk", "hyrox", "other"]);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const duration = z.string().regex(/^\d{1,3}(?::[0-5]\d){1,2}(?:\.\d{1,3})?$/);
const label = z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/);
const selection = z.object({
  date: z.string().date(), recordedAs: sport, time: clock.optional(),
  modality: sport, title: label, competition: z.boolean(), finish: duration.optional(),
  details: z.array(z.object({ label, value: label })).max(32).default([]),
  splits: z.array(z.object({ label, time: duration })).max(100).default([]),
});
export const activityResult = selection.extend({
  reportedOn: z.string().date().optional(),
  kind: z.literal("activity-result"), activityId: z.string().regex(/^\d{1,20}$/),
  startedAt: z.string().datetime(), time: clock, recordedSeconds: z.number().positive(), originalSport: label,
});
export type ActivityResult = z.infer<typeof activityResult>;

export const activityLabels: Record<GarminModality, string> = {
  run: "Run", bike: "Cycling", swim: "Swimming", row: "Rowing", strength: "Strength",
  walk: "Walk", hyrox: "HYROX", other: "Other", class: "Class",
};

export function resultsOf(intake: Row): ActivityResult[] {
  return Array.isArray(intake.activityResults) ? intake.activityResults.flatMap((entry) => {
    const parsed = activityResult.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }) : [];
}

const secondsOf = (time: string) => time.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
const TIMING = /(?<![\d:])\d{1,3}:\d{2}(?::\d{2})?(?:\.\d{1,3})?(?![\d:])/g;
const RECORDING_TOLERANCE_SECONDS = 60;

/** Re-read the recording on confirmation. Never ask the interpreter for an activity ID. */
export function recordings(raw: Row, rules: readonly WatchRule[], from: string) {
  const zone = profileTimeZone(raw);
  const cutoff = Date.parse(String(raw.exported_at));
  const format = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const earliest = Date.parse(addDaysToYmd(from, -1));
  return (Array.isArray(raw.garmin_activities) ? raw.garmin_activities : []).flatMap((row: Row) => {
    if (!row || typeof row.sport !== "string" || typeof row.started_at !== "string" || typeof row.duration_s !== "number" || !(row.duration_s > 0)) return [];
    const activityId = activityIdOf(row);
    const start = Date.parse(row.started_at);
    if (!activityId || !(start <= cutoff) || start < earliest || isLeftOut(row.sport, row.started_at, rules, zone)) return [];
    const date = localDate(row.started_at, zone);
    if (date < from) return [];
    return [{ activityId, startedAt: new Date(start).toISOString(), time: format.format(start), date,
      originalSport: row.sport, recordedAs: garminModality(row.sport), recordedSeconds: row.duration_s,
      modality: classifyActivity(row.sport, row.started_at, rules, zone, activityId) }];
  });
}

export function matchesRecording(result: ActivityResult, activities: ReturnType<typeof recordings>) {
  const matches = activities.filter(row => row.activityId === result.activityId);
  const current = matches[0];
  return matches.length === 1 && !!current && current.startedAt === result.startedAt && current.originalSport === result.originalSport &&
    current.date === result.date && current.time === result.time && current.recordedSeconds === result.recordedSeconds;
}

// A results table can be mistaken for a list of exercises. Never turn a
// competing interpretation into another workout without resolving the overlap.
export function possibleRecordedResult(text: string, recordings: readonly { recordedSeconds: number }[]) {
  if (!recordings.length) return false;
  const times = (text.match(TIMING) ?? []).filter((time) => duration.safeParse(time).success);
  if (times.length < 3) return false;
  if (times.some((time) => recordings.some(({ recordedSeconds }) =>
    Math.abs(recordedSeconds - secondsOf(time)) <= RECORDING_TOLERANCE_SECONDS))) return true;
  // A finish can include transitions or pauses omitted from the watch recording.
  const rows = text.split(/\r?\n/).filter((line) => /^.+:\s+\d{1,3}:[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?\s*$/.test(line));
  return rows.length >= 3;
}

/** Each result comes from the athlete's words, never from a generated workout or the watch's moving time. */
export function resolveActivity(value: unknown, raw: Row, rules: readonly WatchRule[], words: readonly string[]): ActivityResult | string {
  const parsed = selection.safeParse(value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null)) : value);
  if (!parsed.success) return "Which Garmin activity should I update? Include the date, sport and start time.";
  const result = parsed.data;
  const matches = recordings(raw, rules, result.date).filter((entry) => entry.date === result.date
    && (entry.recordedAs === result.recordedAs || entry.modality === result.recordedAs));
  const selected = matches.filter((entry) => !result.time || entry.time === result.time);
  const one = selected[0];
  if (!one) return "I couldn’t find that Garmin activity. Check the date, sport and start time.";
  if (selected.length !== 1 || (matches.length > 1 && !words.at(-1)?.split(/\r?\n/).some((line) =>
    line.match(TIMING)?.includes(one.time) && !result.splits.some((split) => line.toLowerCase().includes(split.label.toLowerCase()) && line.includes(split.time))))) {
    return `Which Garmin activity was it? Give the start time: ${matches.map((entry) => entry.time).join(", ")}.`;
  }
  const report = words.findLast((word) => word.toLowerCase().includes(result.title.toLowerCase()));
  if (!report) return "What name should I use for this activity?";
  const lines = report.toLowerCase().split(/\r?\n/);
  const pair = (name: string, value: string, from: number) => lines.findIndex((line, i) => {
    const trimmed = line.trim();
    return i >= from && trimmed.startsWith(name.toLowerCase()) &&
      trimmed.slice(name.length).replace(/^[\s:–—-]+/, "") === value.toLowerCase();
  });
  if ((result.finish && !report.match(TIMING)?.includes(result.finish)) || result.details.some((entry) => pair(entry.label, entry.value, 0) < 0)) {
    return "I couldn’t match the result to your message. Please send the event name and result again.";
  }
  let from = 0;
  for (const split of result.splits) {
    const at = pair(split.label, split.time, from);
    if (at < 0) return "I couldn’t verify the split order. Send each split on its own line.";
    from = at + 1;
  }
  // A pasted results table is already ordered. Never silently drop a station
  // or a transition just because it isn't in the exercise catalogue.
  const unmatched = lines.some((line) => {
    const time = line.match(TIMING)?.at(-1);
    if (!time || !line.trimEnd().endsWith(time) || time === result.finish || !duration.safeParse(time).success) return false;
    const prefix = line.slice(0, line.lastIndexOf(time)).trim();
    if (!prefix.endsWith(":")) return false;
    const name = prefix.slice(0, -1).trim();
    return !result.splits.some((split) => split.label.toLowerCase() === name && split.time === time)
      && !result.details.some((detail) => detail.label.toLowerCase() === name && detail.value === time);
  });
  if (unmatched) return "Some times didn’t match the result. Please resend the full list of splits and totals.";
  const bound = activityResult.safeParse({ ...result, kind: "activity-result", time: one.time, activityId: one.activityId, originalSport: one.originalSport,
    recordedAs: one.recordedAs, startedAt: one.startedAt, recordedSeconds: one.recordedSeconds });
  return bound.success ? bound.data : "I couldn’t verify that Garmin activity. Check the recording and try again.";
}

export function resultEvidence(result: ActivityResult) {
  const { date, title, modality, competition, finish, details, splits } = result;
  const sum = Math.round(splits.reduce((n, split) => n + secondsOf(split.time), 0) * 1000) / 1000;
  return { date, title, modality, competition, basis: "stated", ...(finish ? { finish, finishSeconds: secondsOf(finish) } : {}),
    details, splits: splits.map((split) => ({ ...split, seconds: secondsOf(split.time) })),
    ...(splits.length ? { splitSumSeconds: sum } : {}) };
}
