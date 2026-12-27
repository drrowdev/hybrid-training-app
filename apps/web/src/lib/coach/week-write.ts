import type { Prescription } from "@hta/db";
import { z } from "zod";
import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { planForwardOnlyRewrite } from "../platform/forward-rewrite";
import { estimateSessionDurationBreakdown } from "../sessions/estimate-duration";
import { prescriptionCarriesUserState } from "../sessions/prescription-mutations";
import { COACH_PROGRAM_ID, weekToRows, type CoachProgramRow, type RecordedSession, type WeekSkip } from "./coach-program";
import { localDate, profileTimeZone } from "./effort-facts";
import type { WatchRule } from "./garmin-modality";
import type { runOverlaps } from "./layout-lived";
import { MODALITIES } from "./progression-eval";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { SESSION_WORD } from "./week-words";
import type { CatalogMovement } from "./session-parts";
import type { MovementSelections } from "./movement-review";
import type { LayoutSession, WeekLayout } from "./week-layout";

/** A planned session of the coach's program as the database holds it. */
export const plannedRow = z.object({
  id: z.string().uuid(), week_index: z.number(), day_index: z.number(), slot: z.string(), role: z.string(), prescription: z.custom<Prescription>((value) => typeof value === "object" && value !== null),
  completed_session_id: z.string().nullable(), skipped_at: z.string().nullable(), planned_at: z.string().nullable(), notes: z.string().nullable(),
});
export type StoredWeekRow = z.infer<typeof plannedRow>;
export type WriteBlock = { id: string; startedOn: string; weeks: number };

export type WeekWritePlan = {
  mode: "create" | "update";
  /** The Monday the program starts. */
  startedOn: string;
  /** The week of the layout, counted from the Monday the program starts. */
  weekIndex: number;
  /** The program's weeks once this week is in it. */
  weeks: number;
  insertions: CoachProgramRow[];
  /** Sessions this week had from an earlier layout that the athlete has not touched, and that this layout replaces. */
  deletions: StoredWeekRow[];
  /** Sessions of this week the program keeps as they are: the athlete's own, and those of days that have gone. */
  kept: number;
  skipped: WeekSkip[];
  /** Over every session of the program once this week is in it. */
  trainingDays: number[];
  twoADay: boolean;
};

export type WeekWriteDecision =
  | { status: "plan"; plan: WeekWritePlan }
  | { status: "nothing"; skipped: WeekSkip[] }
  | { status: "before_start"; skipped: WeekSkip[] };

/** A session the athlete has started, moved, skipped, written on or changed is theirs: a layout does not rewrite it, and taking a week back does not delete it. */
export const touched = (row: StoredWeekRow): boolean =>
  row.completed_session_id !== null || row.skipped_at !== null || row.planned_at !== null || (row.notes ?? "").trim() !== "" || prescriptionCarriesUserState(row.prescription);

