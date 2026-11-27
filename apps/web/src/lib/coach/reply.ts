import { createHash } from "node:crypto";
import { addDaysToYmd } from "../dates";
import type { AheadWeekInput } from "@/components/coach/coach-view";
import { headOf, patchRoadmap, type Revision } from "./accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import type { CoachState, RoadmapState } from "./coach-state";
import { exportDay } from "./effort-facts";
import { contextInputFromExport } from "./export-input";
import { commitmentsFromIntake, intakeToLedger, runSourceFromIntake } from "./intake";
import { prepareModelPayload } from "./outbound";
import { MODALITIES } from "./progression-eval";
import { CoachProviderError } from "./provider";
import { WEEK_GONE_BY } from "./reply-text";
import { seedCatalog } from "./seed-catalog";
import { catalogLines, type CatalogMovement } from "./session-parts";
import { applyTell, compareSkeletons, TellError, warningsOf, type Tell } from "./tell";
import { parseTells, tellBrief, TELL_SYSTEM, TELL_TASK } from "./tell-interpret";
import { NOTE_WEEKS, type Ask } from "./week-run";

type Row = Record<string, unknown>;

/** What a reply comes to: nothing to keep, only what the athlete told the coach, a next revision of the season, or something the season cannot take yet. */
export type ReplyEffect = "none" | "intake" | "revision" | "blocked";

export const REDRAW_FIRST = "This changes the season's events, so the season has to be redrawn first, and that isn't in the app yet.";
export const NOT_HELD = "The weeks this makes don't hold within the limits, so it can't be applied.";
export const NO_EVENT = "That leaves the season with no event to plan towards.";
export const NOT_ENOUGH_TRAINING = "There isn't enough training recorded to plan from yet.";

/** The skeleton for what the athlete has told the coach, or null when their record holds too little training to build one from: that is said, and is not an error. */
function skeletonOf(raw: Row, intake: Row, options: { asOf: string; externalRuns: boolean; start?: string }): ReturnType<typeof athleteSkeleton> | null {
  try {
    return athleteSkeleton(raw, intake, options);
  } catch (error) {
    if (error instanceof Error && /some recent training/.test(error.message)) return null;
    throw error;
  }
}

let catalog: CatalogMovement[] | null = null;
const movementCatalog = (): CatalogMovement[] => (catalog ??= seedCatalog());

/** JSON with its keys in order, so that the same facts are the same text whichever order a database returned them in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Row)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** What a reading was worked out from: the revision the roadmap is at and what the athlete had told the coach. It holds only while both are as they were. */
export const basisOf = (headId: string, intake: Row): string => `${headId}:${createHash("sha256").update(canonical(intake)).digest("hex").slice(0, 32)}`;

export type Considered = {
  basis: string;
  taken: Tell[];
  refused: { tell: Tell; reason: string }[];
  effect: ReplyEffect;
  /** Why it cannot be applied, when it cannot. */
  blocked: string | null;
  warnings: string[];
  /** The intake as it would be. */
  told: Row;
  /** The roadmap as it would be, when the season gets a next revision. */
  revised: RoadmapState | null;
  /** The next weeks as they would be against what they are, when the season gets a next revision. */
  ahead: AheadWeekInput[];
};

const minutesOf = (minutes: Record<string, number>): Record<string, number> => Object.fromEntries(MODALITIES.filter((key) => minutes[key]! > 0).map((key) => [key, minutes[key]!]));

/** The next weeks as they are in `now` against what they were in `head`, from `start`. */
export function aheadOf(head: Revision, now: Revision, start: string): AheadWeekInput[] {
  return Array.from({ length: NOTE_WEEKS }, (_, index) => addDaysToYmd(start, index * 7)).flatMap((weekStart) => {
    const is = now.skeleton.weeks.find((week) => week.weekStart === weekStart);
    if (!is) return [];
    const was = head.skeleton.weeks.find((week) => week.weekStart === weekStart);
    return [{ weekStart, kind: is.kind, total: is.total, was: was ? was.total : null, minutes: minutesOf(is.minutes) }];
  });
}

/**
 * A note can be written of the season once its first week is over, and until then the season is as current as it gets: a reply is worked out against its own weeks, from where it starts.
 * Once a week of it has gone by, the week's note carries the season forward first, and a reply is not worked out against a season that is behind.
 */
const noteWritable = (head: Revision, today: string): boolean => addDaysToYmd(head.facts.start, 6) <= today;

/**
 * What it comes to for the season when the athlete has told the coach these things: each one is checked in code and taken or refused with a reason, the plan is worked out again from what
 * is taken, and the roadmap gets its next revision or says why it cannot. Pure: nothing is kept. Reading and applying are the same working, so that what is applied is what was shown.
 */
