import { describe, expect, it } from "vitest";
import type { ThreadItem } from "./coach-view";
import { liveThread, type LiveState } from "./live-thread";

describe("the thread as it is drawn while something is in flight", () => {
  const note: ThreadItem = { kind: "notice", id: "n", tone: "plain", text: "old" };
  const base: LiveState = { sent: null, sending: false, refreshing: false, working: false, notice: null, dismissed: new Set(), closed: new Map() };
  const ids = (items: ThreadItem[]) => items.map((item) => item.id);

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
});
