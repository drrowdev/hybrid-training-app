import type { SupabaseClient } from "@supabase/supabase-js";
import { parseRoadmapState, parseStoredNote, type CoachRunView, type CoachState, type RoadmapState, type RunStatus, type StoredNote } from "./coach-state";
import { holdUsd, type SpendLedger } from "./provider";
import type { ReplyStore } from "./reply-store";
import type { Commitment } from "./coach-decisions";

export type ReviewFilter = { decision: Partial<Commitment> } | { nextCheck: { weekStart: string } };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** A run still running after this long was lost with the function that began it, and is failed so that the day can be tried again. Longer than any function the application runs lives. */
export const STALE_RUN_MS = 20 * 60_000;

/** The topic of the ledger entry that keeps what a model call cost when the call is not a run. */
export const MODEL_CALL_TOPIC = "model-call";

/** Postgres's code for a unique index refusing a second row. */
const UNIQUE_VIOLATION = "23505";

export type Claim = { claimed: true; id: string } | { claimed: false; run: CoachRunView };

/** What the coach keeps for one athlete. The client is the server's own, and every call is for the one athlete it was made for. */
export type CoachStore = {
  state(): Promise<CoachState | null>;
  /** A timestamp updates only that version and returns the new one. Null inserts only. Omit for independent settings or seeding. */
  saveState(patch: { intake?: Row; roadmap?: RoadmapState; shared?: boolean }, expected?: string | null): Promise<string | void>;
  /** Takes the day for a note, or says who has it: a run already running or done for the day. */
  claim(forDay: string, now?: Date): Promise<Claim>;
  /** Keeps the note and the roadmap it was written with, together or not at all. */
  finish(id: string, note: StoredNote, costUsd: number, roadmap: RoadmapState, expected: string): Promise<void>;
  fail(id: string, code: string, costUsd: number): Promise<void>;
  /** Gives up a claim that came to nothing, leaving no run. */
  release(id: string): Promise<void>;
  /** What the runs of the month the day falls in have cost. */
  spentInMonth(day: string): Promise<number>;
  latest(): Promise<CoachRunView | null>;
  /** The finished notes, newest first. */
  notes(limit: number, matching?: ReviewFilter, before?: string): Promise<(CoachRunView & { note: StoredNote })[]>;
};

const RUN_COLUMNS = "id, for_day, status, output, cost_usd, error, created_at";

function fail(what: string): never {
  throw new Error(`The coach's ${what} could not be read or kept.`);
}

function runOf(row: unknown): CoachRunView {
  if (!isRow(row)) return fail("run");
  const status = row["status"];
  return {
    id: String(row["id"]), forDay: String(row["for_day"]), status: (status === "done" || status === "failed" ? status : "running") satisfies RunStatus,
    note: parseStoredNote(row["output"]), costUsd: Number(row["cost_usd"]) || 0, error: typeof row["error"] === "string" ? row["error"] : null, createdAt: String(row["created_at"]),
  };
}

const errorCode = (code: string) => (/^[a-z0-9_.-]{1,64}$/i.test(code) ? code : "error");
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

export class CoachStateChanged extends Error {}

/** Split the complete logical chain, never append to a previous archive: undo and re-carry can shorten it. */
export function roadmapColumns(state: RoadmapState) {
  const { revisions } = state.roadmap;
  if (!revisions.length) return fail("roadmap");
  return {
    roadmap: { ...state, roadmap: { ...state.roadmap, revisions: revisions.slice(-1) } },
    revision_archive: revisions.slice(0, -1),
  };
}

