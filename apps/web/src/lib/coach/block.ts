import { isISODate } from "@hta/domain";
import { addDaysToYmd } from "../dates";
import { movementsOf } from "./layout-detail";
import { DAYS, type Modality } from "./plan-eval";
import { OUTLOOK_WEEKS } from "./planning-horizon";
import { MODALITIES } from "./progression-eval";
import type { SkeletonKind } from "./progression-skeleton";
import type { WeekLayout } from "./week-layout";
import { z } from "zod";

/** A proposed block may span the outlook, but never change the accepted weeks. */
export const MAX_BLOCK_WEEKS = OUTLOOK_WEEKS;
const WORKING_WAVE_WEEKS = 6;
/** A block is two weeks or more: one week is only a week. */
export const MIN_BLOCK_WEEKS = 2;
export const MAX_LEVERS = 5;
export const LEVER_CHARS = 200;
export const MAX_BLOCK_LIFTS = 8;

/** These end the strength wave, not necessarily the training block. */
export const LIGHTER_KINDS: ReadonlySet<SkeletonKind> = new Set<SkeletonKind>(["deload", "taper", "recovery"]);
const KINDS: readonly SkeletonKind[] = ["build", "deload", "taper", "recovery", "return"];

export type BlockWeek = { weekStart: string; kind: SkeletonKind };
export type BlockLever = { modality: Modality; lever: string };
const sentence = z.string().trim().min(1).max(LEVER_CHARS);
export const blockIntent = z.object({
  purpose: sentence, stimulus: sentence, expectedResponse: sentence, criteria: sentence,
});
export type Block = { weeks: BlockWeek[]; levers: BlockLever[]; lifts: string[]; intent?: z.infer<typeof blockIntent> };

