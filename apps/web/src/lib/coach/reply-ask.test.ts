import { afterEach, describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import type { CoachResult } from "./provider";
import { AS_OF, intake, raw, roadmap } from "./reply-fixtures";
import { tellRequest, type ReplyDeps } from "./reply-request";
import { replyStore } from "./reply-store";
import { reportRef } from "./follow-up";
import { conversationFor } from "./write-note-request";
import { NO_REPS } from "./reply-text";
import type { Tell } from "./tell";
import { WORKOUT_LOG_SYSTEM } from "./workout-log";

const A = "user-a";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const NOW = new Date("2026-12-01T06:00:00Z");
const answer = (text: string, costUsd: number): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });

const LIST = "Today I did: back squat, bench press";
const QUESTION = "Which sets, reps and weights?";
const set = (over: Record<string, unknown> = {}) => ({ count: 1, reps: null, kg: null, seconds: null, metres: null, rpe: null, ...over });
const reading = (over: Record<string, unknown> = {}) => JSON.stringify({ changes: [], unclear: [], ...over });
const log = (exercises: unknown[], ask: string[] = []) => JSON.stringify({ date: AS_OF, time: null, title: "Strength", exercises, cardio: [], notes: null, ask });
const squat = (sets: unknown[]) => ({ name: "back squat", slug: "back-squat-high-bar", sets });
const bench = (sets: unknown[]) => ({ name: "bench press", slug: "bench-press-flat", sets });
/** What the reader writes of a list with no figures: the exercises, and the question. */
const BARE = log([squat([set()]), bench([set()])], [QUESTION]);
const FIGURES = log([squat([set({ count: 3, reps: 5, kg: 100 })]), bench([set({ count: 5, reps: 5, kg: 80 })])]);

async function setup() {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  await store.saveState({ intake, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, A);
  // What each of the two readers answers next: the interpreter reads the words first, and the workout reader second.
  const next = { interpreter: reading(), reader: FIGURES };
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async (_config, call, providerDeps) => {
    const result = call.system === WORKOUT_LOG_SYSTEM ? answer(next.reader, 0.03) : answer(next.interpreter, 0.02);
    await providerDeps.ledger.addUsd(call.day, result.costUsd);
    return result;
  });
  const deps: ReplyDeps = { store, replies, readExport: async () => ({ ok: true as const, payload: raw }), env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask, now: () => NOW };
  const brief = (index: number) => (JSON.parse(ask.mock.calls[index]![1].prepared.body) as { brief: { training: Record<string, unknown> } }).brief.training;
  /** The brief of the nth call of each reader. */
  const briefs = (reader: "interpreter" | "reader") => ask.mock.calls.flatMap((call, index) => ((call[1].system === WORKOUT_LOG_SYSTEM) === (reader === "reader") ? [brief(index)] : []));
  return { ...fake, store, replies, ask, deps, next, briefs };
}

type Tables = Record<string, Record<string, unknown>[]>;
const costs = (tables: Tables) => tables["coach_memory"]!.filter((row) => row["kind"] === "action").map((row) => (row["data"] as { costUsd: number }).costUsd);
const observations = (tables: Tables) => tables["coach_memory"]!.filter((row) => row["kind"] === "observation").map((row) => (row["data"] as { lines: { tone: string; text: string }[] }).lines);
const logRows = (tables: Tables) => tables["coach_proposals"]!.filter((row) => (row["items"] as { kind?: string }[])[0]?.kind === "log");

afterEach(() => vi.restoreAllMocks());

