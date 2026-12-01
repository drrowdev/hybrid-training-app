import type { ThreadItem } from "./coach-view";

export type LiveNotice = { id: number; tone: "plain" | "warn"; text: string };

/** What the page holds while a request is in flight or has just been decided, on top of what the server shows. */
export type LiveState = {
  /** The words just sent, shown until the page has been read back with them. */
  sent: { text: string; quote: string | null } | null;
  sending: boolean;
  refreshing: boolean;
  /** A note is being written, or the week is being laid out. */
  working: boolean;
  /** The line that says how the last attempt went. */
  notice: LiveNotice | null;
  /** Suggestions the athlete dismissed, and cards they have just answered, which the server has not yet shown back. */
  dismissed: ReadonlySet<string>;
  closed: ReadonlyMap<string, "applied" | "dismissed">;
};

/**
 * The thread as the page draws it: what the server shows, with what the athlete has just decided applied to it, and above it what is in flight. The thread has the newest at the top, so the line about the last attempt,
 * the coach at work and the words just sent come first, in that order, and what the server shows follows.
 */
export function liveThread(base: readonly ThreadItem[], state: LiveState): ThreadItem[] {
  const shown = base.map((item): ThreadItem => {
    if (item.kind === "note" && item.note.suggestion && state.dismissed.has(item.id)) return { ...item, note: { ...item.note, suggestion: { ...item.note.suggestion, dismissed: true } } };
    const decided = item.kind === "preview" || item.kind === "week" || item.kind === "log" ? state.closed.get(item.id) : undefined;
    if (item.kind === "week" && decided && item.week.status === "open") return { ...item, week: { ...item.week, status: decided === "applied" ? "accepted" : "dismissed" } };
    if (item.kind === "log" && decided && item.log.status === "open") return { ...item, log: { ...item.log, status: decided === "applied" ? "saved" : "dismissed" } };
    return item.kind === "preview" && decided && item.preview.status === "open" ? { ...item, preview: { ...item.preview, status: decided } } : item;
  });
  const top: ThreadItem[] = [];
  const { notice, sent } = state;
  if (notice && !shown.some((item) => item.kind === "notice" && item.text === notice.text)) top.push({ kind: "notice", id: `notice-${notice.id}`, tone: notice.tone, text: notice.text });
  if ((state.working || state.sending) && !shown.some((item) => item.kind === "typing")) top.push({ kind: "typing", id: "typing" });
  if (sent && (state.sending || state.refreshing)) top.push({ kind: "athlete", id: "sending", text: sent.text, quote: sent.quote });
  return [...top, ...shown];
}
