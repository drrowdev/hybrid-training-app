import { EFFORT_ASK_LIMIT, type EffortAsk } from "./effort-ask";
import type { ReplyStore } from "./reply-store";

/** What the coach answers to the athlete rating a run or ride, or putting the ones asked about aside. */
export type EffortBody =
  | { kind: "rated" }
  | { kind: "skipped" }
  | { kind: "changed" }
  | { kind: "not_set_up" }
  | { kind: "failed" };

export type EffortDeps = {
  /** The athlete has chosen to share, so the coach is on. */
  shared: boolean;
  /** The runs and rides that can be rated now, read again with the athlete's own client. Null when they cannot be read. */
  asked: () => Promise<EffortAsk[] | null>;
  replies: Pick<ReplyStore, "keepEffort">;
};

const ID = /^\d{1,20}$/;
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Asked = { action: "rate"; activityId: string; rpe: number } | { action: "skip"; activityIds: string[] };

/** What the athlete asked for, as far as it is read: the run or ride, and the effort from 1 to 10. What it was is read again from the record. */
function askedOf(body: unknown): Asked | null {
  if (!isRow(body)) return null;
  if (body["action"] === "rate") {
    const { activityId, rpe } = body;
    return typeof activityId === "string" && ID.test(activityId) && typeof rpe === "number" && Number.isInteger(rpe) && rpe >= 1 && rpe <= 10 ? { action: "rate", activityId, rpe } : null;
  }
  const ids = body["activityIds"];
  if (body["action"] !== "skip" || !Array.isArray(ids) || ids.length === 0 || ids.length > EFFORT_ASK_LIMIT || !ids.every((id) => typeof id === "string" && ID.test(id))) return null;
  return { action: "skip", activityIds: [...new Set(ids as string[])] };
}

/**
 * The athlete rating a run or ride, or putting the ones asked about aside. A rating writes only what the app keeps of it, so no model is asked and nothing of the plan changes. What can be rated is read again and the run or ride must be
 * one that can be rated now, so a rating is never kept for an activity the athlete was not asked about; what it was (the day, the sport, how long) is taken from the record and nothing of the page but which one and the effort.
 */
export async function effortRequest(body: unknown, deps: EffortDeps): Promise<{ status: number; body: EffortBody }> {
  if (!deps.shared) return { status: 503, body: { kind: "not_set_up" } };
  const asked = askedOf(body);
  if (!asked) return { status: 400, body: { kind: "failed" } };
  const current = await deps.asked().catch(() => null);
  if (!current) return { status: 500, body: { kind: "failed" } };

  const ids = asked.action === "rate" ? [asked.activityId] : asked.activityIds;
  const found = ids.map((id) => current.find((ask) => ask.activityId === id));
  if (found.some((ask) => ask === undefined)) return { status: 409, body: { kind: "changed" } };
  try {
    for (const ask of found as EffortAsk[]) {
      await deps.replies.keepEffort({ activityId: ask.activityId, rpe: asked.action === "rate" ? asked.rpe : null, date: ask.date, modality: ask.modality, minutes: ask.minutes });
    }
  } catch {
    return { status: 500, body: { kind: "failed" } };
  }
  return { status: 200, body: { kind: asked.action === "rate" ? "rated" : "skipped" } };
}
