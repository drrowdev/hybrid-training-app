import { createHash } from "node:crypto";
import type { DayOf } from "./conversation";
import type { StoredReply } from "./reply-store";

export type FollowUp = {
  symptom?: true;
  asked?: string[];
  updates?: { ref: string; status: "clarified" | "resolved"; quote: string }[];
};

export type OpenReport = {
  ref: string;
  on: string;
  text: string;
  status: "open" | "clarified";
  symptom: boolean;
  coachAsked: string[];
  clarifications: { on: string; text: string }[];
};

// Stable across pagination and restarts, without sending ledger keys to the model.
export const reportRef = (id: string) => `r${createHash("sha256").update(id).digest("hex").slice(0, 16)}`;

export function followUpOf(value: unknown, words: string, open?: readonly OpenReport[]): FollowUp {
  if (!value || typeof value !== "object") return {};
  const data = value as Record<string, unknown>;
  const asked = Array.isArray(data.asked) ? data.asked.filter((line): line is string => typeof line === "string") : [];
  const updates = Array.isArray(data.updates) ? data.updates.flatMap((item): NonNullable<FollowUp["updates"]> => {
    if (!item || typeof item !== "object") return [];
    const { ref, status, quote } = item;
    if (typeof ref !== "string" || (open && !open.some((report) => report.ref === ref))) return [];
    if (status !== "clarified" && status !== "resolved") return [];
    if (typeof quote !== "string" || !quote.trim() || !words.includes(quote)) return [];
    return [{ ref, status, quote }];
  }) : [];
  return { ...(data.symptom === true ? { symptom: true } : {}), ...(asked.length ? { asked } : {}), ...(updates.length ? { updates } : {}) };
}

/** Only later athlete statements can close a report. Answering a question need not mean recovery. */
export function openReportsOf(rows: readonly StoredReply[], day: DayOf): OpenReport[] {
  const open = new Map<string, OpenReport>();
  for (const row of rows) {
    const follow = row.followUp;
    if (!follow || row.form) continue;
    const on = day(row.recordedAt);
    const text = row.answers?.map((answer) => answer.text).join("\n") ?? row.text;
    for (const update of follow.updates ?? []) {
      const report = open.get(update.ref);
      if (!report) continue;
      if (update.status === "resolved" || (!report.symptom && !follow.symptom)) {
        open.delete(update.ref);
      } else {
        report.symptom = true;
        report.status = "clarified";
        report.clarifications.push({ on, text });
        report.coachAsked = follow.asked ?? [];
      }
    }
    if (follow.updates?.some((item) => item.status === "clarified") || (!follow.symptom && !follow.asked?.length)) continue;
    const ref = reportRef(row.id);
    open.set(ref, { ref, on, text, status: "open", symptom: !!follow.symptom, coachAsked: follow.asked ?? [], clarifications: [] });
  }
  return [...open.values()];
}
