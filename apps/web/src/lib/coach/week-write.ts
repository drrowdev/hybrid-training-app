import type { Prescription } from "@hta/db";
import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { planForwardOnlyRewrite } from "../platform/forward-rewrite";
import { prescriptionCarriesUserState } from "../sessions/prescription-mutations";
import { weekToRows, type CoachProgramRow, type RecordedSession, type WeekSkip } from "./coach-program";
import type { WatchRule } from "./garmin-modality";
import type { Modality } from "./plan-eval";
import type { CatalogMovement } from "./session-parts";
import type { WeekLayout } from "./week-layout";

/** A planned session of the coach's program as the database holds it. */
export type StoredWeekRow = {
  id: string;
  week_index: number;
  day_index: number;
  slot: string;
  role: string;
  prescription: Prescription;
  completed_session_id: string | null;
  skipped_at: string | null;
  planned_at: string | null;
  notes: string | null;
};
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

/** A session the athlete has started, moved, skipped, written on or changed is theirs: a layout does not rewrite it. */
const touched = (row: StoredWeekRow): boolean =>
  row.completed_session_id !== null || row.skipped_at !== null || row.planned_at !== null || (row.notes ?? "").trim() !== "" || prescriptionCarriesUserState(row.prescription);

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
  const days = daysBetweenYmd(startedOn, today);
  const rewrite = planForwardOnlyRewrite({
    currentWeekIndex: Math.floor(days / 7), currentDayIndex: ((days % 7) + 7) % 7, writeWeeks: weekIndex + 1,
    existingFuture: mine.map((row) => ({ id: row.id, weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, programRef: row.prescription.programRef, touched: touched(row) })),
    newSessions: rows.map((row) => ({ weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, programRef: row.ref })),
  });
  const insertions = [...rewrite.insertIndices.map((index) => rows[index]!), ...goneRows];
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
  /** The writer is off, or the account cannot take a coach program: the week is accepted and nothing is written. */
  | { status: "off" }
  /** The athlete's confirmation is needed first: a program to replace, or sessions already planned on the days. */
  | { status: "review"; revision: string; replaces: string | null; replacesBlockId: string | null; overlaps: { date: string; title: string }[] }
  | ({ status: "written" } & WeekWritten)
  | { status: "failed" };

export type WeekWriteConfirm = { replaceBlockId?: string; acceptOverlap?: boolean; revision?: string };

/** Writes an accepted week into the athlete's plan, with the athlete's own client. A week is written once, by the proposal it was accepted from. */
export type WeekWriter = {
  write(args: { proposalId: string; layout: WeekLayout; today: string; confirm?: WeekWriteConfirm; rules?: readonly WatchRule[]; now?: Date }): Promise<WeekWriteOutcome>;
};

/** What of the layout the plan does not carry, by kind: past days are not counted, since they were not on offer. */
export function notAddedOf(skipped: readonly WeekSkip[]): WeekWritten["notAdded"] {
  const counts = new Map<Modality, number>();
  for (const entry of skipped) if (entry.reason !== "past") counts.set(entry.modality, (counts.get(entry.modality) ?? 0) + 1);
  return [...counts].map(([modality, count]) => ({ modality, count })).sort((a, b) => a.modality.localeCompare(b.modality));
}
