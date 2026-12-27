import { describe, expect, it } from "vitest";
import type { CoachRunView, StoredNote } from "./coach-state";
import { ATHLETE_WORDS, conversationOf, conversationSince, decisionReferences, EARLIER_NOTES, WORDS_CHARS, withoutCoachsWords } from "./conversation";
import { numbersNotGiven } from "./weekly-note";
import type { StoredReply } from "./reply-store";

const note = (asOf: string, over: Partial<StoredNote> = {}): StoredNote => ({ asOf, roadmap: { from: "r1", to: "r2" }, lived: [], ahead: [], summary: `Note of ${asOf}.`, questions: [], suggestion: null, numbersNotGiven: [], ...over });
const run = (id: string, asOf: string, over: Partial<StoredNote> = {}): CoachRunView & { note: StoredNote } => ({ id, forDay: asOf, status: "done", note: note(asOf, over), costUsd: 0.05, error: null, createdAt: `${asOf}T19:00:00Z` });
const reply = (id: string, recordedAt: string, text: string, over: Partial<StoredReply> = {}): StoredReply => ({ id, recordedAt, text, noteId: null, questionId: null, quote: null, ...over });

describe("the figures a note states that the record did not give", () => {
  it("DC-K4: shares only identical commitments and keeps dated reviews apart from evidence", () => {
    const decision = { modality: "bike", metric: "longRide", minimum: 85, timing: "weekly",
      why: "Restore time.", expected: "Familiar effort.", review: "Compare the finish." } as const;
    const review = { weekStart: "2027-02-01", action: "unknown", reason: "Earlier advice about 987 minutes.",
      logged: { status: "unknown", value: null }, decision } as const;
    const conversation = conversationOf([run("n", "2027-02-07", { decisionReviews: [review] })], []);
    const shared = decisionReferences([{ decision }], conversation);
    expect(shared.conversation?.yourEarlierNotes[0]?.decisionReviews?.[0]).toMatchObject({
      weekStart: review.weekStart, reason: review.reason, decision: { sameDecisionAs: "decisionHistory[0].decision" } });
    expect(shared.reference({ ...decision, minimum: 90 })).toMatchObject({ minimum: 90 });
    expect(shared.reference({ ...decision, review: "Check earlier." })).toMatchObject({ review: "Check earlier." });
    expect(conversation?.yourEarlierNotes[0]?.decisionReviews?.[0]?.decision).toEqual(decision);
    expect(withoutCoachsWords(JSON.stringify({ brief: { training: { weekly: { conversation: shared.conversation } } } }))).not.toContain("987");
  });
  it("keeps calculated split differences but not the coach's earlier suggestions", () => {
    const evidence = withoutCoachsWords(JSON.stringify({ brief: { training: { roadmap: {
      raceReviews: [{ comparisons: [{ earlierMeanSeconds: 318, differenceSeconds: 67 }], next: "Add 987 minutes." }],
    } } } }));
    expect(numbersNotGiven({ summary: "67 seconds longer. Try 987 minutes.", questions: [], suggestion: null }, evidence)).toEqual(["987"]);
  });
  const body = JSON.stringify({ brief: { training: { weekly: { conversation: { yourEarlierNotes: [{ writtenOn: "2027-01-24", asked: [{ question: "Is 300 minutes too much?", theyAnswered: [{ on: "2027-01-25", text: "I can do 275." }] }], suggested: "Cut to 190.", proposed: "Ease to 210." }], theyWrote: [{ on: "2027-01-26", text: "Away for 3 days." }] } } } } });

  it("are looked for without what the coach wrote before, and with what the athlete wrote", () => {
    const kept = withoutCoachsWords(body);
    for (const figure of ["300", "190", "210"]) expect(kept).not.toContain(figure);
    for (const figure of ["275", "3 days"]) expect(kept).toContain(figure);
    expect(numbersNotGiven({ summary: "You can do 190, 210 and 300.", questions: [], suggestion: null }, kept)).toEqual(["190", "210", "300"]);
    expect(numbersNotGiven({ summary: "You said 275.", questions: [], suggestion: null }, kept)).toEqual([]);
  });

  it("are looked for in a payload with no conversation, or one that is not readable, as it is", () => {
    expect(withoutCoachsWords("{\"a\":1}")).toBe("{\"a\":1}");
    expect(withoutCoachsWords("not json")).toBe("not json");
  });

  it("does not treat a number suggested in a symptom question as an athlete measurement", () => {
    const conversation = { openReports: [{ coachAsked: ["After 45 minutes?"], clarifications: [{ text: "After 12 minutes" }] }] };
    for (const training of [{ pastConversation: conversation }, { week: { conversation } }]) {
      const kept = withoutCoachsWords(JSON.stringify({ brief: { training } }));
      expect(kept).not.toContain("45");
      expect(kept).toContain("12");
    }
  });
});