describe("a list of exercises the athlete tells the coach", () => {
  it("is asked about and kept as words with the question, with no card, and both calls are counted", async () => {
    const { deps, tables, ask, next, briefs } = await setup();
    next.interpreter = reading({ did: true });
    next.reader = BARE;
    expect(await tellRequest(deps, { text: LIST })).toEqual({ status: 200, body: { kind: "nothing" } });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(logRows(tables)).toEqual([]);
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(observations(tables)).toEqual([[{ tone: "ask", text: QUESTION }]]);
    expect(costs(tables)).toEqual([0.05]);
    // Nothing was said before: both are read as they always were.
    expect(briefs("interpreter")[0]).not.toHaveProperty("earlier");
    expect(briefs("reader")[0]).not.toHaveProperty("earlier");
  });

  it("is read with the answer as one workout when they answer, and the card has the figures of the answer", async () => {
    const { deps, tables, next, briefs } = await setup();
    next.interpreter = reading({ did: true });
    next.reader = BARE;
    await tellRequest(deps, { text: LIST });
    next.reader = FIGURES;
    const answered = "3x5 at 100, 5x5 at 80";
    expect(await tellRequest(deps, { text: answered })).toEqual({ status: 200, body: { kind: "log" } });
    const earlier = [{ on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), said: LIST, coachAsked: [QUESTION] }];
    expect(briefs("interpreter")[1]).toMatchObject({ said: answered, earlier });
    expect(briefs("reader")[1]).toMatchObject({ said: answered, earlier });
    expect(logRows(tables)).toHaveLength(1);
    expect(logRows(tables)[0]!["items"]).toMatchObject([{ log: { exercises: [{ slug: "back-squat-high-bar", sets: [{ reps: 5, kg: 100 }, {}, {}] }, { slug: "bench-press-flat", sets: [{ reps: 5, kg: 80 }, {}, {}, {}, {}] }] } }]);
    expect(costs(tables)).toEqual([0.05, 0.02, 0.03]);
  });

  it("is asked about once: the same reading of the same words is a question when nothing was asked before and a card when the last words were asked about", async () => {
    const reading1 = log([bench([set({ reps: 5 })])], [QUESTION]);
    const fresh = await setup();
    fresh.next.interpreter = reading({ did: true });
    fresh.next.reader = reading1;
    expect((await tellRequest(fresh.deps, { text: "bench 1x5" })).body).toEqual({ kind: "nothing" });

    const after = await setup();
    after.next.interpreter = reading({ did: true });
    after.next.reader = BARE;
    await tellRequest(after.deps, { text: LIST });
    after.next.reader = reading1;
    expect((await tellRequest(after.deps, { text: "bench 1x5" })).body).toEqual({ kind: "log" });
    expect(observations(after.tables)).toEqual([[{ tone: "ask", text: QUESTION }]]);
  });

  it("is a line that says what is missing, and no second question, when the answer does not give it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps, tables, next } = await setup();
    next.interpreter = reading({ did: true });
    next.reader = BARE;
    await tellRequest(deps, { text: LIST });
    expect(await tellRequest(deps, { text: "not sure" })).toEqual({ status: 200, body: { kind: "nothing" } });
    expect(observations(tables)).toEqual([[{ tone: "ask", text: QUESTION }], [{ tone: "warn", text: NO_REPS }]]);
    expect(logRows(tables)).toEqual([]);
  });

  it("is a question of the interpreter's own, shown the same way, and the reader does not ask again after it", async () => {
    const { deps, tables, next, briefs } = await setup();
    const ask = "Did you do these or are you planning them, and what sets, reps and weights?";
    next.interpreter = reading({ unclear: [ask] });
    expect(await tellRequest(deps, { text: "Back squat\nBench press" })).toEqual({ status: 200, body: { kind: "nothing" } });
    expect(observations(tables)).toEqual([[{ tone: "ask", text: ask }]]);
    next.interpreter = reading({ did: true });
    next.reader = log([bench([set({ reps: 5 })])], ["And the weights?"]);
    expect(await tellRequest(deps, { text: "I did them, 1x5" })).toEqual({ status: 200, body: { kind: "log" } });
    expect(briefs("interpreter")[1]).toMatchObject({ earlier: [{ said: "Back squat\nBench press", coachAsked: [ask] }] });
  });

  it("is asked about again when something else was said in between, and that something else is read as it always was", async () => {
    const { deps, tables, next, briefs } = await setup();
    next.interpreter = reading({ did: true });
    next.reader = BARE;
    await tellRequest(deps, { text: LIST });
    next.interpreter = reading({ changes: [{ kind: "note", text: "Knee hurts on stairs" }] });
    expect((await tellRequest(deps, { text: "my knee hurts" })).body.kind).toBe("previewed");
    expect(briefs("interpreter")[1]).toMatchObject({ earlier: [{ said: LIST, coachAsked: [QUESTION] }] });
    expect(logRows(tables)).toEqual([]);
    next.interpreter = reading({ did: true });
    expect((await tellRequest(deps, { text: "3x5" })).body).toEqual({ kind: "nothing" });
    expect(observations(tables).at(-1)).toEqual([{ tone: "ask", text: QUESTION }]);
  });

  it("is a question beside the change when the same words change the plan, and no card", async () => {
    const { deps, tables, next } = await setup();
    const trip: Tell = { kind: "note", text: "Away next week" };
    next.interpreter = reading({ did: true, changes: [trip] });
    next.reader = BARE;
    expect(await tellRequest(deps, { text: `${LIST}. I'm away next week` })).toMatchObject({ status: 200, body: { kind: "previewed" } });
    expect(logRows(tables)).toEqual([]);
    expect((tables["coach_proposals"]![0]!["items"] as { preview: { lines: { tone: string; text: string }[] } }[])[0]!.preview.lines).toContainEqual({ tone: "ask", text: QUESTION });
    expect(costs(tables)).toEqual([0.05]);
  });

  it("is given what they wrote days ago that the coach asked about and was not answered, however much was said in between", async () => {
    const { deps, tables, next, briefs } = await setup();
    const ask = "Where is it, and how bad?";
    next.interpreter = reading({ unclear: [ask] });
    expect(await tellRequest(deps, { text: "my knee hurts" })).toEqual({ status: 200, body: { kind: "nothing" } });
    // Five days pass, and other things are said, none of them an answer.
    tables["coach_memory"]!.forEach((row) => { row["recorded_at"] = "2026-11-26T06:00:00.000Z"; });
    next.interpreter = reading({ changes: [{ kind: "note", text: "Away on Saturday" }] });
    expect((await tellRequest(deps, { text: "I'm away on Saturday" })).body.kind).toBe("previewed");
    next.interpreter = reading({ unclear: [] });
    await tellRequest(deps, { text: "thanks" });
    await tellRequest(deps, { text: "and another thing" });
    expect(briefs("interpreter").at(-1)).toMatchObject({ earlier: expect.arrayContaining([{ on: "2026-11-26", said: "my knee hurts", coachAsked: [ask] }]) });
  });

  it("is read as it always was when what was said before cannot be read", async () => {
    const { deps, replies, next, briefs } = await setup();
    vi.spyOn(replies, "earlier").mockRejectedValue(new Error("boom"));
    next.interpreter = reading({ did: true });
    expect((await tellRequest(deps, { text: "Squat 3x5 at 100" })).body).toEqual({ kind: "log" });
    expect(briefs("interpreter")[0]).not.toHaveProperty("earlier");
  });

  it("is given the day they said it on where they live, and not the day in UTC", async () => {
    const { deps, tables, next, briefs } = await setup();
    next.interpreter = reading();
    await tellRequest(deps, { text: "Back squat" });
    tables["coach_memory"]!.find((row) => row["kind"] === "statement")!["recorded_at"] = "2026-11-30T19:00:00.000Z";
    const there = { ...raw, profile: { ...(raw["profile"] as object), timezone: "Pacific/Auckland" } };
    await tellRequest({ ...deps, readExport: async () => ({ ok: true as const, payload: there }) }, { text: "3x5" });
    expect(briefs("interpreter")[1]!["earlier"]).toEqual([{ on: "2026-12-01", said: "Back squat" }]);
  });
});

