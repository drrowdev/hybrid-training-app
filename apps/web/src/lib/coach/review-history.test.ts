import { expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { assessmentRequest } from "./assessment";
import type { DecisionReview } from "./coach-decisions";
import { coachStore } from "./coach-store";
import { withoutCoachsWords } from "./conversation";
import { fakeClient } from "./fake-client";
import { intake, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { requestedReviews } from "./review-history";
import { conversationFor } from "./write-note-request";

const review: DecisionReview = {
  decision: { modality: "bike", metric: "longRide", timing: "weekly", minimum: 85, why: "Practice taking fuel.",
    expected: "Tolerable effort.", review: "Check the finish.", from: "2026-02-02", until: "2026-02-08" },
  weekStart: "2026-02-02", logged: { status: "partial", value: 70 }, delivery: "logged", action: "adjust",
  reason: "Coach hypothesis 987.", evidence: [{ date: "2026-02-06", basis: "stated", source: "tapped", rpe: 7 }],
};

function archive() {
  const state = structuredClone({ intake, roadmap, shared: true });
  const head = headOf(state.roadmap.roadmap);
  const { from, until } = head.intents[0]!;
  head.intents[0]!.commitments = [{ ...review.decision, from, until, minimum: 100 }];
  const note = (id: string, asOf: string, decisionReviews: DecisionReview[] = [], to = head.id) => ({
    user_id: "owner", id, kind: "week_note", created_at: `${asOf}T18:00:00Z`, for_day: asOf, status: "done",
    output: { asOf, roadmap: { from: head.id, to }, decisionReviews, questions: decisionReviews.length ? ["What happened at the end?"] : [],
      lived: [], ahead: [], summary: "Not recalled.", suggestion: null, numbersNotGiven: [] },
  });
  const feedback = (id: string, text: string, recorded_at: string) => ({
    id, recorded_at, user_id: "owner", kind: "statement", topic: "reply", source: "athlete",
    data: { noteId: "archived", answers: [{ questionId: "q0", text }], text },
  });
  const { client, tables } = fakeClient({
    coach_runs: [
      note("archived", "2026-02-08", [review]),
      note("obsolete", "2026-02-15", [{ ...review, reason: "Discarded branch." }], "undone-revision"),
      ...Array.from({ length: 39 }, (_, i) => note(`busy-${i}`, addDaysToYmd("2026-04-05", i * 7))),
    ],
    coach_memory: [
      feedback("previous", "Outdated answer", "2026-02-08T20:00:00Z"),
      feedback("latest", "The gel made me queasy.", "2026-02-09T23:30:00Z"),
      { ...feedback("other", "Other user", "2026-02-10T03:00:00Z"), user_id: "another" },
      { ...feedback("form", "Not a chat", "2026-02-11T03:00:00Z"), data: { ...feedback("form", "Not a chat", "").data, form: true } },
      ...Array.from({ length: 300 }, (_, i) => ({ ...feedback(`busy-${i}`, "", "2026-12-20T12:00:00Z"), data: { text: `Chat ${i}` } })),
    ],
  });
  const store = coachStore(client, "owner");
  const replies = replyStore(client, client, "owner");
  const read = () => conversationFor(store, replies, "Europe/Helsinki", { state, query: "Reconsider endurance progression." });
  return { tables, head, read, note, store, replies, state };
}

it("DC-K4: joins paraphrased feedback by decision and question across unrelated weeks and chat bursts", async () => {
  const { read, head } = archive();
  const conversation = await read();
  expect(conversation?.yourEarlierNotes).toMatchObject([{ writtenOn: "2026-02-08", decisionReviews: [review],
    asked: [{ question: "What happened at the end?", theyAnswered: [{ on: "2026-02-10", text: "The gel made me queasy." }] }] }]);
  expect(JSON.stringify(conversation)).not.toMatch(/Discarded|Outdated|Other user|Not a chat|Not recalled|archived/);
  const evidence = withoutCoachsWords(JSON.stringify({ brief: { training: { weekly: { conversation } } } }));
  expect(evidence).toContain("queasy");
  expect(evidence).not.toMatch(/987|What happened/);
  head.intents[0]!.commitments = [];
  expect((await read())?.yourEarlierNotes).toEqual([]);
});

it("held out: a newer decision for the same sport and slot replaces the old check without borrowing its answer", async () => {
  const { read, tables, note } = archive();
  tables.coach_runs!.push(note("new", "2026-02-22", [{ ...review, weekStart: "2026-02-16", reason: "More recent review." }]));
  const result = await read();
  expect(result?.yourEarlierNotes).toMatchObject([{ asked: [], decisionReviews: [{ reason: "More recent review." }] }]);
  expect(JSON.stringify(result)).not.toMatch(/queasy|987/);
});

it("retrieves check-ins by requested sport and week even when the current block has no matching commitment", async () => {
  const { store, replies, state, head } = archive();
  head.intents[0]!.commitments = [];
  const read = (from: string, modality: "bike" | "run") => requestedReviews(store, replies, state.roadmap.roadmap,
    { modality, from, until: from }, (stamp) => stamp.slice(0, 10), "2027-01-17");
  expect(await read("2026-02-06", "bike")).toMatchObject([{ decisionReviews: [review],
    asked: [{ theyAnswered: [{ on: "2026-02-09", text: "The gel made me queasy." }] }] }]);
  expect(await read("2026-02-06", "run")).toEqual([]);
  expect(await read("2026-02-09", "bike")).toEqual([]);
});

it.each(["undo", "superseded", "rejected", "pending"])("does not restore the previous answer after %s", async (status) => {
  const { read, tables } = archive();
  if (status === "undo") tables.coach_memory!.push({ user_id: "owner", kind: "observation", topic: "coach-undone",
    recorded_at: "2026-02-10T02:00:00Z", data: { statementId: "latest", proposalId: "gone" } });
  else tables.coach_proposals!.push({ user_id: "owner", status, items: [{ kind: "log", statementId: "latest" }] });
  const result = await read();
  expect(result?.yourEarlierNotes).toMatchObject([{ asked: [], decisionReviews: [review] }]);
  expect(JSON.stringify(result)).not.toMatch(/queasy|Outdated/);
});

it("ignores invalid optional filters without broadening them into an unfiltered record request", () => {
  for (const evidence of [{ modality: "bike", from: "2026-02-29" }, { modality: "run", from: "2026-01-05", until: "2025-12-15" },
    { modality: "strength", slug: "raw data" }, { modality: "other" }, { modality: "swim", fields: ["all"] }]) {
    expect(assessmentRequest.parse({ scope: "sport", propose: false, evidence }).evidence).toBeUndefined();
  }
});