export function coachStore(client: SupabaseClient, userId: string): CoachStore {
  return {
    async state() {
      const { data, error } = await client.from("coach_state").select("*").eq("user_id", userId).maybeSingle();
      if (error) return fail("state");
      if (!data) return null;
      const roadmap = parseRoadmapState(data["roadmap"]);
      const archive = data["revision_archive"] ?? [];
      if (!Array.isArray(archive)) return fail("roadmap");
      return {
        ...("revision_archive" in data ? {} : { storagePending: true as const }),
        intake: isRow(data["intake"]) ? data["intake"] : {},
        roadmap: roadmap && { ...roadmap, roadmap: { ...roadmap.roadmap, revisions: [...archive, ...roadmap.roadmap.revisions] } },
        shared: data["shared"] === true, ...(typeof data["updated_at"] === "string" ? { updatedAt: data["updated_at"] } : {}),
      };
    },

    async saveState(patch, expected) {
      const row: Row = {};
      if (patch.intake !== undefined) row["intake"] = patch.intake;
      if (patch.roadmap !== undefined) Object.assign(row, roadmapColumns(patch.roadmap));
      if (patch.shared !== undefined) row["shared"] = patch.shared;
      if (typeof expected === "string") {
        if (!patch.roadmap || patch.shared !== undefined) return fail("plan");
        const { data, error } = await client.rpc("coach_replace_plan", {
          p_user: userId, p_expected: expected, p_intake: patch.intake ?? null,
          p_roadmap: row["roadmap"], p_archive: row["revision_archive"],
        });
        if (error) fail("plan");
        if (data === null) throw new CoachStateChanged("Coach state changed.");
        if (typeof data !== "string") return fail("plan");
        return data;
      }
      const table = client.from("coach_state");
      const { error } = await (expected === null ? table.insert({ ...row, user_id: userId }) : table.upsert({ ...row, user_id: userId }, { onConflict: "user_id" }));
      if (error) fail("state");
    },

    async claim(forDay, now = new Date()) {
      const lost = await client.from("coach_runs")
        .update({ status: "failed", error: "abandoned", finished_at: now.toISOString() })
        .eq("user_id", userId).eq("status", "running").lt("created_at", new Date(now.getTime() - STALE_RUN_MS).toISOString());
      if (lost.error) fail("run");
      const made = await client.from("coach_runs").insert({ user_id: userId, kind: "week_note", for_day: forDay }).select("id").single();
      if (!made.error && isRow(made.data)) return { claimed: true, id: String(made.data["id"]) };
      if (made.error?.code !== UNIQUE_VIOLATION) return fail("run");
      const existing = await client.from("coach_runs").select(RUN_COLUMNS)
        .eq("user_id", userId).eq("kind", "week_note").eq("for_day", forDay).in("status", ["running", "done"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (existing.error || !existing.data) return fail("run");
      return { claimed: false, run: runOf(existing.data) };
    },

    async finish(id, note, costUsd, roadmap, expected) {
      const columns = roadmapColumns(roadmap);
      const { data, error } = await client.rpc("coach_finish_note", {
        p_run: id, p_user: userId, p_output: note, p_cost: round4(costUsd), p_roadmap: columns.roadmap,
        p_archive: columns.revision_archive, p_expected: expected,
      });
      if (error || typeof data !== "boolean") fail("note");
      if (!data) throw new CoachStateChanged("Coach state changed.");
    },

    async fail(id, code, costUsd) {
      const { error, data } = await client.from("coach_runs")
        .update({ status: "failed", error: errorCode(code), cost_usd: round4(costUsd), finished_at: new Date().toISOString() })
        .eq("id", id).eq("user_id", userId).eq("status", "running").select("id").maybeSingle();
      if (error || (!data && costUsd > 0)) fail("run");
    },

    async release(id) {
      const { error } = await client.from("coach_runs").delete().eq("id", id).eq("user_id", userId).eq("status", "running");
      if (error) fail("run");
    },

    async spentInMonth(day) {
      const first = `${day.slice(0, 7)}-01`;
      const next = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);
      const { data, error } = await client.from("coach_runs").select("cost_usd").eq("user_id", userId).gte("for_day", first).lt("for_day", next);
      if (error) return fail("spend");
      // A reply to the coach is a model call that is not a run: its cost is kept as what the app did, and counts against the month the same.
      const calls = await client.from("coach_memory").select("data").eq("user_id", userId).eq("kind", "action").eq("topic", MODEL_CALL_TOPIC).gte("recorded_at", `${first}T00:00:00Z`).lt("recorded_at", `${next}T00:00:00Z`);
      if (calls.error) return fail("spend");
      const cost = (row: unknown) => Number(isRow(row) ? row["cost_usd"] : 0) || 0;
      const called = (row: unknown) => (isRow(row) && isRow(row["data"]) ? Number(row["data"]["costUsd"]) || 0 : 0);
      return (data ?? []).reduce((sum, row) => sum + cost(row), 0) + (calls.data ?? []).reduce((sum, row) => sum + called(row), 0);
    },

    async latest() {
      const { data, error } = await client.from("coach_runs").select(RUN_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) return fail("run");
      return data ? runOf(data) : null;
    },

    async notes(limit, matching, before) {
      const query = client.from("coach_runs").select(RUN_COLUMNS)
        .eq("user_id", userId).eq("kind", "week_note").eq("status", "done");
      if (matching) query.contains("output", { decisionReviews: [matching] });
      if (before) query.lt("for_day", before);
      const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);
      if (error) return fail("run");
      // A run kept as done whose note cannot be read is left out: the page shows the notes it can.
      return (data ?? []).map(runOf).flatMap((run) => (run.note ? [{ ...run, note: run.note }] : []));
    },
  };
}