/** Outside the week being rewritten, even untouched program rows stay on the calendar. */
function calendarWeek(raw: Record<string, unknown>, weekStart: string, today: string, rewriting: boolean) {
  if (!Array.isArray(raw.training_blocks) || !Array.isArray(raw.planned_sessions)) return;
  const blocks = raw.training_blocks.filter((entry) => entry?.status === "active" && entry.deleted_at == null && typeof entry.started_on === "string");
  const block = blocks.find((entry) => entry.program_id === COACH_PROGRAM_ID);
  const monday = block ? mondayOfYmd(block.started_on) : weekStart;
  const weekIndex = daysBetweenYmd(monday, weekStart) / 7;
  const zone = profileTimeZone(raw);
  // The logger links a session when it starts. Until completed, reserve its slot as planned work.
  const started = new Set((Array.isArray(raw.sessions) ? raw.sessions : []).flatMap((entry) =>
    entry?.id && entry.deleted_at == null && entry.completed_at === null ? [entry.id] : []));
  const existing: StoredWeekRow[] = [];
  const kept: { day: Day; session: LayoutSession }[] = [];
  const independent: { day: Day; modality: Modality; minutes: number }[] = [];
  for (const item of raw.planned_sessions) {
    const owner = blocks.find((entry) => entry.id === item?.block_id);
    if (!owner || item.deleted_at != null) continue;
    const mine = owner === block;
    if (!mine && owner.program_kind !== "running" && owner.program_kind !== "strength") continue;
    const parsed = plannedRow.safeParse(item);
    if (!parsed.success || (mine && rewriting && !touched(parsed.data))) continue;
    const row = parsed.data;
    if (mine && row.week_index === weekIndex) existing.push(row);
    if (row.skipped_at || (row.completed_session_id && !started.has(row.completed_session_id)) || row.role === "rest") continue;
    const date = row.planned_at ? localDate(row.planned_at, zone) : rowDate(owner.started_on, row);
    const day = DAYS[daysBetweenYmd(weekStart, date)];
    if (!day || date < today) continue;
    if (!mine) {
      const minutes = estimateSessionDurationBreakdown(row.prescription.items).displayMinutes;
      if (minutes) independent.push({ day, modality: owner.program_kind === "running" ? "run" : "strength", minutes });
      continue;
    }
    const coach = row.prescription.meta?.coachSession;
    const modality = MODALITIES.find((kind) => kind === coach?.modality);
    if (coach && modality && coach.minutes > 0 && !("recorded" in coach && coach.recorded)) {
      kept.push({ day, session: { modality, minutes: coach.minutes, intensity: coach.intensity, title: SESSION_WORD[modality], held: true } });
    }
  }
  if (!existing.length && !kept.length && !independent.length) return;
  const bookings = [...kept.map(({ day, session: { modality, minutes } }) => ({ day, modality, minutes })), ...independent];
  return { existing, kept, monday, weekIndex, bookings, independent };
}

export function bookedWeek(raw: Record<string, unknown>, weekStart: string, today: string, rewriting: boolean) {
  return calendarWeek(raw, weekStart, today, rewriting)?.bookings ?? [];
}

/** Only a protected slot or program reference can displace a new session. Neither a similar title nor the same sport on a date identifies it. */
export function preservedWeek(raw: Record<string, unknown>, weekStart: string, today: string) {
  const calendar = calendarWeek(raw, weekStart, today, true);
  if (!calendar) return;
  const { existing, kept, monday, weekIndex } = calendar;
  function remaining(days: WeekLayout["days"], catalog: readonly CatalogMovement[]) {
    const built = weekToRows({ weekStart, days, reasons: [] }, { today, catalog, weekIndex,
      cardioSlug: (kind) => catalog.find((entry) => entry.modality === kind)?.slug });
    const rewrite = forwardRewrite(existing, built.rows, monday, today, weekIndex);
    const inserted = new Set(rewrite.insertIndices);
    const omitted = new Set(built.rows.flatMap((row, index) => inserted.has(index) ? [] : [built.sessions.get(row)]));
    const left = { ...days };
    for (const day of DAYS) left[day] = days[day].filter((session) => !omitted.has(session));
    for (const { day, session } of kept) left[day].push(session);
    return left;
  }
  return { kept: calendar.bookings, independent: calendar.independent, remaining };
}

function forwardRewrite(mine: readonly StoredWeekRow[], rows: CoachProgramRow[], startedOn: string, today: string, weekIndex: number) {
  const days = daysBetweenYmd(startedOn, today);
  return planForwardOnlyRewrite({
    currentWeekIndex: Math.floor(days / 7), currentDayIndex: ((days % 7) + 7) % 7, writeWeeks: weekIndex + 1,
    existingFuture: mine.map((row) => ({ id: row.id, weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, programRef: row.prescription.programRef, touched: touched(row) })),
    newSessions: rows.map((row) => ({ weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, programRef: row.ref })),
  });
}

/**
 * What accepting a week's layout does to the coach's program, worked out from the program as it is. The first accepted week starts the program; a later one is added to it. Accepting the same week again
 * replaces only what the athlete has not touched, from today on, and a week before the program's first is not written. Nothing is written for a layout with no session the app can run.
 */