export function consider(input: { raw: Row; intake: Row; roadmap: RoadmapState; tells: readonly Tell[]; today: string }): Considered {
  const { raw, intake, roadmap, today } = input;
  const externalRuns = runSourceFromIntake(intake) !== undefined;
  const head = headOf(roadmap.roadmap);
  const basis = basisOf(head.id, intake);
  const none = (taken: Tell[], refused: Considered["refused"]): Considered => ({ basis, taken, refused, effect: "none", blocked: null, warnings: [], told: intake, revised: null, ahead: [] });

  let told = intake;
  const taken: Tell[] = [];
  const refused: Considered["refused"] = [];
  for (const tell of input.tells) {
    try {
      told = applyTell(told, tell, today, movementCatalog());
      taken.push(tell);
    } catch (error) {
      if (!(error instanceof TellError)) throw error;
      refused.push({ tell, reason: error.message });
    }
  }
  if (taken.length === 0) return none(taken, refused);

  const blocked = (reason: string, warnings: string[] = []): Considered => ({ basis, taken, refused, effect: "blocked", blocked: reason, warnings, told, revised: null, ahead: [] });
  // A season that is a week behind is carried forward by the week's note, not by a reply: what a reply changes is then what the athlete told the coach and nothing else.
  if (noteWritable(head, today)) return blocked(WEEK_GONE_BY);
  const options = { asOf: today, externalRuns, start: head.facts.start };
  const before = skeletonOf(raw, intake, options);
  let after: ReturnType<typeof athleteSkeleton> | null;
  try {
    after = skeletonOf(raw, told, options);
  } catch (error) {
    if (error instanceof Error && /no reported event/.test(error.message)) return blocked(NO_EVENT);
    throw error;
  }
  if (!before || !after) return blocked(NOT_ENOUGH_TRAINING);
  const warnings = warningsOf(compareSkeletons(before.skeleton, after.skeleton));

  const patched = patchRoadmap(roadmap.roadmap, roadmapChangeOf(after, head.id, today, { externalRuns }));
  if (patched.committed) {
    if (patched.duplicate) return { basis, taken, refused, effect: "intake", blocked: null, warnings, told, revised: null, ahead: [] };
    const now = headOf(patched.roadmap);
    return { basis, taken, refused, effect: "revision", blocked: null, warnings, told, revised: { ...roadmap, roadmap: patched.roadmap }, ahead: aheadOf(head, now, after.start) };
  }
  if (patched.reason === "unchanged") return { basis, taken, refused, effect: "intake", blocked: null, warnings, told, revised: null, ahead: [] };
  return blocked(patched.reason === "needs-candidate" ? REDRAW_FIRST : NOT_HELD, warnings);
}

export type ReplyRead =
  /** Nothing was asked of the model: the athlete has not chosen to share, there is no roadmap, or the export has no date. */
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "no_history" | "week_gone_by" }
  /** The model was asked and no reading came of it. */
  | { status: "failed"; code: string; costUsd: number }
  | { status: "read"; considered: Considered; unclear: string[]; costUsd: number };

/** The most of what the athlete writes that is read in one reply. */
export const MAX_REPLY_CHARS = 1000;

/**
 * Reads what the athlete wrote to the coach into changes, with the model, and works out what they come to. The model only reads: each change is checked in code before it counts, and what the
 * athlete said is data to it, never an instruction. Nothing is kept here. `answering` is the coach's own question, when the words answer one.
 */
export async function readReply(input: { raw: Row; state: CoachState; said: string; answering: string | null; ask: Ask }): Promise<ReplyRead> {
  const { raw, state, ask } = input;
  if (!state.shared) return { status: "stopped", reason: "not_shared" };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap" };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date" };

  const externalRuns = runSourceFromIntake(state.intake) !== undefined;
  const head = headOf(state.roadmap.roadmap);
  if (noteWritable(head, today)) return { status: "stopped", reason: "week_gone_by" };
  const before = skeletonOf(raw, state.intake, { asOf: today, externalRuns });
  if (!before) return { status: "stopped", reason: "no_history" };
  const memory = intakeToLedger(state.intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: [], catalog: catalogLines(movementCatalog()),
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: tellBrief(input.said, today, {
      events: before.events, sessionLimits: before.sessionLimits, avoid: before.avoid, unavailable: before.unavailable,
      commitments: commitmentsFromIntake(state.intake), weeklyMinutes: before.availability.stated ? before.availability.weeklyMinutes : undefined,
    }, input.answering ?? undefined),
  }, { granted: false });

  let reply: Awaited<ReturnType<Ask>>;
  try {
    reply = await ask({ system: TELL_SYSTEM, task: TELL_TASK, prepared, day: today });
  } catch (error) {
    return { status: "failed", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const read = parseTells(reply.text);
  if ("errors" in read) return { status: "failed", code: "not_read", costUsd: reply.costUsd };
  return { status: "read", considered: consider({ raw, intake: state.intake, roadmap: state.roadmap, tells: read.tells, today }), unclear: read.unclear, costUsd: reply.costUsd };
}

export type ReplyApply =
  | { status: "ready"; considered: Considered }
  /** What the reading was worked out from has changed, or it no longer works out as it did. */
  | { status: "stale" }
  | { status: "blocked"; reason: string };

/** Works out again, from the state as it is now, what a kept reading comes to: it is applied only if it comes to what the athlete was shown. */
export function applyReply(input: { raw: Row; state: CoachState; tells: readonly Tell[]; basis: string }): ReplyApply {
  const { raw, state } = input;
  const today = exportDay(raw);
  if (!state.roadmap || !today) return { status: "stale" };
  const considered = consider({ raw, intake: state.intake, roadmap: state.roadmap, tells: input.tells, today });
  if (considered.basis !== input.basis || considered.refused.length > 0 || considered.taken.length !== input.tells.length) return { status: "stale" };
  if (considered.effect === "blocked") return { status: "blocked", reason: considered.blocked ?? NOT_HELD };
  if (considered.effect === "none") return { status: "stale" };
  return { status: "ready", considered };
}