function intentOf(value: unknown) {
  const parsed = blockIntent.safeParse(value);
  return parsed.success ? { intent: parsed.data } : {};
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/;

/** The available prefix, not a prescribed block length. */
export function blockWeeksOf(season: readonly BlockWeek[], weekStart: string): BlockWeek[] {
  const from = season.findIndex((week) => week.weekStart === weekStart);
  if (from < 0) return [];
  const weeks: BlockWeek[] = [];
  for (const week of season.slice(from, from + MAX_BLOCK_WEEKS)) {
    if (week.weekStart !== addDaysToYmd(weekStart, weeks.length * 7)) break;
    weeks.push({ weekStart: week.weekStart, kind: week.kind });
  }
  return weeks;
}

/** Preserve the original submaximal wave across a longer block, including after a rebase. */
export function strengthWaveWeek(block: Block, weekStart: string): number {
  let position = 1;
  for (const week of block.weeks) {
    if (week.weekStart === weekStart) return position;
    position = LIGHTER_KINDS.has(week.kind) || position === WORKING_WAVE_WEEKS ? 1 : position + 1;
  }
  return 1;
}

/** Older replies did not choose a length. Keep their original boundary. */
export function blockLength(weeks: readonly BlockWeek[], count?: unknown): number {
  const available = Math.min(weeks.length, MAX_BLOCK_WEEKS);
  if (typeof count === "number" && Number.isInteger(count) && count >= MIN_BLOCK_WEEKS && count <= available) return count;
  const lighter = weeks.findIndex((week) => LIGHTER_KINDS.has(week.kind));
  return Math.min(available, WORKING_WAVE_WEEKS, lighter < 0 ? available : lighter + 1);
}

/** The main lifts of a layout's strength sessions that the coach sets, each once, in the order they come. */
export function liftsOf(layout: WeekLayout): string[] {
  const lifts: string[] = [];
  for (const day of DAYS) {
    for (const session of layout.days[day]) {
      if (session.modality !== "strength" || session.held === true) continue;
      for (const movement of movementsOf(session.parts ?? [])) if (movement.role === "main" && !lifts.includes(movement.slug)) lifts.push(movement.slug);
    }
  }
  return lifts;
}

/**
 * The block a layout begins, from what the coach added to its answer: a lever for each kind of training the layout has a session of that the coach sets, each one short sentence, at most one for a kind. A lever for a kind with no such session,
 * one that is not words, and any more than `MAX_LEVERS` are left out. What is left out is never an error: a block with no lever is still its weeks and its lifts. Null when the season has no block to give (`weeks` is shorter than
 * `MIN_BLOCK_WEEKS`) or the block would have neither a lever nor a lift.
 */
export function readBlock(raw: unknown, layout: WeekLayout, weeks: readonly BlockWeek[]): Block | null {
  const count = blockLength(weeks, isRow(raw) ? raw.weekCount : undefined);
  if (count < MIN_BLOCK_WEEKS) return null;
  const sets = new Set<Modality>(DAYS.flatMap((day) => layout.days[day].filter((session) => session.held !== true).map((session) => session.modality)));
  const levers: BlockLever[] = [];
  const said = isRow(raw) && Array.isArray(raw["levers"]) ? raw["levers"] : [];
  for (const entry of said) {
    if (levers.length >= MAX_LEVERS) break;
    if (!isRow(entry) || typeof entry["modality"] !== "string" || typeof entry["lever"] !== "string") continue;
    const modality = entry["modality"] as Modality;
    const lever = entry["lever"].trim();
    if (lever === "" || !sets.has(modality) || levers.some((kept) => kept.modality === modality)) continue;
    levers.push({ modality, lever: lever.length > LEVER_CHARS ? lever.slice(0, LEVER_CHARS).trimEnd() : lever });
  }
  const lifts = liftsOf(layout).slice(0, MAX_BLOCK_LIFTS);
  return levers.length === 0 && lifts.length === 0 ? null : { weeks: weeks.slice(0, count).map(({ weekStart, kind }) => ({ weekStart, kind })), levers, lifts, ...intentOf(isRow(raw) ? raw.intent : undefined) };
}

/** A block as it is kept, read back, or null when what is kept is not one: it is left out and never drawn. */
export function blockOf(value: unknown): Block | null {
  if (!isRow(value) || !Array.isArray(value["weeks"]) || !Array.isArray(value["levers"]) || !Array.isArray(value["lifts"])) return null;
  const weeks: BlockWeek[] = [];
  for (const entry of value["weeks"]) {
    if (!isRow(entry) || typeof entry["weekStart"] !== "string" || !isISODate(entry["weekStart"]) || !KINDS.includes(entry["kind"] as SkeletonKind)) return null;
    if (weeks.length && entry.weekStart !== addDaysToYmd(weeks.at(-1)!.weekStart, 7)) return null;
    weeks.push({ weekStart: entry["weekStart"], kind: entry["kind"] as SkeletonKind });
  }
  if (weeks.length < MIN_BLOCK_WEEKS || weeks.length > MAX_BLOCK_WEEKS) return null;
  const levers: BlockLever[] = [];
  for (const entry of value["levers"]) {
    if (!isRow(entry) || !(MODALITIES as readonly string[]).includes(entry["modality"] as string) || typeof entry["lever"] !== "string" || entry["lever"].trim() === "") return null;
    levers.push({ modality: entry["modality"] as Modality, lever: entry["lever"].trim().slice(0, LEVER_CHARS) });
  }
  const lifts = value["lifts"].filter((slug): slug is string => typeof slug === "string" && SLUG.test(slug)).slice(0, MAX_BLOCK_LIFTS);
  return levers.length > MAX_LEVERS ? null : { weeks, levers, lifts, ...intentOf(value.intent) };
}

/** Where a week is in a block: which of its weeks, how many it has, its kind and the kind of the week after it. Null when the week is not one of the block's. */
export function blockPosition(block: Block, weekStart: string): { week: number; of: number; kind: SkeletonKind; next: SkeletonKind | null } | null {
  const at = block.weeks.findIndex((week) => week.weekStart === weekStart);
  return at < 0 ? null : { week: at + 1, of: block.weeks.length, kind: block.weeks[at]!.kind, next: block.weeks[at + 1]?.kind ?? null };
}

/** Whether the season still has the weeks of a block as they were: each week of it there with the kind it had. A season that was changed since (a race moved, a lighter week made earlier) is not the one the block was written for. */
export const blockHolds = (block: Block, season: readonly BlockWeek[]): boolean =>
  block.weeks.every((week) => season.some((entry) => entry.weekStart === week.weekStart && entry.kind === week.kind));

/**
 * The block under way for a week: that of the newest layout the athlete accepted for an earlier week whose block has this week in it and which the season still holds. `kept` is oldest first. A layout that was declined, or is still
 * open, gives no block, so a block is only the athlete's once they accepted the week it was written with.
 */
export function activeBlock(kept: readonly { status: string; weekStart: string; block?: Block | undefined }[], weekStart: string, season: readonly BlockWeek[]): Block | null {
  const found = kept.findLast((entry) => entry.status === "approved" && entry.weekStart < weekStart)?.block;
  if (!found?.weeks.some((week) => week.weekStart === weekStart)) return null;
  // The roadmap drops elapsed weeks on rebase, but they still count in the block's position.
  return blockHolds({ ...found, weeks: found.weeks.filter((week) => week.weekStart >= weekStart) }, season) ? found : null;
}

/** What the coach is told of the block under way for the week: where the week is in it, what the block's levers say rises, and its lifts. */
export function underWayOf(block: Block, weekStart: string) {
  const at = blockPosition(block, weekStart);
  return at ? { ...at, levers: block.levers, lifts: block.lifts, ...(block.intent ? { intent: block.intent } : {}) } : null;
}
