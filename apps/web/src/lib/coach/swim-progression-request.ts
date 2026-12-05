import type { ReplyStore } from "./reply-store";
import type { SwimProgression } from "./swim-progression";
import { writeDecision, writeEffort, type SwimProgressionActions, type SwimProgressionWritten } from "./swim-progression-write";

/** What the coach answers to the athlete giving the week's swims an effort, putting the question aside, or deciding on the recommendation for the week ahead. */
export type SwimProgressionBody =
  | { kind: "effort" }
  | { kind: "skipped" }
  | { kind: "applied" }
  | { kind: "kept" }
  | { kind: "changed" }
  | { kind: "refused"; message: string }
  | { kind: "not_set_up" }
  | { kind: "failed" };

export type SwimProgressionDeps = {
  /** The week to ask about or the recommendation for the week ahead, read again with the athlete's own client. Null when there is none, and when it cannot be read. */
  read: () => Promise<SwimProgression | null>;
  actions: SwimProgressionActions;
  replies: Pick<ReplyStore, "keepSwimEffortAsked">;
  env: Record<string, string | undefined>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROPOSAL = /^[0-9a-f]{32}$/;
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Asked =
  | { action: "effort"; planId: string; week: number; rpe: number }
  | { action: "skip"; planId: string; week: number }
  | { action: "apply" | "keep"; planId: string; proposalId: string };

/** What the athlete asked for, as far as it is read: the plan and week or recommendation it is about, and the effort. What the week was is read again from the record. */
function askedOf(body: unknown): Asked | null {
  if (!isRow(body) || typeof body["planId"] !== "string" || !UUID.test(body["planId"])) return null;
  const planId = body["planId"];
  const week = body["week"];
  switch (body["action"]) {
    case "effort": {
      const rpe = body["rpe"];
      return typeof week === "number" && Number.isInteger(week) && week >= 0 && typeof rpe === "number" && Number.isInteger(rpe) && rpe >= 0 && rpe <= 10 ? { action: "effort", planId, week, rpe } : null;
    }
    case "skip":
      return typeof week === "number" && Number.isInteger(week) && week >= 0 ? { action: "skip", planId, week } : null;
    case "apply":
    case "keep":
      return typeof body["proposalId"] === "string" && PROPOSAL.test(body["proposalId"]) ? { action: body["action"], planId, proposalId: body["proposalId"] } : null;
    default:
      return null;
  }
}

const answerOf = (written: SwimProgressionWritten, done: SwimProgressionBody): { status: number; body: SwimProgressionBody } => {
  switch (written.status) {
    case "written": return { status: 200, body: done };
    case "changed": return { status: 409, body: { kind: "changed" } };
    case "refused": return { status: 422, body: { kind: "refused", message: written.message } };
    case "off": return { status: 503, body: { kind: "not_set_up" } };
    default: return { status: 500, body: { kind: "failed" } };
  }
};

/**
 * The athlete giving the week's swims an effort, putting the question aside, or deciding on the swimming module's recommendation for the week ahead. The week or recommendation is read again and must be the one asked about: the effort
 * goes to the swims of that week that have none, with the module's own edit of a result, and a recommendation is decided with the module's own decision, which derives it again and refuses one that has changed. Nothing is taken of the page
 * but which week or recommendation, and the effort.
 */
export async function swimProgressionRequest(body: unknown, deps: SwimProgressionDeps): Promise<{ status: number; body: SwimProgressionBody }> {
  if (deps.env["COACH_WRITE_WEEKS"] !== "1") return { status: 503, body: { kind: "not_set_up" } };
  const asked = askedOf(body);
  if (!asked) return { status: 400, body: { kind: "failed" } };
  const current = await deps.read().catch(() => undefined);
  if (current === undefined) return { status: 500, body: { kind: "failed" } };

  if (asked.action === "effort" || asked.action === "skip") {
    const facts = current?.facts;
    if (facts?.kind !== "effort" || facts.planId !== asked.planId || facts.week !== asked.week) return { status: 409, body: { kind: "changed" } };
    if (asked.action === "skip") {
      try {
        await deps.replies.keepSwimEffortAsked({ planId: asked.planId, week: asked.week });
        return { status: 200, body: { kind: "skipped" } };
      } catch {
        return { status: 500, body: { kind: "failed" } };
      }
    }
    return answerOf(await writeEffort(current!.rows, asked.rpe, deps.actions), { kind: "effort" });
  }

  const facts = current?.facts;
  if (facts?.kind !== "proposal" || facts.planId !== asked.planId || facts.proposalId !== asked.proposalId) return { status: 409, body: { kind: "changed" } };
  const accepted = asked.action === "apply";
  return answerOf(await writeDecision(asked.planId, current!.planRevision, asked.proposalId, accepted ? "accepted" : "rejected", deps.actions), { kind: accepted ? "applied" : "kept" });
}
