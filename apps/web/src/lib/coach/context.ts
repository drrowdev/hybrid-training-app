import { addDaysISO } from "@hta/domain";
import { activeMemory, type MemoryLedger } from "./memory";

export type Fact<T> =
  | { status: "known"; value: T }
  | { status: "unverified"; value: T; why: string }
  | { status: "missing"; why: string };

export type CoachContextInput = {
  today: string;
  profile: { trainingDaysPerWeek: number | null; allowsTwoADays: boolean | null };
  limitations: { read: "ok" | "error"; active: number };
  goals: { priorityEvents: number; seasons: number; unstructuredNotes: boolean };
  programs: { endsOn: string }[];
  upcoming: { date: string; completed: boolean; skipped: boolean }[];
  sessions: { id: string; date: string; completed: boolean }[];
  sessionsWithLoggedWork: ReadonlySet<string>;
  loggedRows: number;
  rowCap: number;
  swim: { plans: number };
  readiness: { latestDate: string | null };
};

/** What the question blocks: a safety-dependent change, a real prescription, or only plan quality. */
export type CoachQuestion = {
  code:
    | "limitations_unreadable" | "confirm_limitations" | "set_goal" | "next_block"
    | "swim_setup" | "history_incomplete" | "readiness_stale";
  blocks: "safety" | "prescription" | "quality";
};

/** How long the athlete's own report that nothing restricts them stands as the confirmation of their limitations. */
export const NO_RESTRICTIONS_REPORT_DAYS = 30;
const RECENT_DAYS = 28;
const READINESS_MAX_AGE_DAYS = 14;
const NEXT_BLOCK_HORIZON_DAYS = 14;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The latest dated statement of one kind from the athlete: `restricted` and `allowsTwoADays` are read from these. */
function latestStated(memory: MemoryLedger, today: string, topic: string): Record<string, unknown> | null {
  const entries = activeMemory(memory, today, topic).filter((entry) => entry.source === "athlete" && entry.data !== null && typeof entry.data === "object");
  const dated = entries.map((entry) => entry.data as Record<string, unknown>).sort((a, b) => String(a["reportedOn"] ?? "").localeCompare(String(b["reportedOn"] ?? "")));
  return dated.at(-1) ?? null;
}

/** Whether the athlete says two sessions in a day are fine; what they said beats a value left on a program, which is not their choice. */
export function statedTwoADays(memory: MemoryLedger, today: string): boolean | null {
  const value = latestStated(memory, today, "schedule")?.["allowsTwoADays"];
  return typeof value === "boolean" ? value : null;
}

/**
 * What the athlete has said counts: goals and swimming they stated in memory are known to the coach even
 * when the app holds no structured record, though they stay marked as not recorded. Limitations are
 * different: the app's own engine reads its records, so a stated limitation does not replace one.
 */
