import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReplyRequest, ReviewCheckpoint } from "./reply-request";
import type { SeasonStage } from "./season-stages";

const LEASE_MS = 6 * 60_000; // Longer than a worker can live.
const EXPIRY_MS = 24 * 60 * 60_000;
const MAX_FAILED_REPAIRS = 2;

// Each stage can advance only once. A shape retry must not consume the
// separate opportunity to fill a missing week or select conflicting rows.
function advancesStrategy(before: SeasonStage | undefined, after: SeasonStage | undefined) {
  if (before?.step !== "strategy" || after?.step !== "strategy" || before.conflicted) return false;
  if (after.conflicted) return true;
  if (before.coverage) return false;
  if (after.coverage) return true;
  return !before.retry && !!after.retry;
}

const queued: ReplyRequest = { status: 202, body: { kind: "review_queued" } };
const stale: ReplyRequest = { status: 409, body: { kind: "build_stale" } };
const failed: ReplyRequest = { status: 503, body: { kind: "failed", code: "review_interrupted" } };

export type ReviewStatus = { id: string; active: boolean; resumable: boolean; outcome: ReplyRequest["body"] | null; checking?: boolean };

/** The authenticated role cannot select checkpoint, even for its own review. */
export async function reviewStatus(client: SupabaseClient, userId: string): Promise<ReviewStatus | null> {
  const { data, error } = await client.from("coach_reviews").select("id,status,outcome,updated_at").eq("user_id", userId).maybeSingle();
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return null; // Deploy precedes migration.
    throw new Error("Could not read review status.");
  }
  if (!data || Date.parse(data.updated_at) <= Date.now() - EXPIRY_MS) return null;
  const active = ["queued", "running"].includes(data.status) && Date.parse(data.updated_at) > Date.now() - LEASE_MS;
  const checking = data.outcome?.kind === "checking_plan";
  return { id: data.id, active, resumable: !active && data.status !== "failed" && !data.outcome?.repairExhausted,
    ...(active && checking ? { checking: true } : {}), outcome: active ? null : checking ? failed.body : data.outcome ?? failed.body };
}