describe("what the athlete said a little while ago, and what the coach asked after it", () => {
  const nothing = { noteId: null, questionId: null, quote: null, costUsd: 0, reading: "nothing" as const };

  it("held out: remembers a mechanical interruption beyond recent chat without repeating the question", async () => {
    const { store, replies, deps, next, ask } = await setup();
    const question = "What ended the ride early?";
    next.interpreter = reading({ performance: { ref: "new", decision: "ask", question } });
    await tellRequest(deps, { text: "My ride was much shorter than planned" });
    const memory = async () => (await conversationFor(store, replies, "UTC"))?.performance?.[0];
    const ref = (await memory())!.ref;
    const quote = "My chain broke";
    next.interpreter = reading({ performance: { ref, decision: "dismiss", quote } });
    await tellRequest(deps, { text: quote });
    for (let i = 0; i < 65; i++) await replies.keep({ ...nothing, text: `Other ${i}`, lines: [] });
    expect(await memory()).toMatchObject({ question, answer: { quote, decision: "dismiss" } });
    next.interpreter = reading({ performance: { ref, decision: "ask", question } });
    await tellRequest(deps, { text: "What about next week's ride?" });
    expect(await replies.says("1970-01-01", 10)).toHaveLength(1);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("keeps a held-out symptom through pagination and clarification until the athlete explicitly resolves that report", async () => {
    const { store, replies, deps, next, briefs, tables } = await setup();
    const text = "My fingers go numb when riding. What should I do?";
    next.interpreter = reading({ symptom: true, reply: "Stop if it happens again.", unclear: ["Which fingers?"] });
    await tellRequest(deps, { text });
    const original = tables["coach_memory"]![0]!;
    original["recorded_at"] = "2026-06-01T23:30:00.000Z";
    const ref = reportRef(String(original["id"]));
    for (let i = 0; i < 125; i++) await replies.keep({ ...nothing, text: `unrelated ${i}`, lines: [] });
    const memory = () => conversationFor(store, replies, "Europe/Helsinki");
    expect((await memory())?.openReports).toEqual([{ ref, on: "2026-06-02", text, symptom: true, status: "open", coachAsked: ["Which fingers?"], clarifications: [] }]);
    next.interpreter = reading({ updates: [{ ref, status: "clarified", quote: "Both little fingers" }] });
    await tellRequest(deps, { text: "Both little fingers" });
    expect(briefs("interpreter").at(-1)).toMatchObject({ pastConversation: { openReports: [{ ref, text }] } });
    expect((await memory())?.openReports).toMatchObject([{ ref, text, status: "clarified", coachAsked: [], clarifications: [{ text: "Both little fingers" }] }]);
    next.interpreter = reading({ updates: [{ ref, status: "resolved", quote: "gone" }] });
    await tellRequest(deps, { text: "What is planned for Monday?" });
    expect((await memory())?.openReports).toHaveLength(1);
    await tellRequest(deps, { text: "The numbness is gone" });
    expect((await memory())?.openReports).toBeUndefined();
    expect((await replies.replies("1970-01-01", 1))[0]?.followUp?.updates).toEqual([{ ref, status: "resolved", quote: "gone" }]);
  });

  it("distinguishes a rejected request from an instruction in both chat and planning", async () => {
    const { deps, next, replies, store } = await setup();
    next.interpreter = reading({ changes: [{ kind: "weekly-hours", hours: 9 }] });
    const text = "Set a nine hour week";
    await tellRequest(deps, { text });
    const [proposal] = await replies.proposals("1970-01-01", 1);
    await replies.decide(proposal!.id, "rejected");
    expect(await replies.earlier(NOW)).toEqual([]);
    expect(await conversationFor(store, replies, undefined)).toMatchObject({ theyWrote: [], rejectedProposals: [{ request: text }] });
  });

  /** Keeps words and puts them at the time given: the store stamps what it keeps with the clock of the database. */
  async function said(store: ReturnType<typeof replyStore>, tables: Tables, at: string, text: string, lines: { tone: "ok" | "ask" | "warn"; text: string }[] = []) {
    const { statementId } = await store.keep({ ...nothing, text, lines });
    tables["coach_memory"]!.find((row) => row["id"] === statementId)!["recorded_at"] = at;
    return statementId;
  }

  it("is the last statements of the window, oldest first, with the questions the coach asked after each and nothing else", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await said(store, tables, "2026-11-30T17:00:00.000Z", "too long ago", [{ tone: "ask", text: "Old question?" }]);
    await said(store, tables, "2026-11-30T19:00:00.000Z", "first", [{ tone: "ok", text: "Noted" }, { tone: "ask", text: "When?" }, { tone: "warn", text: "Not taken" }, { tone: "ask", text: "How long?" }]);
    await said(store, tables, "2026-12-01T05:00:00.000Z", "second");
    await said(store, tables, "2026-12-01T05:30:00.000Z", "third", [{ tone: "ask", text: "Which?" }]);
    expect(await store.earlier(NOW)).toEqual([
      { said: "first", at: "2026-11-30T19:00:00.000Z", asked: ["When?", "How long?"] },
      { said: "second", at: "2026-12-01T05:00:00.000Z", asked: [] },
      { said: "third", at: "2026-12-01T05:30:00.000Z", asked: ["Which?"] },
    ]);
    // Twelve hours is how far back it reads unless it is asked for more: with room for more, what was said 13 hours ago is still left out.
    expect((await store.earlier(NOW, undefined, 10)).map((entry) => entry.said)).toEqual(["first", "second", "third"]);
  });

  it("is as many as the limit says, the latest of them, and the hours say how far back", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    for (const [at, text] of [["2026-12-01T01:00:00.000Z", "a"], ["2026-12-01T02:00:00.000Z", "b"], ["2026-12-01T04:00:00.000Z", "c"], ["2026-12-01T05:00:00.000Z", "d"], ["2026-12-01T05:30:00.000Z", "e"]] as const) await said(store, tables, at, text);
    expect((await store.earlier(NOW)).map((entry) => entry.said)).toEqual(["c", "d", "e"]);
    expect((await store.earlier(NOW, 12, 2)).map((entry) => entry.said)).toEqual(["d", "e"]);
    expect((await store.earlier(NOW, 12, 10)).map((entry) => entry.said)).toEqual(["a", "b", "c", "d", "e"]);
    expect((await store.earlier(NOW, 3, 10)).map((entry) => entry.said)).toEqual(["c", "d", "e"]);
    expect((await store.earlier(NOW, 0.6)).map((entry) => entry.said)).toEqual(["e"]);
  });

  it("holds the questions that stand beside a change as well as those that came to nothing", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    const preview = { title: "Plan change", lines: [{ tone: "ok" as const, text: "No strength" }, { tone: "ask" as const, text: "Until when?" }], blocked: null, ahead: null, fact: null };
    const kept = await store.keep({ ...nothing, text: "I'm away", reading: "proposal", basis: "r1:abc", tells: [{ kind: "unavailable", modality: "strength", from: "2026-12-07", until: "2026-12-13" }], preview });
    tables["coach_memory"]!.find((row) => row["id"] === kept.statementId)!["recorded_at"] = "2026-12-01T05:00:00.000Z";
    expect(await store.earlier(NOW)).toEqual([{ said: "I'm away", at: "2026-12-01T05:00:00.000Z", asked: ["Until when?"] }]);
  });

  it("is only what this athlete said, and nothing said after now", async () => {
    const { client, tables } = fakeClient();
    const mine = replyStore(client, client, A);
    const theirs = replyStore(client, client, "user-b");
    await said(mine, tables, "2026-12-01T05:00:00.000Z", "mine");
    await said(theirs, tables, "2026-12-01T05:10:00.000Z", "theirs", [{ tone: "ask", text: "Theirs?" }]);
    await said(mine, tables, "2026-12-01T07:00:00.000Z", "from the future");
    expect(await mine.earlier(NOW)).toEqual([{ said: "mine", at: "2026-12-01T05:00:00.000Z", asked: [] }]);
    expect(await mine.earlier(new Date("2026-12-01T08:00:00Z"))).toHaveLength(2);
  });

  it("holds what the coach answered beside the words it answered, and nothing of an answer to other words", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    const first = await said(store, tables, "2026-12-01T04:00:00.000Z", "what do you recommend?");
    const second = await said(store, tables, "2026-12-01T05:00:00.000Z", "thanks");
    const kept = await store.keep({ ...nothing, text: "and the swim?", reading: "words", says: "Twelve weeks, from your record." });
    tables["coach_memory"]!.filter((row) => row["topic"] === "reply-says" || row["id"] === kept.statementId).forEach((row) => { row["recorded_at"] = "2026-12-01T05:30:00.000Z"; });
    expect(first).not.toBe(second);
    expect(await store.earlier(NOW)).toEqual([
      { said: "what do you recommend?", at: "2026-12-01T04:00:00.000Z", asked: [] },
      { said: "thanks", at: "2026-12-01T05:00:00.000Z", asked: [] },
      { said: "and the swim?", at: "2026-12-01T05:30:00.000Z", asked: [], answered: "Twelve weeks, from your record." },
    ]);
  });

  it("is nothing when nothing was said in the window", async () => {
    const { client } = fakeClient();
    expect(await replyStore(client, client, A).earlier(NOW)).toEqual([]);
    expect(await replyStore(client, client, A).unanswered(NOW)).toEqual([]);
  });

  describe("what they wrote days ago that the coach asked about and was not answered", () => {
    const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

    it("stays in front of the coach however much else was said since, until it is answered or is a month old, and is not what `earlier` already gives", async () => {
      const { client, tables } = fakeClient();
      const store = replyStore(client, client, A);
      const asked = [{ tone: "ask" as const, text: "Where is it, and how bad?" }];
      await said(store, tables, ago(40), "too old", asked);
      const knee = await said(store, tables, ago(9), "my knee hurts", asked);
      const second = await said(store, tables, ago(8), "asked and answered", asked);
      await said(store, tables, ago(7), "said and not asked about");
      // Fifty messages later, which is more than the three `earlier` reads and more than a day's worth of them.
      for (let index = 0; index < 50; index++) await said(store, tables, ago(5 - index * 0.05), `later ${index}`);
      await said(store, tables, "2026-12-01T05:00:00.000Z", "within the hours", asked);
      tables["coach_memory"]!.push({ id: "says-1", user_id: A, kind: "observation", topic: "reply-says", source: "app", recorded_at: ago(9), data: { statementId: knee, text: "Avoid painful movements." } });
      await store.keep({ ...nothing, text: "Left ankle, mild.", lines: [], followUp: { updates: [{ ref: reportRef(second), status: "clarified", quote: "Left ankle, mild." }] } });
      expect((await store.unanswered(NOW)).map((entry) => entry.said)).toEqual(["my knee hurts"]);
      expect((await store.unanswered(NOW)).map((entry) => entry.asked)).toEqual([["Where is it, and how bad?"]]);
      expect((await store.earlier(NOW)).map((entry) => entry.said)).not.toContain("my knee hurts");
      // The month is how far back it reads, and what is read is the days, not the few last statements.
      expect((await store.unanswered(NOW, 12, 45)).map((entry) => entry.said)).toEqual(["too old", "my knee hurts"]);
      expect((await store.unanswered(NOW, 12, 45, 1)).map((entry) => entry.said)).toEqual(["my knee hurts"]);
    });

    it("is what this athlete said and nothing of anyone else's", async () => {
      const { client, tables } = fakeClient();
      const asked = [{ tone: "ask" as const, text: "Where?" }];
      await said(replyStore(client, client, "user-b"), tables, ago(3), "theirs", asked);
      expect(await replyStore(client, client, A).unanswered(NOW)).toEqual([]);
    });
  });

  it("is what they wrote to the coach and not the lines a form on the page leaves, which they did not write", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await said(store, tables, "2026-12-01T04:00:00.000Z", "my knee is sore");
    const form = await store.keep({ ...nothing, text: "No strength 12-07", lines: [], form: true });
    tables["coach_memory"]!.find((row) => row["id"] === form.statementId)!["recorded_at"] = "2026-12-01T05:00:00.000Z";
    await said(store, tables, "2026-12-01T05:30:00.000Z", "back on Monday");
    expect((await store.earlier(NOW)).map((entry) => entry.said)).toEqual(["my knee is sore", "back on Monday"]);
    // Three form lines do not push what they wrote out of the three it reads.
    for (const [at, line] of [["2026-12-01T06:00:00.000Z", "a"], ["2026-12-01T06:10:00.000Z", "b"], ["2026-12-01T06:20:00.000Z", "c"]] as const) {
      const kept = await store.keep({ ...nothing, text: `Form ${line}`, lines: [], form: true });
      tables["coach_memory"]!.find((row) => row["id"] === kept.statementId)!["recorded_at"] = at;
    }
    expect((await store.earlier(NOW)).map((entry) => entry.said)).toEqual(["my knee is sore", "back on Monday"]);
  });
});
