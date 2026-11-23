import { z } from "zod";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { CoachContextInput } from "./context";

const rows = z.array(z.record(z.string(), z.unknown()));
type Row = Record<string, unknown>;
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const count = (row: Row, key: string) => (typeof row[key] === "number" ? (row[key] as number) : 0);
const day = (value: string) => value.slice(0, 10);

/** The number of rows the export once capped each table at. */
export const EXPORT_ROW_CAP = 1000;

/**
 * The two-a-days setting in force: the choice made on the active programs, falling back to the
 * profile's older setting, which has no screen of its own any more. Null when neither is recorded.
 * A program built in the program builder has no such choice; it counts as two-a-days when it holds
 * a day with two sessions.
 */
export function twoADaysSetting(raw: Record<string, unknown>): boolean | null {
  const blocks = rows.parse(raw["training_blocks"] ?? []).filter((block) => block.status === "active" && block.deleted_at == null);
  const planned = rows.parse(raw["planned_sessions"] ?? []);
  const chosen = blocks.flatMap((block) => {
    if (block.program_id !== "authored") return typeof block.allows_two_a_days === "boolean" ? [block.allows_two_a_days] : [];
    return planned.some((row) => row.block_id === block.id && (row.slot === "am" || row.slot === "pm")) ? [true] : [];
  });
  if (chosen.length > 0) return chosen.some(Boolean);
  const profile = z.record(z.string(), z.unknown()).parse(raw["profile"] ?? {});
  return typeof profile.allows_two_a_days === "boolean" ? profile.allows_two_a_days : null;
}

/**
 * Turns a parsed personal export into the coach's context input. Pure: it reads only what the
 * export holds and never invents a missing section as empty-and-fine. With `garmin`, the athlete's
 * Garmin days count towards how recent their readiness data is.
 */
export function contextInputFromExport(raw: Record<string, unknown>, options: { garmin?: boolean } = {}): CoachContextInput {
  const table = (name: string) => rows.parse(raw[name] ?? []);
  const profile = z.record(z.string(), z.unknown()).parse(raw.profile ?? {});
  const today = day(z.string().parse(raw.exported_at));

  const blocks = table("training_blocks").filter((block) => block.status === "active" && block.deleted_at == null);
  const activeIds = new Set(blocks.map((block) => text(block, "id")));
  const monday = new Map(blocks.map((block) => [text(block, "id"), mondayOfYmd(text(block, "started_on")!)]));
  const programs = blocks.map((block) => ({
    endsOn: addDaysToYmd(monday.get(text(block, "id"))!, count(block, "weeks") * 7 - 1),
  }));
  const upcoming = table("planned_sessions")
    .filter((row) => activeIds.has(text(row, "block_id")) && row.role !== "rest")
    .map((row) => ({
      date: addDaysToYmd(monday.get(text(row, "block_id"))!, count(row, "week_index") * 7 + count(row, "day_index")),
      completed: row.completed_session_id != null,
      skipped: row.skipped_at != null,
    }));

  // Sessions linked to Strava are left out: Strava's API policy bars using that data, or counts derived from it, in an AI application.
  const sessions = table("sessions").filter((row) => row.deleted_at == null && row.strava_activity_id == null).map((row) => ({
    id: text(row, "id")!, date: day(text(row, "performed_at")!), completed: row.completed_at != null,
  }));
  const setLogs = table("set_logs");
  const withWork = new Set([...setLogs, ...table("cardio_logs")].map((row) => text(row, "session_id")!));
  const wellness = table("wellness").map((row) => text(row, "date")).filter((value): value is string => value !== null).sort();
  const garminDays = options.garmin
    ? table("garmin_daily_health").map((row) => text(row, "day")).filter((value): value is string => value !== null && value <= today).sort()
    : [];
  const readinessDates = [...wellness, ...garminDays].sort();
  const intake = profile.intake;

  return {
    today,
    profile: {
      trainingDaysPerWeek: typeof profile.training_days_per_week === "number" ? profile.training_days_per_week : null,
      allowsTwoADays: twoADaysSetting(raw),
    },
    limitations: { read: "ok", active: table("limitations").filter((row) => row.resolved_at == null).length },
    goals: {
      priorityEvents: table("priority_events").length,
      seasons: table("training_seasons").length,
      unstructuredNotes: Boolean(text(profile, "training_notes")) ||
        (intake !== null && typeof intake === "object" && Object.keys(intake).length > 0),
    },
    programs,
    upcoming,
    sessions,
    sessionsWithLoggedWork: withWork,
    loggedRows: setLogs.length,
    rowCap: EXPORT_ROW_CAP,
    swim: { plans: table("swim_plans").length },
    readiness: { latestDate: readinessDates.at(-1) ?? null },
  };
}