export function planWeekWrite(input: {
  layout: WeekLayout;
  block: WriteBlock | null;
  existing: readonly StoredWeekRow[];
  today: string;
  catalog: readonly CatalogMovement[];
  proposalId?: string;
  /** What the athlete did on the days of the week that have gone, to be recorded in the program. */
  recorded?: readonly RecordedSession[];
  /** The movement a run, ride or row is recorded on, by kind. */
  cardioSlug?: (modality: "run" | "bike" | "row") => string | undefined;
}): WeekWriteDecision {
  const { layout, block, today } = input;
  const startedOn = block ? mondayOfYmd(block.startedOn) : layout.weekStart;
  const weekIndex = daysBetweenYmd(startedOn, layout.weekStart) / 7;
  if (!Number.isInteger(weekIndex) || weekIndex < 0) return { status: "before_start", skipped: [] };
  const made = weekToRows(layout, { today, catalog: input.catalog, weekIndex, ...(input.proposalId ? { proposalId: input.proposalId } : {}), ...(input.recorded ? { recorded: input.recorded } : {}), ...(input.cardioSlug ? { cardioSlug: input.cardioSlug } : {}) });
  const { skipped } = made;
  // A day that has gone is written only as a record of what was done on it, once: a day that has a session in the program already is left as it is, and nothing here replaces or removes one.
  const rows = made.rows.filter((row) => row.date >= today);
  const mine = input.existing.filter((row) => row.week_index === weekIndex);
  const recordedDays = new Set(mine.map((row) => row.day_index));
  const goneRows = made.rows.filter((row) => row.date < today && !recordedDays.has(row.day_index));
  const rewrite = forwardRewrite(mine, rows, startedOn, today, weekIndex);
  const insertions = [...rewrite.insertIndices.map((index) => rows[index]!), ...goneRows];
  for (const row of rows) {
    if (insertions.includes(row)) continue;
    const modality = MODALITIES.find((kind) => kind === row.prescription.meta?.coachSession?.modality);
    if (!modality) throw new Error("Missing coach session modality");
    skipped.push({ date: row.date, title: row.title, modality, reason: "preserved" });
  }
  const deletions = mine.filter((row) => rewrite.deleteIds.includes(row.id));
  if (insertions.length === 0 && deletions.length === 0) return { status: "nothing", skipped };
  const left = input.existing.filter((row) => !rewrite.deleteIds.includes(row.id));
  const placed = [...left.map((row) => ({ day: row.day_index, slot: row.slot })), ...insertions.map((row) => ({ day: row.day_index, slot: row.slot }))];
  return {
    status: "plan",
    plan: {
      mode: block ? "update" : "create", startedOn, weekIndex, weeks: Math.max(block?.weeks ?? 0, weekIndex + 1), insertions, deletions,
      kept: mine.length - deletions.length, skipped,
      trainingDays: [...new Set(placed.map((entry) => entry.day))].sort((a, b) => a - b),
      twoADay: placed.some((entry) => entry.slot !== "single"),
    },
  };
}

/** What the database allows a program to say of its training days: two to seven, or nothing. A program with a single training day says nothing. */
export const daysPerWeekOf = (days: readonly number[]): number | null => (days.length >= 2 ? days.length : null);

/** The layout a row of the coach's program was written from, when it says: the proposal the athlete accepted. */
export function writtenBy(prescription: Prescription): string | null {
  const coach = (prescription.meta as Record<string, unknown> | undefined)?.["coachSession"];
  const proposalId = typeof coach === "object" && coach !== null ? (coach as Record<string, unknown>)["proposalId"] : undefined;
  return typeof proposalId === "string" ? proposalId : null;
}

/** What taking an accepted week back out of the coach's program comes to. */
export type WeekRemovalPlan = {
  /** What that acceptance wrote and the athlete has not touched: it is deleted, and only if it is still exactly as it was written. */
  deletions: StoredWeekRow[];
  /** What it wrote that stays, because the athlete has started, moved, skipped, written on or changed it. */
  kept: number;
  /** The program's training days once the deletions are out, as the program says them. */
  trainingDays: number[];
  twoADay: boolean;
};
export type WeekRemovalDecision =
  | { status: "plan"; plan: WeekRemovalPlan }
  /** None of the sessions that acceptance wrote is in the program: it wrote none, or they have been removed. */
  | { status: "nothing" }
  /** All that is left of it is the athlete's now. */
  | { status: "touched" };

/**
 * The sessions of the coach's program that one accepted layout wrote for its week, from the program as it is. Only the rows that carry that layout's id are its own: what an earlier layout of the week wrote, or what the athlete put in the
 * week, is not taken out with it. A session the athlete has touched stays, as it does when a week is accepted again.
 */
