import type { ThreadItem, WeekReviewView, WeekWrittenView } from "./coach-view";

export type LiveNotice = { id: number; tone: "plain" | "warn"; text: string };

/** What the page holds while a request is in flight or has just been decided, on top of what the server shows. */
export type LiveState = {
  /** The words just sent, shown until the page has been read back with them. */
  sent: { text: string; quote: string | null } | null;
  sending: boolean;
  refreshing: boolean;
  /** A note is being written, or the week or the swims are being planned. */
  working: boolean;
  reviewing?: "reviewing" | "checking";
  /** The line that says how the last attempt went. */
  notice: LiveNotice | null;
  /** Suggestions the athlete dismissed, and cards they have just answered, which the server has not yet shown back. */
  dismissed: ReadonlySet<string>;
  closed: ReadonlyMap<string, "applied" | "dismissed" | "undone" | "returned">;
  /** The cards just applied that can be put back, as the server said when it applied them. */
  undoable?: ReadonlySet<string>;
  /** Weeks the server asked the athlete to confirm before adding them to their plan, and what the weeks just accepted added. */
  reviews?: ReadonlyMap<string, WeekReviewView>;
  written?: ReadonlyMap<string, WeekWrittenView>;
};

/**
 * The thread as the page draws it: what the server shows, with what the athlete has just decided applied to it, and above it what is in flight. The thread has the newest at the top, so the line about the last attempt,
 * the coach at work and the words just sent come first, in that order, and what the server shows follows.
 */
export function liveThread(base: readonly ThreadItem[], state: LiveState): ThreadItem[] {
  // A workout put back that came back as a card is out of the way: the card that stands in its place is drawn when the page is read back. So is an accepted week or swimming plan that was taken out of the athlete's plan, whether or not it came back as a card.
  const away = (item: ThreadItem): boolean => {
    const closed = state.closed.get(item.id);
    if (item.kind === "log") return closed === "returned" && (item.log.status === "saved" || item.log.status === "removed");
    if (item.kind === "week") return (closed === "returned" || closed === "undone") && item.week.status === "accepted";
    if (item.kind === "swim") return (closed === "returned" || closed === "undone") && item.swim.status === "accepted";
    // The offer to write the swims again is the page's and not a proposal that was kept: it is gone once the athlete says not now.
    if (item.kind === "swim-offer") return closed === "dismissed";
    return false;
  };
  const shown = base.filter((item) => !away(item)).map((item): ThreadItem => {
    if (item.kind === "note" && item.note.suggestion && state.dismissed.has(item.id)) return { ...item, note: { ...item.note, suggestion: { ...item.note.suggestion, dismissed: true } } };
    const closed = item.kind === "preview" || item.kind === "week" || item.kind === "swim" || item.kind === "log" ? state.closed.get(item.id) : undefined;
    // What a card was just decided as; a workout that came back as a card is not a decision of its own card.
    const decided = closed === "returned" ? undefined : closed;
    const undoable = state.undoable?.has(item.id) ? { undoable: true as const } : {};
    if (item.kind === "swim") {
      const status = decided && decided !== "undone" && item.swim.status === "open" ? (decided === "applied" ? "accepted" as const : "dismissed" as const) : item.swim.status;
      return status === item.swim.status && !(status === "accepted" && state.undoable?.has(item.id)) ? item : { ...item, swim: { ...item.swim, status, ...(status === "accepted" ? undoable : {}) } };
    }
    if (item.kind === "week") {
      const status = decided && decided !== "undone" && item.week.status === "open" ? (decided === "applied" ? "accepted" as const : "dismissed" as const) : item.week.status;
      const review = status === "open" ? state.reviews?.get(item.id) : undefined;
      const written = status === "accepted" ? state.written?.get(item.id) : undefined;
      const offered = status === "accepted" && state.undoable?.has(item.id) === true;
      if (status === item.week.status && !review && !written && !offered) return item;
      return { ...item, week: { ...item.week, status, ...(review ? { review } : {}), ...(written ? { written } : {}), ...(offered ? { undoable: true as const } : {}) } };
    }
    if (item.kind === "log" && decided === "undone" && item.log.status === "saved") return { ...item, log: { ...item.log, status: "removed" } };
    if (item.kind === "log" && decided && decided !== "undone" && item.log.status === "open") return { ...item, log: { ...item.log, status: decided === "applied" ? "saved" : "dismissed", ...(decided === "applied" ? undoable : {}) } };
    if (item.kind === "preview" && decided === "undone" && item.preview.status === "applied") return { ...item, preview: { ...item.preview, status: "undone" } };
    return item.kind === "preview" && decided && decided !== "undone" && item.preview.status === "open" ? { ...item, preview: { ...item.preview, status: decided, ...(decided === "applied" ? undoable : {}) } } : item;
  });
  const top: ThreadItem[] = [];
  const { notice, sent } = state;
  if (notice && !shown.some((item) => item.kind === "notice" && item.text === notice.text)) top.push({ kind: "notice", id: `notice-${notice.id}`, tone: notice.tone, text: notice.text });
  if ((state.working || state.sending) && !shown.some((item) => item.kind === "typing")) top.push({ kind: "typing", id: "typing" });
  if (state.reviewing && !state.sending) top.push({ kind: "notice", id: "review-progress", tone: "plain", coach: true,
    text: state.reviewing === "checking" ? "Checking the proposed changes…" : "Reviewing your training and plan…" });
  if (sent && (state.sending || state.refreshing || state.reviewing)) top.push({ kind: "athlete", id: "sending", text: sent.text, quote: sent.quote });
  return [...top, ...shown];
}
