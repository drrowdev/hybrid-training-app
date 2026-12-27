import { describe, expect, it } from "vitest";
import { acceptCandidate, headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import type { CoachRunView, RoadmapState, StoredNote } from "./coach-state";
import { fakeClient } from "./fake-client";
import { recordSchedule, scheduledFailure } from "./scheduled-outcome";
import { unseenWeekLine } from "./note-record";
import { coachPageOf, firstSentence, LAYOUT_NO_LONGER_FITS, NOTE_OVERDUE, noteViewOf, OBJECTIVE_WORDS, objectiveLine, paragraphsOf, seasonInputOf, STALE_LOG, STALE_SWIM, STALE_WEEK, teaserOf, type CoachLabels, type CoachPageInput, type Conversation } from "./page-model";
import type { StoredLogProposal, StoredNothing, StoredProposal, StoredReply, StoredSaved, StoredSeasonProposal, StoredSwimProposal, StoredUndone, StoredWeekProposal } from "./reply-store";
import { replyStore } from "./reply-store";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import type { SwimResultCandidate } from "./swim-result-match";
import type { EffortAsk } from "./effort-ask";
import type { SwimProgressionFacts } from "./swim-progression";
import { NOTHING_CHANGES, type PreviewRecord } from "./reply-view";
import { coachLabels } from "./labels";
import { watchRulesFromIntake } from "./intake";
import { fusedSessionsWithSources } from "./load-fusion";
import { hasSwimProgression, type PhaseIntent, type RoadmapCandidate } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";
import type { WeekLayout } from "./week-layout";
import type { WeekLayoutView } from "@/components/coach/coach-view";

const labels: CoachLabels = { day: (ymd) => ymd.slice(5), weekday: (ymd) => `on ${ymd}` };

function proposalFrom(built: AthleteSkeleton): RoadmapCandidate {
  const weeks = built.skeleton.weeks;
  const facts = roadmapFactsOf(built);
  const swimTarget = facts.swimming?.goalLongestSessionMetres ?? facts.swimming?.recentLongestSessionMetres ?? 0;
  const externalSwim = built.externalPrograms.some((program) => program.modality === "swim");
  return {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind} objective`, basis: "assumed",
        targets: { strength: last.minutes.strength, run: last.minutes.run, hyrox: last.minutes.hyrox, swim: last.minutes.swim, mobility: last.minutes.mobility, bike: last.minutes.bike },
        ...(last.longRide !== undefined ? { longRide: last.longRide } : {}),
        ...(hasSwimProgression(facts) && !externalSwim ? { longestSwimMetres: swimTarget } : {}),
      };
    }),
  };
}
function roadmap(events: { name: string; date: string; kind: string }[] = [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox" }], start?: string): RoadmapState {
  const intake = { goals: { main: "keep fit", events: events.map((event) => ({ ...event, provenance: "reported" })) } };
  const built = athleteSkeleton(syntheticExport({ asOf: "2027-01-17" }), intake, { asOf: "2027-01-17", ...(start ? { start } : {}) });
  const accepted = acceptCandidate(proposalFrom(built), { at: "2027-01-17", facts: roadmapFactsOf(built), baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] };
}

const note = (asOf: string, over: Partial<StoredNote> = {}): StoredNote => ({
  asOf, roadmap: { from: "r1", to: "r2" }, lived: [],
  last: { weekStart: "2027-01-18", rows: [{ modality: "strength", did: 100, planned: 60 }, { modality: "run", did: 0, planned: 0 }] },
  ahead: [{ weekStart: "2027-01-25", kind: "build", total: 300, was: 250, minutes: { strength: 200, run: 100 } }],
  summary: "First paragraph. It has two sentences.\n\nSecond paragraph.", questions: ["Why?"], suggestion: "Wait.", numbersNotGiven: [], ...over,
});
type Done = CoachRunView & { note: StoredNote };
const done = (id: string, asOf: string, over: Partial<StoredNote> = {}): Done => ({ id, forDay: asOf, status: "done", note: note(asOf, over), costUsd: 0.05, error: null, createdAt: `${asOf}T18:00:00Z` });
const run = (id: string, status: CoachRunView["status"], createdAt: string, error: string | null = null): CoachRunView => ({ id, forDay: createdAt.slice(0, 10), status, note: null, costUsd: 0, error, createdAt });

const input = (over: Partial<CoachPageInput> = {}): CoachPageInput => ({
  state: { roadmap: roadmap(), shared: true }, notes: [], latest: null, today: "2027-01-22", spentUsd: 1, capUsd: 5, seen: null, dismissed: null, labels, now: new Date("2027-01-26T18:30:00Z"), ...over,
});
const kinds = (model: ReturnType<typeof coachPageOf>) => model.thread.map((item) => item.kind);

it("refreshes the stored chart after an activity correction without moving the other run or counting the race twice", () => {
  const result = { kind: "activity-result", activityId: "112233", date: "2027-01-24", time: "11:00", startedAt: "2027-01-24T11:00:00.000Z",
    originalSport: "running", recordedAs: "run", modality: "hyrox", title: "Mixed pairs", competition: true, recordedSeconds: 4200 };
  const stored = done("race", result.date, { last: { weekStart: "2027-01-18", rows: [{ modality: "run", did: 100, planned: 90 }] } });
  const base = input({ notes: [stored], today: "2027-01-25" });
  const chart = (confirmed: boolean, complete: boolean) => {
    const intake = { activityResults: confirmed ? [result] : [] };
    const raw = { exported_at: "2027-01-25T07:00:00Z", garmin_activities: [
      { garmin_activity_id: 112233, sport: "running", started_at: result.startedAt, duration_s: 4200 },
      ...(complete ? [{ garmin_activity_id: 445566, sport: "running", started_at: "2027-01-19T10:00:00Z", duration_s: 1800 }] : []),
    ] };
    const record = { raw, sessions: fusedSessionsWithSources(raw, watchRulesFromIntake(intake)) };
    return coachPageOf({ ...base, state: { ...base.state, intake }, overview: { record, layouts: [], page: null } }).thread.find((item) => item.kind === "note")?.note.last;
  };
  expect(chart(true, true)).toMatchObject({ did: 100, rows: [{ label: "Running", did: 30, planned: 90 }, { label: "HYROX", did: 70, planned: 0 }] });
  expect(chart(true, false)?.rows).toMatchObject([{ label: "Running", did: 100 }]);
  expect(chart(false, true)?.rows).toMatchObject([{ label: "Running", did: 100 }]);
  expect(stored.note.last!.rows).toHaveLength(1);
});

it("formats Coach prose as Finnish calendar dates without shifting the day or editing the original note", () => {
  const run = done("dates", "2027-01-24", { summary: "Build 2026-12-28–2027-01-24.", questions: ["How was 2027-01-05?"], suggestion: "Rest on 2027-01-26." });
  const view = noteViewOf(run, coachLabels({ timezone: "America/Los_Angeles", date_format: "iso" }), null);
  expect(view.paragraphs).toEqual(["Build 28.12.2026–24.1.2027."]);
  expect(view.questions[0]?.text).toBe("How was 5.1.2027?");
  expect(view.suggestion?.text).toBe("Rest on 26.1.2027.");
  expect(run.note.questions[0]).toContain("2027-01-05");
});

describe("recovering scheduled work", () => {
  it("keeps only the outcome, offers the missing note first and then the blocked week", async () => {
    const { client, tables } = fakeClient();
    const missed = { ok: false, status: "no_session", code: "no_session", detail: "not for the record" };
    await recordSchedule(client, "a", "note", missed);
    await recordSchedule(client, "a", "week", { ok: false, status: "failed", code: "note_due" });
    expect(JSON.stringify(tables)).not.toContain(missed.detail);
    expect(await scheduledFailure(client, "b", "week")).toBeNull();
    const noteFailure = await scheduledFailure(client, "a", "note");
    const weekFailure = await scheduledFailure(client, "a", "week");
    const now = new Date("2027-01-24T18:30:00Z");
    const week = { ...weekFailure!, at: now.toISOString() };
    const params = { today: "2027-01-24", now, noteFailure: { ...noteFailure!, at: now.toISOString() }, weekFailure: week };
    const jobs = (args: Partial<CoachPageInput>) => coachPageOf(input(args)).thread.flatMap((item) => item.kind === "notice" && item.retryJob ? [item.retryJob] : []);
    expect(jobs(params)).toEqual(["note"]);
    expect(jobs({ ...params, state: { roadmap: roadmap(undefined, "2027-01-25"), shared: true }, notes: [done("recovered", params.today)] })).toEqual(["week"]);
    await recordSchedule(client, "a", "week", { ok: true, status: "made" });
    expect(await scheduledFailure(client, "a", "week")).toBeNull();
    expect(jobs({ ...params, state: { roadmap: roadmap(), shared: false } })).toEqual([]);
  });
});

describe("the season as the roadmap holds it", () => {
  it("is the roadmap's weeks, with the phases as runs of weeks of one kind and no week left out or in two", () => {
    const state = roadmap();
    const season = seasonInputOf(state, "2027-01-26")!;
    const head = headOf(state.roadmap);
    expect(season.weeks.map((week) => week.weekStart)).toEqual(head.skeleton.weeks.map((week) => week.weekStart));
    expect(season.phases[0]!.from).toBe(season.weeks[0]!.weekStart);
    expect(season.phases.at(-1)!.until).toBe(season.weeks.at(-1)!.weekStart);
    for (let i = 1; i < season.phases.length; i++) {
      expect(season.phases[i]!.role).not.toBe(season.phases[i - 1]!.role);
      expect(season.phases[i]!.from > season.phases[i - 1]!.until).toBe(true);
    }
  });

  it("names an event as the athlete did, and by its kind when they gave no name, and says what a phase is for only under a stretch of its own kind", () => {
    const named = seasonInputOf(roadmap([{ name: "My race", date: "2027-04-16", kind: "hyrox" }]), "2027-01-26")!;
    expect(named.events).toEqual([{ name: "My race", date: "2027-04-16" }]);
    expect(seasonInputOf(roadmap([{ name: "", date: "2027-04-16", kind: "hyrox" }]), "2027-01-26")!.events[0]!.name).toBe("Hyrox");
    const build = named.phases.find((phase) => phase.role === "build")!;
    expect(build.objective).toBe("build objective");
    for (const phase of named.phases.filter((entry) => entry.role !== "build")) expect(phase.objective === "" || phase.objective === `${phase.role} objective`).toBe(true);
  });

  it("is nothing without a roadmap", () => {
    expect(seasonInputOf(null, "2027-01-26")).toBeNull();
  });

  it("shows what a phase is for as its first sentence, and no more than 25 words of it", () => {
    expect(objectiveLine("Raise time. Then hold it, because the watch shows repeated sessions of the same length.")).toBe("Raise time.");
    expect(objectiveLine("  One\nsentence   with odd   spacing.  ")).toBe("One sentence with odd spacing.");
    expect(objectiveLine("")).toBe("");
    // An abbreviation does not end a sentence: the next word is not a capital.
    expect(objectiveLine("Raise run time, e.g. by adding a second run. Then hold.")).toBe("Raise run time, e.g. by adding a second run.");
    expect(objectiveLine("Build vs. last block, approx. 200 min a week. More.")).toBe("Build vs. last block, approx. 200 min a week.");
    expect(objectiveLine("Is it steady? Yes. Go on!")).toBe("Is it steady?");
    const long = Array.from({ length: 40 }, (_, i) => `w${i + 1}`).join(" ");
    expect(objectiveLine(`${long}.`).split(" ")).toHaveLength(OBJECTIVE_WORDS);
    expect(objectiveLine(`${long}.`).endsWith("w25\u2026")).toBe(true);
    // A cut does not leave a dangling comma.
    const head24 = Array.from({ length: 24 }, (_, i) => `w${i + 1}`).join(" ");
    expect(objectiveLine(`${head24} w25, and then more words here.`)).toBe(`${head24} w25\u2026`);
    expect(objectiveLine(`${head24} w25.`)).toBe(`${head24} w25.`);
    const state = roadmap();
    const intent = headOf(state.roadmap).intents.find((entry) => entry.role === "build")!;
    intent.objective = "Practise settling back into running after stations. HYROX work can return faster than new impact work because the watch already shows repeated mixed sessions of comparable length; keep the riding easy.";
    expect(seasonInputOf(state, "2027-01-26")!.phases.find((phase) => phase.role === "build")!.objective).toBe("Practise settling back into running after stations.");
  });
});

describe("a stored note as the page shows it", () => {
  const view = (n: StoredNote, dismissed: string | null = null) => noteViewOf({ ...done("n1", "2027-01-26"), note: n }, labels, dismissed);

  it("splits the summary at a blank line, and keeps a single paragraph whole", () => {
    expect(view(note("2027-01-26")).paragraphs).toEqual(["First paragraph. It has two sentences.", "Second paragraph."]);
    expect(paragraphsOf("One.  Two\nthree.")).toEqual(["One. Two three."]);
    expect(paragraphsOf("  ")).toEqual([]);
  });

  it("is about the week it kept, or the week before its day when it kept none", () => {
    expect(view(note("2027-01-26")).eyebrow).toBe("Week of 01-18");
    const older = note("2027-01-26");
    delete older.last;
    expect(view(older)).toMatchObject({ eyebrow: "Week of 01-18", last: null });
  });

  it("draws last week only for modalities that had minutes, and says the plan changed only when a week ahead did", () => {
    expect(view(note("2027-01-26")).last!.rows.map((row) => row.modality)).toEqual(["strength"]);
    expect(view(note("2027-01-26")).planUpdated).toBe(true);
    expect(view(note("2027-01-26", { ahead: [{ weekStart: "2027-01-25", kind: "build", total: 300, was: 300, minutes: { strength: 300 } }] })).planUpdated).toBe(false);
    expect(view(note("2027-01-26", { ahead: [{ weekStart: "2027-01-25", kind: "build", total: 300, was: null, minutes: { strength: 300 } }] })).planUpdated).toBe(false);
  });

  it("dismisses a suggestion only for the note it was dismissed on, and shows none when there is none", () => {
    expect(view(note("2027-01-26"), "n1").suggestion).toEqual({ text: "Wait.", dismissed: true });
    expect(view(note("2027-01-26"), "other").suggestion).toEqual({ text: "Wait.", dismissed: false });
    expect(view(note("2027-01-26", { suggestion: null })).suggestion).toBeNull();
  });

  it("falls back to a building week for a kind it does not know, and drops a modality it does not know", () => {
    const odd = view(note("2027-01-26", { ahead: [{ weekStart: "2027-01-25", kind: "mystery", total: 100, was: null, minutes: { strength: 60, juggling: 40 } }] }));
    expect(odd.ahead!.weeks[0]).toMatchObject({ kind: "build" });
    expect(odd.ahead!.weeks[0]!.segments.map((segment) => segment.modality)).toEqual(["strength"]);
  });
});

describe("the coach page", () => {
  it("shows the newest note unread until it has been opened, and the earlier ones after it, newest first", () => {
    const notes = [done("c", "2027-01-26"), done("b", "2027-01-19"), done("a", "2027-01-12")];
    const unread = coachPageOf(input({ notes }));
    expect(kinds(unread)).toEqual(["divider", "note", "divider", "earlier", "earlier"]);
    expect(unread.thread.filter((item) => item.kind === "earlier").map((item) => item.id)).toEqual(["earlier-b", "earlier-a"]);
    const newest = (model: ReturnType<typeof coachPageOf>) => model.thread.find((item) => item.kind === "note");
    expect(newest(unread)).toMatchObject({ kind: "note", id: "c", reveal: true, unread: true });
    expect(unread.latestNoteId).toBe("c");
    expect(newest(coachPageOf(input({ notes, seen: "c" })))).toMatchObject({ reveal: false, unread: false });
    expect(newest(coachPageOf(input({ notes, seen: "b" })))).toMatchObject({ reveal: true });
  });

  it("says the week the newest note is about, and that there is none yet", () => {
    expect(coachPageOf(input({ notes: [done("c", "2027-01-26")] })).status).toEqual({ tone: "ok", text: "Last note: week of 01-18" });
    const empty = coachPageOf(input());
    expect(empty.status).toEqual({ tone: "ok", text: "No notes yet" });
    expect(empty.thread).toEqual([]);
    expect(empty.latestNoteId).toBeNull();
  });

  it("is off when the athlete has not shared, keeping what was written and adding the card that says so", () => {
    const notes = [done("c", "2027-01-26")];
    const on = coachPageOf(input({ notes }));
    const off = coachPageOf(input({ notes, state: { roadmap: roadmap(), shared: false } }));
    expect(on.enabled).toBe(true);
    expect(off).toMatchObject({ enabled: false, status: { tone: "off", text: "Coach is off" } });
    expect(kinds(on)).not.toContain("off");
    expect(kinds(off)).toEqual(["off", "divider", "note"]);
  });

  it("is writing only while the newest run is running and recent, and a run lost long ago is not", () => {
    const running = run("r", "running", "2027-01-26T18:20:00Z");
    expect(coachPageOf(input({ latest: running }))).toMatchObject({ writing: true, status: { tone: "busy", text: "Writing note" } });
    expect(kinds(coachPageOf(input({ latest: running })))).toEqual(["typing"]);
    expect(coachPageOf(input({ latest: running, now: new Date("2027-01-26T19:00:00Z") })).writing).toBe(false);
    expect(coachPageOf(input({ latest: run("r", "done", "2027-01-26T18:20:00Z") })).writing).toBe(false);
  });

  it("tells a failure once, in a line with a way forward, until a note newer than it exists", () => {
    const old = done("c", "2027-01-19");
    const failed = run("f", "failed", "2027-01-26T18:00:00Z", "timeout");
    const model = coachPageOf(input({ notes: [old], latest: failed }));
    expect(model.thread[0]).toEqual({ kind: "notice", id: "failed-f", tone: "warn", text: "That took too long. Try again." });
    expect(kinds(coachPageOf(input({ notes: [{ ...old, createdAt: "2027-01-26T19:00:00Z" }], latest: failed })))).not.toContain("notice");
  });

  it("says when the month's limit is used and when notes resume, and not when the coach is off", () => {
    const limited = coachPageOf(input({ spentUsd: 5 }));
    expect(limited.status).toEqual({ tone: "limit", text: "Limit reached" });
    expect(limited.thread).toEqual([{ kind: "notice", id: "limit", tone: "warn", text: "Monthly limit reached. Notes resume 02-01." }]);
    expect(coachPageOf(input({ spentUsd: 4.99 })).status.tone).toBe("ok");
    expect(kinds(coachPageOf(input({ spentUsd: 5, state: { roadmap: roadmap(), shared: false } })))).toEqual(["off"]);
  });

  it("says when a week of the plan is over and no note has been written since, and not otherwise", () => {
    // The plan starts on Monday 18 January: its first week is over at the end of Sunday the 24th.
    const overdue = (over: Partial<CoachPageInput>) => coachPageOf(input({ today: "2027-01-25", ...over })).thread.some((item) => item.kind === "notice" && item.id === "overdue");
    expect(overdue({})).toBe(true);
    expect(coachPageOf(input({ today: "2027-01-25" })).thread.find((item) => item.id === "overdue")).toMatchObject({ kind: "notice", tone: "plain", text: NOTE_OVERDUE });
    // On the last day it is not yet due, and a note written since the week ended is the note.
    expect(overdue({ today: "2027-01-24" })).toBe(false);
    expect(overdue({ notes: [done("n", "2027-01-24")] })).toBe(false);
    // A note of an earlier week is not.
    expect(overdue({ notes: [done("n", "2027-01-17")] })).toBe(true);
    // Not while one is being written, after a failure that says more, when the limit is reached, when the coach is off or when there is no season.
    expect(overdue({ latest: run("r", "running", "2027-01-25T18:20:00Z"), now: new Date("2027-01-25T18:30:00Z") })).toBe(false);
    expect(overdue({ latest: run("f", "failed", "2027-01-25T18:00:00Z", "timeout") })).toBe(false);
    expect(overdue({ spentUsd: 5 })).toBe(false);
    expect(overdue({ state: { roadmap: roadmap(), shared: false } })).toBe(false);
    expect(overdue({ state: { roadmap: null, shared: true } })).toBe(false);
    // Nor when the last event is over: no note can carry the season forward then.
    expect(overdue({ today: "2027-04-18" })).toBe(false);
    expect(overdue({ today: "2027-04-12" })).toBe(true);
  });

  it("says when Garmin has not synced since an earlier day, beside whatever else the thread says, and not when it has or when nothing is known", () => {
    const garmin = (over: Partial<NonNullable<CoachPageInput["garmin"]>> = {}): Partial<CoachPageInput> => ({ garmin: { status: "unavailable", savedOn: "2027-01-20", ...over } });
    const notice = (over: Partial<CoachPageInput>) => coachPageOf(input(over)).thread.find((item) => item.kind === "notice" && item.id === "garmin");
    expect(notice(garmin())).toEqual({ kind: "notice", id: "garmin", tone: "warn", text: "Garmin hasn't synced since 01-20. Garmin couldn't be reached." });
    // With the day and clock of the last try, the page says them before the reason.
    expect(notice({ ...garmin({ triedAt: "2027-01-22T07:36:00Z", triedOn: "2027-01-22" }), labels: { ...labels, time: (iso) => iso.slice(11, 16) } })).toEqual({ kind: "notice", id: "garmin", tone: "warn", text: "Garmin hasn't synced since 01-20. Last tried 01-22, 07:36: Garmin couldn't be reached." });
    // It is one line among the others, and does not stand in for them.
    expect(coachPageOf(input({ ...garmin(), spentUsd: 5 })).thread.map((item) => item.id)).toEqual(expect.arrayContaining(["limit", "garmin"]));
    expect(notice(garmin({ status: "ok" }))).toBeUndefined();
    expect(notice(garmin({ savedOn: "2027-01-22" }))).toBeUndefined();
    expect(notice({ garmin: null })).toBeUndefined();
    expect(notice({})).toBeUndefined();
  });

  it("says the figures a note states that are not in the record, and nothing when there are none", () => {
    const view = (over: Partial<StoredNote>) => noteViewOf(done("n", "2027-01-26", over), labels, null);
    expect(view({ numbersNotGiven: ["40", "12.5"] }).unmatched).toEqual(["40", "12.5"]);
    expect(view({ numbersNotGiven: [] }).unmatched).toEqual([]);
    // A note kept before the list was kept has none.
    expect(view({ numbersNotGiven: undefined as unknown as string[] }).unmatched).toEqual([]);
  });

  it("leaves out the Coach view when there is no roadmap or nothing was read for it", () => {
    expect(coachPageOf(input()).overview).toBeNull();
    expect(coachPageOf(input({ state: { roadmap: null, shared: true }, overview: { record: null, layouts: [], page: null } })).overview).toBeNull();
    expect(coachPageOf(input({ overview: { record: null, layouts: [], page: null } })).overview).toBeNull();
  });
});

describe("what the athlete has written since the newest note", () => {
  const BASIS = "r1:abc";
  const preview: PreviewRecord = { title: "Plan change", lines: [{ tone: "ok", text: "No strength 7.12." }], blocked: null, ahead: null, fact: null };
  const reply = (id: string, over: Partial<StoredReply> = {}): StoredReply => ({ id, recordedAt: "2027-01-26T19:00:00Z", text: `words ${id}`, noteId: "n1", questionId: null, quote: null, ...over });
  const proposal = (statementId: string | null, over: Partial<StoredProposal> = {}): StoredProposal => ({ id: `p-${statementId}`, statementId, createdAt: "2027-01-26T19:00:01Z", status: "pending", basis: BASIS, tells: [{ kind: "note", text: "x" }], preview, ...over });
  const nothing = (statementId: string, lines: StoredNothing["lines"]): StoredNothing => ({ id: `o-${statementId}`, statementId, recordedAt: "2027-01-26T19:00:01Z", lines });
  const page = (conversation: Conversation, over: Partial<CoachPageInput> = {}) => coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", conversation, basis: BASIS, ...over }));
  // What was written since the note is above it: the newest first, each message with what came of it.
  const after = (model: ReturnType<typeof coachPageOf>) => model.thread.slice(0, model.thread.findIndex((item) => item.id.startsWith("day-")));

  it("is the words and what came of each, above the note, the newest first, with what came of the words above them", () => {
    const model = page({ replies: [reply("a", { quote: "Why?" }), reply("b", { recordedAt: "2027-01-26T19:01:00Z" }), reply("c", { recordedAt: "2027-01-26T19:02:00Z" })], proposals: [proposal("a"), proposal("b", { status: "approved" })], nothings: [nothing("c", [{ tone: "ask", text: "When does it start?" }])] });
    expect(after(model).map((item) => [item.kind, item.id])).toEqual([
      ["notice", "nothing-o-c-0"], ["athlete", "reply-c"], ["preview", "p-b"], ["athlete", "reply-b"], ["preview", "p-a"], ["athlete", "reply-a"],
    ]);
    expect(after(model).find((item) => item.id === "reply-a")).toMatchObject({ kind: "athlete", text: "words a", quote: "Why?" });
  });

  it("shows nothing of a change made with a form: the Coach view says what came of it where it was made", () => {
    const model = page({ replies: [reply("a", { form: true }), reply("b", { recordedAt: "2027-01-26T19:01:00Z" })], proposals: [proposal("a", { status: "approved" }), proposal("b", { status: "approved" })], nothings: [nothing("a", [{ tone: "warn", text: "x" }])] });
    expect(after(model).map((item) => item.id)).toEqual(["p-b", "reply-b"]);
  });

  it("shows the coach's question separately from the notes it applied", () => {
    const text = "When are you back from holiday?";
    const items = after(page({
      replies: [reply("a")],
      proposals: [proposal("a", { status: "approved", preview: { ...preview, lines: [...preview.lines, { tone: "ask", text }] } })],
      nothings: [],
    }));
    expect(items).toMatchObject([
      { kind: "notice", coach: true, text },
      { kind: "preview", preview: { status: "applied", lines: preview.lines } },
      { kind: "athlete" },
    ]);
  });

  it("shows only currently remembered notes as applied, without removing the conversation or other changes", () => {
    const old = { kind: "note", text: "Prefer evenings" } as const;
    const corrected = { kind: "replace-note", previous: old.text, text: "Prefer mornings" } as const;
    const noteLine = (text: string) => ({ tone: "ok" as const, text: `Remember: ${text}` });
    const p = proposal("a", { status: "approved", tells: [old], preview: { ...preview, title: "Note", lines: [noteLine(old.text)] } });
    const fixed = proposal("b", { status: "approved", tells: [corrected], preview: { ...preview, title: "Note", lines: [noteLine(corrected.text)] } });
    const mixed = proposal("c", { status: "approved", tells: [old, { kind: "weekly-hours", hours: 5 }], preview: { ...preview, lines: [noteLine(old.text), ...preview.lines] } });
    const thread = (constraints: { text: string; provenance: string }[]) => after(page(
      { replies: [reply("a"), reply("b"), reply("c")], proposals: [p, fixed, mixed], nothings: [], undoable: [fixed.id] },
      { state: { roadmap: roadmap(), shared: true, intake: { goals: { constraints } } } },
    ));
    const active = thread([{ text: corrected.text, provenance: "reported" }]);
    expect(active.map((item) => item.id)).not.toContain(p.id);
    expect(active.find((item) => item.id === fixed.id)).toMatchObject({ preview: { status: "applied", undoable: true } });
    expect(active.find((item) => item.id === mixed.id)).toMatchObject({ preview: { lines: preview.lines } });
    const deleted = thread([]);
    expect(deleted.map((item) => item.id)).not.toContain(fixed.id);
    expect(deleted.map((item) => item.id)).toEqual(expect.arrayContaining(["reply-a", "reply-b", "reply-c", mixed.id]));
  });

  it("is a change still to be decided only while the plan is what it was worked out from, and applied or dismissed once it was", () => {
    const status = (over: Partial<StoredProposal>) => (after(page({ replies: [reply("a")], proposals: [proposal("a", over)], nothings: [] }))[0] as { preview: { status: string } }).preview.status;
    expect(status({})).toBe("open");
    expect(status({ status: "approved" })).toBe("applied");
    expect(status({ status: "rejected" })).toBe("dismissed");
  });

  it("keeps the original preview read-only after its basis changes and offers recovery only for unreplaced proposals", () => {
    for (const over of [{ basis: "r2:abc" }, { status: "stale" as const }, { status: "superseded" as const }]) {
      const items = after(page({ replies: [reply("a")], proposals: [proposal("a", over)], nothings: [] }));
      expect(items.map((item) => item.kind), JSON.stringify(over)).toEqual(["preview", "athlete"]);
      expect(items[0]).toMatchObject({ preview: { status: "stale", lines: preview.lines, blocked: expect.any(String) } });
      if (items[0]?.kind === "preview") expect(items[0].preview.retry).toBe(over.status === "superseded" ? undefined : true);
    }
    expect(after(page({ replies: [reply("a")], proposals: [proposal("a")], nothings: [] }, { basis: null }))[0]).toMatchObject({ kind: "preview", preview: { status: "stale", retry: true } });
    const stale = proposal("a", { status: "stale" });
    const updated = proposal("b", { replaces: stale.id });
    const original = after(page({ replies: [reply("a"), reply("b")], proposals: [stale, updated], nothings: [] })).find((item) => item.id === stale.id);
    expect(original).toMatchObject({ kind: "preview", preview: { status: "stale" } });
    if (original?.kind === "preview") expect(original.preview.retry).toBeUndefined();
  });

  it("says in a line why nothing changes, and that nothing does when there is no reason to give", () => {
    const lines = after(page({ replies: [reply("a"), reply("b", { recordedAt: "2027-01-26T19:01:00Z" })], proposals: [], nothings: [nothing("a", [{ tone: "ask", text: "One" }, { tone: "ask", text: "Two" }]), nothing("b", [])] }));
    expect(lines.filter((item) => item.kind === "notice").map((item) => (item as { text: string }).text)).toEqual([NOTHING_CHANGES, "One", "Two"]);
  });

  it("marks what was not taken as a warning and what the coach needs to know as plain", () => {
    const lines = after(page({ replies: [reply("a")], proposals: [], nothings: [nothing("a", [{ tone: "warn", text: "Not taken" }, { tone: "ask", text: "Question" }])] }));
    expect(lines.filter((item) => item.kind === "notice").map((item) => [(item as { tone: string }).tone, (item as { text: string }).text])).toEqual([["warn", "Not taken"], ["plain", "Question"]]);
  });

  it("shows the words alone when nothing was kept of what came of them, and no change that belongs to no words", () => {
    expect(after(page({ replies: [reply("a")], proposals: [proposal("elsewhere"), proposal(null)], nothings: [] })).map((item) => item.kind)).toEqual(["athlete"]);
  });

  it("marks a question answered once it has been, on the newest note only", () => {
    const answered = (model: ReturnType<typeof coachPageOf>) => (model.thread.find((item) => item.kind === "note") as { note: { questions: { id: string; answered: boolean }[] } }).note.questions;
    expect(answered(page({ replies: [reply("a", { questionId: "q0" })], proposals: [], nothings: [] }))).toEqual([{ id: "q0", text: "Why?", answered: true }]);
    expect(answered(page({ replies: [reply("a", { questionId: "q0", noteId: "older" })], proposals: [], nothings: [] }))[0]!.answered).toBe(false);
    expect(answered(page({ replies: [reply("a")], proposals: [], nothings: [] }))[0]!.answered).toBe(false);
  });

  it("is above the note and below what the page says of a failed run, a reached limit or a note being written", () => {
    const model = page({ replies: [reply("a")], proposals: [], nothings: [] }, { latest: run("f", "failed", "2027-01-26T20:00:00Z", "timeout") });
    expect(model.thread.map((item) => item.kind).slice(0, 4)).toEqual(["notice", "athlete", "divider", "note"]);
    expect(model.thread[0]).toMatchObject({ id: "failed-f" });
  });

  it("keeps what the page says of itself at the same moment in the order it was made, the later first, and puts words with no time it can read last", () => {
    const off = page({ replies: [], proposals: [], nothings: [] }, { state: { roadmap: roadmap(), shared: false }, latest: run("f", "failed", "2027-01-26T20:00:00Z", "timeout") });
    expect(off.thread.slice(0, 2).map((item) => item.id)).toEqual(["off", "failed-f"]);
    expect(kinds(page({ replies: [reply("a", { recordedAt: "not a time" })], proposals: [], nothings: [] }))).toEqual(["divider", "note", "athlete"]);
    expect(kinds(page({ replies: [reply("a")], proposals: [], nothings: [] }))).toEqual(["athlete", "divider", "note"]);
  });

  it("reads from the top as the newest first throughout: the card made from an answer, the answer, the question the coach asked, and the words it asked about", () => {
    const first = reply("a", { text: "Yesterday I did\nBar muscle-ups 5x3\nMeadow Row with 20kg plate" });
    const answer = reply("b", { text: "10 reps per side", recordedAt: "2027-01-26T19:05:00Z" });
    const set = { reps: 10, kg: 20, seconds: null, metres: null, rpe: null };
    const card: StoredLogProposal = { id: "l-b", statementId: "b", createdAt: "2027-01-26T19:05:01Z", status: "pending", basis: "log:2027-01-26", hash: "h", unmatched: ["Bar muscle-ups"], incomplete: [], warnings: [], log: { date: "2027-01-26", time: null, title: "Strength workout", exercises: [{ slug: "meadows-row", sets: [set] }], cardio: [], notes: null } };
    const model = page({ replies: [first, answer], proposals: [], nothings: [nothing("a", [{ tone: "ask", text: "How many sets and reps did you do for Meadow Row?" }])], logProposals: [card] });
    expect(after(model).map((item) => [item.kind, item.id])).toEqual([["log", "l-b"], ["athlete", "reply-b"], ["notice", "nothing-o-a-0"], ["athlete", "reply-a"]]);
  });

  it("shows what the coach answered between the card it suggested and the words, with its dates as the athlete reads them, and never the line that says nothing changes", () => {
    const answered = (statementId: string, text: string) => ({ id: `s-${statementId}`, statementId, recordedAt: "2027-01-26T19:00:01Z", text });
    const model = page({ replies: [reply("a"), reply("b", { recordedAt: "2027-01-26T19:01:00Z" })], proposals: [proposal("a")], nothings: [], says: [answered("a", "I'd give it 16 weeks, to 2027-05-16."), answered("b", "Your record has no long swims.")] });
    expect(after(model).map((item) => [item.kind, item.id])).toEqual([
      ["notice", "says-s-b"], ["athlete", "reply-b"], ["preview", "p-a"], ["notice", "says-s-a"], ["athlete", "reply-a"],
    ]);
    expect(after(model).find((item) => item.id === "says-s-b")).toMatchObject({ tone: "plain", text: "Your record has no long swims." });
    expect(after(model).find((item) => item.id === "says-s-a")).toMatchObject({ text: expect.not.stringContaining("2027-05-16") });
    expect(after(page({ replies: [reply("a", { form: true })], proposals: [], nothings: [], says: [answered("a", "x")] }))).toEqual([]);
  });

  it("says what in the coach's answer it cannot match to the athlete's training, in a line of its own after the answer", () => {
    const answered = (statementId: string, text: string, unmatched?: string[]) => ({ id: `s-${statementId}`, statementId, recordedAt: "2027-01-26T19:00:01Z", text, ...(unmatched ? { unmatched } : {}) });
    const model = page({ replies: [reply("a")], proposals: [], nothings: [], says: [answered("a", "That is about 16 weeks, or 24 hours.", ["16", "24"])] });
    expect(after(model).map((item) => item.id)).toEqual(["says-s-a", "says-unmatched-s-a", "reply-a"]);
    expect(after(model).find((item) => item.id === "says-unmatched-s-a")).toMatchObject({ tone: "plain", text: "I can't match 16 and 24 to anything in your training." });
    expect(after(page({ replies: [reply("a")], proposals: [], nothings: [], says: [answered("a", "Keep it as it is.")] })).map((item) => item.id)).toEqual(["says-s-a", "reply-a"]);
  });

  it("is shown when no note has been written yet", () => {
    const model = page({ replies: [reply("a")], proposals: [proposal("a")], nothings: [] }, { notes: [], seen: null });
    expect(model.thread.map((item) => item.kind)).toEqual(["preview", "athlete"]);
  });

  it("leaves the thread as it was when there is no conversation to show", () => {
    const without = coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1" }));
    expect(without.thread).toEqual(page({ replies: [], proposals: [], nothings: [] }).thread);
  });
});

describe("a change the coach proposed in its note", () => {
  const BASIS = "r2:abc";
  const preview: PreviewRecord = { title: "Proposed change", lines: [{ tone: "ok", text: "Hold the week." }], blocked: null, ahead: null, fact: null };
  const season = (over: Partial<StoredSeasonProposal> = {}): StoredSeasonProposal => ({ id: "s1", createdAt: "2027-01-26T18:01:00Z", status: "pending", basis: BASIS, noteId: "n1", suggestion: "Hold the week.", because: { coachSuggested: "Hold the week." }, candidate: { id: "c", phases: [] }, preview, ...over });
  const page = (seasonProposals: StoredSeasonProposal[], over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", conversation: { replies: [], proposals: [], nothings: [], seasonProposals }, basis: BASIS, ...over }));
  const status = (model: ReturnType<typeof coachPageOf>) => (model.thread.find((item) => item.kind === "preview") as { preview: { status: string; title: string } } | undefined)?.preview;

  it("keeps saved season checks out of both the proposal and assessment without losing questions or blockers", () => {
    const note = { tone: "warn" as const, text: "The booked swim is shorter than the target." };
    const question = { tone: "ask" as const, text: "Is Monday available?" };
    const saved = season({ assessment: { scope: "season", propose: true }, preview: { ...preview, lines: [note, question, note] } });
    const card = page([saved]).thread.find((item) => item.kind === "preview");
    expect(card).toMatchObject({ preview: { lines: [question] } });
    expect(JSON.stringify(card)).not.toContain(note.text);
    expect(saved.preview.lines).toHaveLength(3);
    const blocked = page([{ ...saved, preview: { ...saved.preview, blocked: "Check availability." } }]);
    expect(blocked.thread.find((item) => item.kind === "preview")).toMatchObject({ preview: { lines: [question], blocked: "Check availability." } });
  });

  it("uses the actual allocation for a saved review, not its minima or individual exercise frequency", () => {
    const state = roadmap();
    const head = headOf(state.roadmap);
    const week = head.skeleton.weeks[0]!;
    week.minutes.strength = 50;
    const phase = head.intents[0]!;
    const check = { modality: "strength" as const, from: phase.from, until: phase.until, timing: "weekly" as const,
      why: "Internal rationale.", expected: "Retain strength.", review: "Internal follow-up." };
    const request = { id: "ask", recordedAt: "2027-01-18T12:00:00Z", text: "Review", noteId: null, questionId: null, quote: null };
    const sections = [{ label: "Recommendation", text: "Restore lifting." }, { label: "Why", text: "Ambiguous draft." },
      { label: "When to reassess", text: "Compare effort next week." }, { label: "Strengths", text: "Earlier findings." },
      { label: "Strength · week of 1 Jan", text: check.review }];
    const answer = { id: "says", statementId: request.id, recordedAt: request.recordedAt, sections, text: sections.map((s) => s.text).join("\n\n") };
    const saved = season({ noteId: request.id, assessment: { scope: "season", propose: true },
      candidate: { id: "c", phases: [{ ...phase, commitments: [
        { ...check, metric: "movement", slug: "pendlay-row", minimum: 1 }, { ...check, metric: "minutes", minimum: 80 },
        { ...check, metric: "fullBodySessions", minimum: 2, slotMinutes: 50 },
      ] }] }, preview: { ...preview, ahead: [{ ...week, was: week.total, total: week.total + 50, minutes: { ...week.minutes, strength: 100 } }] } });
    const model = page([], { state: { shared: true, roadmap: state }, conversation: { replies: [request], proposals: [], nothings: [],
      says: [answer], seasonProposals: [saved] } });
    const card = model.thread.find((item) => item.kind === "preview");
    if (card?.kind !== "preview") throw new Error("Missing proposal");
    expect(card.preview.review?.reason).toContain("2 full-body");
    expect(card.preview.review?.findings).toMatchObject([{ label: "Strength", text: expect.stringContaining("100 min") }]);
    expect(card.preview.review?.checkpoint).toBe(sections[2]!.text);
    for (const hidden of [check.why, check.review, "80 min", "pendlay-row", sections[1]!.text]) expect(JSON.stringify(card)).not.toContain(hidden);
  });

  it("DC-K4: recovers programme-only weeks in an open review without changing the stored proposal", () => {
    const state = roadmap();
    const head = headOf(state.roadmap);
    const [first, second] = head.skeleton.weeks;
    const phase = head.intents[0]!;
    const common = { modality: "strength" as const, timing: "weekly" as const,
      why: "Pool access varies.", expected: "Build consistency.", review: "Check access." };
    const request = { id: "ask", recordedAt: "2027-01-18T12:00:00Z", text: "Review", noteId: null, questionId: null, quote: null };
    const sections = [{ label: "Recommendation", text: "Return to lifting." }, { label: "Why", text: "Allow recovery." },
      { label: "Strength", text: "Optional." }];
    const answer = { id: "says", statementId: request.id, recordedAt: request.recordedAt, sections, text: sections.map((s) => s.text).join("\n\n") };
    const saved = season({ noteId: request.id, assessment: { scope: "season", propose: true }, candidate: { id: "mixed", phases: [
      { ...phase, from: first!.weekStart, until: first!.weekStart, commitments: [
        { ...common, from: first!.weekStart, until: first!.weekStart, metric: "optional", minimum: 0 }] },
      { ...phase, id: "next", from: second!.weekStart, until: second!.weekStart, commitments: [
        { ...common, metric: "trainingDays", minimum: 2 }] },
    ] } });
    const before = structuredClone(saved);
    const model = page([], { state: { shared: true, roadmap: state }, conversation: { replies: [request], proposals: [], nothings: [],
      says: [answer], seasonProposals: [saved] } });
    const card = model.thread.find((item) => item.kind === "preview");
    if (card?.kind !== "preview") throw new Error("Missing proposal");
    const text = card.preview.review?.findings?.[0]?.text;
    expect(text).toContain("2 days");
    expect(text).toContain(common.review);
    expect(text).not.toContain("full-body");
    expect(saved).toEqual(before);
  });

  it("keeps independent findings separate from weekly decisions on a saved staged assessment", () => {
    const state = roadmap();
    const head = headOf(state.roadmap);
    const week = head.skeleton.weeks[0]!;
    const request = { id: "ask", recordedAt: "2027-01-26T18:00:00Z", text: "Review.", noteId: null, questionId: null, quote: null };
    const sections = [{ label: "Recommendation", text: "Protect the swim." }, { label: "Why", text: "Limited pool access." },
      { label: "Current strengths", text: "Pace was steady." }, { label: "Priorities", text: "Practise turns." },
      { label: "Trade-offs", text: "The long ride competes with pool time." }, { label: "Swimming", text: "Two swims." }];
    const answer = { id: "answer", statementId: request.id, recordedAt: request.recordedAt, sections, text: sections.map((s) => s.text).join("\n\n") };
    const saved = season({ noteId: request.id, assessment: { scope: "season", propose: true },
      candidate: { id: "staged", phases: head.intents },
      preview: { ...preview, ahead: [{ ...week, was: week.total, total: week.total + 15,
        minutes: { ...week.minutes, swim: week.minutes.swim + 15 } }] } });
    const model = page([], { state: { shared: true, roadmap: state },
      conversation: { replies: [request], proposals: [], nothings: [], says: [answer], seasonProposals: [saved] } });
    expect(model.thread.find((item) => item.kind === "preview")).toMatchObject({
      preview: { review: { lead: expect.stringMatching(/more.*swimming/i), analysis: sections.slice(2, 5), findings: sections.slice(5) } },
    });
  });

  it("joins only the matching assessment to the proposal, keeping the question and unmatched evidence visible", () => {
    const request = { id: "ask", recordedAt: "2027-01-26T18:00:00Z", text: "Review my plan.", noteId: null, questionId: null, quote: null };
    const sections = [{ label: "Recommendation", text: "Keep both swims. Move the ride." }, { label: "Why", text: "The pool closes early." },
      { label: "When to reassess", text: "After the race." }, { label: "Question", text: "Can you swim Friday?" },
      { label: "Strengths", text: "Your pace held steady." }, { label: "Trade-offs", text: "Less time for riding." }];
    const answer = { id: "answer", statementId: request.id, recordedAt: request.recordedAt, sections,
      text: sections.map((section) => section.text).join("\n\n"), unmatched: ["42 min"] };
    const model = page([], { conversation: { replies: [request], proposals: [], nothings: [], says: [answer],
      seasonProposals: [season({ noteId: request.id, assessment: { scope: "season", propose: true } })] } });
    const card = model.thread.find((item) => item.kind === "preview");
    expect(card).toMatchObject({ preview: { review: { lead: "Keep both swims. Move the ride.", checkpoint: "After the race.",
      reason: "The pool closes early.", findings: sections.slice(4) } } });
    expect(card?.kind === "preview" && card.preview.lines[0]).toEqual({ tone: "ask", text: "Can you swim Friday?" });
    expect(model.thread.some((item) => item.id === "says-answer")).toBe(false);
    expect(model.thread.some((item) => item.id === "says-unmatched-answer")).toBe(true);
  });

  it("shows a change that could not be applied under the note, with its reason, open to dismiss only, and the note keeps only its advice", () => {
    const refused = season({ preview: { title: "Can't apply", lines: [{ tone: "ok", text: "Hold the week." }], blocked: "A week is too large.", ahead: null, fact: null } });
    const model = page([refused], { notes: [done("n1", "2027-01-26", { change: "Hold the week.", suggestion: "Rest." })] });
    expect(status(model)).toMatchObject({ status: "open", title: "Can't apply" });
    expect((model.thread.find((item) => item.kind === "preview") as { preview: { blocked: string } }).preview.blocked).toBe("A week is too large.");
    const note = model.thread.find((item) => item.kind === "note") as { note: { suggestion: { text: string } | null } };
    expect(note.note.suggestion?.text).toBe("Rest.");
  });

  it("is under the note it answers, open while the plan is what it was proposed against, and applied or dismissed once it was answered", () => {
    expect(kinds(page([season()]))).toEqual(["divider", "note", "preview"]);
    expect(status(page([season()]))).toMatchObject({ status: "open", title: "Proposed change" });
    expect(status(page([season({ status: "approved" })]))?.status).toBe("applied");
    expect(status(page([season({ status: "rejected" })]))?.status).toBe("dismissed");
    expect(page([season()]).thread.find((item) => item.kind === "preview")).toMatchObject({ id: "s1" });
  });

  it("retains outdated and replaced season previews without allowing their acceptance", () => {
    for (const over of [{ basis: "r3:abc" }, { status: "stale" as const }]) {
      expect(kinds(page([season(over)])).slice(-2), JSON.stringify(over)).toEqual(["note", "preview"]);
      expect(page([season(over)]).thread.at(-1)).toMatchObject({ kind: "preview", preview: { status: "stale", lines: preview.lines, retry: true } });
    }
    expect(status(page([season()], { basis: null }))?.status).toBe("stale");
    const replaced = page([season({ status: "superseded" })]).thread.at(-1);
    expect(replaced).toMatchObject({ kind: "preview", preview: { status: "stale" } });
    if (replaced?.kind === "preview") expect(replaced.preview.retry).toBeUndefined();
    const stale = page([season({ status: "stale" }), season({ id: "s2", replaces: "s1" })]).thread.find((item) => item.id === "s1");
    expect(stale).toMatchObject({ kind: "preview", preview: { status: "stale" } });
    if (stale?.kind === "preview") expect(stale.preview.retry).toBeUndefined();
  });

  it("is under the note it answers, and below what the athlete wrote since", () => {
    expect(kinds(page([season({ noteId: "older" })]))).toEqual(["preview", "divider", "note"]);
    const reply: StoredReply = { id: "a", recordedAt: "2027-01-26T19:00:00Z", text: "words", noteId: "n1", questionId: null, quote: null };
    const model = coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", basis: BASIS, conversation: { replies: [reply], proposals: [], nothings: [], seasonProposals: [season()] } }));
    expect(kinds(model)).toEqual(["athlete", "divider", "note", "preview"]);
  });

  it("leaves the note's own advice as it was while the change is the card's", () => {
    const model = page([season()], { notes: [done("n1", "2027-01-26", { change: "Hold the week." })] });
    expect((model.thread.find((item) => item.kind === "note") as { note: { suggestion: { text: string } | null } }).note.suggestion).toMatchObject({ text: "Wait." });
  });

  it("shows a change that was not offered, because it was refused or moved no week, as the note's advice, so that it is not lost", () => {
    const advice = (model: ReturnType<typeof coachPageOf>) => (model.thread.find((item) => item.kind === "note") as { note: { suggestion: { text: string } | null } }).note.suggestion?.text;
    const withChange = { notes: [done("n1", "2027-01-26", { change: "Hold the week." })] };
    expect(page([], withChange).thread).toContainEqual(expect.objectContaining({ kind: "note",
      note: expect.objectContaining({ suggestion: expect.objectContaining({ unapplied: true }) }) }));
    expect(advice(page([], withChange))).toBe("Hold the week.");
    expect(advice(page([], { notes: [done("n1", "2027-01-26", { change: null, suggestion: null })] }))).toBeUndefined();
    // One that has a card is the card's; a card a newer note replaced is not shown, and the change is not lost either.
    expect(advice(page([season()], withChange))).toBe("Wait.");
    expect(advice(page([season({ status: "superseded" })], withChange))).toBe("Hold the week.");
  });

  it("is a conversation that holds none, as before", () => {
    expect(kinds(page([]))).toEqual(["divider", "note"]);
    expect(kinds(coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", conversation: { replies: [], proposals: [], nothings: [] } })))).toEqual(["divider", "note"]);
  });
});

describe("the coach's layout of the week", () => {
  const BASIS = "r1:2027-01-18";
  const layout: WeekLayout = {
    weekStart: "2027-01-18", reasons: ["One.", "Two.", "Three."],
    days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "hard", held: true }], Thu: [], Fri: [], Sat: [], Sun: [] },
  };
  const laid = (over: Partial<StoredWeekProposal> = {}): StoredWeekProposal => ({ id: "w1", createdAt: "2027-01-17T19:10:00Z", status: "pending", basis: BASIS, weekStart: "2027-01-18", layout, warnings: ["Too much (a convention with no source)."], unmatched: ["40"], because: {}, lastDone: {}, detail: true, ...over });
  const page = (weekProposals: StoredWeekProposal[], over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-17", conversation: { replies: [], proposals: [], nothings: [], weekProposals }, ...over }));
  const week = (model: ReturnType<typeof coachPageOf>) => (model.thread.find((item) => item.kind === "week") as { id: string; week: WeekLayoutView } | undefined);

  it("DC-K4: only a changed prescription for the accepted week prompts a replacement, not wording or a later build", () => {
    const season = roadmap();
    const first = headOf(season.roadmap);
    const start = first.facts.start;
    const original = first.skeleton.weeks[0]!;
    original.minutes.bike = 180;
    original.longRide = 120;
    const next = structuredClone(first);
    next.id = "r2";
    next.parent = first.id;
    next.intents[0]!.objective = "Same work in different words.";
    next.skeleton.weeks[1]!.minutes.run = 0;
    const revised = { ...season, roadmap: { revisions: [first, next] } };
    const cycling = laid({ status: "approved", layout: { ...layout, days: { ...layout.days,
      Tue: [{ modality: "bike", title: "Ride", minutes: 60, intensity: "easy" }],
      Sat: [{ modality: "bike", title: "Long ride", minutes: 120, intensity: "easy" }] } } });
    const review = (over: Partial<CoachPageInput> = {}) => page([cycling], { state: { shared: true, roadmap: revised }, ...over })
      .thread.some((item) => item.kind === "notice" && item.retryJob === "week");
    expect(review()).toBe(false);
    next.skeleton.weeks[0]!.longRide = 90;
    expect(review()).toBe(true);
    expect(week(page([cycling], { state: { shared: true, roadmap: revised } }))?.week.status).toBe("accepted");
    next.skeleton.weeks[0]!.longRide = 120;
    next.intents[0]!.commitments = [{ modality: "bike", metric: "sessions", timing: "weekly", minimum: 3,
      why: "Divide the riding.", expected: "Shorter sessions.", review: "Check comfort." }];
    expect(review()).toBe(true);
    next.intents[0]!.commitments[0]!.minimum = 2;
    expect(review()).toBe(false);
    delete next.intents[0]!.commitments;
    next.skeleton.weeks[0]!.minutes.bike = 0;
    expect(review({ today: start })).toBe(true);
    expect(review({ today: "2027-01-24" })).toBe(false);
  });

  it("carries no minutes against the plan and no place for a session: nothing of how the plan counts the week or where a session is found reaches the card", () => {
    const lifting: WeekLayout = { ...layout, days: { ...layout.days, Mon: [{ ...layout.days.Mon[0]!, parts: [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "RIR 2" }] }] } };
    const view = week(page([laid({ layout: lifting })]))!.week;
    for (const absent of ["total", "planned", "hardDays"]) expect(view).not.toHaveProperty(absent);
    for (const session of view.days.flatMap((entry) => entry.sessions)) expect(session).not.toHaveProperty("place");
  });

  it("says how far the event is from the athlete's own day", () => {
    const kept = { kind: "build" as const, objective: null, event: { name: "Doubles", date: "2027-01-30", inWeek: false } };
    expect(week(page([laid({ why: kept })]))?.week.why).toEqual({ event: "Doubles is in 13 days, Sat 01-30" });
  });

  it("is above the note it follows, open while the plan's first week is the one it was laid out for", () => {
    expect(kinds(page([laid()]))).toEqual(["week", "divider", "note"]);
    expect(week(page([laid()]))).toMatchObject({ id: "w1", week: { status: "open", title: "Week of 01-18" } });
  });

  it("offers to take an accepted week back out of the plan only for the weeks the page says can be, and never for one that is open or declined", () => {
    const undoable = new Set(["w1"]);
    expect(week(page([laid({ status: "approved" })], { weekUndoable: undoable }))?.week.undoable).toBe(true);
    expect(week(page([laid({ status: "approved" })], { weekUndoable: new Set(["other"]) }))?.week).not.toHaveProperty("undoable");
    expect(week(page([laid({ status: "approved" })]))?.week).not.toHaveProperty("undoable");
    for (const status of ["pending", "rejected"] as const) expect(week(page([laid({ status })], { weekUndoable: undoable }))?.week, status).not.toHaveProperty("undoable");
  });

  it("is accepted or declined once it was answered, and that is final whatever the plan has become since", () => {
    expect(week(page([laid({ status: "approved" })]))?.week.status).toBe("accepted");
    expect(week(page([laid({ status: "rejected" })]))?.week.status).toBe("dismissed");
    expect(week(page([laid({ status: "approved", basis: "r9:2027-01-18" })]))?.week.status).toBe("accepted");
    expect(week(page([laid({ status: "approved" })], { today: "2027-02-20" }))?.week.status).toBe("accepted");
  });

  it("says where a swim the swimming plan sets meets what the athlete told the coach since, beside the layout's own warnings and once, and the layout stays open", () => {
    const planned: WeekLayout = { ...layout, days: { ...layout.days, Tue: [{ modality: "swim", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate", held: true, setBy: "swim_plan", steps: ["Warm-up: 100 m freestyle"] }] } };
    const said = "Tue: your swim plan has a swim on a day you said you cannot train.";
    const conflicts = (candidate: WeekLayout) => (candidate === planned ? [said, "Tue: your swim plan's swim is 45 min, and you said you can fit in 30."] : []);
    const model = page([laid({ layout: planned, warnings: ["Too much (a convention with no source).", said] })], { weekConflicts: conflicts });
    expect(week(model)?.week).toMatchObject({ status: "open", warnings: ["Too much (a convention with no source).", said, "Tue: your swim plan's swim is 45 min, and you said you can fit in 30."] });
    // Varying only what is given: with nothing to say the stored warnings are the layout's.
    expect(week(page([laid({ layout: planned, warnings: ["Too much (a convention with no source)."] })]))?.week.warnings).toEqual(["Too much (a convention with no source)."]);
    // An accepted layout says it too.
    expect(week(page([laid({ layout: planned, status: "approved" })], { weekConflicts: conflicts }))?.week.warnings).toContain(said);
  });

  it("says the block the layout is one of, whether it is open or accepted, and nothing of one it was not kept with", () => {
    const block = { weeks: [{ weekStart: "2027-01-11", kind: "build" as const }, { weekStart: "2027-01-18", kind: "deload" as const }], levers: [{ modality: "strength" as const, lever: "Top sets rise." }], lifts: ["bench-press-flat"] };
    for (const status of ["pending", "approved"] as const) {
      expect(week(page([laid({ status, block })]))?.week.block, status).toEqual({
        title: "Block of 2 weeks from 01-11", position: "Week 2 of 2", weeks: [{ label: "Build", current: false }, { label: "Lighter", current: true }],
        levers: [{ label: "Strength", text: "Top sets rise." }], lifts: "Bench press flat",
      });
    }
    expect(week(page([laid()]))?.week).not.toHaveProperty("block");
  });

  it("is the seven days in order with their sessions, and the reasons the coach gave and what the conventions said", () => {
    const view = week(page([laid()]))!.week;
    expect(view.days.map((entry) => entry.day)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(view.days.map((entry) => entry.dateLabel)).toEqual(["01-18", "01-19", "01-20", "01-21", "01-22", "01-23", "01-24"]);
    expect(view.days[0]!.sessions).toEqual([{ modality: "strength", label: "Strength", title: "Lift", minutes: 60, intensity: "moderate", held: false, setBy: null, note: null, told: null, detail: null }]);
    expect(view.days[2]!.sessions[0]).toMatchObject({ held: true });
    expect(view.reasons).toEqual(["One.", "Two.", "Three."]);
    expect(view.warnings).toEqual(["Too much (a convention with no source)."]);
    expect(view.unmatched).toEqual(["40"]);
  });

  it("shows what the athlete told of a run someone else sets on the run of its day, whether the layout is open, accepted or declined, and nothing when they told none", () => {
    const toldRuns = [{ date: "2027-01-20", text: "2 km conversational, 6 \u00d7 400 m repeats" }, { date: "2027-01-23", text: "9 km conversational" }];
    const told = (model: ReturnType<typeof coachPageOf>) => week(model)?.week.days.flatMap((entry) => entry.sessions.map((session) => session.told));
    for (const status of ["pending", "approved", "rejected"] as const) {
      expect(told(page([laid({ status })], { toldRuns })), status).toEqual([null, "2 km conversational, 6 \u00d7 400 m repeats"]);
      expect(told(page([laid({ status })])), status).toEqual([null, null]);
    }
  });

  it("shows the days gone by when a layout was made from the middle of the week as what the athlete did on them, whether it is open, accepted or declined, and a layout made before they were kept as it was", () => {
    const midweek = { from: "2027-01-19", days: [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 63 }] }] };
    const doneOf = (model: ReturnType<typeof coachPageOf>) => week(model)?.week.days.map((entry) => entry.done);
    for (const status of ["pending", "approved", "rejected"] as const) {
      expect(doneOf(page([laid({ status, done: midweek })]))?.slice(0, 3), status).toEqual([[{ modality: "strength", label: "Strength", minutes: 63, detail: null }], null, null]);
      expect(doneOf(page([laid({ status })]))?.every((entry) => entry === null), status).toBe(true);
    }
    // What the record held of the session is on the card, with the movement named from the library.
    const lifted = { from: "2027-01-19", days: [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 63, detail: { exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 90, n: 3 }] }] } }] }] };
    const named = week(page([laid({ done: lifted })], { movementName: (slug) => (slug === "bench-press-flat" ? "Bench press" : undefined) }));
    expect(named?.week.days[0]!.done?.[0]!.detail).toEqual({ kind: "steps", lines: ["Bench press: 3 × 5 at 90 kg"] });
  });

  it("is drawn with what each session is, the names of the movements from the catalog and what the athlete last did of them, in their own date format", () => {
    const detailed: WeekLayout = { ...layout, days: { ...layout.days, Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "8", load: "32.5 kg", restSeconds: 120 }, { kind: "movement", slug: "face-pull", sets: 3, reps: 12, load: "RIR 2" }] }] } };
    const done = { "bench-press-flat": { on: "2027-01-11", sets: 3, reps: 8, topKg: 32.5, heaviestKg: 35 } };
    const view = week(page([laid({ layout: detailed, lastDone: done })], { movementName: (slug) => (slug === "bench-press-flat" ? "Bench press" : undefined) }))!.week;
    expect(view.hasDetail).toBe(true);
    expect(view.days[0]!.sessions[0]!.detail).toEqual({ kind: "parts", rows: [
      { kind: "movement", name: "Bench press", dose: "3 × 8", load: "32.5 kg", rest: "2 min", role: "main", note: null, last: "3 × 8 at 32.5 kg, 01-11" },
      { kind: "movement", name: "Face pull", dose: "3 × 12", load: "RIR 2", rest: null, role: "accessory", note: null, last: null },
    ] });
  });

  it("is not offered open when it was made before layouts said what each session is, and the week can be laid out again; one accepted or declined is shown as before", () => {
    const old = laid({ detail: false });
    expect(week(page([old]))).toBeUndefined();
    expect(page([old]).thread.some((item) => item.kind === "notice")).toBe(false);
    expect(page([old]).canPlan).toBe(true);
    // Varying one input: the same layout with the marker is open, and the week is held.
    expect(week(page([laid()]))?.week.status).toBe("open");
    expect(page([laid()]).canPlan).toBe(false);
    expect(week(page([laid({ detail: false, status: "approved" })]))?.week).toMatchObject({ status: "accepted", hasDetail: false });
    expect(week(page([laid({ detail: false, status: "rejected" })]))?.week.status).toBe("dismissed");
    expect(page([laid({ detail: false, status: "approved" })]).canPlan).toBe(true);
  });

  it("says the plan has changed, and offers nothing to accept, when it no longer holds: another revision, another week or one already found stale", () => {
    for (const [over, extra] of [[{ basis: "r2:2027-01-18" }, {}], [{ basis: "r1:2027-01-25" }, {}], [{ status: "stale" as const }, {}]] as const) {
      const model = page([laid(over)], extra);
      expect(model.thread.filter((item) => item.kind === "notice" && item.text === STALE_WEEK), JSON.stringify([over, extra])).toHaveLength(1);
      expect(week(model)).toBeUndefined();
    }
    // Where the plan is the one it was laid out for, the line is where the layout would be: above the note it follows.
    expect(kinds(page([laid({ basis: "r2:2027-01-18" })])).slice(0, 2)).toEqual(["notice", "divider"]);
  });

  it("shows nothing, no card and no line, for a layout nobody answered whose week is over, whatever the plan is", () => {
    for (const over of [{}, { basis: "r2:2027-01-18" }, { status: "stale" as const }]) {
      const model = page([laid(over)], { today: "2027-01-25" });
      expect(week(model), JSON.stringify(over)).toBeUndefined();
      expect(model.thread.some((item) => item.kind === "notice" && item.id === "stale-w1"), JSON.stringify(over)).toBe(false);
    }
    // One that was answered stays, whatever the day.
    expect(week(page([laid({ status: "approved" })], { today: "2027-01-25" }))?.week.status).toBe("accepted");
  });

  it("says in its own line that the layout no longer fits what the athlete told the coach, and offers nothing to accept; the line for a changed plan is another", () => {
    const unfit = { weekFits: () => false };
    for (const over of [{}, { status: "stale" as const }]) {
      const model = page([laid(over)], unfit);
      expect(model.thread.filter((item) => item.kind === "notice" && item.text === LAYOUT_NO_LONGER_FITS), JSON.stringify(over)).toHaveLength(1);
      expect(week(model)).toBeUndefined();
      expect(model.thread.some((item) => item.kind === "notice" && item.text === STALE_WEEK)).toBe(false);
    }
    // Varying one input: the same layout is open when it fits, and an accepted one is still shown as accepted.
    expect(week(page([laid()], { weekFits: () => true }))?.week.status).toBe("open");
    expect(week(page([laid({ status: "approved" })], unfit))?.week.status).toBe("accepted");
    expect(week(page([laid({ status: "approved", warnings: [] })], unfit))?.week.warnings).toHaveLength(1);
    expect(week(page([laid({ status: "approved", warnings: [] })], { ...unfit, today: "2027-01-25" }))?.week.warnings).toEqual([]);
    // A layout for a plan that has moved is the plan's line, and not the athlete's.
    const moved = page([laid({ basis: "r2:2027-01-18" })], unfit);
    expect(moved.thread.some((item) => item.kind === "notice" && item.text === STALE_WEEK)).toBe(true);
    expect(moved.thread.some((item) => item.kind === "notice" && item.text === LAYOUT_NO_LONGER_FITS)).toBe(false);
  });

  it("shows nothing for one a newer layout replaced, and nothing for one made before the newest note", () => {
    expect(kinds(page([laid({ status: "superseded" })]))).toEqual(["divider", "note"]);
    expect(kinds(page([laid({ createdAt: "2027-01-17T17:59:00Z" })]))).toEqual(["divider", "note"]);
    // The newest of those after the note is the one shown.
    const model = page([laid({ id: "old", status: "rejected" }), laid({ id: "new", createdAt: "2027-01-17T20:00:00Z" })]);
    expect(week(model)).toMatchObject({ id: "new", week: { status: "open" } });
  });

  it("shows the layout the athlete accepted, as every reader takes it: the latest accepted, and not a later one that is not open for this plan", () => {
    const later = "2027-01-17T20:00:00Z";
    const accepted = week(page([laid({ id: "accepted", status: "approved" }), laid({ id: "stale", createdAt: later, status: "stale" })]));
    expect(accepted).toMatchObject({ id: "accepted", week: { status: "accepted" } });
    const moved = week(page([laid({ id: "accepted", status: "approved" }), laid({ id: "moved", createdAt: later, basis: "r2:2027-01-18" })]));
    expect(moved).toMatchObject({ id: "accepted", week: { status: "accepted" } });
    const twice = week(page([laid({ id: "first", status: "approved" }), laid({ id: "second", status: "approved", createdAt: later })]));
    expect(twice?.id).toBe("second");
    // With nothing accepted it is the newest that is shown.
    expect(week(page([laid({ id: "declined", status: "rejected" }), laid({ id: "open", createdAt: later })]))?.id).toBe("open");
  });

  it("shows the layout the athlete asked for after accepting one while it is open, and the accepted one again when they decline it or it no longer fits", () => {
    const later = "2027-01-17T20:00:00Z";
    const asked = (over: Partial<StoredWeekProposal> = {}, input: Partial<CoachPageInput> = {}) => week(page([laid({ id: "accepted", status: "approved" }), laid({ id: "asked", createdAt: later, ...over })], input));
    expect(asked()).toMatchObject({ id: "asked", week: { status: "open" } });
    expect(asked({ status: "rejected" })).toMatchObject({ id: "accepted", week: { status: "accepted" } });
    expect(asked({}, { weekFits: () => false })).toMatchObject({ id: "accepted", week: { status: "accepted" } });
    const overBudget = asked({}, { weekFits: (_, status) => status !== "pending" });
    expect(overBudget?.id).toBe("accepted");
    expect(overBudget?.week.warnings).toEqual(laid().warnings);
    // One older than the accepted layout is not asked for after it.
    expect(week(page([laid({ id: "before", createdAt: "2027-01-17T18:30:00Z" }), laid({ id: "accepted", status: "approved", createdAt: later })]))).toMatchObject({ id: "accepted" });
  });

  it("is shown when no note has been written yet, and is placed by when it was made among a change the coach proposed in the note and what the athlete wrote", () => {
    expect(kinds(coachPageOf(input({ notes: [], today: "2027-01-17", conversation: { replies: [], proposals: [], nothings: [], weekProposals: [laid()] } })))).toEqual(["week"]);
    const preview: PreviewRecord = { title: "Proposed change", lines: [], blocked: null, ahead: null, fact: null };
    const season: StoredSeasonProposal = { id: "s1", createdAt: "2027-01-17T18:01:00Z", status: "pending", basis: "r1:abc", noteId: "n1", suggestion: "Hold.", because: {}, candidate: { id: "c", phases: [] }, preview };
    const reply = (recordedAt: string): StoredReply => ({ id: "a", recordedAt, text: "words", noteId: "n1", questionId: null, quote: null });
    const model = (recordedAt: string) => coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-17", basis: "r1:abc", conversation: { replies: [reply(recordedAt)], proposals: [], nothings: [], seasonProposals: [season], weekProposals: [laid()] } }));
    // Written after the layout was made, the words are the newest; written before, the layout is.
    expect(kinds(model("2027-01-17T21:00:00Z"))).toEqual(["athlete", "week", "divider", "note", "preview"]);
    expect(kinds(model("2027-01-17T19:00:00Z"))).toEqual(["week", "athlete", "divider", "note", "preview"]);
  });

  it("leaves the thread as it was when there is no layout", () => {
    expect(kinds(page([]))).toEqual(["divider", "note"]);
    expect(kinds(coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-17" })))).toEqual(["divider", "note"]);
  });

  describe("whether the week can be laid out", () => {
    const can = (weekProposals: StoredWeekProposal[], over: Partial<CoachPageInput> = {}) => page(weekProposals, over).canPlan;

    it("labels the date of the week being planned as the roadmap advances", () => {
      expect(page([]).planWeekLabel).toBe("01-18");
      const state = { roadmap: roadmap(undefined, "2027-01-25"), shared: true };
      expect(page([], { state, today: "2027-01-24" }).planWeekLabel).toBe("01-25");
      expect(page([], { today: "2027-01-25" }).planWeekLabel).toBeUndefined();
    });

    it("can while the plan's first week is not over, with no layout of it open, and says it is asking again only when the athlete accepted one", () => {
      expect(can([])).toBe(true);
      expect(can([], { today: "2027-01-24" })).toBe(true);
      expect(page([]).planAgain).toBe(false);
      expect(page([laid({ status: "rejected" })]).planAgain).toBe(false);
      expect(page([laid({ status: "approved" })])).toMatchObject({ canPlan: true, planAgain: true });
    });

    it("cannot once the week is over, since its note is then due, or when the coach is off, or with no season", () => {
      expect(can([], { today: "2027-01-25" })).toBe(false);
      expect(can([laid({ status: "approved" })], { today: "2027-01-25" })).toBe(false);
      expect(can([], { state: { roadmap: roadmap(), shared: false } })).toBe(false);
      expect(can([laid({ status: "approved" })], { state: { roadmap: roadmap(), shared: false } })).toBe(false);
      expect(can([], { state: { roadmap: null, shared: true } })).toBe(false);
    });

    it("cannot while a layout of the week is open, and an accepted one does not hold it: the athlete can ask again, and cannot while the new one is open", () => {
      expect(can([laid()])).toBe(false);
      expect(can([laid({ status: "approved" })])).toBe(true);
      expect(can([laid({ status: "approved", basis: "r9:2027-01-18" })])).toBe(true);
      expect(page([laid({ id: "accepted", status: "approved" }), laid({ id: "asked", createdAt: "2027-01-17T20:00:00Z" })])).toMatchObject({ canPlan: false, planAgain: false });
      // Declined, it can be asked for again, and the accepted layout is still the week's.
      expect(page([laid({ id: "accepted", status: "approved" }), laid({ id: "asked", createdAt: "2027-01-17T20:00:00Z", status: "rejected" })])).toMatchObject({ canPlan: true, planAgain: true });
    });

    it("can again when the athlete declined it, when it was made for a plan that has moved, when it was for another week, or when it no longer fits what they told the coach", () => {
      expect(can([laid({ status: "rejected" })])).toBe(true);
      expect(can([laid({ basis: "r2:2027-01-18" })])).toBe(true);
      expect(can([laid({ status: "stale" })])).toBe(true);
      expect(can([laid({ weekStart: "2027-01-11", basis: "r1:2027-01-11", layout: { ...layout, weekStart: "2027-01-11" } })])).toBe(true);
      expect(can([laid()], { weekFits: () => false })).toBe(true);
      expect(can([laid()], { weekFits: () => true })).toBe(false);
    });
  });
});

describe("the teaser on Today", () => {
  const input = { run: done("c", "2027-01-26"), seen: null, today: "2027-01-27", labels, answered: [] };

  it("is the first sentence of the latest note, with its questions, ringing while unread", () => {
    expect(firstSentence("First one. Second.\n\nThird.")).toBe("First one.");
    expect(teaserOf(input)).toEqual({ eyebrow: "Week of 01-18", text: "First paragraph.", questions: 1, unread: true });
    expect(teaserOf({ ...input, seen: "c" })!.unread).toBe(false);
  });

  it("counts only unanswered questions from saved single and grouped replies to this note", async () => {
    const run = done("c", "2027-01-26", { questions: ["Why?", "What changed?"] });
    const { client } = fakeClient();
    const replies = replyStore(client, client, "athlete");
    const response = { reading: "words", text: "Travel.", quote: null, costUsd: 0 } as const;
    const teaser = async () => teaserOf({ ...input, run, answered: await replies.answered(run.id) });
    await replies.keep({ ...response, noteId: "older", questionId: "q1" });
    expect((await teaser())?.questions).toBe(2);
    await replies.keep({ ...response, noteId: run.id, questionId: "q0" });
    expect((await teaser())?.questions).toBe(1);
    await replies.keep({ ...response, noteId: run.id, questionId: null, answers: [{ questionId: "q1", text: "Travel." }] });
    expect(await teaser()).toMatchObject({ questions: 0, text: "First paragraph." });
    expect(teaserOf({ ...input, run, answered: null })).toMatchObject({ questions: 0, text: "First paragraph." });
  });

  it("is absent with no note, and for a note more than a week old", () => {
    expect(teaserOf({ ...input, run: null })).toBeNull();
    expect(teaserOf({ ...input, today: "2027-02-02" })).not.toBeNull();
    expect(teaserOf({ ...input, today: "2027-02-03" })).toBeNull();
  });
});

describe("the teaser on Today when the note was written against a record that has since moved on", () => {
  const teaser = (savedOn: string | null, over: Partial<StoredNote>, today = "2027-01-27") =>
    teaserOf({ run: done("c", "2027-01-26", over), seen: null, today, labels, answered: [], health: { status: "ok", savedOn } });

  it("is held back once the watch has stored an activity from a day after the one the note says its record ends, varying only that day", () => {
    const written = { recordEnds: "2027-01-21" };
    expect(teaser("2027-01-20", written)).not.toBeNull();
    expect(teaser("2027-01-21", written)).not.toBeNull();
    expect(teaser("2027-01-22", written)).toBeNull();
    expect(teaser("2027-01-27", written)).toBeNull();
    // Another record end and another day of the week than the cases above.
    expect(teaser("2027-01-24", { recordEnds: "2027-01-23" })).toBeNull();
    expect(teaser("2027-01-23", { recordEnds: "2027-01-23" })).not.toBeNull();
  });

  it("recognises a note kept before it carried the day, by the line it kept for the weeks the record did not cover", () => {
    const old = { lived: [unseenWeekLine("2027-01-18", "2027-01-21")] };
    expect(teaser("2027-01-21", old)).not.toBeNull();
    expect(teaser("2027-01-22", old)).toBeNull();
  });

  it("is unchanged when the note names no end to the record, and when how the sync stands cannot be read", () => {
    const input = { run: done("c", "2027-01-26"), seen: null, today: "2027-01-27", labels, answered: [] };
    const plain = teaserOf(input);
    expect(plain).not.toBeNull();
    expect(teaser("2027-01-27", {})).toEqual(plain);
    expect(teaser("2027-01-27", { lived: ["Strength: 100 of 60 planned minutes."] })).toEqual(plain);
    const ended = done("c", "2027-01-26", { recordEnds: "2027-01-21" });
    expect(teaserOf({ ...input, run: ended, health: null })).toEqual(plain);
    expect(teaserOf({ ...input, run: ended })).toEqual(plain);
    expect(teaser(null, { recordEnds: "2027-01-21" })).toEqual(plain);
  });
});

describe("a workout the athlete told the coach, on the page", () => {
  const BASIS = "r1:abc";
  const reply = (id: string): StoredReply => ({ id, recordedAt: "2027-01-26T19:00:00Z", text: `words ${id}`, noteId: "n1", questionId: null, quote: null });
  const set = (reps: number, kg: number | null) => ({ reps, kg, seconds: null, metres: null, rpe: null });
  const workout = (statementId: string | null, over: Partial<StoredLogProposal> = {}): StoredLogProposal => ({
    id: `l-${statementId}`, statementId, createdAt: "2027-01-26T19:00:01Z", status: "pending", basis: "log:2027-01-26", hash: "h",
    log: { date: "2027-01-26", time: null, title: "Chest", exercises: [{ slug: "bench-press-flat", sets: [set(5, 80), set(5, 80), set(5, 80)] }], cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }], notes: null },
    unmatched: ["zercher squat 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["Bench press: 80 kg, and no logged sets of it in the last 10 weeks."], ...over,
  });
  const saved = (proposalId: string, watch: StoredSaved["watch"] = null): StoredSaved => ({ proposalId, sessionId: "s1", watch });
  const page = (conversation: Conversation, over: Partial<CoachPageInput> = {}) => coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", conversation, basis: BASIS, today: "2027-01-26", movementName: (slug) => (slug === "bench-press-flat" ? "Bench press" : undefined), ...over }));
  // What was written since the note is above it: the newest first, each message with what came of it.
  const after = (model: ReturnType<typeof coachPageOf>) => model.thread.slice(0, model.thread.findIndex((item) => item.id.startsWith("day-")));

  it("is the card above the words, with what each exercise is called in the app, its sets, what is not saved, what the checks said and the day", () => {
    const [card, said] = after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a")] }));
    expect(said).toMatchObject({ kind: "athlete", id: "reply-a" });
    expect(card).toEqual({
      kind: "log", id: "l-a", log: {
        title: "Chest", dateLabel: "Today", status: "open", watch: null, notInLibrary: ["zercher squat 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["Bench press: 80 kg, and no logged sets of it in the last 10 weeks."],
        rows: [{ kind: "exercise", name: "Bench press", sets: "3 \u00d7 5 \u00b7 80 kg", rpe: null }, { kind: "cardio", name: "Bike outdoor easy", text: "20 min \u00b7 7.4 km" }],
        edit: {
          date: "2027-01-26", earliest: "2027-01-12", latest: "2027-01-26",
          exercises: [{ name: "Bench press", sets: [0, 1, 2].map(() => ({ reps: 5, kg: 80, seconds: null, metres: null, rpe: null })) }], cardio: [{ name: "Bike outdoor easy", minutes: 20, km: 7.4 }],
        },
      },
    });
  });

  it("shows the changed workout in the place of the one it replaced, which is not shown, with the words under it", () => {
    const changed = workout("a", { id: "l-a2", createdAt: "2027-01-26T19:05:00Z" });
    const [card, said, ...rest] = after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", { status: "superseded" }), changed] }));
    expect(card).toMatchObject({ kind: "log", id: "l-a2", log: { status: "open" } });
    expect(said).toMatchObject({ kind: "athlete", id: "reply-a" });
    expect(rest).toEqual([]);
  });

  it("is open, saved or dismissed as it was decided, and names an earlier day as the athlete reads it", () => {
    const card = (over: Partial<StoredLogProposal>, conversation: Partial<Conversation> = {}) => after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", over)], ...conversation })).find((item) => item.kind === "log") as { log: { status: string; dateLabel: string } } | undefined;
    expect(card({ status: "approved" })?.log.status).toBe("saved");
    expect(card({ status: "rejected" })?.log.status).toBe("dismissed");
    expect(card({ log: { ...workout("a").log, date: "2027-01-24" } })?.log.dateLabel).toBe("on 2027-01-24");
    expect(card({ status: "superseded" })).toBeUndefined();
    expect(after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", { status: "superseded" })] })).map((item) => item.kind)).toEqual(["athlete"]);
  });

  it("says it can no longer be saved when it was found stale, and offers nothing to save", () => {
    expect(after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", { status: "stale" })] })).map((item) => [item.kind, (item as { text?: string }).text])).toEqual([["notice", STALE_LOG], ["athlete", "words a"]]);
  });

  it("is open whatever the plan has become, since saving it does not touch the plan", () => {
    for (const basis of [null, "r2:other"]) {
      expect((after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a")] }, { basis }))[0] as { log: { status: string } }).log.status, String(basis)).toBe("open");
    }
  });

  it("shows what the watch said of it only once it is saved, on the athlete's own clock", () => {
    const watch = { modality: "strength", startedAt: "2027-01-26T17:32:00.000Z", minutes: 58 };
    const logs = (status: StoredLogProposal["status"]) => (after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", { status })], saved: [saved("l-a", watch)] }, { labels: { ...labels, time: (iso) => `at ${iso.slice(11, 16)}` } }))[0] as { log: { watch: string | null } }).log.watch;
    expect(logs("approved")).toBe("strength at 17:32, 58 min");
    expect(logs("pending")).toBeNull();
    expect((after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a", { status: "approved" })], saved: [saved("l-a")] }))[0] as { log: { watch: string | null } }).log.watch).toBeNull();
  });

  it("is above the change the same words came to, and each card is for the words it was made from; the later words are first", () => {
    const change: StoredProposal = { id: "p-a", statementId: "a", createdAt: "2027-01-26T19:00:01Z", status: "pending", basis: BASIS, tells: [{ kind: "note", text: "x" }], preview: { title: "Note", lines: [], blocked: null, ahead: null, fact: null } };
    const later = { ...reply("b"), recordedAt: "2027-01-26T19:05:00Z" };
    expect(after(page({ replies: [reply("a"), later], proposals: [change], nothings: [], logProposals: [workout("a"), workout("b")] })).map((item) => item.id)).toEqual(["l-b", "reply-b", "p-a", "l-a", "reply-a"]);
    expect(after(page({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("other")] })).map((item) => item.id)).toEqual(["reply-a"]);
  });
});

describe("the coach's swimming plan, on the page", () => {
  const BASIS = "r1:abc";
  const plan = storedSwimPlan();
  const proposal = (over: Partial<StoredSwimProposal> = {}): StoredSwimProposal => ({ id: "sw1", createdAt: "2027-01-22T10:00:00Z", status: "pending", basis: BASIS, ask: [], plan: null, ...over });
  const page = (swimProposals: StoredSwimProposal[], over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-17", basis: BASIS, conversation: { replies: [], proposals: [], nothings: [], swimProposals }, ...over }));
  const swimItems = (model: ReturnType<typeof coachPageOf>) => model.thread.filter((item) => item.kind === "swim" || item.kind === "swim-ask" || (item.kind === "notice" && item.id.startsWith("stale-sw")));

  it("is the questions asked in place of a plan, and no card of its own for a plan still to be accepted: that is the week's", async () => {
    const swim = await plan;
    expect(swimItems(page([proposal({ plan: swim })]))).toEqual([]);
    expect(swimItems(page([proposal({ ask: ["How far can you swim without stopping?"] })]))).toMatchObject([{ kind: "swim-ask", id: "sw1", ask: { status: "open", questions: [{ id: "q0", text: "How far can you swim without stopping?" }] } }]);
  });

  it("is the plan accepted once it was, whatever the plan has become since, and nothing when what was accepted was a question", async () => {
    const swim = await plan;
    expect(swimItems(page([proposal({ status: "approved", basis: "r9:other", plan: swim })]))).toMatchObject([{ kind: "swim", swim: { status: "accepted" } }]);
    expect(swimItems(page([proposal({ status: "approved", ask: ["Q?"] })]))).toEqual([]);
  });

  it("offers to take an accepted plan back out of the calendar only for the plans the page says can be", async () => {
    const swim = await plan;
    expect(swimItems(page([proposal({ status: "approved", plan: swim })], { swimUndoable: new Set(["sw1"]) }))).toMatchObject([{ swim: { status: "accepted", undoable: true } }]);
    expect(swimItems(page([proposal({ status: "approved", plan: swim })], { swimUndoable: new Set(["other"]) }))[0]).toMatchObject({ swim: { status: "accepted" } });
    expect((swimItems(page([proposal({ status: "approved", plan: swim })]))[0] as { swim: object }).swim).not.toHaveProperty("undoable");
  });

  it("says that it no longer holds when a plan that was accepted on its own went stale, and shows nothing for one that was declined or replaced, or one still to be accepted for a plan the athlete no longer has", async () => {
    const swim = await plan;
    expect(swimItems(page([proposal({ plan: swim, status: "stale" })]))).toEqual([{ kind: "notice", id: "stale-sw1", tone: "plain", text: STALE_SWIM }]);
    for (const over of [{ status: "rejected" as const }, { status: "superseded" as const }, { basis: "r2:other" }]) expect(swimItems(page([proposal({ plan: swim, ...over })])), JSON.stringify(over)).toEqual([]);
  });

  it("is the newest that was not replaced or declined, and only that one", async () => {
    const swim = await plan;
    const older = proposal({ id: "old", status: "approved", plan: swim, createdAt: "2027-01-20T10:00:00Z" });
    const newer = proposal({ id: "new", status: "approved", plan: swim, createdAt: "2027-01-22T10:00:00Z" });
    expect(swimItems(page([older, newer])).map((item) => item.id)).toEqual(["new"]);
    expect(swimItems(page([older, { ...newer, status: "rejected" }])).map((item) => item.id)).toEqual(["old"]);
  });

  describe("with the week it was made around", () => {
    const WEEK_BASIS = "r1:2027-01-18";
    const layout: WeekLayout = { weekStart: "2027-01-18", reasons: ["One."], days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
    const laid = (over: Partial<StoredWeekProposal> = {}): StoredWeekProposal => ({ id: "w1", createdAt: "2027-01-17T19:10:00Z", status: "pending", basis: WEEK_BASIS, weekStart: "2027-01-18", layout, warnings: [], unmatched: [], because: {}, lastDone: {}, detail: true, swimProposalId: "sw1", ...over });
    const both = (swimProposals: StoredSwimProposal[], weekProposals: StoredWeekProposal[], over: Partial<CoachPageInput> = {}) => page(swimProposals, { conversation: { replies: [], proposals: [], nothings: [], swimProposals, weekProposals }, ...over });
    const swimOf = (model: ReturnType<typeof coachPageOf>) => (model.thread.find((item) => item.kind === "week") as { week: WeekLayoutView } | undefined)?.week.swim;

    it("offers replanning for an overbooked future swim week without invalidating an imported course", async () => {
      const swim = await plan;
      const over = { swimFits: () => false };
      const pending = both([proposal({ plan: swim })], [laid()], over);
      expect(swimOf(pending)).toBeUndefined();
      expect(pending.canPlan).toBe(true);
      expect(swimOf(both([proposal({ plan: swim, status: "approved" })], [laid()], over))).toMatchObject({ status: "accepted" });
    });

    it("is shown in the week's card, to look at while it is to be accepted with the week and as accepted once it was, and is no card of its own", async () => {
      const swim = await plan;
      const pending = both([proposal({ plan: swim })], [laid()]);
      expect(swimOf(pending)).toMatchObject({ status: "open", summary: expect.stringContaining("3 weeks · Tue, Fri") });
      expect(swimItems(pending)).toEqual([]);
      const accepted = both([proposal({ status: "approved", plan: swim })], [laid({ status: "approved" })]);
      expect(swimOf(accepted)).toMatchObject({ status: "accepted" });
      expect(swimItems(accepted)).toEqual([]);
    });

    it("is not in the card when the plan is not the one the layout was made around, or is no longer to be accepted: varying one input each", async () => {
      const swim = await plan;
      expect(swimOf(both([proposal({ plan: swim })], [laid({ swimProposalId: undefined })]))).toBeUndefined();
      expect(swimOf(both([proposal({ plan: swim })], [laid({ swimProposalId: "other" })]))).toBeUndefined();
      for (const status of ["stale", "rejected", "superseded"] as const) expect(swimOf(both([proposal({ plan: swim, status })], [laid()])), status).toBeUndefined();
    });

    it("is not hidden from the thread for a plan accepted on its own that no week holds", async () => {
      const swim = await plan;
      expect(swimItems(both([proposal({ status: "approved", plan: swim })], [laid({ swimProposalId: "other" })])).map((item) => item.kind)).toEqual(["swim"]);
    });
  });

  describe("whether a swimming plan can be asked for", () => {
    const can = (swimProposals: StoredSwimProposal[], over: Partial<CoachPageInput> = {}) => page(swimProposals, over).canPlanSwim;
    const swimless = () => { const copy = roadmap(); for (const week of headOf(copy.roadmap).skeleton.weeks) week.minutes.swim = 0; return copy; };

    it("can once the athlete has written since the coach asked its questions, which are then no longer put to them, and cannot while they have not; an open plan is not answered by it", async () => {
      const swim = await plan;
      const asked = proposal({ ask: ["How far can you swim without stopping?"] });
      expect(can([asked])).toBe(false);
      expect(can([asked], { swimAskAnswered: false })).toBe(false);
      expect(can([asked], { swimAskAnswered: true })).toBe(true);
      expect(swimItems(page([asked], { swimAskAnswered: true }))).toEqual([]);
      expect(swimItems(page([asked], { swimAskAnswered: false })).map((item) => item.kind)).toEqual(["swim-ask"]);
      expect(can([proposal({ plan: swim })], { swimAskAnswered: true })).toBe(false);
    });


    it("can while the season holds swimming ahead and the athlete has no swimming plan and none is open", () => {
      expect(can([])).toBe(true);
      expect(can([], { swimPlanActive: false })).toBe(true);
    });

    it("cannot offer the swimming plan when the athlete assigns swimming elsewhere", () => {
      const state = { roadmap: roadmap(), shared: true, intake: { externalPrograms: [{ modality: "swim", provenance: "reported" }] } };
      expect(can([], { state })).toBe(false);
      expect(page([], { state, swimPlanActive: true, swimMoved: { pool: { was: 50, now: 25 } } }).thread.some((item) => item.kind === "swim-offer")).toBe(false);
    });


    it("cannot where the swimming module cannot write a plan from the coach's swims, since it could not be accepted: varying only that", async () => {
      expect(can([], { swimPlanAvailable: true })).toBe(true);
      expect(can([], { swimPlanAvailable: false })).toBe(false);
    });

    it("cannot where writing a plan is not switched on, since it could not be accepted: varying only that", async () => {
      expect(can([])).toBe(true);
      expect(can([], { swimWritable: true })).toBe(true);
      expect(can([], { swimWritable: false })).toBe(false);
    });

    it("is not the week's to accept when its first day has gone, and the plan can be asked for again; on its first day it still is: the module takes a start of today or later", async () => {
      const swim = await plan;
      const over = proposal({ plan: { ...swim, start: "2027-01-12" } });
      expect(swimItems(page([over]))).toEqual([]);
      expect(can([over])).toBe(true);
      const yesterday = proposal({ plan: { ...swim, start: "2027-01-16" } });
      expect(swimItems(page([yesterday]))).toEqual([]);
      expect(can([yesterday])).toBe(true);
      const today = proposal({ plan: { ...swim, start: "2027-01-17" } });
      expect(swimItems(page([today]))).toEqual([]);
      expect(can([today])).toBe(false);
    });

    it("offers the swims written again for what the athlete holds true of their swimming, when the swimming plan they have running was written for something else, and for no other reason: varying only the pool, the equipment and the strokes, and where the swims cannot be asked for", async () => {
      const offer = (over: Partial<CoachPageInput> = {}, swimProposals: StoredSwimProposal[] = []) => page(swimProposals, { swimPlanActive: true, swimMoved: { pool: { was: 50, now: 25 } }, ...over }).thread.find((item) => item.kind === "swim-offer");
      expect(offer()).toMatchObject({ offer: { was: "a 50 m pool", now: "25 m" } });
      // A running plan that stands is asked for again only for something it was not written for.
      expect(page([], { swimPlanActive: true, swimMoved: { pool: { was: 50, now: 25 } } }).canPlanSwim).toBe(true);
      expect(page([], { swimPlanActive: true, swimMoved: null }).canPlanSwim).toBe(false);
      expect(offer({ swimMoved: null })).toBeUndefined();
      // Held out of the pools above: a plan in yards, and a pool in thirds of a hundred.
      expect(offer({ swimMoved: { pool: { was: 22.86, now: 33.33 } } })).toMatchObject({ offer: { was: "a 25 yd pool", now: "33.33 m" } });
      // The equipment and the strokes they have kept are offered the same way, each as it is said, and together with a pool.
      expect(offer({ swimMoved: { equipment: { was: ["fins"], now: ["fins", "paddles"] } } })).toMatchObject({ offer: { was: "fins", now: "fins and paddles" } });
      expect(offer({ swimMoved: { equipment: { was: ["fins"], now: [] } } })).toMatchObject({ offer: { was: "fins", now: "no equipment" } });
      expect(offer({ swimMoved: { strokes: { was: ["freestyle"], now: ["freestyle", "backstroke"] } } })).toMatchObject({ offer: { was: "freestyle", now: "freestyle and backstroke" } });
      expect(offer({ swimMoved: { pool: { was: 50, now: 25 }, equipment: { was: ["fins"], now: ["paddles"] } } })).toMatchObject({ offer: { was: "a 50 m pool and fins", now: "25 m and paddles" } });
      // Where the swims cannot be asked for, or are asked for already, nothing is offered.
      expect(offer({ swimWritable: false })).toBeUndefined();
      expect(offer({ swimPlanAvailable: false })).toBeUndefined();
      expect(offer({ state: { roadmap: roadmap(), shared: false } })).toBeUndefined();
      expect(offer({ state: { roadmap: swimless(), shared: true } })).toBeUndefined();
    });

    it("offers it where the week can be laid out, since the swims are the week's and are accepted with it", () => {
      const WEEK = "2027-01-18";
      const layout: WeekLayout = { weekStart: WEEK, reasons: ["One."], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
      const open: StoredWeekProposal = { id: "w1", createdAt: "2027-01-17T19:10:00Z", status: "pending", basis: "r1:2027-01-18", weekStart: WEEK, layout, warnings: [], unmatched: [], because: {}, lastDone: {}, detail: true };
      const make = (weekProposals: StoredWeekProposal[]) => page([], { swimPlanActive: true, swimMoved: { pool: { was: 50, now: 25 } }, conversation: { replies: [], proposals: [], nothings: [], weekProposals } }).thread.some((item) => item.kind === "swim-offer");
      expect(make([])).toBe(true);
      expect(make([open])).toBe(false);
    });

    it("cannot when the athlete has a swimming plan, when the coach is off, with no season, or with no swimming in the weeks ahead: varying one input each", () => {
      expect(can([], { swimPlanActive: true })).toBe(false);
      expect(can([], { state: { roadmap: roadmap(), shared: false } })).toBe(false);
      expect(can([], { state: { roadmap: null, shared: true } })).toBe(false);
      expect(can([], { state: { roadmap: swimless(), shared: true } })).toBe(false);
      expect(can([], { today: "2028-01-01" })).toBe(false);
    });

    it("does not offer a plan that the coach did not write the swims of, and the swims can be asked for again: it was made from facts the athlete had not been asked for, varying only who wrote it", async () => {
      const swim = await plan;
      const earlier = proposal({ plan: { ...swim, generator: "swim-gen-1" } });
      expect(can([earlier])).toBe(true);
      expect(can([proposal({ plan: swim })])).toBe(false);
      const WEEK = "2027-01-18";
      const layout: WeekLayout = { weekStart: WEEK, reasons: ["One."], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
      const week = (): StoredWeekProposal => ({ id: "w1", createdAt: "2027-01-17T19:10:00Z", status: "pending", basis: "r1:2027-01-18", weekStart: WEEK, layout, warnings: [], unmatched: [], because: {}, lastDone: {}, detail: true, swimProposalId: "sw1" });
      const inCard = (stored: StoredSwimProposal) => (page([stored], { conversation: { replies: [], proposals: [], nothings: [], swimProposals: [stored], weekProposals: [week()] } }).thread.find((item) => item.kind === "week") as { week: WeekLayoutView } | undefined)?.week.swim;
      expect(inCard(earlier)).toBeUndefined();
      expect(inCard(proposal({ plan: swim }))).toBeDefined();
    });

    it("cannot while a plan or a question is open for the plan the athlete has, and can again when it was declined, went stale, was made for another plan or replaced", async () => {
      const swim = await plan;
      expect(can([proposal({ plan: swim })])).toBe(false);
      expect(can([proposal({ ask: ["Q?"] })])).toBe(false);
      for (const over of [{ status: "rejected" as const }, { status: "stale" as const }, { status: "superseded" as const }, { basis: "r2:other" }]) expect(can([proposal({ plan: swim, ...over })]), JSON.stringify(over)).toBe(true);
    });
  });
});

describe("the watch swims the athlete can record, on the page", () => {
  const candidate = (id: string, startedAt: string, over: Partial<SwimResultCandidate> = {}): SwimResultCandidate => ({
    activityId: id, workoutId: `w-${id}`, workoutRevision: 2, startedAt, swumOn: startedAt.slice(0, 10), plannedOn: startedAt.slice(0, 10), lengths: 16, metres: 400, plannedLengths: 16, timeMs: 520_000, clear: true, ...over,
  });
  const page = (swimResults?: SwimResultCandidate[], over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-22", ...(swimResults ? { swimResults } : {}), ...over }));
  const cards = (model: ReturnType<typeof coachPageOf>) => model.thread.filter((item) => item.kind === "swim-result");

  it("is a card for each swim, the newest first, drawn with the day it was swum, what the watch recorded and the swim of the plan it is recorded as", () => {
    const model = page([candidate("1", "2027-01-19T07:00:00Z"), candidate("2", "2027-01-21T07:00:00Z", { lengths: 14, metres: 350, plannedLengths: 16, plannedOn: "2027-01-20", timeMs: 1_385_000 })]);
    expect(cards(model)).toEqual([
      { kind: "swim-result", id: "swim-result-2", result: { activityId: "2", workoutId: "w-2", dayLabel: "Thu 01-21", done: "14 lengths \u00b7 350 m \u00b7 23:05", planned: "Planned Wed 01-20, 16 lengths" } },
      { kind: "swim-result", id: "swim-result-1", result: { activityId: "1", workoutId: "w-1", dayLabel: "Tue 01-19", done: "16 lengths \u00b7 400 m \u00b7 8:40", planned: "Planned 16 lengths" } },
    ]);
  });

  it("is above the notes, since it is the one thing to do, and is nothing with no swims to record or with the coach off: varying only that", () => {
    const model = page([candidate("1", "2027-01-19T07:00:00Z")]);
    expect(kinds(model)[0]).toBe("swim-result");
    expect(kinds(model)).toContain("note");
    expect(cards(page())).toEqual([]);
    expect(cards(page([]))).toEqual([]);
    expect(cards(page([candidate("1", "2027-01-19T07:00:00Z")], { state: { roadmap: roadmap(), shared: false } }))).toEqual([]);
  });
});

describe("the week of swims just ended, on the page", () => {
  const facts = (over: Partial<Extract<SwimProgressionFacts, { kind: "effort" }>> = {}): SwimProgressionFacts => ({ kind: "effort", planId: "p1", week: 2, weekStart: "2027-01-11", swims: [{ date: "2027-01-12", distance: "875 yd" }], ...over });
  const page = (swimProgression?: SwimProgressionFacts | null, over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-22", ...(swimProgression !== undefined ? { swimProgression } : {}), ...over }));
  const cards = (model: ReturnType<typeof coachPageOf>) => model.thread.filter((item) => item.kind === "swim-progression");

  it("is one card for the week, with its id from the plan and the week, drawn with the day the week starts", () => {
    expect(cards(page(facts()))).toEqual([
      { kind: "swim-progression", id: "swim-progression-p1-2", progression: { kind: "effort", planId: "p1", week: 2, weekLabel: "Week of 01-11", swims: ["Tue 01-12 \u00b7 875 yd"] } },
    ]);
  });

  it("is above the notes, since it is the one thing to do, and is nothing with none to show or with the coach off: varying only that", () => {
    expect(kinds(page(facts()))[0]).toBe("swim-progression");
    expect(kinds(page(facts()))).toContain("note");
    expect(cards(page())).toEqual([]);
    expect(cards(page(null))).toEqual([]);
    expect(cards(page(facts(), { state: { roadmap: roadmap(), shared: false } }))).toEqual([]);
  });
});

describe("the runs and rides the athlete can rate, on the page", () => {
  const ask = (id: string, date: string, over: Partial<EffortAsk> = {}): EffortAsk => ({ activityId: id, date, modality: "run", minutes: 48, startedAt: `${date}T07:00:00Z`, ...over });
  const page = (efforts?: EffortAsk[], over: Partial<CoachPageInput> = {}) =>
    coachPageOf(input({ notes: [done("n1", "2027-01-17")], seen: "n1", today: "2027-01-22", ...(efforts ? { efforts } : {}), ...over }));
  const cards = (model: ReturnType<typeof coachPageOf>) => model.thread.filter((item) => item.kind === "effort");

  it("is one card for all of them, in the order given, each drawn with its day, sport and length", () => {
    expect(cards(page([ask("2", "2027-01-21", { modality: "bike", minutes: 95 }), ask("1", "2027-01-19")]))).toEqual([
      { kind: "effort", id: "effort", effort: { rows: [
        { activityId: "2", label: "Thu 01-21 \u00b7 Ride \u00b7 95 min", name: "Thursday's ride" },
        { activityId: "1", label: "Tue 01-19 \u00b7 Run \u00b7 48 min", name: "Tuesday's run" },
      ] } },
    ]);
  });

  it("is above the notes and below what the athlete can do with a swim, and is nothing with none to rate or with the coach off: varying only that", () => {
    const model = page([ask("1", "2027-01-19")]);
    expect(kinds(model)[0]).toBe("effort");
    expect(kinds(model)).toContain("note");
    expect(cards(page())).toEqual([]);
    expect(cards(page([]))).toEqual([]);
    expect(cards(page([ask("1", "2027-01-19")], { state: { roadmap: roadmap(), shared: false } }))).toEqual([]);
    const withSwim = page([ask("1", "2027-01-19")], { swimResults: [{ activityId: "9", workoutId: "w", workoutRevision: 1, startedAt: "2027-01-20T07:00:00Z", swumOn: "2027-01-20", plannedOn: "2027-01-20", lengths: 16, metres: 400, plannedLengths: 16, timeMs: 520_000, clear: true }] });
    expect(kinds(withSwim).slice(0, 2)).toEqual(["effort", "swim-result"]);
  });

  it("is told apart by length when two of one kind are on one day", () => {
    const rows = (cards(page([ask("1", "2027-01-19", { minutes: 48 }), ask("2", "2027-01-19", { minutes: 31 })]))[0] as { effort: { rows: { name: string }[] } }).effort.rows;
    expect(rows.map((row) => row.name)).toEqual(["Tuesday's run of 48 min", "Tuesday's run of 31 min"]);
  });
});

describe("what the athlete can put back, on the page", () => {
  const BASIS = "r1:abc";
  const preview: PreviewRecord = { title: "Plan change", lines: [{ tone: "ok", text: "No strength 7 Dec" }], blocked: null, ahead: null, fact: null };
  const reply = (id: string): StoredReply => ({ id, recordedAt: "2027-01-26T19:00:00Z", text: `words ${id}`, noteId: "n1", questionId: null, quote: null });
  const change = (statementId: string): StoredProposal => ({ id: `p-${statementId}`, statementId, createdAt: "2027-01-26T19:00:01Z", status: "approved", basis: BASIS, tells: [{ kind: "note", text: "x" }], preview });
  const set = { reps: 5, kg: 80, seconds: null, metres: null, rpe: null };
  const workout = (statementId: string, status: StoredLogProposal["status"] = "approved"): StoredLogProposal => ({
    id: `l-${statementId}`, statementId, createdAt: "2027-01-26T19:00:01Z", status, basis: "log:2027-01-26",     hash: "h", unmatched: [], incomplete: [], warnings: [],
    log: { date: "2027-01-26", time: null, title: "Chest", exercises: [{ slug: "bench-press-flat", sets: [set] }], cardio: [], notes: null },
  });
  const season = (over: Partial<StoredSeasonProposal> = {}): StoredSeasonProposal => ({ id: "s1", createdAt: "2027-01-26T18:01:00Z", status: "approved", basis: "r2:abc", noteId: "n1", suggestion: "Hold the week.", because: {}, candidate: { id: "c", phases: [] }, preview, ...over });
  const undone = (proposalId: string): StoredUndone => ({ proposalId, statementId: null, sessionId: null, recordedAt: "2027-01-26T20:00:00Z" });
  const page = (conversation: Conversation) => coachPageOf(input({ notes: [done("n1", "2027-01-26")], seen: "n1", conversation, basis: BASIS, today: "2027-01-26" }));
  const itemOf = (model: ReturnType<typeof coachPageOf>, id: string) => model.thread.find((item) => item.id === id) as { preview?: { status: string; undoable?: true }; log?: { status: string; undoable?: true } };

  it("is an applied change with a way to put it back only when one was kept, and undone once it was", () => {
    const base = { replies: [reply("a")], proposals: [change("a")], nothings: [] };
    expect(itemOf(page(base), "p-a").preview).toMatchObject({ status: "applied" });
    expect(itemOf(page(base), "p-a").preview).not.toHaveProperty("undoable");
    expect(itemOf(page({ ...base, undoable: ["p-a"] }), "p-a").preview).toMatchObject({ status: "applied", undoable: true });
    const back = itemOf(page({ ...base, undoable: ["p-a"], undone: [undone("p-a")] }), "p-a").preview!;
    expect(back.status).toBe("undone");
    expect(back).not.toHaveProperty("undoable");
  });

  it("is a change that is still open, or was declined, with no way to put it back whatever is kept", () => {
    const open = { replies: [reply("a")], proposals: [{ ...change("a"), status: "pending" as const }], nothings: [], undoable: ["p-a"] };
    expect(itemOf(page(open), "p-a").preview).toMatchObject({ status: "open" });
    expect(itemOf(page(open), "p-a").preview).not.toHaveProperty("undoable");
    expect(itemOf(page({ ...open, proposals: [{ ...change("a"), status: "rejected" as const }] }), "p-a").preview!.status).toBe("dismissed");
  });

  it("is a change to the season under the note put back the same way", () => {
    const base = { replies: [], proposals: [], nothings: [], seasonProposals: [season()] };
    expect(itemOf(page({ ...base, undoable: ["s1"] }), "s1").preview).toMatchObject({ status: "applied", undoable: true });
    expect(itemOf(page({ ...base, undoable: ["s1"], undone: [undone("s1")] }), "s1").preview!.status).toBe("undone");
    expect(itemOf(page(base), "s1").preview).not.toHaveProperty("undoable");
  });

  it("is a saved workout with a way to remove it when its session is known, and removed once it was", () => {
    const base = { replies: [reply("a")], proposals: [], nothings: [], logProposals: [workout("a")] };
    expect(itemOf(page(base), "l-a").log).toMatchObject({ status: "saved" });
    expect(itemOf(page(base), "l-a").log).not.toHaveProperty("undoable");
    const known = { ...base, saved: [{ proposalId: "l-a", sessionId: "s1", watch: null }] };
    expect(itemOf(page(known), "l-a").log).toMatchObject({ status: "saved", undoable: true });
    const gone = itemOf(page({ ...known, undone: [undone("l-a")] }), "l-a").log!;
    expect(gone.status).toBe("removed");
    expect(gone).not.toHaveProperty("undoable");
    expect(itemOf(page({ ...known, logProposals: [workout("a", "pending")] }), "l-a").log).not.toHaveProperty("undoable");
  });

  it("is the card a removed workout came back as, and not the removed one, once there is one; the removed one stands while there is none", () => {
    const base = { replies: [reply("a")], proposals: [], nothings: [], saved: [{ proposalId: "l-a", sessionId: "s1", watch: null }], undone: [undone("l-a")] };
    const card = (id: string, status: StoredLogProposal["status"]): StoredLogProposal => ({ ...workout("a", status), id });
    const logIds = (conversation: Conversation) => page(conversation).thread.filter((item) => item.kind === "log").map((item) => [item.id, (item as { log: { status: string } }).log.status]);
    expect(logIds({ ...base, logProposals: [card("l-a", "approved")] })).toEqual([["l-a", "removed"]]);
    expect(logIds({ ...base, logProposals: [card("l-a", "approved"), card("l-b", "pending")] })).toEqual([["l-b", "open"]]);
    // The card it came back as can be saved, put back and come back again: only the last of them is shown, however it stands.
    const chain = { ...base, undone: [undone("l-a"), undone("l-b")], saved: [...base.saved, { proposalId: "l-b", sessionId: "s2", watch: null }] };
    expect(logIds({ ...chain, logProposals: [card("l-a", "approved"), card("l-b", "approved"), card("l-c", "pending")] })).toEqual([["l-c", "open"]]);
    expect(logIds({ ...chain, logProposals: [card("l-a", "approved"), card("l-b", "approved")] })).toEqual([["l-b", "removed"]]);
    // Varying one input: a workout put back that has a card after it for another message is still shown.
    const other = { ...card("l-z", "pending"), statementId: "z" };
    expect(logIds({ ...base, replies: [reply("a"), reply("z")], logProposals: [card("l-a", "approved"), other] }).map(([id]) => id).sort()).toEqual(["l-a", "l-z"]);
    // A card that was not put back is never hidden by one after it: a declined one and the one told after it are both shown.
    expect(logIds({ replies: [reply("a")], proposals: [], nothings: [], logProposals: [card("l-a", "rejected"), card("l-b", "pending")] })).toEqual([["l-a", "dismissed"], ["l-b", "open"]]);
  });

  it("shows each workout told in one message, and a card put back is replaced only by a card for the same workout, not by one for another", () => {
    const run = (id: string, status: StoredLogProposal["status"]): StoredLogProposal => ({ ...workout("a", status), id, hash: "run" });
    const swim = (id: string, status: StoredLogProposal["status"]): StoredLogProposal => ({ ...workout("a", status), id, hash: "swim" });
    const base = { replies: [reply("a")], proposals: [], nothings: [], saved: [{ proposalId: "l-swim", sessionId: "s1", watch: null }, { proposalId: "l-run", sessionId: "s2", watch: null }] };
    const logIds = (conversation: Conversation) => page(conversation).thread.filter((item) => item.kind === "log").map((item) => [item.id, (item as { log: { status: string } }).log.status]);
    expect(logIds({ ...base, undone: [], logProposals: [swim("l-swim", "approved"), run("l-run", "approved")] })).toEqual([["l-swim", "saved"], ["l-run", "saved"]]);
    // The first put back with no card made for it, and the other still saved after it: the first is shown as removed and the other as saved.
    expect(logIds({ ...base, undone: [undone("l-swim")], logProposals: [swim("l-swim", "approved"), run("l-run", "approved")] })).toEqual([["l-swim", "removed"], ["l-run", "saved"]]);
    // With the card it came back as after both, only that one stands in its place.
    expect(logIds({ ...base, undone: [undone("l-swim")], logProposals: [swim("l-swim", "approved"), run("l-run", "approved"), swim("l-swim-again", "pending")] })).toEqual([["l-run", "saved"], ["l-swim-again", "open"]]);
  });
});