export function planWeekRemoval(input: { proposalId: string; weekIndex: number; existing: readonly StoredWeekRow[] }): WeekRemovalDecision {
  const mine = input.existing.filter((row) => row.week_index === input.weekIndex && writtenBy(row.prescription) === input.proposalId);
  if (mine.length === 0) return { status: "nothing" };
  const deletions = mine.filter((row) => !touched(row));
  if (deletions.length === 0) return { status: "touched" };
  const gone = new Set(deletions.map((row) => row.id));
  const placed = input.existing.filter((row) => !gone.has(row.id)).map((row) => ({ day: row.day_index, slot: row.slot }));
  return {
    status: "plan",
    plan: { deletions, kept: mine.length - deletions.length, trainingDays: [...new Set(placed.map((entry) => entry.day))].sort((a, b) => a - b), twoADay: placed.some((entry) => entry.slot !== "single") },
  };
}

/** The date of a row of the program, counted from the Monday it starts. */
export const rowDate = (startedOn: string, row: Pick<StoredWeekRow, "week_index" | "day_index">): string => addDaysToYmd(mondayOfYmd(startedOn), row.week_index * 7 + row.day_index);

/* ─────────── what accepting a week comes to, as the page is told ─────────── */

export type WeekWritten = {
  /** The sessions now in the athlete's plan for this week; null when the write was made on an earlier request and is not told again. */
  added: { date: string; title: string }[] | null;
  /** The sessions of the layout that are not in the plan, by kind. */
  notAdded: { modality: Modality; count: number }[];
};

export type WeekWriteOutcome =
  /** The account cannot take a coach program. Leave the proposal open. */
  | { status: "off" }
  /** The athlete's confirmation is needed first: a program to replace, or sessions already planned on the days. */
  | { status: "review"; revision: string; replaces: string | null; replacesBlockId: string | null; overlaps: { date: string; title: string }[] }
  | ({ status: "written" } & WeekWritten)
  | { status: "failed" };

export type WeekWriteConfirm = { replaceBlockId?: string; acceptOverlap?: boolean; revision?: string; movements?: MovementSelections };

/** What came of taking an accepted week out of the athlete's plan. */
export type WeekRemoveOutcome =
  /** The sessions it wrote that were still as it wrote them are out, and the rest, which the athlete has touched, stay. A request made twice answers the same. */
  | { status: "removed"; removed: number; kept: number }
  /** None of its sessions is in the plan, so there is nothing to take out. */
  | { status: "nothing" }
  /** What is left of it has been started, moved, skipped, written on or changed, or the plan changed while it was being taken out: it is not taken out. */
  | { status: "changed" }
  | { status: "off" }
  | { status: "failed" };

/** Writes an accepted week into the athlete's plan, with the athlete's own client. A week is written once, by the proposal it was accepted from. */
type WeekWriteArgs = { proposalId: string; layout: WeekLayout; today: string; confirm?: WeekWriteConfirm; rules?: readonly WatchRule[];
  completedRuns?: ReturnType<typeof runOverlaps>; now?: Date };
export type WeekPreflight = Exclude<WeekWriteOutcome, { status: "written" }> | { status: "ready"; reviewed?: string };
export type WeekWriter = {
  preflight?(args: WeekWriteArgs): Promise<WeekPreflight>;
  write(args: WeekWriteArgs & { reviewed?: string }): Promise<WeekWriteOutcome>;
};
/** Takes an accepted week back out of the athlete's plan, with the athlete's own client. */
export type WeekRemover = {
  remove(args: { proposalId: string; weekStart: string }): Promise<WeekRemoveOutcome>;
};

/** What of the layout the plan does not carry, by kind: past days are not counted, since they were not on offer. */
export function notAddedOf(skipped: readonly WeekSkip[]): WeekWritten["notAdded"] {
  const counts = new Map<Modality, number>();
  for (const entry of skipped) if (entry.reason !== "past") counts.set(entry.modality, (counts.get(entry.modality) ?? 0) + 1);
  return [...counts].map(([modality, count]) => ({ modality, count })).sort((a, b) => a.modality.localeCompare(b.modality));
}