// Route bundles can load separate copies of this module in the same runtime.
type Month = { held: number; pending: number; generation: number };
const runtime = globalThis as typeof globalThis & { coachSpend?: Map<string, Month> };
const months = runtime.coachSpend ??= new Map<string, Month>();
function monthOf(day: string): Month {
  const key = day.slice(0, 7);
  let month = months.get(key);
  if (!month) months.set(key, month = { held: 0, pending: 0, generation: 0 });
  return month;
}

type StoredLedger = SpendLedger & { persisted(amount: number): void };

/** Billed calls stay visible to other requests until the enclosing write succeeds. A failed write leaves the charge counted locally. */
export function storedLedger(store: Pick<CoachStore, "spentInMonth">, onBilled?: (amount: number) => void): StoredLedger {
  const outstanding = new Map<Month, number>();
  async function read<T>(day: string, decide: (month: Month, spent: number) => T): Promise<T> {
    const month = monthOf(day);
    for (;;) {
      const generation = month.generation;
      const stored = await store.spentInMonth(day);
      // A write acknowledged during the read may be absent from its snapshot. Check and reserve in the same turn.
      if (generation === month.generation) return decide(month, stored + month.pending);
    }
  }
  return {
    spentUsd: (day) => read(day, (_, spent) => spent),
    async addUsd(day, amount) {
      const month = monthOf(day);
      month.pending += amount;
      outstanding.set(month, (outstanding.get(month) ?? 0) + amount);
      onBilled?.(amount);
    },
    persisted(amount) {
      for (const [month, owed] of outstanding) {
        if (amount <= 0) break;
        const paid = Math.min(amount, owed);
        month.pending = Math.max(0, month.pending - paid);
        month.generation++;
        outstanding.set(month, owed - paid);
        amount -= paid;
      }
    },
    reserve: (day, amount, cap) => read(day, (month, spent) => holdUsd(spent, amount, cap, month)),
  };
}

/** One reply can split the bill across a statement and a workout. Acknowledge each successful write separately. */
export function billingReplies(store: ReplyStore, ledger: StoredLedger): ReplyStore {
  const kept = async <T>(amount: number, write: Promise<T>) => {
    const result = await write;
    ledger.persisted(amount);
    return result;
  };
  return {
    ...store,
    keep: (value) => kept(value.costUsd, store.keep(value)),
    keepWeek: (value) => kept(value.costUsd, store.keepWeek(value)),
    keepSwim: (value) => kept(value.costUsd, store.keepSwim(value)),
    keepSeason: (value) => kept(value.costUsd, store.keepSeason(value)),
    keepLog: (value) => kept(value.costUsd, store.keepLog(value)),
    keepCost: (amount, purpose) => kept(amount, store.keepCost(amount, purpose)),
  };
}
