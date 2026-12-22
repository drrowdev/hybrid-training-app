import { describe, expect, it } from "vitest";
import type { ThreadItem } from "./coach-view";
import { liveThread, type LiveState } from "./live-thread";

describe("the thread as it is drawn while something is in flight", () => {
  const note: ThreadItem = { kind: "notice", id: "n", tone: "plain", text: "old" };
  const base: LiveState = { sent: null, sending: false, refreshing: false, working: false, notice: null, dismissed: new Set(), closed: new Map() };
  const ids = (items: ThreadItem[]) => items.map((item) => item.id);

  it("keeps one progress row alongside the request while the review advances", () => {
    const sent = { text: "Review my plan", quote: null };
    const start = liveThread([note], { ...base, sent, reviewing: "reviewing" });
    const check = liveThread([note], { ...base, sent, reviewing: "checking" });
    expect(ids(start)).toEqual(["review-progress", "sending", "n"]);
    expect(ids(check)).toEqual(ids(start));
    expect(check[0]).not.toEqual(start[0]);
    expect(ids(liveThread([note], { ...base, reviewing: "checking" }))).toEqual(["review-progress", "n"]);
  });

  it("shows what is in flight above what the server shows, the line about the last attempt first, the coach at work next and the words just sent after", () => {
    const state: LiveState = { ...base, sent: { text: "hi", quote: null }, sending: true, notice: { id: 3, tone: "warn", text: "Couldn't." } };
    expect(ids(liveThread([note], state))).toEqual(["notice-3", "typing", "sending", "n"]);
  });

  it("changes only what is varied: nothing in flight is the server's thread as it is, and the words are shown only while they are being sent or the page is read back", () => {
    expect(liveThread([note], base)).toEqual([note]);
    const sent = { text: "hi", quote: "Why?" };
    expect(ids(liveThread([note], { ...base, sent, refreshing: true }))).toEqual(["sending", "n"]);
    expect(ids(liveThread([note], { ...base, sent }))).toEqual(["n"]);
    expect(ids(liveThread([note], { ...base, working: true }))).toEqual(["typing", "n"]);
  });

  it("does not show the coach at work twice, nor a line the thread already holds", () => {
    const typing: ThreadItem = { kind: "typing", id: "typing" };
    expect(ids(liveThread([typing, note], { ...base, working: true, sending: true }))).toEqual(["typing", "n"]);
    expect(ids(liveThread([note], { ...base, notice: { id: 1, tone: "plain", text: "old" } }))).toEqual(["n"]);
  });

  it("shows a card the athlete has just answered as answered, and a suggestion they dismissed as dismissed, until the server shows it back", () => {
    const week = { kind: "week", id: "w", week: { status: "open" } } as unknown as ThreadItem;
    const log = { kind: "log", id: "l", log: { status: "open" } } as unknown as ThreadItem;
    const preview = { kind: "preview", id: "p", preview: { status: "open" } } as unknown as ThreadItem;
    const closed = new Map<string, "applied" | "dismissed">([["w", "applied"], ["l", "applied"], ["p", "dismissed"]]);
    const shown = liveThread([week, log, preview], { ...base, closed });
    expect((shown[0] as { week: { status: string } }).week.status).toBe("accepted");
    expect((shown[1] as { log: { status: string } }).log.status).toBe("saved");
    expect((shown[2] as { preview: { status: string } }).preview.status).toBe("dismissed");
    const answered = { kind: "week", id: "w", week: { status: "accepted" } } as unknown as ThreadItem;
    expect((liveThread([answered], { ...base, closed: new Map([["w", "dismissed"]]) })[0] as { week: { status: string } }).week.status).toBe("accepted");
    const suggestion = { kind: "note", id: "n1", note: { suggestion: { text: "Wait.", dismissed: false } } } as unknown as ThreadItem;
    expect((liveThread([suggestion], { ...base, dismissed: new Set(["n1"]) })[0] as { note: { suggestion: { dismissed: boolean } } }).note.suggestion.dismissed).toBe(true);
    expect((liveThread([suggestion], base)[0] as { note: { suggestion: { dismissed: boolean } } }).note.suggestion.dismissed).toBe(false);
  });

  it("shows a change that was just applied with a way to put it back only when the server said there is one, and puts it back when the athlete does", () => {
    const log = { kind: "log", id: "l", log: { status: "open" } } as unknown as ThreadItem;
    const preview = { kind: "preview", id: "p", preview: { status: "open" } } as unknown as ThreadItem;
    const closed = new Map<string, "applied" | "dismissed" | "undone">([["l", "applied"], ["p", "applied"]]);
    const plain = liveThread([log, preview], { ...base, closed });
    expect((plain[0] as { log: object }).log).not.toHaveProperty("undoable");
    expect((plain[1] as { preview: object }).preview).not.toHaveProperty("undoable");
    const kept = liveThread([log, preview], { ...base, closed, undoable: new Set(["l"]) });
    expect((kept[0] as { log: { undoable?: true } }).log.undoable).toBe(true);
    expect((kept[1] as { preview: object }).preview).not.toHaveProperty("undoable");
    const both = liveThread([log, preview], { ...base, closed, undoable: new Set(["l", "p"]) });
    expect((both[1] as { preview: { status: string; undoable?: true } }).preview).toMatchObject({ status: "applied", undoable: true });

    const saved = { kind: "log", id: "l", log: { status: "saved", undoable: true } } as unknown as ThreadItem;
    const applied = { kind: "preview", id: "p", preview: { status: "applied", undoable: true } } as unknown as ThreadItem;
    const back = liveThread([saved, applied], { ...base, closed: new Map([["l", "undone"], ["p", "undone"]]) });
    expect((back[0] as { log: { status: string } }).log.status).toBe("removed");
    expect((back[1] as { preview: { status: string } }).preview.status).toBe("undone");
  });

  it("shows a week that asks to be confirmed only while it is open, and what an accepted week added only once it is accepted", () => {
    const review = { revision: "a".repeat(32), replaces: "Hybrid block", replacesBlockId: "b1", overlaps: [] };
    const written = { added: [{ date: "2027-01-19", title: "Lift" }], notAdded: [] };
    const open = { kind: "week", id: "w", week: { status: "open" } } as unknown as ThreadItem;
    const accepted = { kind: "week", id: "w", week: { status: "accepted" } } as unknown as ThreadItem;
    const state = { ...base, reviews: new Map([["w", review]]), written: new Map([["w", written]]) };
    expect((liveThread([open], state)[0] as { week: object }).week).toEqual({ status: "open", review });
    expect((liveThread([accepted], state)[0] as { week: object }).week).toEqual({ status: "accepted", written });
    // Just accepted, before the server shows it back: accepted, with what was added, and no longer asking.
    expect((liveThread([open], { ...state, closed: new Map([["w", "applied"]]) })[0] as { week: object }).week).toEqual({ status: "accepted", written });
    expect((liveThread([open], { ...state, closed: new Map([["w", "dismissed"]]) })[0] as { week: object }).week).toEqual({ status: "dismissed" });
    expect(liveThread([open], base)).toEqual([open]);
  });

  it("shows a swimming plan the athlete has just accepted or declined as that, until the server shows it back, and leaves the questions and a plan already decided as they are", () => {
    const open = { kind: "swim", id: "s", swim: { status: "open", summary: "6 weeks" } } as unknown as ThreadItem;
    const accepted = { kind: "swim", id: "s", swim: { status: "accepted" } } as unknown as ThreadItem;
    const ask = { kind: "swim-ask", id: "a", ask: { status: "open", questions: [] } } as unknown as ThreadItem;
    const status = (item: ThreadItem | undefined) => (item as { swim: { status: string } }).swim.status;
    expect(status(liveThread([open], { ...base, closed: new Map([["s", "applied"]]) })[0])).toBe("accepted");
    expect(status(liveThread([open], { ...base, closed: new Map([["s", "dismissed"]]) })[0])).toBe("dismissed");
    expect(liveThread([open], base)).toEqual([open]);
    expect(liveThread([open], { ...base, closed: new Map([["s", "applied"]]) })[0]).toMatchObject({ swim: { summary: "6 weeks" } });
    expect(status(liveThread([accepted], { ...base, closed: new Map([["s", "dismissed"]]) })[0])).toBe("accepted");
    expect(status(liveThread([open], { ...base, closed: new Map([["s", "undone"]]) })[0])).toBe("open");
    expect(liveThread([ask], { ...base, closed: new Map([["a", "dismissed"]]) })).toEqual([ask]);
  });

  it("puts the offer to write the swims again away once the athlete says not now, and keeps it otherwise; a card that is not the offer is not put away by the same word", () => {
    const offer = { kind: "swim-offer", id: "swim-offer", offer: { was: "50 m", now: "25 m" } } as unknown as ThreadItem;
    const ask = { kind: "swim-ask", id: "a", ask: { status: "open", questions: [] } } as unknown as ThreadItem;
    expect(liveThread([offer], base)).toEqual([offer]);
    expect(liveThread([offer], { ...base, closed: new Map([["swim-offer", "dismissed"]]) })).toEqual([]);
    expect(liveThread([ask], { ...base, closed: new Map([["a", "dismissed"]]) })).toEqual([ask]);
  });

  it("takes a workout that came back as a card out of the way until the page is read back, and does not take one that did not", () => {
    const saved = { kind: "log", id: "l", log: { status: "saved", undoable: true } } as unknown as ThreadItem;
    const removed = { kind: "log", id: "r", log: { status: "removed" } } as unknown as ThreadItem;
    const open = { kind: "log", id: "o", log: { status: "open" } } as unknown as ThreadItem;
    const week = { kind: "week", id: "w", week: { status: "accepted" } } as unknown as ThreadItem;
    const returned = new Map<string, "returned">([["l", "returned"], ["r", "returned"], ["o", "returned"], ["w", "returned"]]);
    expect(ids(liveThread([saved, removed, open, week], { ...base, closed: returned }))).toEqual(["o"]);
    // What is not put back is not decided by it: an open card stays open.
    const rest = liveThread([open], { ...base, closed: returned });
    expect((rest[0] as { log: { status: string } }).log.status).toBe("open");
    // Varying one input: put back with no card to take its place, the workout is shown as removed.
    const shown = liveThread([saved], { ...base, closed: new Map([["l", "undone"]]) });
    expect((shown[0] as { log: { status: string } }).log.status).toBe("removed");
    expect(ids(liveThread([saved, removed, open], base))).toEqual(["l", "r", "o"]);
  });

  it("offers to take back an accepted week or swimming plan only while the page says it can be, and takes it out of the way once it was taken back", () => {
    const week = { kind: "week", id: "w", week: { status: "accepted" } } as unknown as ThreadItem;
    const swim = { kind: "swim", id: "s", swim: { status: "accepted" } } as unknown as ThreadItem;
    const flag = (item: ThreadItem | undefined) => {
      const card = item as unknown as { week?: { undoable?: true }; swim?: { undoable?: true } };
      return (card.week ?? card.swim)?.undoable;
    };
    const offered = { ...base, undoable: new Set(["w", "s"]) };
    expect(flag(liveThread([week], offered)[0])).toBe(true);
    expect(flag(liveThread([swim], offered)[0])).toBe(true);
    expect(liveThread([week, swim], base)).toEqual([week, swim]);
    expect(flag(liveThread([week], { ...base, undoable: new Set(["s"]) })[0])).toBeUndefined();
    // Taken back, whether or not it came back as a card: the accepted card is gone until the page is read back.
    for (const how of ["undone", "returned"] as const) expect(ids(liveThread([week, swim], { ...offered, closed: new Map([["w", how], ["s", how]]) }))).toEqual([]);
    expect(ids(liveThread([week, swim], { ...offered, closed: new Map([["w", "undone"]]) }))).toEqual(["s"]);
  });

  it("offers to take back a week or a swimming plan that was accepted here, from what the server said of it, and shows the card open again once it was taken back", () => {
    const open = { kind: "week", id: "w", week: { status: "open" } } as unknown as ThreadItem;
    const openSwim = { kind: "swim", id: "s", swim: { status: "open" } } as unknown as ThreadItem;
    const done = { ...base, undoable: new Set(["w", "s"]), closed: new Map<string, "applied">([["w", "applied"], ["s", "applied"]]) };
    expect(liveThread([open], done)[0]).toMatchObject({ week: { status: "accepted", undoable: true } });
    expect(liveThread([openSwim], done)[0]).toMatchObject({ swim: { status: "accepted", undoable: true } });
    // Accepted, and the server did not say it can be taken back: no offer.
    expect(liveThread([open], { ...done, undoable: new Set() })[0]).toEqual({ kind: "week", id: "w", week: { status: "accepted" } });
    const taken = { ...done, closed: new Map<string, "undone">([["w", "undone"], ["s", "undone"]]) };
    expect(liveThread([open], taken)[0]).toEqual(open);
    expect(liveThread([openSwim], taken)[0]).toEqual(openSwim);
  });

  it("puts back only what was applied: a card still open, or one declined, is not changed by an undo", () => {
    const open = { kind: "preview", id: "p", preview: { status: "open" } } as unknown as ThreadItem;
    const openLog = { kind: "log", id: "o", log: { status: "open" } } as unknown as ThreadItem;
    const dismissed = { kind: "log", id: "l", log: { status: "dismissed" } } as unknown as ThreadItem;
    const shown = liveThread([open, dismissed, openLog], { ...base, closed: new Map([["p", "undone"], ["l", "undone"], ["o", "undone"]]) });
    expect((shown[0] as { preview: { status: string } }).preview.status).toBe("open");
    expect((shown[1] as { log: { status: string } }).log.status).toBe("dismissed");
    expect((shown[2] as { log: { status: string } }).log.status).toBe("open");
  });
});