describe("the conversation a note carries on from", () => {
  const recall = { since: "2026-10-01", weekStart: "2027-02-01", query: "cadence", decisions: [], excludeOlder: new Set<string>() };
  it("DC-K4: preserves the end of a full reply and a check-in, with bounded ordinary chat even during a burst", () => {
    const full = "a".repeat(1984) + " not this month.";
    expect(full).toHaveLength(2000);
    const rows = Array.from({ length: 65 }, (_, i) => reply(`r${i}`, "2027-01-31T15:00:00Z", `${String(i).padStart(2, "0")}${full.slice(2)}`));
    const checked = reply("answer", "2027-01-31T16:00:00Z", full, { noteId: "n", questionId: "q0" });
    const result = conversationOf([run("n", "2027-01-30", { questions: ["What changed?"] })], [...rows, checked])!;
    expect(result.theyWrote.at(-1)?.text).toEqual(rows.at(-1)?.text);
    expect(result.yourEarlierNotes[0]?.asked[0]?.theyAnswered[0]?.text).toBe(full);
    expect(JSON.stringify(result.theyWrote).length).toBeLessThanOrEqual(16_001);
  });

  it("selects a sparse dated match beyond both recent windows, never a form, linked change or resolved question", () => {
    const old = (id: string, fields?: Partial<StoredReply>) => reply(id, "2026-08-05T10:00:00Z", `My cadence ${id}`, fields);
    const rows = [old("rose"), old("answer", { questionId: "q0" }), old("form", { form: true }), old("changed"), old("issue", { followUp: { symptom: true } }),
      ...Array.from({ length: 68 }, (_, i) => reply(`${i}`, "2027-01-31T09:00:00Z", `Unrelated ${i}`))];
    const get = (query: string) => conversationOf([], rows, undefined, { ...recall, query, excludeOlder: new Set(["changed"]) })!;
    expect(get("How was my cadence?").historicalStatements).toEqual([{ on: "2026-08-05", text: "My cadence rose" }]);
    expect(get("Other topic")).not.toHaveProperty("historicalStatements");
    expect(get("cadence").theyWrote).toHaveLength(ATHLETE_WORDS);
  });

  it("held out: carries the previous dose and response to a due check without reviving a superseded or expired check", () => {
    const decision = { modality: "swim", metric: "longestMetres", timing: "weekly", minimum: 1500,
      why: "Longer sets.", expected: "Repeat the effort.", review: "Compare the last set." } as const;
    const review = { weekStart: "2027-01-04", decision, logged: { status: "partial", value: 1300 },
      action: "adjust", reason: "Coach hypothesis", nextCheck: { weekStart: "2027-02-01", criterion: "Compare effort again." } } as const;
    const before = run("old", "2027-01-10", { decisionReviews: [review], suggestion: "Unrelated suggestion" });
    const notes = [before, run("a", "2027-01-17"), run("b", "2027-01-24"), run("c", "2027-01-31")];
    const current = conversationOf(notes, [], undefined, recall)!;
    expect(current.yourEarlierNotes).toMatchObject([{ writtenOn: "2027-01-10", decisionReviews: [review], suggested: null }]);
    expect(conversationOf(notes, [], undefined, { ...recall, weekStart: "2027-02-08" })).toBeNull();
    const repeated = run("c", "2027-01-31", { decisionReviews: [{ ...review, action: "unknown", reason: decision.review, nextCheck: undefined }] });
    const due = conversationOf([...notes.slice(0, -1), repeated], [], undefined, recall)!;
    expect(due.yourEarlierNotes[0]).toMatchObject({ writtenOn: before.note.asOf, decisionReviews: [review] });
    const replacement = run("c", "2027-01-31", { decisionReviews: [{ ...review, reason: "New review", nextCheck: undefined }] });
    expect(JSON.stringify(conversationOf([...notes.slice(0, -1), replacement], [], undefined, recall))).not.toContain("Coach hypothesis");
  });

  it("keeps older check-in answers with the matching question, never as evidence of the coach's suggested figures", () => {
    const notes = [run("old", "2026-06-01", { questions: ["Did cadence reach 187?", "How was swimming?"] })];
    const row = reply("statement", "2026-06-02T20:00:00Z", "Both answers", { noteId: "old",
      answers: [{ questionId: "q0", text: "Only 166." }, { questionId: "q1", text: "Unrelated." }] });
    const conversation = conversationOf(notes, [row], undefined, recall)!;
    expect(conversation.historicalStatements).toEqual([{ on: "2026-06-02", coachAsked: "Did cadence reach 187?", text: "Only 166." }]);
    const evidence = withoutCoachsWords(JSON.stringify({ brief: { training: { pastConversation: conversation } } }));
    expect(evidence).toContain("166");
    expect(evidence).not.toMatch(/187|Unrelated/);
  });

  it("keeps a grouped check-in's individual answers with their questions without duplicating them as unrelated messages", () => {
    const notes = [run("n1", "2027-01-24", { questions: ["What limited training?", "What is available next week?"] })];
    const replies = [reply("a", "2027-01-25T09:00:00Z", "Both answers", { noteId: "n1", answers: [{ questionId: "q0", text: "A one-off appointment." }, { questionId: "q1", text: "Normal hours again." }] })];
    const conversation = conversationOf(notes, replies)!;
    expect(conversation.yourEarlierNotes[0]!.asked.map((question) => question.theyAnswered)).toEqual([[{ on: "2027-01-25", text: "A one-off appointment." }], [{ on: "2027-01-25", text: "Normal hours again." }]]);
    expect(conversation.theyWrote).toEqual([]);
  });
  it("is nothing when there is no earlier note and nothing written", () => {
    expect(conversationOf([], [])).toBeNull();
  });

  it("gives a report of an injury in the athlete's own words whole, and cuts only what is longer than a report needs", () => {
    const report = `My left knee has hurt since the long run. ${"It is worse on stairs and when I get up after sitting. ".repeat(14)}`;
    expect(report.length).toBeGreaterThan(400);
    expect(report.length).toBeLessThan(WORDS_CHARS);
    const given = conversationOf([], [reply("a", "2027-01-25T09:00:00Z", report), reply("b", "2027-01-26T09:00:00Z", "x".repeat(WORDS_CHARS + 50))])!;
    expect(given.theyWrote[0]!.text).toBe(report);
    expect(given.theyWrote[1]!.text).toHaveLength(WORDS_CHARS);
    expect(given.theyWrote[1]!.text.endsWith("…")).toBe(true);
  });

  it("gives the last notes oldest first, with what each asked and suggested and the change it proposed, and not what it said", () => {
    const notes = [run("n3", "2027-01-31", { suggestion: "Add a rest day.", change: "Ease the first week." }), run("n1", "2027-01-17", { questions: ["Is the swim on purpose?"] }), run("n2", "2027-01-24", { questions: ["How is the knee?"] })];
    const given = conversationOf(notes, [])!;
    expect(given.yourEarlierNotes.map((entry) => entry.writtenOn)).toEqual(["2027-01-17", "2027-01-24", "2027-01-31"]);
    expect(given.yourEarlierNotes[1]).toMatchObject({ asked: [{ question: "How is the knee?", theyAnswered: [] }] });
    expect(given.yourEarlierNotes[2]).toMatchObject({ suggested: "Add a rest day.", proposed: "Ease the first week." });
    expect(JSON.stringify(given)).not.toContain("Note of");
  });

  it("is nothing when the notes asked, suggested and proposed nothing and nothing was written, so that a quiet history is as no history", () => {
    expect(conversationOf([run("n1", "2027-01-17"), run("n2", "2027-01-24")], [])).toBeNull();
    const given = conversationOf([run("n1", "2027-01-17"), run("n2", "2027-01-24", { questions: ["Q?"] })], [])!;
    expect(given.yourEarlierNotes.map((entry) => entry.writtenOn)).toEqual(["2027-01-24"]);
  });

  it("keeps a note that only proposed a change, and gives at most the latest two answers to a question", () => {
    const only = conversationOf([run("n1", "2027-01-24", { change: "Ease the first week." })], [])!;
    expect(only.yourEarlierNotes).toHaveLength(1);
    const notes = [run("n1", "2027-01-24", { questions: ["Q?"] })];
    const answers = ["a", "b", "c"].map((text, index) => reply(text, `2027-01-2${5 + index}T09:00:00Z`, `Answer ${text}`, { noteId: "n1", questionId: "q0" }));
    const given = conversationOf(notes, answers)!;
    expect(given.yourEarlierNotes[0]!.asked[0]!.theyAnswered.map((entry) => entry.text)).toEqual(["Answer b", "Answer c"]);
    expect(given.theyWrote).toEqual([]);
  });

  it("gives no more than the last few notes", () => {
    const notes = ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24", "2027-01-31"].map((asOf, index) => run(`n${index}`, asOf, { questions: ["Q?"] }));
    expect(conversationOf(notes, [])!.yourEarlierNotes.map((entry) => entry.writtenOn)).toEqual(["2027-01-17", "2027-01-24", "2027-01-31"].slice(-EARLIER_NOTES));
  });

  it("puts what was written to a question with that question, and the rest with what they wrote, dated and in order", () => {
    const notes = [run("n1", "2027-01-24", { questions: ["How is the knee?", "Can you run on Sundays?"] })];
    const replies = [
      reply("a", "2027-01-25T08:00:00Z", "The knee is fine now.", { noteId: "n1", questionId: "q0" }),
      reply("b", "2027-01-26T09:00:00Z", "Away on Thursday."),
      reply("c", "2027-01-27T09:00:00Z", "Sorry, work.", { noteId: "n1", questionId: null }),
    ];
    const given = conversationOf(notes, replies)!;
    expect(given.yourEarlierNotes[0]!.asked).toEqual([
      { question: "How is the knee?", theyAnswered: [{ on: "2027-01-25", text: "The knee is fine now." }] },
      { question: "Can you run on Sundays?", theyAnswered: [] },
    ]);
    expect(given.theyWrote).toEqual([{ on: "2027-01-26", text: "Away on Thursday." }, { on: "2027-01-27", text: "Sorry, work." }]);
  });

  it("keeps a reply to a note that is not given as what they wrote, and none twice", () => {
    const given = conversationOf([run("n2", "2027-01-31", { questions: ["Q?"] })], [reply("a", "2027-01-26T09:00:00Z", "Old one.", { noteId: "gone", questionId: "q0" })])!;
    expect(given.theyWrote).toEqual([{ on: "2027-01-26", text: "Old one." }]);
    const both = conversationOf([run("n1", "2027-01-24", { questions: ["Q?"] })], [reply("a", "2027-01-25T09:00:00Z", "Yes.", { noteId: "n1", questionId: "q0" })])!;
    expect(both.theyWrote).toEqual([]);
  });

  it("gives the latest of what they wrote when there is a lot of it, cut to a length", () => {
    const many = Array.from({ length: ATHLETE_WORDS + 5 }, (_, index) => reply(`r${index}`, `2027-01-${String(10 + (index % 18)).padStart(2, "0")}T09:00:00Z`, `Word ${index}`));
    const given = conversationOf([], many)!;
    expect(given.theyWrote).toHaveLength(ATHLETE_WORDS);
    expect(given.theyWrote.at(-1)!.text).toBe(`Word ${ATHLETE_WORDS + 4}`);
    const long = conversationOf([], [reply("x", "2027-01-26T09:00:00Z", "w".repeat(WORDS_CHARS + 500))])!;
    expect(long.theyWrote[0]!.text.length).toBeLessThanOrEqual(WORDS_CHARS);
  });

  it("dates what they wrote from the oldest note it is given, and has no date when there is none", () => {
    expect(conversationSince([run("n2", "2027-01-24"), run("n1", "2027-01-17")])).toBe("2027-01-17T19:00:00Z");
    expect(conversationSince([])).toBeNull();
  });
});
