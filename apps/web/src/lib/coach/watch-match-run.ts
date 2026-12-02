import { addDaysToYmd } from "../dates";
import { idFrom } from "./workout-save";
import type { WorkoutWriter } from "./workout-save";
import type { WatchRule } from "./garmin-modality";
import { matchWatch, type ActivityFigures, type Match, type PlannedCardio } from "./watch-match";

/**
 * Marking a session of the coach's done by the watch activity that did it. What `matchWatch` pairs is written here, and each step is safe to do again: the session an activity makes has an id derived from the
 * activity's, so that a pass that failed part of the way is finished by the next one and writes nothing twice (what it left is a session of the athlete's like any other, and is what the next pass pairs the plan with).
 * A session the athlete has put in Trash is not made again, and is not matched to its activity again. Nothing here knows how the rows are written: `MatchWriter` does that.
 */

type Row = Record<string, unknown>;

/** How far back a planned session is looked for: what the athlete has not marked done in this long is theirs to mark. A named default. */
export const MATCH_LOOKBACK_DAYS = 14;

export const watchSessionIdOf = (activityId: number): string => idFrom(`coach-watch:${activityId}:session`);
export const watchCardioIdOf = (activityId: number): string => idFrom(`coach-watch:${activityId}:cardio`);
export const watchCompleteIdOf = (activityId: number): string => idFrom(`coach-watch:${activityId}:complete`);

/** What pairing reads, as the app holds it: an export-shaped record of the days in question. */
export type MatchFacts = {
  raw: Row;
  /** The activities whose session of the athlete's own is in Trash: the athlete took them out of the plan. */
  rejected: ReadonlySet<number>;
  /** The athlete's sessions that a planned session of theirs already holds. */
  linked: ReadonlySet<string>;
};

export type WatchCardio = { sessionId: string; clientLogId: string; blockIndex: number; movementId: string | null; modality: string; durationSec: number; distanceKm: number | null; avgHrBpm: number | null; maxHrBpm: number | null };

/** What matching needs of the app: each call does what it says and is safe to make again. A call says whether it was done. */
export type MatchWriter = Pick<WorkoutWriter, "startSession" | "complete" | "setDuration"> & {
  /** The coach's planned cardio sessions between these days, the athlete's own, that are not done or skipped; null when they could not be read. */
  planned(from: string, to: string): Promise<PlannedCardio[] | null>;
  /** The athlete's sessions and watch activities from this day, null when they could not be read. */
  facts(from: string, now: Date): Promise<MatchFacts | null>;
  addCardio(block: WatchCardio): Promise<boolean>;
  /** Marks the planned session done by the session, with what the session is worth to the plan; `taken` when the planned session was done, skipped or removed since. */
  link(plannedId: string, sessionId: string): Promise<"linked" | "taken" | "failed">;
};

export type MatchResult =
  /** There was nothing planned to match. */
  | { status: "none" }
  | { status: "failed" }
  | { status: "matched"; linked: { plannedId: string; title: string }[]; failed: number };

/** The step of a session a watch activity makes that did not hold, as a reason. */
type Outcome = "linked" | "skipped" | "failed";

async function recordActivity(writer: MatchWriter, match: Match, by: Extract<Match["by"], { source: "activity" }>): Promise<string | null | "gone"> {
  const { planned } = match;
  const sessionId = watchSessionIdOf(by.activityId);
  const started = await writer.startSession({ id: sessionId, title: planned.title, performedAt: by.startedAt });
  if (started.status === "gone") return "gone";
  if (started.status === "failed") return null;
  const done = await writer.addCardio(cardioOf(planned, by, sessionId));
  if (!done) return null;
  if (!(await writer.complete(sessionId, null, watchCompleteIdOf(by.activityId)))) return null;
  if (!(await writer.setDuration(sessionId, Math.max(1, Math.round(by.seconds / 60))))) return null;
  return sessionId;
}

const cardioOf = (planned: PlannedCardio, by: ActivityFigures, sessionId: string): WatchCardio => ({
  sessionId, clientLogId: watchCardioIdOf(by.activityId), blockIndex: planned.partIndex + 1, movementId: planned.movementId, modality: planned.modality,
  durationSec: by.seconds, distanceKm: by.distanceM === null ? null : Math.round(by.distanceM) / 1000, avgHrBpm: by.avgHrBpm, maxHrBpm: by.maxHrBpm,
});

async function pair(writer: MatchWriter, match: Match): Promise<Outcome> {
  let sessionId: string | null | "gone";
  if (match.by.source === "session") sessionId = match.by.sessionId;
  else sessionId = await recordActivity(writer, match, match.by);
  if (sessionId === "gone") return "skipped";
  if (sessionId === null) return "failed";
  const linked = await writer.link(match.planned.id, sessionId);
  return linked === "linked" ? "linked" : linked === "taken" ? "skipped" : "failed";
}

/**
 * Pairs the coach's planned cardio sessions of the last {@link MATCH_LOOKBACK_DAYS} days, up to today, with the activities that did them, and marks them done. It reads nothing of the athlete's but the days in question, and
 * does nothing, with one read, when no planned session is waiting.
 */
export async function runMatch(deps: { writer: MatchWriter; today: string; now: Date; rules?: () => Promise<readonly WatchRule[]> }): Promise<MatchResult> {
  const { writer, today } = deps;
  const from = addDaysToYmd(today, -MATCH_LOOKBACK_DAYS);
  const planned = await writer.planned(from, today);
  if (planned === null) return { status: "failed" };
  if (planned.length === 0) return { status: "none" };
  const facts = await writer.facts(addDaysToYmd(from, -1), deps.now);
  if (!facts) return { status: "failed" };
  const rules = deps.rules ? await deps.rules() : undefined;
  const matches = matchWatch({ planned, raw: facts.raw, ...(rules ? { rules } : {}), linked: facts.linked, rejected: facts.rejected });

  const linked: { plannedId: string; title: string }[] = [];
  let failed = 0;
  for (const match of matches) {
    const outcome = await pair(writer, match).catch((error: unknown) => {
      console.error(JSON.stringify({ event: "coach_watch_match_failed", detail: error instanceof Error ? error.message.slice(0, 200) : null }));
      return "failed" as const;
    });
    if (outcome === "linked") linked.push({ plannedId: match.planned.id, title: match.planned.title });
    else if (outcome === "failed") failed++;
  }
  return { status: "matched", linked, failed };
}
