import { coachConfigForApp } from "./app-config";
import { CoachConfigError } from "./config";
import type { CoachStore } from "./coach-store";
import { storedLedger } from "./coach-store";
import { runWeekNote, type RunOutcome } from "./coach-run";
import { askCoach, type AzureConfig, type ProviderDeps } from "./provider";
import type { Ask } from "./week-run";

export type NoteRequest = { status: number; body: { kind: string; [key: string]: unknown } };

export type NoteRequestDeps = {
  store: CoachStore;
  /** The athlete's own export, read with their own client. */
  readExport: () => Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false }>;
  env: Record<string, string | undefined>;
  ask?: (config: AzureConfig, call: Parameters<Ask>[0], deps: ProviderDeps) => ReturnType<Ask>;
  now?: Date;
};

/** What the browser is told of a run: what happened and, for a failure, its code. Never the note, which the page reads from where it is kept, and never what was sent. */
export function describeOutcome(outcome: RunOutcome): NoteRequest["body"] {
  switch (outcome.kind) {
    case "written": return { kind: "written" };
    case "already": return { kind: "already", status: outcome.run.status };
    case "nothing_new": return { kind: "nothing_new" };
    case "stopped": return { kind: "stopped", reason: outcome.reason };
    case "failed": return { kind: "failed", code: outcome.code };
  }
}

/**
 * Writes this week's note for the athlete the store is for. Nothing is read or asked unless the athlete has a coach and has chosen to share, and a model that is not configured is said to be
 * so before anything is read. The routes are thin: who the athlete is, and the clients, are theirs to give.
 */
export async function writeNoteRequest(deps: NoteRequestDeps): Promise<NoteRequest> {
  const state = await deps.store.state();
  if (!state) return { status: 404, body: { kind: "no_coach" } };
  if (!state.shared) return { status: 200, body: { kind: "stopped", reason: "not_shared" } };

  let config: AzureConfig;
  try {
    config = coachConfigForApp(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return { status: 503, body: { kind: "not_set_up" } };
    throw error;
  }
  const exported = await deps.readExport();
  if (!exported.ok) return { status: 503, body: { kind: "failed", code: "export" } };

  const ask: Ask = (call) => (deps.ask ?? askCoach)(config, call, { ledger: storedLedger(deps.store) });
  const outcome = await runWeekNote({ store: deps.store, raw: exported.payload, ask, ...(deps.now ? { now: deps.now } : {}) });
  return { status: 200, body: describeOutcome(outcome) };
}
