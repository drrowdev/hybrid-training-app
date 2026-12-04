import type { ReplyStore } from "./reply-store";
import { swimResultCandidates } from "./swim-result-match";
import type { SwimResultFacts } from "./swim-result-read";
import type { SwimResultWriter } from "./swim-result-writer";

/** What the coach answers to the athlete recording a watch swim as a swim of their plan, or putting it aside. */
export type SwimResultBody =
  | { kind: "recorded" }
  | { kind: "declined" }
  | { kind: "changed" }
  | { kind: "refused"; message: string }
  | { kind: "not_set_up" }
  | { kind: "failed" };

export type SwimResultDeps = {
  /** What offering a swim depends on, read with the athlete's own client, and null when it could not be read. */
  facts: () => Promise<SwimResultFacts | null>;
  today: string;
  writer: SwimResultWriter;
  replies: Pick<ReplyStore, "keepSwimRecorded" | "keepSwimDeclined">;
  env: Record<string, string | undefined>;
};

const ID = /^\d{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

type Asked = { action: "record"; workoutId: string; activityId: string; rpe: number | null } | { action: "decline"; activityId: string };

/** What the athlete asked for, as far as it is read: nothing is taken of it but the swim of the watch, the swim of the plan and the effort they gave it. What the swim was is read again from the record. */
function askedOf(body: unknown): Asked | null {
  if (!isRow(body) || typeof body["activityId"] !== "string" || !ID.test(body["activityId"])) return null;
  if (body["action"] === "decline") return { action: "decline", activityId: body["activityId"] };
  if (body["action"] !== "record" || typeof body["workoutId"] !== "string" || !UUID.test(body["workoutId"])) return null;
  const rpe = body["rpe"];
  if (rpe !== undefined && rpe !== null && !(typeof rpe === "number" && Number.isInteger(rpe) && rpe >= 0 && rpe <= 10)) return null;
  return { action: "record", workoutId: body["workoutId"], activityId: body["activityId"], rpe: typeof rpe === "number" ? rpe : null };
}

/**
 * The athlete recording a watch swim as a swim of their plan, or putting it aside. The swim is read again from the watch's record and the plan: it is recorded only as the swim of the plan it is taken for now, with what the watch recorded
 * of it, and nothing the page sent but which swim and the effort. What is recorded is the swimming module's own result; the coach keeps that the swim of the watch is settled, so that it is not offered for another swim of the plan.
 */
export async function swimResultRequest(body: unknown, deps: SwimResultDeps): Promise<{ status: number; body: SwimResultBody }> {
  if (deps.env["COACH_WRITE_WEEKS"] !== "1") return { status: 503, body: { kind: "not_set_up" } };
  const asked = askedOf(body);
  if (!asked) return { status: 400, body: { kind: "failed" } };

  if (asked.action === "decline") {
    try {
      await deps.replies.keepSwimDeclined({ activityId: asked.activityId });
      return { status: 200, body: { kind: "declined" } };
    } catch {
      return { status: 500, body: { kind: "failed" } };
    }
  }

  // A swim recorded already, whose answer was lost, is recorded: it is not recorded twice.
  const before = await deps.writer.recorded(asked.workoutId, asked.activityId);
  if (before) return keepRecorded(asked, before, deps);
  const facts = await deps.facts().catch(() => null);
  if (!facts) return { status: 500, body: { kind: "failed" } };
  const candidate = swimResultCandidates({ ...facts, today: deps.today }).find((entry) => entry.activityId === asked.activityId && entry.workoutId === asked.workoutId);
  if (!candidate) return { status: 409, body: { kind: "changed" } };
  const written = await deps.writer.record({ candidate, rpe: asked.rpe });
  switch (written.status) {
    case "recorded": return keepRecorded(asked, written.sessionId, deps);
    case "changed": return { status: 409, body: { kind: "changed" } };
    case "refused": return { status: 422, body: { kind: "refused", message: written.message } };
    case "off": return { status: 503, body: { kind: "not_set_up" } };
    default: return { status: 500, body: { kind: "failed" } };
  }
}

/** The swim is recorded whether or not the coach could keep that it is: it is said in the log, and the swim of the plan it is recorded as is no longer one to record. */
async function keepRecorded(asked: Extract<Asked, { action: "record" }>, sessionId: string, deps: SwimResultDeps): Promise<{ status: number; body: SwimResultBody }> {
  await deps.replies.keepSwimRecorded({ activityId: asked.activityId, workoutId: asked.workoutId, sessionId }).catch(() => { console.error(JSON.stringify({ event: "coach_swim_mark_failed" })); });
  return { status: 200, body: { kind: "recorded" } };
}
