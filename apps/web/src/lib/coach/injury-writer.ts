import type { SupabaseClient } from "@supabase/supabase-js";
import { insertLimitation, setLimitationResolved } from "@/lib/limitations/write";
import { limitationSigOf, type InjuryWrite } from "./injury-writes";
import type { LimitationUndo } from "./undo";

export type InjuryWritten = { status: "written"; undo: LimitationUndo } | { status: "failed" };
export type InjuryUndone = { status: "undone" } | { status: "changed" } | { status: "failed" };

/** Writes what the athlete told the coach of their injuries to their injuries list, and takes it back out. */
export type InjuryWriter = {
  write(writes: readonly InjuryWrite[]): Promise<InjuryWritten>;
  undo(undo: LimitationUndo): Promise<InjuryUndone>;
};

/** The columns of an injury that the athlete can edit, which say whether a row is still as it was written. */
const EDITABLE = "kind, severity, region, affected_side, notes, affected_muscles, affected_movement_ids, allowed_movement_ids";

/**
 * Writes an accepted reading to the athlete's injuries list with their own client and the list's own insert and resolve, so that row-level security scopes every write and an injury is the row the list's form would make. An injury a proposal
 * adds has an id of its own, so that the same proposal applied twice adds it once. What is returned is what it takes to put back what was changed, and only what this call changed: an injury that was there already, or already as asked, changes
 * nothing and is not in it, so that a second try of the same proposal cannot take back what the first one wrote. A write that fails part of the way takes back what it had written.
 */
export function injuryWriter(own: SupabaseClient, userId: string): InjuryWriter {
  type Row = { id: string; severity: string; resolved_at: string | null; updated_at: string } & Record<string, unknown>;

  async function undoWrites(undo: LimitationUndo): Promise<InjuryUndone> {
    try {
      const ids = [...undo.created.map((entry) => entry.id), ...undo.severity.map((entry) => entry.id), ...undo.resolved];
      const read = ids.length > 0 ? await own.from("limitations").select(`id, resolved_at, updated_at, ${EDITABLE}`).eq("user_id", userId).in("id", ids) : { data: [], error: null };
      if (read.error) return { status: "failed" };
      const held = new Map((read.data ?? []).map((row) => [row.id as string, row as unknown as Row]));
      const versions = new Map([...held].map(([id, row]) => [id, row.updated_at]));
      if (Object.entries(undo.versions ?? {}).some(([id, version]) => held.has(id) && versions.get(id) !== version)) return { status: "changed" };
      // What the athlete has done to the list since is theirs: an injury they edited or resolved, or whose severity they set to something else, is not put back.
      const moved = undo.created.some((entry) => { const row = held.get(entry.id); return row !== undefined && ((row.resolved_at ?? null) !== null || limitationSigOf(row) !== entry.sig); })
        || undo.severity.some((entry) => { const row = held.get(entry.id); return row !== undefined && (((row.resolved_at ?? null) !== null && !undo.resolved.includes(entry.id)) || (row.severity !== entry.now && row.severity !== entry.was)); });
      if (moved) return { status: "changed" };
      for (const entry of undo.created) {
        if (!held.has(entry.id)) continue;
        const removed = await own.from("limitations").delete().eq("id", entry.id).eq("user_id", userId)
          .eq("updated_at", versions.get(entry.id)!).select("id").maybeSingle();
        if (removed.error) return { status: "failed" };
        if (!removed.data) return { status: "changed" };
      }
      for (const entry of undo.severity) {
        if (!held.has(entry.id)) continue;
        const back = await own.from("limitations").update({ severity: entry.was }).eq("id", entry.id).eq("user_id", userId)
          .eq("updated_at", versions.get(entry.id)!).select("updated_at").maybeSingle();
        if (back.error) return { status: "failed" };
        if (!back.data) return { status: "changed" };
        versions.set(entry.id, back.data.updated_at);
      }
      for (const id of undo.resolved) {
        if (!held.has(id)) continue;
        const reopened = await setLimitationResolved(own, userId, id, false, undefined, versions.get(id));
        if (!reopened.ok) return { status: reopened.conflict ? "changed" : "failed" };
      }
      return { status: "undone" };
    } catch {
      return { status: "failed" };
    }
  }

  return {
    async write(writes) {
      const undo: LimitationUndo = { created: [], severity: [], resolved: [] };
      const failed = async (): Promise<InjuryWritten> => { await undoWrites(undo); return { status: "failed" }; };
      try {
        for (const write of writes) {
          if (write.op === "create") {
            const made = await insertLimitation(own, userId, write.input, write.id);
            if (!made.ok) return await failed();
            if (made.created) {
              undo.created.push({ id: write.id, sig: limitationSigOf(made.row) });
              (undo.versions ??= {})[write.id] = String(made.row["updated_at"]);
            }
          } else if (write.op === "severity") {
            // Changed only while it is what they were shown: one that is already what was asked is left, and one that has become something else is not overwritten.
            const changed = await own.from("limitations").update({ severity: write.severity }).eq("id", write.id).eq("user_id", userId)
              .is("resolved_at", null).eq("severity", write.was).select("updated_at");
            if (changed.error) return await failed();
            if ((changed.data ?? []).length > 0) {
              if (write.severity !== write.was) {
                undo.severity.push({ id: write.id, was: write.was, now: write.severity });
                (undo.versions ??= {})[write.id] = changed.data![0]!.updated_at;
              }
            } else {
              const now = await own.from("limitations").select("severity").eq("id", write.id).eq("user_id", userId).is("resolved_at", null).maybeSingle();
              if (now.error || now.data?.severity !== write.severity) return await failed();
            }
          } else {
            const done = await setLimitationResolved(own, userId, write.id, true, undefined, undo.versions?.[write.id]);
            if (!done.ok) return await failed();
            if (done.changed) {
              undo.resolved.push(write.id);
              (undo.versions ??= {})[write.id] = done.version;
            }
          }
        }
        return { status: "written", undo };
      } catch {
        return await failed();
      }
    },

    undo: undoWrites,
  };
}