export function reviewJobs(admin: SupabaseClient, userId: string, send: (id: string) => Promise<void>, selection: string | null = null) {
  const table = () => admin.from("coach_reviews");
  const timestamp = () => new Date().toISOString();

  async function dispatch(id: string): Promise<ReplyRequest> {
    try {
      await send(id);
    } catch {
      // A lost acknowledgement must not cancel a delivery already claimed.
      const { data, error } = await table().update({ status: "paused", outcome: failed.body, updated_at: timestamp() })
        .eq("user_id", userId).eq("id", id).eq("status", "queued").select("id").maybeSingle();
      if (error) throw new Error("Could not pause review.");
      if (data) return { status: 503, body: { kind: "review_paused" } };
    }
    return queued;
  }

  async function start(checkpoint: ReviewCheckpoint): Promise<ReplyRequest> {
    const prior = await reviewStatus(admin, userId);
    if (prior?.active) return { status: 409, body: { kind: "review_busy" } };
    const id = randomUUID();
    const row = { id, user_id: userId, status: "queued", checkpoint: { ...checkpoint, selection }, outcome: null, updated_at: timestamp() };
    const expired = await table().delete().eq("user_id", userId).lt("updated_at", new Date(Date.now() - EXPIRY_MS).toISOString());
    if (expired.error) throw new Error("Could not expire review.");
    const result = prior
      ? await table().update(row).eq("user_id", userId).eq("id", prior.id).select("id").maybeSingle()
      : await table().insert(row).select("id").single();
    if (result.error && result.error.code !== "23505") throw new Error("Could not save review.");
    if (!result.data) return { status: 409, body: { kind: "review_busy" } };
    return dispatch(id);
  }

  async function resume(previous: string): Promise<ReplyRequest> {
    const prior = await reviewStatus(admin, userId);
    if (prior?.id !== previous || !prior.resumable) return stale;
    const id = randomUUID();
    // Existing paused jobs predate the strategy budget marker. Carry only
    // the failure category through the claim, not the private review data.
    const outcome = prior.outcome?.code === "output_limit" ? prior.outcome : null;
    const { data, error } = await table().update({ id, status: "queued", updated_at: timestamp(), outcome })
      .eq("user_id", userId).eq("id", previous).select("id").maybeSingle();
    if (error) throw new Error("Could not resume review.");
    return data ? dispatch(id) : stale;
  }

  async function run(id: string, process: (checkpoint: ReviewCheckpoint, next: (value: ReviewCheckpoint) => Promise<ReplyRequest>) => Promise<ReplyRequest>) {
    // Rotate the delivery ID between stages. Duplicates and late messages cannot spend again.
    const { data, error } = await table().update({ status: "running", updated_at: timestamp() })
      .eq("user_id", userId).eq("id", id).eq("status", "queued")
      .gte("updated_at", new Date(Date.now() - LEASE_MS).toISOString()).select("checkpoint,outcome").maybeSingle();
    if (error) throw new Error("Could not claim review.");
    if (!data) return;
    const { selection: queuedSelection, ...checkpoint }: ReviewCheckpoint & { selection?: string | null } = data.checkpoint;
    if (checkpoint.stage?.step === "strategy" && data.outcome?.code === "output_limit") checkpoint.stage.outputLimited = true;
    let nextId: string | undefined;
    let result: ReplyRequest;
    try {
      result = (queuedSelection ?? null) !== selection ? stale : await process(checkpoint, async (next) => {
        const before = checkpoint.stage?.step;
        const after = next.stage?.step;
        const advance = ((!before || before === "athlete") && !checkpoint.repair && after === "strategy") ||
          advancesStrategy(checkpoint.stage, next.stage) ||
          (before === "strategy" && (after === "programme" || after === "validation")) ||
          (before === "programme" && !checkpoint.repair?.draft && after === "validation");
        const correct = next.repair && (!checkpoint.repair || (!checkpoint.repair.draft && next.repair.draft)) &&
          ((!before && !after) || (before === "validation" && after === "programme"));
        const afterPatch = before === "programme" && after === "programme" && checkpoint.repair?.draft &&
          !checkpoint.repair.plan && !checkpoint.repair.afterPatch && next.repair?.afterPatch && next.repair.plan && !next.repair.draft;
        if (!advance && !correct && !afterPatch) throw new Error("Invalid review transition.");
        const delivery = randomUUID();
        // Only the stage is public to the owner. Never expose the draft or checkpoint.
        const outcome = next.repair || after === "validation" ? { kind: "checking_plan" } : null;
        const saved = await table().update({ checkpoint: { ...next, selection }, status: "queued", outcome, id: delivery, updated_at: timestamp() })
          .eq("user_id", userId).eq("id", id).eq("status", "running").select("id").single();
        if (saved.error) throw new Error("Could not save review stage.");
        nextId = delivery;
        return queued;
      });
    } catch {
      console.error(JSON.stringify({ event: "coach_review_interrupted" }));
      result = failed;
    }
    if (nextId) {
      await dispatch(nextId);
      return;
    }
    const { kind, code } = result.body;
    const done = kind === "previewed" || kind === "nothing" || (kind === "stopped" && result.body.reason === "not_shared");
    const recoverable = checkpoint.repair?.draft || checkpoint.repair?.plan || (checkpoint.stage && checkpoint.stage.step !== "validation");
    const exhausted = ((checkpoint.stage?.step === "validation" ||
      (checkpoint.stage?.step === "strategy" && checkpoint.stage.partial && !checkpoint.stage.conflicted)) && code === "not_read") ||
      (checkpoint.stage?.step === "strategy" && (checkpoint.stage.outputLimited || checkpoint.stage.conflicted) && code === "output_limit");
    const retry = kind === "failed" && (exhausted || ["timeout", "rate_limited", "connection", "unavailable", "review_interrupted", "export"].includes(String(code)) ||
      (recoverable && (code === "over_budget" || code === "output_limit" ||
        (code === "not_read" && (!checkpoint.repair?.draft || result.body.issue === "commitments")))));
    // A transport failure says nothing about the repair. Bound repeated
    // invalid replies for this draft without deleting its private checkpoint.
    const rejected = code === "not_read" && ((checkpoint.repair?.draft && result.body.issue === "commitments") ||
      (checkpoint.stage?.step === "strategy" && (checkpoint.stage.retry || checkpoint.stage.conflicted)));
    const failedRepairs = (checkpoint.failedRepairs ?? 0) + (rejected ? 1 : 0);
    const write = done ? table().delete() : table().update({
      status: retry ? "paused" : "failed",
      outcome: exhausted || failedRepairs >= MAX_FAILED_REPAIRS ? { ...result.body, repairExhausted: true } : result.body, updated_at: timestamp(),
      checkpoint: retry ? { ...checkpoint, selection, failedRepairs, ...(result.body.assessmentSaved ? { findingsSaved: true } : {}) } : null,
    });
    const finished = await write.eq("user_id", userId).eq("id", id).eq("status", "running");
    if (finished.error) throw new Error("Could not finish review.");
  }
  return { start, resume, run };
}