export function assembleCoachContext(input: CoachContextInput, memory: MemoryLedger = []) {
  const { today } = input;
  const stated = (...topics: string[]) => topics.flatMap((topic) => activeMemory(memory, today, topic)).filter((entry) => entry.source === "athlete");
  const statedGoals = stated("goal", "race");
  const statedSwim = stated("swim");
  const since = addDaysISO(today, -RECENT_DAYS);
  const recent = input.sessions.filter((entry) => entry.completed && entry.date > since && entry.date <= today);
  const unlinked = recent.filter((entry) => !input.sessionsWithLoggedWork.has(entry.id)).length;
  // An export made before it was paged stopped at exactly the cap; a longer history is complete.
  const possiblyTruncated = input.loggedRows === input.rowCap;

  // Their own recent report that nothing restricts them is the confirmation of an empty record; an older one is asked for again.
  const report = latestStated(memory, today, "limitation_status");
  const reportedOn = typeof report?.["reportedOn"] === "string" ? (report["reportedOn"] as string) : null;
  const confirmedFree = report?.["restricted"] === false && reportedOn !== null && reportedOn <= today && daysBetween(reportedOn, today) <= NO_RESTRICTIONS_REPORT_DAYS;
  const limitations: Fact<{ active: number }> = input.limitations.read === "error"
    ? { status: "missing", why: "read_failed" }
    : input.limitations.active > 0
      ? { status: "known", value: { active: input.limitations.active } }
      : confirmedFree
        ? { status: "known", value: { active: 0 } }
        : { status: "unverified", value: { active: 0 }, why: "none_recorded_not_confirmed" };

  const hasStructuredGoal = input.goals.priorityEvents + input.goals.seasons > 0;
  const goals: Fact<{ events: number; seasons: number }> = hasStructuredGoal
    ? { status: "known", value: { events: input.goals.priorityEvents, seasons: input.goals.seasons } }
    : statedGoals.length > 0
      ? { status: "unverified", value: { events: activeMemory(memory, today, "race").length, seasons: 0 }, why: "stated_not_recorded" }
      : input.goals.unstructuredNotes
        ? { status: "unverified", value: { events: 0, seasons: 0 }, why: "free_text_only" }
        : { status: "missing", why: "none_recorded" };

  const endsOn = input.programs.map((entry) => entry.endsOn).sort().at(-1) ?? null;
  const daysUntilEnd = endsOn === null ? null : daysBetween(today, endsOn);
  const horizon = addDaysISO(today, NEXT_BLOCK_HORIZON_DAYS);
  const schedule: Fact<{
    daysPerWeek: number | null; twoADays: boolean | null; daysUntilProgramEnds: number | null; upcomingWorkouts: number;
  }> = input.profile.trainingDaysPerWeek === null
    ? { status: "missing", why: "training_days_not_set" }
    : { status: "known", value: {
      daysPerWeek: input.profile.trainingDaysPerWeek, twoADays: statedTwoADays(memory, today) ?? input.profile.allowsTwoADays,
      daysUntilProgramEnds: daysUntilEnd,
      upcomingWorkouts: input.upcoming.filter((entry) =>
        !entry.completed && !entry.skipped && entry.date >= today && entry.date <= horizon).length,
    } };

  const historyValue = { completedLast28Days: recent.length, completedWithoutLoggedWork: unlinked, loggedRows: input.loggedRows };
  const history: Fact<typeof historyValue> = unlinked > 0 || possiblyTruncated
    ? { status: "unverified", value: historyValue, why: unlinked > 0 ? "completed_sessions_without_rows" : "row_cap_reached" }
    : { status: "known", value: historyValue };

  const swim: Fact<{ plans: number }> = input.swim.plans > 0
    ? { status: "known", value: { plans: input.swim.plans } }
    : statedSwim.length > 0
      ? { status: "unverified", value: { plans: 0 }, why: "stated_not_recorded" }
      : { status: "missing", why: "no_setup_or_history" };

  const latest = input.readiness.latestDate;
  const readiness: Fact<{ daysSinceLatest: number }> = latest === null
    ? { status: "missing", why: "none_recorded" }
    : daysBetween(latest, today) > READINESS_MAX_AGE_DAYS
      ? { status: "unverified", value: { daysSinceLatest: daysBetween(latest, today) }, why: "stale" }
      : { status: "known", value: { daysSinceLatest: daysBetween(latest, today) } };

  const questions: CoachQuestion[] = [];
  if (limitations.status === "missing") questions.push({ code: "limitations_unreadable", blocks: "safety" });
  if (limitations.status === "unverified") questions.push({ code: "confirm_limitations", blocks: "safety" });
  const goalsStatedByAthlete = goals.status === "unverified" && goals.why === "stated_not_recorded";
  if (goals.status !== "known" && !goalsStatedByAthlete) questions.push({ code: "set_goal", blocks: "prescription" });
  if (daysUntilEnd !== null && daysUntilEnd <= NEXT_BLOCK_HORIZON_DAYS && input.goals.seasons === 0 && !goalsStatedByAthlete) {
    questions.push({ code: "next_block", blocks: "prescription" });
  }
  if (swim.status === "missing") questions.push({ code: "swim_setup", blocks: "prescription" });
  if (history.status === "unverified") questions.push({ code: "history_incomplete", blocks: "quality" });
  if (readiness.status !== "known") questions.push({ code: "readiness_stale", blocks: "quality" });

  return { limitations, goals, schedule, history, swim, readiness, questions };
}

export type CoachContext = ReturnType<typeof assembleCoachContext>;
