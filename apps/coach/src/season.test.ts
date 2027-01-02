import { describe, expect, it, vi } from "vitest";
import { consult, context, type Model } from "./head-coach";
import { WorkoutChangeRejected } from "./proposal-edit";
import { example, sampleOutlook, walkthrough } from "./sample";
import { prescribeLifts } from "./strength";
import { answerAction, changePreferences, completed, days, decide, expireReminders, journal, linkedWorkout, matchChoices, matchWorkout, moveDays, moveWorkout, noteWorkout, planningState, recordResult, refreshRecord,
  remainingConflict, rememberMessage, reportSkip, respond, reviewAction, reviewReady, sessionDate, thisWeeksApproval, total, type Evidence, type Journal, type Session } from "./training";
import { addDaysISO } from "../../../packages/domain/src/swimming";
import { browserSnapshot } from "./live";

const reload = (state: Journal) => journal.parse(JSON.parse(JSON.stringify(state)));
const seasonReview = { comparison: "No confirmed change in comparable effort.", path: "Repeat before extending.", decision: "retain" };
const active = { paused: [], restReason: null };
const explanation = { basedOn: [], why: "There is no clear trend in effort.", tradeoff: "Keep the effort easy rather than adding intensity." };
const runWeek = (minutes: number) => ({
  ...active, intent: ["run"], progression: "Continue the current block", reassess: "Compare effort and actual time",
  week: { Mon: [{ sport: "run", minutes, purpose: "Easy", steps: ["Talk comfortably"], stepMinutes: null }], Tue: [], Thu: [], Sat: [] },
});
const nextReply = (minutes: number) => ({
  seasonReview,
  message: explanation,
  proposal: { ...runWeek(minutes), revision: null, milestones: null },
});
const adjustReply = (minutes: number) => ({ ...nextReply(minutes), proposal: { ...nextReply(minutes).proposal,
  changes: { refs: ["S1", "S2", "S3", "S4"], reason: "Replace the remaining week after the change in availability." } } });

describe("workout requests", () => {
  const move = (ref: string) => ({ ref, day: "Sat" });
  const input = () => ({ athlete: { ...example, live: true as const }, state: walkthrough(), mode: "manual" as const,
    action: "adjust" as const, requestedWorkout: "S1", question: "Change the first run." });
  const replacement = { ...nextReply(20).proposal, changes: { refs: ["S1"], reason: "Make the run shorter." } };

  it("DC-K4: rejects wrong, mixed and absent refs or extra work without a correction call", async () => {
    const request = input();
    for (const proposal of [
      { moves: [move("S3")], reassess: "Check effort." },
      { moves: [move("S1"), move("S3")], reassess: "Check effort." },
      ...[[], ["S3"], ["S1", "S2"]].map(refs => ({ ...replacement, changes: { ...replacement.changes, refs } })),
      { ...replacement, intent: ["run", "run"], week: { ...replacement.week, Tue: replacement.week.Mon } },
    ]) {
      const model = vi.fn(async () => ({ seasonReview, proposal, message: explanation, followUp: null }));
      await expect(consult(request, model)).rejects.toBeInstanceOf(WorkoutChangeRejected);
      expect(model).toHaveBeenCalledOnce();
    }
  });

  it("DC-K4: replaces or removes the selected session while keeping the pending season and other work", async () => {
    const request = input();
    const state = request.state;
    state.pending = state.accepted;
    state.accepted = null;
    state.draft = { week: state.week, available: state.available, reason: "First week" };
    const source = state.pending!;
    const ask = (proposal: unknown) => consult(request, async () => ({ proposal, message: explanation, followUp: null }));
    const shorter = await ask(replacement);
    expect(shorter.proposal?.sessions).toEqual([expect.objectContaining({ minutes: 20, day: "Mon" }), ...source.sessions.slice(1)]);
    expect(shorter.proposal?.phases).toEqual(source.phases);
    const removed = await ask({ ...replacement, intent: [], week: { ...replacement.week, Mon: [] } });
    expect(removed.proposal?.sessions).toEqual(source.sessions.slice(1));
    for (const followUp of [null, "Which day works?"]) {
      const answer = { proposal: null, message: "Keep the run easy.", followUp };
      await expect(consult(request, async () => answer)).resolves.toEqual(answer);
    }
  });
});

describe("confirmed training", () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  const work = { date: "2027-02-08", sport: "run", minutes: 26, refs: ["log-ref", "watch-ref"] };
  const record: Evidence = { ...example, live: true, asOf: "2027-02-09", history: [work, { ...work, refs: ["other"], minutes: 11 }] };
  function setup() {
    const state = walkthrough();
    const [one, , two] = state.accepted!.sessions;
    one!.id = first;
    two!.id = second;
    return { state, one: one!, two: two! };
  }

  it("DC-K4, DC-D5: warns about changed constraints only on remaining work, without replacing the approval", () => {
    const { state } = setup();
    const original = reload(state);
    const check = (changes: Partial<Evidence>) => remainingConflict({ ...record, history: [], ...changes }, state, state.accepted!);
    const away = { from: state.week, until: state.week };
    expect(check({ absences: [away] })).toBeNull();
    expect(check({ absences: [away], asOf: state.week })).toBeTruthy();
    // An unconfirmed log leaves the planned session standing; the confirmed one removes it.
    expect(check({ absences: [away], asOf: state.week, history: [work] })).toBeTruthy();
    const confirmed = { ...state, links: [{ sessionId: first, refs: work.refs }] };
    expect(remainingConflict({ ...record, asOf: state.week, history: [work], absences: [away] }, confirmed, state.accepted!)).toBeNull();
    expect(check({ limits: [{ modality: "bike", maxMinutes: 84 }] })).toBeTruthy();
    expect(check({ limits: [{ modality: "bike", maxMinutes: 85 }] })).toBeNull();
    expect(check({ limitations: ["Avoid impact"] })).toBeTruthy();
    expect(check({ limitations: ["Avoid impact"], asOf: "2027-02-14" })).toBeNull();
    expect(state).toEqual(original);
  });

  it("DC-K4: a missed session is neither a match nor a log, even with a different workout that day", async () => {
    const { state, one } = setup();
    expect(() => reportSkip(record, state, second, "Not yet")).toThrow();
    const missed = reload(reportSkip(record, state, first, "Travel"));
    expect(matchChoices(record, missed, state.week, one)).toEqual([]);
    expect(() => matchWorkout(record, missed, first, "log-ref")).toThrow();
    await consult({ athlete: record, state: missed, action: "discuss", question: "Review" }, async (_, raw) => {
      const data = JSON.parse(raw);
      expect(data.skippedThisWeek).toMatchObject([{ prescription: { title: one.title }, reason: "Travel" }]);
      expect(data.elapsedWithoutConfirmedResult).toBeUndefined();
      expect(data.remainingMinutes).toBe(323);
      expect(data.observedThisWeek).toHaveLength(2);
      expect(raw).not.toContain(first);
      return { message: "Reviewed" };
    });
    const next = planningState(missed, "next");
    const previous = context(record, next).previousWeek!;
    expect(previous.sessions[0]).toMatchObject({ status: "skipped", feedback: "Travel", actualMinutes: 0, effort: null });
    expect(previous.sessions[2]?.status).toBe("unknown");
    expect(previous.recordedMinutes).toBe(37);
    const corrected = reportSkip(record, next, first, null);
    expect(context(record, corrected).previousWeek?.sessions[0]?.status).toBe("unknown");
    const matched = matchWorkout(record, corrected, first, "log-ref");
    expect(() => reportSkip(record, matched, first, "")).toThrow();
    expect(context(record, matched).previousWeek?.sessions[0]).toMatchObject({ status: "linked", actualMinutes: 26 });
  });

  it("DC-K4: removing a skipped workout's minutes does not remove its original prescription", () => {
    const { state, one } = setup();
    const today = { ...record, asOf: state.week, history: [] };
    const missed = reportSkip(today, state, first, "");
    expect(total(today, missed, state.accepted!).minutes).toBe(155);
    const change = respond(today, missed, "Shorter", {
      message: "Remove the remaining work", proposal: { ...state.accepted!, sessions: [] },
    }, "adjust");
    expect(change.pending?.sessions).toEqual([one]);
    expect(change.accepted).toEqual(state.accepted);
    expect(total(today, change, change.pending!).minutes).toBe(0);
    const restored = reportSkip(today, change, first, null);
    expect(restored.pending).toEqual(change.pending);
    expect(() => decide(restored, true, today)).toThrow();
    expect(total(today, restored, restored.accepted!).minutes).toBe(195);
  });

  it("never guesses from proximity, matches only once and resolves a later correction by source", () => {
    const { state, one, two } = setup();
    expect(matchChoices(record, state, state.week, one)).toHaveLength(2);
    expect(linkedWorkout(record, state, state.week, one)).toBeUndefined();
    const confirmed = reload(matchWorkout(record, state, second, "log-ref"));
    expect(() => matchWorkout(record, confirmed, first, "watch-ref")).toThrow();
    expect(linkedWorkout(record, confirmed, state.week, two)).toEqual(work);
    const edited = { ...record, history: [{ ...work, refs: ["watch-ref"], minutes: 29, effort: 7 }] };
    const ctx = context(edited, planningState(confirmed, "next"));
    expect(ctx.previousWeek?.sessions[2]).toMatchObject({ status: "linked", actualMinutes: 29, actualDate: work.date, effort: 7 });
    expect(ctx.previousWeek?.sessions[0]?.status).toBe("unknown");
    expect(ctx.previousWeek?.recordedMinutes).toBe(29);
    expect(ctx.previousWeek?.sessions[2]?.plannedMinutes).toBe(30);
    expect(matchChoices(edited, matchWorkout(edited, confirmed, second, null), state.week, one)).toHaveLength(1);
  });

  it("DC-K4: preserves the next week at each match, note and unlink, updating only after an explicit request", () => {
    const { state } = setup();
    const propose = (current: Journal) => reload(respond(record, current, "Next week",
      { message: "Train as planned", proposal: state.accepted }, "next"));
    const draft = propose(state);
    const matched = matchWorkout(record, draft, first, "log-ref");
    const noted = noteWorkout(record, propose(matched), first, "Cut it short.");
    const unlinked = matchWorkout(record, propose(noted), first, null);
    for (const changed of [matched, noted, unlinked]) {
      expect(changed.pending).toEqual(draft.pending);
      expect(changed.draft).toEqual({ ...draft.draft, stale: true });
      expect(changed.accepted).toEqual(state.accepted);
      expect(changed.archive).toEqual([]);
      expect(() => decide(changed, true, record)).toThrow();
    }
    const detail = context(record, planningState(noted, "adjust", undefined, record)).previousWeek!;
    expect(detail.sessions[0]).toMatchObject({ status: "linked", feedback: "Cut it short.", actualMinutes: 26 });
    const approved = decide(propose(noted), true, record);
    expect(approved.archive).toEqual([{ week: state.week, plan: state.accepted, results: [] }]);
    expect(approved.links).toEqual(noted.links);
  });

  it("reopens uncertainty if a fused source splits, changes sport or disappears", () => {
    const { state, one } = setup();
    const result = matchWorkout(record, state, first, "log-ref");
    const split = [{ ...work, refs: ["watch-ref"] }, { ...work, refs: ["log-ref"] }];
    for (const history of [split, [], [{ ...work, sport: "bike" }]]) {
      expect(linkedWorkout({ ...record, history }, result, state.week, one)).toBeUndefined();
    }
    expect(() => matchWorkout(record, state, first, "foreign")).toThrow();
  });

  it.each([{ sport: "bike" }, { date: "2027-02-07" }])("DC-K4: a split outside the match filter still needs review: %j", change => {
    const { state, one } = setup();
    const note = "Took a break before the last repeat.";
    const noted = reload(noteWorkout(record, matchWorkout(record, state, first, "log-ref"), first, note));
    const split = { ...record, history: [
      { ...work, minutes: 16, refs: ["log-ref"] },
      { ...work, minutes: 10, ...change, refs: ["watch-ref"] },
    ] };
    const previous = context(split, planningState(noted, "next")).previousWeek!;
    expect(previous.sessions[0]?.status).toBe("unknown");
    expect(JSON.stringify(previous)).not.toContain(note);
    expect(noted.links[0]?.feedback).toBe(note);
    expect(() => noteWorkout(split, noted, first, "Correction")).toThrow();
    const unlinked = matchWorkout(split, noted, first, null);
    const confirmed = matchWorkout(split, unlinked, first, "log-ref");
    expect(linkedWorkout(split, confirmed, state.week, one)?.minutes).toBe(16);
    expect(confirmed.links[0]?.feedback).toBeUndefined();
  });

  it("DC-K4: keeps subjective feedback with its confirmed workout, never with a different result", () => {
    const { state } = setup();
    const note = "Breathing was easy but my legs felt heavy.";
    expect(() => noteWorkout(record, state, first, note)).toThrow();
    const linked = matchWorkout(record, state, first, "log-ref");
    const noted = reload(noteWorkout(record, linked, first, note));
    const weekly = (s: Journal, athlete = record) => context(athlete, planningState(s, "next")).previousWeek!;
    expect(weekly(noted).sessions[0]).toMatchObject({ feedback: note, actualMinutes: 26, effort: null });
    const split = { ...record, history: [{ ...work, refs: ["log-ref"] }, { ...work, refs: ["watch-ref"] }] };
    expect(() => noteWorkout(split, noted, first, "Correction")).toThrow();
    expect(JSON.stringify(weekly(noted, split))).not.toContain(note);
    const corrected = noteWorkout(record, noted, first, "My shoes were too tight.");
    expect(JSON.stringify(weekly(corrected))).not.toContain(note);
    const removed = noteWorkout(record, corrected, first, null);
    expect(weekly(removed).sessions[0]?.feedback).toBeUndefined();
    expect(weekly(removed).recordedMinutes).toBe(37);
    const relinked = matchWorkout(record, matchWorkout(record, noted, first, null), first, "other");
    expect(weekly(relinked).sessions[0]?.actualMinutes).toBe(11);
    expect(weekly(relinked).sessions[0]?.feedback).toBeUndefined();
  });

  it("DC-K4: recalls an older matched note and missed workout by topic, not after correction or unlinking", async () => {
    const { state } = setup();
    const note = "Gravel made the corners slippery.";
    const missed = "Railway disruption";
    const athlete = { ...record, asOf: "2027-03-14" };
    const linked = matchWorkout(athlete, state, first, "log-ref");
    const saved = reportSkip(athlete, noteWorkout(athlete, linked, first, note), second, missed);
    const next = planningState(saved, "next");
    for (const week of ["2027-02-15", "2027-02-22", "2027-03-01", "2027-03-08"])
      next.archive.push({ week, plan: { ...saved.accepted!, sessions: [] }, results: [] });
    const later = reload({ ...next, week: "2027-03-15" });
    const brief = async (s: Journal, question: string, evidence = athlete) => {
      let transmitted = "";
      await consult({ athlete: evidence, state: s, action: "discuss", question }, async (_, raw) => {
        transmitted = raw;
        return { message: "Review" };
      });
      expect(transmitted).not.toContain(first);
      expect(transmitted).not.toContain("log-ref");
      return transmitted;
    };
    const aboutRun = await brief(later, "What happened on gravel?");
    expect(JSON.parse(aboutRun).historicalFeedback).toMatchObject([
      { feedback: note, actual: { minutes: 26, date: work.date }, status: "linked" },
    ]);
    expect(aboutRun).not.toContain(missed);
    expect(JSON.parse(await brief(later, "How did the railway affect me?")).historicalFeedback).toMatchObject([
      { status: "skipped", reason: missed, plannedDate: "2027-02-11" },
    ]);
    expect(await brief(later, "Which goggles?")).not.toContain(note);
    expect(await brief(noteWorkout(athlete, later, first, "Dry pavement"), "Gravel?")).not.toContain(note);
    expect(await brief(matchWorkout(athlete, later, first, null), "Gravel?")).not.toContain(note);
    expect(await brief(reportSkip(athlete, later, second, null), "Railway?")).not.toContain(missed);
    const split = { ...athlete, history: [{ ...work, refs: ["log-ref"] }, { ...work, sport: "bike", refs: ["watch-ref"] }] };
    expect(await brief(later, "Gravel?", split)).not.toContain(note);
  });

  it.each(["manual", "automatic"] as const)("DC-K4: %s planning finds an earlier pairing without a search term", async mode => {
    const state = walkthrough();
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-15", history: [
      { date: "2026-11-29", sport: "strength", minutes: 35 },
    ] };
    const approved = state.accepted!;
    const missed = { ...approved.sessions[1]!, id: second };
    const weeks = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04",
      "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"];
    state.archive = weeks.map((week, i) => {
      const run = { ...approved.sessions[0]!, id: i ? crypto.randomUUID() : first };
      const refs = [`private-${i}`];
      athlete.history.push({ date: week, sport: run.sport, minutes: 32, refs });
      state.links.push({ sessionId: run.id, refs, feedback: `Route ${i}` });
      return { week, plan: { ...approved, sessions: i ? [run] : [run, missed, approved.sessions[2]!] }, results: [] };
    });
    const read = async (current: Journal, evidence = athlete) => {
      let input = "";
      await consult({ athlete: evidence, state: reload(current), mode, action: "next", question: "Review the week" },
        async (_, raw) => {
          input = raw;
          return { ...nextReply(30), followUp: null, ...(mode === "automatic" && { decision: "revise" }) };
        });
      expect(input).not.toContain("private-");
      expect(input).not.toContain(first);
      return JSON.parse(input);
    };
    const saved = reportSkip(athlete, state, second, "Missed the bus");
    for (const feedback of ["That sequence left my legs heavy.", "That sequence felt easy."]) {
      const noted = noteWorkout(athlete, saved, first, feedback);
      const brief = await read(noted);
      expect(brief.historicalFeedback).toHaveLength(3);
      expect(brief.historicalFeedback).toMatchObject([
        { status: "linked", actual: { date: weeks[0], minutes: 32 }, feedback, nearby: [{ date: "2026-11-29", sport: "strength" }] },
        { status: "skipped", plannedDate: "2026-12-01", reason: "Missed the bus" },
        { feedback: "Route 6" },
      ]);
      const edited = noteWorkout(athlete, noted, first, "Different shoes");
      expect(JSON.stringify(await read(edited))).not.toContain(feedback);
      const undone = reportSkip(athlete, matchWorkout(athlete, noted, first, null), second, null);
      const after = await read(undone);
      // Unmatching withdraws that recording's Coach target and nothing else.
      const unmatched = structuredClone(brief.recent);
      delete unmatched.find((w: { week: string }) => w.week === weeks[0]).sessions[0].coachPurpose;
      expect(after.recent).toEqual(unmatched);
      expect(JSON.stringify(after)).not.toContain(feedback);
      expect(JSON.stringify(after)).not.toContain("Missed the bus");
      const split = { ...athlete, history: [...athlete.history, { ...athlete.history[1]!, sport: "bike" }] };
      expect(JSON.stringify(await read(noted, split))).not.toContain(feedback);
    }
  });

  it("carries partial evidence into the next review without turning a match into a completed prescription", () => {
    const { state } = setup();
    const lift = state.accepted!.sessions[1]!;
    lift.id = "4f66a118-a52e-4094-a7a9-62b3dd02bb97";
    const sets = [{ exercise: "Front squat", reps: 4, kg: 42.5, rpe: 8 }, { exercise: "Hold", seconds: 45 }];
    const athlete = { ...record, history: [work, { date: state.week, sport: "strength", minutes: null, refs: ["log"], sets }] };
    const matched = matchWorkout(athlete, state, lift.id, "log");
    const result = context(athlete, planningState(reload(matched), "next")).previousWeek!;
    expect(result.sessions[1]).toMatchObject({ status: "linked", plannedMinutes: 40, actualMinutes: null, effort: null, sets });
    expect(result.untimed).toBe(1);
    expect(result.recordedMinutes).toBe(26);
    expect(result.sessions[0]?.status).toBe("unknown");
  });

  it("distinguishes declining and improving matched sets despite identical minutes and a busy recent fortnight", async () => {
    const weeks = ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"];
    const input = async (loads: number[]) => {
      const state = walkthrough();
      const athlete: Evidence = { ...example, live: true, history: [] };
      state.archive = weeks.map((week, i) => {
        const id = `00000000-0000-4000-8000-00000000000${i}`;
        const lifts = prescribeLifts([{ exercise: "Front squat", kg: 80, loadable: true }], ["Front squat"],
          { week: i + 1, recovery: false });
        const session = { ...state.accepted!.sessions[1]!, day: "Mon" as const, id, lifts };
        state.links.push({ sessionId: id, refs: [`private-${i}`] });
        athlete.history.push({ date: week, sport: "strength", minutes: 40, effort: 6, refs: [`private-${i}`],
          sets: [{ exercise: "Front squat", kg: loads[i]!, reps: 5, rpe: 7 }] });
        return { week, plan: { ...state.accepted!, sessions: [session] }, results: [] };
      });
      for (let i = 0; i < 14; i++) athlete.history.push({ date: `2027-02-0${Math.floor(i / 2) + 1}`,
        sport: i % 2 ? "walk" : "bike", minutes: 20 });
      let body = "";
      await consult({ athlete, state: reload(state), action: "discuss", question: "What should change?" }, async (_, data) => {
        body = data;
        return { message: "Review only" };
      });
      expect(body).not.toContain("private-");
      return body;
    };
    const rising = await input([35, 40, 45, 45]);
    const falling = await input([55, 50, 45, 45]);
    expect(falling).not.toBe(rising);
    expect(JSON.parse(falling).trends[0].outcomes[0]).toMatchObject({
      prescribedLifts: [{ exercise: "Front squat", kg: 60 }],
      status: "linked", sets: [{ exercise: "Front squat", kg: 55, reps: 5, rpe: 7 }],
    });
  });
});

describe("evidence-backed revisions", () => {
  const race = { title: "Coastal marathon", date: "2027-06-20", sport: "run", statedPriority: "A" as const };
  const baseline = { ...example, goals: [race, example.goals[0]!] };
  function approveSeason() {
    const state = walkthrough();
    const proposal = { ...state.accepted!, block: "Marathon build" };
    return reload(decide(respond(baseline, state, "Plan", { message: "Race build", proposal }), true, baseline));
  }

  it("DC-K4: a rebuild keeps committed work but not the earlier season's targets or reasons", async () => {
    const state = approveSeason();
    const read = async (action: "plan" | "adjust", journal = state) => {
      let raw = "", instructions = "";
      await expect(consult({ athlete: baseline, state: journal, question: "Rebuild the season", action, mode: "manual" },
        async (system, input) => { instructions = system; raw = input; throw Error("captured"); })).rejects.toThrow("captured");
      return { raw, instructions, data: JSON.parse(raw) };
    };
    const { raw, data } = await read("plan");
    expect(data.accepted.sessions).toHaveLength(state.accepted!.sessions.length);
    expect(data.accepted.phases).toBeUndefined();
    expect(raw).not.toContain(state.accepted!.block);
    expect(raw).not.toContain("Race build");
    expect((await read("adjust")).raw).toContain(state.accepted!.block);
    // With next week already proposed, the approved week is reviewed as a record, not as a criterion to meet.
    const pending = { ...planningState(state, "next", undefined, baseline), pending: state.accepted };
    const ahead = await read("plan", pending);
    expect(ahead.data.previousWeek.sessions).toHaveLength(state.accepted!.sessions.length);
    expect(ahead.raw).not.toContain(state.accepted!.block);
    expect(ahead.raw).not.toContain(state.accepted!.reassess);
    expect(ahead.instructions).not.toContain("Review previousWeek");
  });

  it.each([
    { title: "Lake crossing", sport: "swim" }, { statedPriority: "C" as const },
    { eventRecord: { targetTime: "3:45:00" } }, { targetOnly: true as const }, null,
  ])("DC-K4: revisits the season when a goal changes without a new date: %j", async edit => {
    const state = approveSeason();
    const athlete = { ...baseline, goals: [...(edit ? [{ ...race, ...edit }] : []), baseline.goals[1]!] };
    const request = { athlete, state, question: "Next week", action: "next" as const };
    await expect(consult(request, async () => nextReply(20))).rejects.toThrow();
    await expect(consult({ ...request, state: { ...state, reviewDue: true }, action: "adjust", mode: "automatic" },
      async () => ({ decision: "keep", message: "Same", proposal: null, followUp: null }))).rejects.toThrow();
    const pause = athlete.goals.some(g => g.sport === "swim") ? [{ sport: "swim", reason: "Pool unavailable" }] : [];
    const revised = await consult(request, async (_, raw) => {
      const data = JSON.parse(raw);
      expect(data.goals).toEqual(athlete.goals);
      expect(data.previousGoals).toEqual(baseline.goals);
      expect(data.approvedBlock).toBeUndefined();
      expect(data.approvedPhases).toBeUndefined();
      return { message: explanation, proposal: { ...runWeek(25), paused: pause,
        milestones: milestones.slice(0, edit ? 2 : 1).map(p => ({ ...p, outlook: { ...p.outlook, paused: pause } })) } };
    });
    const draft = reload(respond(athlete, state, request.question, revised, "next"));
    expect(decide(draft, false, athlete).accepted).toEqual(state.accepted);
    const accepted = reload(decide(draft, true, athlete));
    const next = nextReply(30);
    expect((await consult({ ...request, state: accepted }, async () => ({ ...next,
      proposal: { ...next.proposal, paused: pause },
    }))).proposal?.phases).toEqual(accepted.accepted?.phases);
  });

  it("DC-K4: an ongoing goal outlasts its first block and still triggers review on change or removal", () => {
    const goal = { title: "Swim endurance", sport: "swim", date: null, blockThrough: "2027-02-14" };
    const athlete = { ...baseline, goals: [...baseline.goals, goal] };
    const state = walkthrough();
    const approved = reload(decide({ ...state, pending: state.accepted }, true, athlete));
    const later = { ...athlete, asOf: "2027-02-15", live: true as const };
    expect(reviewReady(approved, later)).toBe(false);
    expect(reviewReady(approved, { ...later, goals: [...baseline.goals, { ...goal, title: "Swim technique" }] })).toBe(true);
    expect(reviewReady(approved, { ...later, goals: baseline.goals })).toBe(true);
  });

  it("DC-K4: a first approval after the initial block keeps the ongoing objective, not a past deadline", () => {
    const goal = { title: "Maintain strength", sport: "strength", date: null, blockThrough: "2027-01-31" };
    const deadline = { title: "January target", sport: "run", date: goal.blockThrough, targetOnly: true as const };
    const athlete = { ...baseline, goals: [goal, deadline, ...baseline.goals] };
    const state = walkthrough();
    const approved = reload(decide({ ...state, pending: state.accepted }, true, athlete));
    expect(approved.approvedGoals).toEqual([goal, ...baseline.goals]);
    expect(context(athlete, approved).goals).toEqual(approved.approvedGoals);
    expect(reviewReady(approved, athlete)).toBe(false);
  });

  it("DC-K4: reordering goals, dropping a past event and opening a legacy approval do not force a rebuild", async () => {
    const state = approveSeason();
    const carry = (current: Journal, athlete: Evidence) => consult({ athlete, state: current, question: "Next week", action: "next" },
      async () => nextReply(20));
    expect((await carry(state, { ...baseline, goals: [...baseline.goals].reverse() })).proposal?.phases).toEqual(state.accepted?.phases);
    const after = { ...baseline, live: true as const, asOf: "2027-04-19", goals: [race] };
    expect((await carry(state, after)).proposal?.phases).toHaveLength(1);
    expect((await carry(walkthrough(), baseline)).proposal?.phases).toEqual(walkthrough().accepted?.phases);
  });

  const milestones = [
    { through: "2027-04-18", focus: "Rebuild", rationale: "Tolerate steady volume", outlook: { ...sampleOutlook, ...active } },
    { through: "2027-06-20", focus: "Cycling", rationale: "Shift priority", outlook: { ...sampleOutlook, ...active } },
  ];
  const basis = { reason: "Rising effort for the same duration", weeks: ["2027-01-25", "2027-02-01"], blockThrough: "2027-03-01" };
  async function propose({ milestones: replacement = null, ...revision }: typeof basis & { scope: string; milestones?: typeof milestones | null }) {
    const state = walkthrough();
    const output = nextReply(20);
    const reply = await consult({ athlete: example, state, action: "next", question: "Reassess" },
      async () => ({ ...output, seasonReview: { ...seasonReview, decision: revision.scope === "season" ? "replace" : "retain" },
        proposal: { ...output.proposal, revision, milestones: replacement } }));
    return respond(example, state, "Reassess", reply, "next");
  }
  it("DC-K4: revises only the requested horizon, keeping the prior decision until approved", async () => {
    const original = walkthrough().accepted!;
    const block = await propose({ ...basis, scope: "block" });
    expect(block.pending?.phases).toEqual(original.phases);
    expect(block.pending?.revision?.blockThrough).toBe(basis.blockThrough);
    const season = reload(await propose({ ...basis, scope: "season", milestones }));
    expect(season.accepted).toEqual(original);
    expect(decide(season, false).accepted).toEqual(original);
    const accepted = decide(season, true);
    expect(accepted.accepted?.phases.map(p => p.focus)).toEqual(["Rebuild", "Cycling"]);
    expect(accepted.archive[0]!.plan).toEqual(original);
    expect(accepted.decisions[0]?.proposal.revision?.weeks).toEqual(basis.weeks);
  });

  it.each([
    { missing: ["seasonReview.decision"] },
    { missing: ["decision"] },
    { missing: ["seasonReview.decision", "decision"] },
  ])("distinguishes missing review decisions in the correction and diagnostics: $missing", async ({ missing }) => {
    const state = { ...walkthrough(), reviewDue: true };
    const keep = { decision: "keep", seasonReview, proposal: null, followUp: null, message: "Stay the course" };
    const diagnostics: string[] = [];
    const hints: string[] = [];
    await consult({ athlete: example, state, action: "adjust", mode: "automatic", question: "Review" }, async (_, raw) => {
      const { problem }: { problem?: string } = JSON.parse(raw);
      if (!problem) return {
        ...keep,
        decision: missing.includes("decision") ? undefined : keep.decision,
        seasonReview: missing.includes("seasonReview.decision") ? { ...seasonReview, decision: undefined } : seasonReview,
      };
      hints.push(...problem.split("; ").map(hint => hint.split(":")[0]!));
      return keep;
    }, "interactive", undefined, issue => diagnostics.push(...issue.failures.map(f => f.field)));
    expect(hints.sort()).toEqual([...missing].sort());
    expect(diagnostics.sort()).toEqual([...missing].sort());
  });

  it.each(["ask", "keep", "revise"])("repairs both bounded review fields alone and preserves the %s decision", async decision => {
    const state = { ...walkthrough(), reviewDue: true };
    const request = { athlete: example, state, action: "adjust" as const, mode: "automatic" as const, question: "Review" };
    const followUp = decision === "ask" ? "Was the longer effort intended?" : null;
    const draft = decision === "revise" ? adjustReply(24) : { proposal: null, message: "Review the longer effort." };
    const original = { ...draft, decision, followUp, seasonReview: {
      ...seasonReview, comparison: "private comparison ".repeat(30), path: "private path ".repeat(57),
    } };
    let calls = 0;
    const result = await consult(request, async (system, raw, schema) => {
      if (!calls++) return original;
      expect(schema.required).toEqual(["seasonReview"]);
      expect(schema.properties).toMatchObject({ seasonReview: { properties: {
        comparison: { description: expect.stringContaining("360") }, path: { description: expect.stringContaining("360") },
        decision: { enum: ["retain"] },
      } } });
      expect(JSON.parse(raw).repairContext).toEqual({ asking: !!followUp, decision: "retain" });
      expect(system + raw).not.toMatch(/private comparison|private path/);
      return { seasonReview: { ...seasonReview, comparison: "a".repeat(360) } };
    });
    expect(calls).toBe(2);
    expect(result.followUp).toBe(followUp);
    if (decision === "revise") expect(result.proposal?.sessions).toMatchObject([{ minutes: 24 }]);
    else expect(result.proposal).toBeNull();
  });

  it("locks the review decision through syntax repairs and rechecks it against the revision", async () => {
    const state = { ...walkthrough(), reviewDue: true };
    const request = { athlete: example, state, action: "adjust" as const, mode: "automatic" as const, question: "Review" };
    const repair = (decision: string, corrected: unknown) => consult(request, async (_, raw) => JSON.parse(raw).problem
      ? corrected : { ...adjustReply(30), decision: "revise", followUp: null, seasonReview: { ...seasonReview, path: null, decision } });
    for (const patch of [{ seasonReview: { ...seasonReview, decision: "uncertain" } }, { seasonReview, proposal: null },
      { seasonReview: { ...seasonReview, path: "b".repeat(361) } }])
      await expect(repair("retain", patch)).rejects.toMatchObject({ code: "repair_shape" });
    await expect(repair("replace", { seasonReview: { ...seasonReview, decision: "replace" } }))
      .rejects.toMatchObject({ code: "season_review" });
  });

  it("preserves the review when only the clarification exceeds its length limit", async () => {
    const state = { ...walkthrough(), reviewDue: true };
    const question = "Was the extra distance intentional?";
    const result = await consult({ athlete: example, state, action: "adjust", mode: "automatic", question: "Review" },
      async (_, input, schema) => {
        if (!JSON.parse(input).problem) return {
          decision: "ask", seasonReview, message: "Check the route.", followUp: "a".repeat(361), proposal: null,
        };
        expect(schema.required).toEqual(["followUp"]);
        expect(schema.properties).toMatchObject({ followUp: { description: expect.stringContaining("360") } });
        return { followUp: question };
      });
    expect(result).toEqual({ message: "Check the route.", followUp: question, proposal: null });
  });

  it("DC-K4: a block reset cannot stand in for a season the review says needs replacing", async () => {
    const state = { ...walkthrough(), reviewDue: true, approvedGoals: example.goals };
    const request = { athlete: example, state, action: "adjust" as const, mode: "automatic" as const, question: "Review" };
    const review = { ...seasonReview, decision: "replace" };
    const week = adjustReply(20);
    const answer = { ...week, seasonReview: review, decision: "revise", followUp: null };
    let attempts = 0;
    const reply = await consult(request, async (_, raw) => {
      attempts++;
      const data = JSON.parse(raw);
      expect(data.approvedPhases).toEqual(state.accepted!.phases);
      if (!data.problem) return { ...answer, proposal: { ...week.proposal, revision: { ...basis, scope: "block" } } };
      return { ...answer, proposal: { ...week.proposal, revision: { ...basis, scope: "season" }, milestones } };
    });
    expect(attempts).toBe(2);
    expect(reply).not.toHaveProperty("seasonReview");
    expect(reply.proposal?.revision?.scope).toBe("season");
    const keep = { decision: "keep", proposal: null, followUp: null, message: "Stay the course" };
    await expect(consult(request, async () => keep)).rejects.toThrow();
    await expect(consult(request, async () => ({ ...keep, seasonReview: review }))).rejects.toThrow();
    expect((await consult(request, async () => ({ ...keep, seasonReview }))).proposal).toBeNull();
  });

  it("held out: same swim volume, dates and availability allow either a supported outlook or a revised one", async () => {
    const goal = { title: "Pool endurance", sport: "swim", date: "2027-04-18", targetOnly: true as const };
    const swim = { sport: "swim" as const, sessions: 1, minutes: 45, longestMinutes: 45, intensity: "Steady" };
    const phase = { through: goal.date, focus: "Distance", rationale: "Build time in the pool",
      outlook: { sports: [swim], checkpoint: "Compare distance in 30 minutes at the same effort." } };
    const state = walkthrough();
    state.accepted!.phases = [phase];
    state.approvedGoals = [goal];
    const plan = async (metres: number[]) => {
      const athlete: Evidence = { ...example, goals: [goal], live: true, asOf: "2027-02-15",
        history: ["2027-01-25", "2027-02-01", "2027-02-08"].map((date, i) => ({
          date, sport: "swim", metres: metres[i]!, minutes: 30, effort: 5, watch: { movingSeconds: 1800, poolLengthM: 25 },
        })) };
      const reply = await consult({ athlete, state, mode: "manual", action: "next", question: "Next week" }, async (_, raw, schema) => {
        const { recent, approvedPhases, previousGoals } = JSON.parse(raw);
        expect(schema.required).toContain("seasonReview");
        expect(previousGoals).toBeUndefined();
        expect(approvedPhases).toEqual([phase]);
        const swims = recent.slice(-3).flatMap((w: { sessions: Evidence["history"] }) => w.sessions);
        expect(swims).toEqual(athlete.history);
        // A fixture decision, not a production threshold or a test of model judgement.
        const falling = swims[0].metres > swims[2].metres;
        const assessment = { comparison: `30 minutes at effort 5: ${swims[0].metres} to ${swims[2].metres} m.`,
          path: falling ? "Rebuild before extending." : "Extend if pace holds.", decision: falling ? "replace" : "retain" };
        const revision = falling ? { ...basis, scope: "season", reason: assessment.comparison } : null;
        const replacement = falling ? [{ through: goal.date, focus: phase.focus, rationale: assessment.path,
          outlook: { ...active, sports: [{ ...swim, minutes: 30, longestMinutes: 30 }], checkpoint: "Repeat at stable pace before extending." } }] : null;
        return { seasonReview: assessment, message: { ...explanation, tradeoff: assessment.path }, followUp: null, proposal: {
          ...active, intent: ["swim"], progression: assessment.path, reassess: phase.outlook.checkpoint, revision, milestones: replacement,
          week: { Mon: [{ sport: "swim", purpose: "Pace", minutes: 30, steps: ["Swim steadily"], stepMinutes: null }], Tue: [], Thu: [], Sat: [] },
        } };
      });
      return respond(athlete, state, "Next week", reply, "next");
    };
    const supported = await plan([900, 1000, 1100]);
    const changed = await plan([1300, 1200, 1100]);
    expect(supported.pending?.phases).toEqual([phase]);
    expect(changed.accepted).toEqual(supported.accepted);
    expect(changed.pending?.phases[0]?.outlook?.sports[0]?.longestMinutes).toBe(30);
    expect(decide(changed, false).accepted?.phases).toEqual([phase]);
  });
  it("a deliberate manual rebuild starts without the old phases or a retain-or-replace answer", async () => {
    const state = walkthrough();
    state.accepted!.phases = [{ through: "2027-04-04", focus: "Old target", rationale: "Steady" }];
    // The case that carried them: planning after the week has moved on.
    const athlete = { ...example, live: true as const, asOf: sessionDate(addDaysISO(state.week, 7), "Tue") };
    const seen = async (mode?: "manual") => {
      let keys: string[] = [];
      let required: string[] | undefined;
      await consult({ athlete, state, action: "plan", question: "Rebuild", mode },
        async (_, raw, schema) => { keys = Object.keys(JSON.parse(raw)); required = schema.required as string[]; throw Error("seen"); }).catch(() => {});
      return { carried: keys.includes("approvedPhases"), reviewed: !!required?.includes("seasonReview") };
    };
    expect(await seen("manual")).toEqual({ carried: false, reviewed: false });
    expect(await seen()).toMatchObject({ carried: true });
  });

  it("rejects invented evidence weeks, a missing event, or a block beyond the season", async () => {
    await expect(propose({ ...basis, scope: "block", weeks: ["2026-12-21"] })).rejects.toThrow();
    await expect(propose({ ...basis, scope: "season", milestones: milestones.slice(1) })).rejects.toThrow();
    await expect(propose({ ...basis, scope: "block", blockThrough: "2028-04-01" })).rejects.toThrow();
  });

  it("DC-K4: a block review can cite repeated reported misses, but not silence or a withdrawn skip", async () => {
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-21", history: [] };
    const state = walkthrough();
    const ride = { ...state.accepted!.sessions[3]!, id: crypto.randomUUID() };
    const run = { ...state.accepted!.sessions[0]!, id: crypto.randomUUID() };
    state.archive = [{ week: state.week, plan: { ...state.accepted!, sessions: [ride] }, results: [] }];
    state.week = "2027-02-15";
    state.accepted = { ...state.accepted!, sessions: [run] };
    const first = reportSkip(athlete, state, ride.id, "Travel");
    const both = reload(reportSkip(athlete, first, run.id, "Travel again"));
    const brief = context(athlete, planningState(both, "next", undefined, athlete));
    expect(brief.trends.map(w => w.outcomes[0]?.status)).toEqual(["skipped", "skipped"]);
    expect(brief.recent.every(w => w.minutes === null)).toBe(true);
    expect(brief.previousWeek?.recordedMinutes).toBe(0);
    const review = (current: Journal) => consult({ athlete, state: current, action: "next", question: "Review" },
      async () => {
        const output = nextReply(20);
        return { ...output, proposal: { ...output.proposal, revision: {
          scope: "block", weeks: ["2027-02-08", "2027-02-15"], reason: "Two travel disruptions", blockThrough: "2027-03-01",
        } } };
      });
    await expect(review(first)).rejects.toThrow();
    const answer = await review(both);
    const proposed = respond(athlete, both, "Review", answer, "next");
    expect(proposed.pending?.revision?.weeks).toEqual(["2027-02-08", "2027-02-15"]);
    expect(proposed.accepted).toEqual(both.accepted);
    const corrected = reportSkip(athlete, proposed, ride.id, null);
    expect(corrected.pending).toEqual(proposed.pending);
    expect(() => decide(corrected, true, athlete)).toThrow();
    await expect(review(corrected)).rejects.toThrow();
  });

  it("DC-K4: a current-week skip supports a season change only from the workout's local day", () => {
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-09", history: [] };
    const state = walkthrough();
    const lift = { ...state.accepted!.sessions[1]!, id: crypto.randomUUID() };
    state.accepted = { ...state.accepted!, sessions: [lift] };
    const missed = reportSkip(athlete, state, lift.id, "");
    const propose = (asOf: string) => respond({ ...athlete, asOf }, missed, "Reconsider strength", {
      message: "Change the order of the blocks.", proposal: { ...state.accepted!, sessions: [],
        revision: { scope: "season", weeks: [state.week], reason: "Missed strength", blockThrough: "2027-03-01" } },
    }, "adjust");
    expect(() => propose(state.week)).toThrow();
    const draft = propose(athlete.asOf);
    expect(draft.pending?.revision?.scope).toBe("season");
    expect(total(athlete, draft, draft.pending!).minutes).toBe(0);
  });

  it("DC-K4: remembers the approved block across ordinary weeks without re-proposing or extending it", async () => {
    const approved = { ...basis, scope: "block", blockThrough: "2027-03-14" };
    const open = await propose(approved);
    const next = async (state: Journal) => {
      let input = "";
      const answer = await consult({ athlete: example, state, action: "next", question: "Review" }, async (_, raw) => {
        input = raw;
        return nextReply(25);
      });
      const draft = respond(example, state, "Review", answer, "next");
      expect(draft.pending?.revision).toBeUndefined();
      return { brief: JSON.parse(input), accepted: reload(decide(draft, true)) };
    };
    expect((await next(decide(open, false))).brief.approvedBlock).toBeUndefined();
    let state = reload(decide(open, true));
    for (const week of ["2027-02-22", "2027-03-01", "2027-03-08"]) {
      const { brief, accepted } = await next(state);
      expect(brief.weekStartingMonday).toBe(week);
      expect(brief.approvedBlock).toMatchObject({ ...approved, week: "2027-02-15" });
      state = accepted;
    }
    expect((await next(state)).brief.approvedBlock).toBeUndefined();
  });

  it("does not revive a longer block after an earlier end or a replacement season", async () => {
    const state = decide(await propose({ ...basis, scope: "block", blockThrough: "2027-04-01" }), true);
    const replace = (proposal: NonNullable<Journal["accepted"]>) =>
      decide(respond(example, state, "Change course", { message: "New direction", proposal }, "adjust"), true);
    const shorter = replace({ ...state.accepted!, revision: { ...basis, scope: "block", blockThrough: "2027-02-16" } });
    expect(context(example, planningState(shorter, "next")).approvedBlock).toBeUndefined();
    const season = replace({ ...state.accepted!, revision: undefined,
      phases: state.accepted!.phases.map(p => ({ ...p, focus: "New objective" })) });
    expect(context(example, planningState(season, "next")).approvedBlock).toBeUndefined();
  });

  it("DC-K4: a phase cannot spend a standing commitment on another sport or count it twice", async () => {
    const state = { ...walkthrough(), accepted: null };
    const athlete = { ...example, weeklyLimit: 205, fixedMinutes: { bike: 95 } };
    const request = { state, action: "plan" as const, question: "Plan", athlete };
    const proposal = { ...runWeek(20), milestones };
    const plan = async () => ({ message: explanation, proposal });
    expect((await consult(request, plan)).proposal?.phases).toHaveLength(2);
    await expect(consult({ ...request, athlete: { ...athlete, weeklyLimit: 204 } }, plan)).rejects.toThrow();
    const oneOff = { ...example, weeklyLimit: 205,
      bookings: [{ date: "2027-02-10", sport: "swim", title: "Class", minutes: 40 }] };
    expect((await consult({ ...request, athlete: oneOff }, plan)).proposal?.phases).toHaveLength(2);
  });

  it("DC-K4: revisits an outlook for outside work only while that sport is planned elsewhere", async () => {
    const athlete = { ...example, weeklyLimit: 210, external: [{ sport: "swim", days: [], minutes: 30 }] };
    const state = walkthrough();
    const request = { state, athlete, action: "next" as const, question: "Review" };
    await expect(consult(request, async () => nextReply(20))).rejects.toThrow();
    const delegated = { ...state, delegated: ["swim"] };
    expect((await consult({ ...request, state: delegated }, async () => nextReply(20))).proposal?.phases)
      .toEqual(state.accepted!.phases);
  });

  it("DC-K4: reconsiders an approved phase only when its example exceeds a changed standing time limit", async () => {
    const state = walkthrough();
    const request = { state, action: "next" as const, question: "Review my week", athlete: { ...example, weeklyLimit: 195 } };
    const unchanged = await consult(request, async () => nextReply(20));
    expect(unchanged.proposal?.phases).toEqual(state.accepted!.phases);
    const tighter = { ...request, athlete: { ...request.athlete, weeklyLimit: 180 } };
    await expect(consult(tighter, async () => nextReply(20))).rejects.toThrow();
    const changed = { ...tighter, state: { ...state, reviewDue: true }, mode: "automatic" as const, action: "adjust" as const };
    await expect(consult(changed, async () => ({
      decision: "keep", message: "Keep the same weeks", proposal: null, followUp: null,
    }))).rejects.toThrow();
    const smaller = { ...sampleOutlook, sports: sampleOutlook.sports.filter(s => s.sport !== "bike") };
    const revised = await consult(tighter, async () => ({
      message: explanation, proposal: { ...runWeek(20),
        milestones: milestones.map(phase => ({ ...phase, outlook: { ...smaller, ...active } })) },
    }));
    const open = reload(respond(tighter.athlete, state, request.question, revised, "next"));
    expect(open.pending?.phases[0]?.outlook).toEqual(smaller);
    expect(decide(open, false).accepted).toEqual(state.accepted);
    const after = { ...tighter, athlete: { ...tighter.athlete, live: true as const, asOf: "2027-03-08" } };
    const expired = await consult(after, async () => nextReply(20));
    expect(expired.proposal?.phases[0]?.through).toBe("2027-04-18");
  });
  it("DC-K4: rebuilds an outdated season around an added event without changing the approved week", async () => {
    const state = walkthrough();
    const added = { title: "Pool meet", sport: "swim", date: "2027-05-09" };
    const athlete = { ...example, goals: [...example.goals, added] };
    const input = { athlete, state, action: "next" as const, question: "Plan the week" };
    await expect(consult(input, async () => nextReply(20))).rejects.toThrow();
    const review = { ...input, mode: "automatic" as const, action: "adjust" as const, state: { ...state, reviewDue: true } };
    await expect(consult(review, async () => ({
      decision: "keep", proposal: null, message: "No changes", followUp: null,
    }))).rejects.toThrow();
    const reply = await consult(input, async (_, raw, schema) => {
      expect(JSON.parse(raw).goals).toContainEqual(added);
      expect(JSON.stringify(schema)).toContain(added.date);
      return { message: explanation, proposal: { ...runWeek(20), milestones: [
        milestones[0], { through: added.date, focus: "Swim", rationale: "Meet", outlook: { ...sampleOutlook, ...active } }, milestones[1],
      ] } };
    });
    const pending = reload(respond(athlete, state, input.question, reply, "next"));
    expect(pending.pending?.phases.map(p => p.through)).toEqual(["2027-04-18", added.date, "2027-06-20"]);
    expect(decide(pending, false).accepted).toEqual(state.accepted);

    const asked = reload(respond(athlete, state, input.question, { ...reply, followUp: "Is the pool open?" }, "next"));
    const kept = await consult({ athlete, state: asked, action: answerAction(asked), mode: "answer", question: "Yes" },
      async () => ({ decision: "keep", proposal: null, message: "Keep it", followUp: null }));
    expect(kept.proposal).toBeNull();
  });
});

describe("season continuity", () => {
  it("DC-K4: carries the outgoing checkpoint into the next decision without extending the phase", async () => {
    const state = walkthrough();
    const plan = state.accepted!;
    const handoff = async (checkpoint: string) => {
      const ending = { ...plan.phases[0]!, through: "2027-02-14", outlook: { ...sampleOutlook, checkpoint } };
      const accepted = { ...plan, phases: [ending, ...plan.phases.slice(1)] };
      const athlete = { ...example, live: true as const, asOf: "2027-02-15" };
      let input = "";
      const response = await consult({ athlete, state: { ...state, accepted }, action: "next", question: "Review" },
        async (_, raw) => { input = raw; return nextReply(25); });
      expect(response.proposal?.phases).toEqual(plan.phases.slice(1));
      return JSON.parse(input).trends.at(-1);
    };
    for (const rule of ["Compare the final two repeats", "Check the long ride against the earlier one"]) {
      expect((await handoff(rule)).phaseCheckpoints).toEqual([
        { through: "2027-02-14", focus: plan.phases[0]!.focus, checkpoint: rule },
      ]);
    }
  });

  it("keeps the original reassessment alongside older outcomes and distinguishes a gap from a new phase", () => {
    const state = walkthrough();
    const plan = state.accepted!;
    const early = { ...plan.phases[0]!, through: "2027-02-11" };
    const later = { ...early, through: "2027-02-22", focus: "Climbing" };
    const archived = { week: state.week, plan: { ...plan, phases: [early, later], reassess: "Check uphill effort" }, results: [] };
    const athlete: Evidence = { ...example, live: true, asOf: "2027-03-01" };
    const data = context(athlete, { ...state, week: athlete.asOf, accepted: null, archive: [
      archived, { week: "2027-02-15", plan: { ...plan, phases: [later] }, results: [] },
    ] });
    expect(data.trends[0]).toMatchObject({ reassess: archived.plan.reassess, phaseCheckpoints: [{ through: early.through }] });
    expect(data.trends[1]).toMatchObject({ phaseCheckpoints: [{ through: later.through }] });
    expect(data.trends[1]?.unreported).toBe(plan.sessions.length);
  });

  it("considers the next week's swim demand for spacing, never as time or training in this week", async () => {
    const state = walkthrough();
    const id = "2d79ee65-c65c-48c8-a8a5-679bb8bd4840";
    const booking = { date: "2027-02-15", sport: "swim", title: "Pool", minutes: 50, id };
    const read = async (minutes: number | null) => {
      const athlete: Evidence = { ...example, live: true, asOf: state.week,
        bookings: [{ ...booking, minutes }, { ...booking, date: "2027-02-22", title: "Later" }] };
      let input = "";
      await consult({ athlete, state, action: "adjust", mode: "manual", question: "Review" },
        async (_, raw) => { input = raw; return { ...adjustReply(20), followUp: null }; });
      expect(input).not.toContain(id);
      return JSON.parse(input);
    };
    for (const minutes of [50, null]) {
      const data = await read(minutes);
      expect(data.bookingsAfterWeek).toEqual([{ date: booking.date, sport: "swim", title: "Pool", minutes }]);
      expect(data.fixedBookings).toEqual([]);
      expect(data.observedThisWeek).toEqual([]);
      expect(data.remainingMinutes).toBe(example.weeklyLimit);
    }
  });

  it("does not treat the unfinished week or its upcoming bookings as a completed week of training", async () => {
    const firstBookingId = "2d79ee65-c65c-48c8-a8a5-679bb8bd4840";
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10",
      history: [{ date: "2027-02-09", sport: "bike", minutes: 24 }],
      bookings: [
        { date: "2027-02-12", sport: "swim", title: "Pool", minutes: 35, id: firstBookingId },
        { date: "2027-02-18", sport: "swim", title: "Course", minutes: 45 },
      ] };
    await consult({ athlete, state: walkthrough(), action: "next", question: "Review the week" }, async (_, raw) => {
      const brief = JSON.parse(raw);
      expect(brief.recent.at(-1)).toMatchObject({ week: "2027-02-08", inProgress: true, minutes: { bike: 24 } });
      expect(brief.recent.at(-2)).not.toHaveProperty("inProgress");
      expect(brief.bookingsBeforeWeek).toEqual([{ date: "2027-02-12", sport: "swim", title: "Pool", minutes: 35 }]);
      expect(brief.previousWeek.recordedMinutes).toBe(24);
      expect(brief.previousWeek.unreportedBookings).toEqual([]);
      expect(brief.remainingMinutes).toBe(315);
      expect(raw).not.toContain(firstBookingId);
      return nextReply(20);
    });
  });

  const clarify = { message: "Check travel", followUp: "Do you have access to a pool?", proposal: null };
  const answerWeek = (s: Journal) => planningState(s, answerAction(s), s.available, example, "answer");

  it("DC-K4: a manual adjustment cannot displace an open question or draft with another standalone question", async () => {
    const state = walkthrough();
    const request = { athlete: example, state, action: "adjust" as const, mode: "manual" as const, question: "Review travel" };
    const ask = { seasonReview, ...clarify };
    await expect(consult(request, async () => ask)).resolves.toEqual(clarify);
    await expect(consult(request, async () => ({ ...ask, followUp: null }))).rejects.toThrow();
    const open = respond(example, state, "Check travel", clarify, "adjust");
    const draft = respond(example, state, "Review", { message: "Keep the schedule", proposal: state.accepted }, "adjust");
    for (const existing of [open, draft]) {
      await expect(consult({ ...request, state: existing }, async () => ask)).rejects.toThrow();
    }
  });

  it("held out: clarifying a ride's format can leave the approved week in place without a replacement", async () => {
    const state = walkthrough();
    const athlete = { ...example, history: [{ date: "2027-02-06", sport: "bike", minutes: 12, effort: 9 }] };
    const question = "Should Saturday change after that short, hard ride?";
    const followUp = "What did the recorded time include?";
    const reply = await consult({ athlete, state, action: "adjust", mode: "manual", question }, async () =>
      ({ seasonReview, message: "Check the duration.", followUp, proposal: null }));
    const asked = reload(respond(athlete, state, question, reply, "adjust"));
    const answer = "I recorded only the hard intervals, not the rest of the ride.";
    const action = answerAction(asked);
    const keep = await consult({ athlete, state: asked, action, mode: "answer", question: answer }, async (_, raw) => {
      expect(JSON.parse(raw)).toMatchObject({ last: athlete.history, openQuestion: { text: followUp }, answerToOpenQuestion: answer });
      return { seasonReview, decision: "keep", message: "Keep Saturday.", followUp: null, proposal: null };
    });
    const resolved = reload(respond(athlete, asked, answer, keep, action, undefined, "answer"));
    expect(resolved.question).toBeUndefined();
    expect(resolved).toMatchObject({ accepted: state.accepted, pending: null, decisions: [], answers: [{ text: followUp, answer }] });
  });

  it("DC-K4: a change to usual days replaces stale days on an open question, but a reminder edit does not", () => {
    const state = walkthrough();
    const asked = respond(example, state, "Next", clarify, "next", ["Wed", "Fri"]);
    const edit = (available: Journal["available"]) => reload(changePreferences(asked, { available, reminders: ["Outdoors"], delegated: [] }));
    expect(answerWeek(edit(state.available)).available).toEqual(["Wed", "Fri"]);
    expect(answerWeek(edit(["Mon", "Wed"])).available).toEqual(["Mon", "Wed"]);
  });

  it("DC-K4: the latest proposal for the same week supersedes the question's original days", async () => {
    const state = walkthrough();
    const asked = respond(example, state, "Next", clarify, "next", ["Wed", "Fri"]);
    const draft = reload(respond(example, asked, "Only Monday", { message: "Monday", proposal: {
      ...state.accepted!, sessions: [state.accepted!.sessions[0]!],
    } }, "next", ["Mon"]));
    const answer = await consult({ athlete: example, state: draft, action: answerAction(draft), mode: "answer",
      question: "No", available: draft.available }, async (_, raw) => {
      expect(JSON.parse(raw).availableDays).toEqual(["Mon"]);
      return { seasonReview, decision: "keep", message: "Monday", proposal: null, followUp: null };
    });
    expect(respond(example, draft, "No", answer, "adjust", undefined, "answer").pending).toEqual(draft.pending);
  });

  it("DC-K4: a sync keeps the stale proposal and the travel days attached to its open question", async () => {
    const state = walkthrough();
    state.available = ["Mon", "Wed", "Fri", "Sat"];
    const proposed = respond(example, state, "Travel", { ...clarify, proposal: {
      ...state.accepted!, sessions: [state.accepted!.sessions[0]!],
    } }, "next", ["Mon", "Wed"]);
    const synced = reload(refreshRecord(proposed, true));
    expect(synced.pending).toEqual(proposed.pending);
    expect(synced.draft?.stale).toBe(true);
    expect(answerWeek(synced).available).toEqual(["Mon", "Wed"]);
    const request = { athlete: example, state: synced, action: answerAction(synced), mode: "answer" as const,
      question: "Yes", available: state.available };
    await expect(consult(request, async () => ({ seasonReview, decision: "revise", message: explanation, followUp: null,
      proposal: { ...nextReply(20).proposal, week: { Mon: [], Wed: [], Fri: nextReply(20).proposal.week.Mon } } }))).rejects.toThrow();
    expect(synced.accepted).toEqual(state.accepted);
    expect(planningState(synced, "next").available).toEqual(state.available);
  });

  it("DC-K4: clarifies competing goals before a first plan, preserving the selected days and the approval decision", async () => {
    const athlete: Evidence = { ...example, goals: [
      { title: "Lakeside ride", date: "2027-06-20", sport: "bike", statedPriority: "B", eventRecord: { priority: "A" } },
    ] };
    const state: Journal = { ...walkthrough(), accepted: null };
    const question = "Which event should the block prioritise?";
    const request = { athlete, state, action: "plan" as const, mode: "manual" as const, question: "Plan my season", available: ["Thu" as const] };
    let calls = 0;
    const first = await consult(request, async () => {
      calls++;
      return { message: "Check priorities", followUp: question, proposal: null };
    });
    expect(calls).toBe(1);
    const asked = reload(respond(athlete, state, request.question, first, "plan", request.available));
    expect(asked.pending).toBeNull();
    expect(asked.available).toEqual(state.available);
    const action = answerAction(asked, athlete);
    const answer = "Treat it as a B event.";
    const reply = await consult({ athlete, state: asked, action, mode: "answer", question: answer, available: state.available },
      async (_, input) => {
        expect(JSON.parse(input)).toMatchObject({ availableDays: ["Thu"], openQuestion: { text: question }, answerToOpenQuestion: answer });
        return { decision: "revise", message: explanation, followUp: null, proposal: {
          milestones: [{ through: "2027-06-20", focus: "Ride", rationale: "Train through", outlook: { ...sampleOutlook, ...active } }],
          ...active, intent: [], restReason: "Recovery after travel", progression: "Steady", reassess: "Compare effort", week: { Thu: [] },
        } };
      });
    const draft = reload(respond(athlete, asked, answer, reply, action, state.available, "answer"));
    expect(draft.accepted).toBeNull();
    expect(draft.draft?.available).toEqual(["Thu"]);
    expect(draft.answers[0]).toMatchObject({ text: question, answer });
    expect(decide(draft, false).available).toEqual(state.available);
  });

  it("separates an upcoming weekend event from the next week and never treats a fitness deadline as a race", () => {
    const state = walkthrough();
    const race = { sport: "bike", date: "2027-02-07", title: "Gravel event" };
    const goal = { sport: "swim", date: race.date, title: "Swim steadily", targetOnly: true as const };
    const athlete: Evidence = { ...example, goals: [race, goal, ...example.goals] };
    const before = context(athlete, state);
    expect(before.eventsBeforeWeek).toEqual([race]);
    expect(before.goals).toEqual(example.goals);
    const prior = { week: "2027-02-01", plan: state.accepted!, results: [] };
    expect(context(athlete, { ...state, archive: [prior] }).previousWeek?.events).toEqual([race]);
    const completed = { ...race, completion: "marked complete" as const };
    const later = context({ ...example, asOf: state.week, recentEvents: [completed] }, { ...state, archive: [prior] });
    expect(later.previousWeek?.events).toEqual([completed]);
    expect(later.remainingMinutes).toBe(before.remainingMinutes);
  });

  it("DC-K4: asks before prescribing after a break and carries temporary availability into the answer only", async () => {
    const state = walkthrough();
    const athlete: Evidence = { ...example, live: true, asOf: "2027-03-03" };
    const request = { athlete, state, action: "next" as const, mode: "manual" as const,
      question: "Resume training", available: ["Thu" as const] };
    const ask = { message: "Check recent training.", followUp: "What did you do while away?", proposal: null };
    await expect(consult(request, async () => ({ seasonReview, ...ask, followUp: null }))).rejects.toThrow();
    expect(await consult({ ...request, action: "adjust" }, async () => ({ seasonReview, ...ask }))).toEqual(ask);
    const reply = await consult(request, async () => ({ seasonReview, ...ask }));
    const open = reload(respond(athlete, state, request.question, reply, "next", request.available));
    expect(open.pending).toBeNull();
    expect(open.accepted).toEqual(state.accepted);
    expect(open.archive).toHaveLength(0);
    const line = "I only walked.";
    const answer = await consult({ ...request, state: open, action: answerAction(open, athlete), mode: "answer",
      question: line, available: state.available }, async (_, raw) => {
      expect(JSON.parse(raw).availableDays).toEqual(["Thu"]);
      const plan = nextReply(15).proposal;
      return { seasonReview, decision: "revise", message: explanation, followUp: null, proposal: { ...plan, week: { Thu: plan.week.Mon } } };
    });
    const proposed = reload(respond(athlete, open, line, answer, "next", state.available, "answer"));
    expect(proposed.draft?.available).toEqual(["Thu"]);
    expect(proposed.answers[0]).not.toHaveProperty("available");
    expect(decide(proposed, false, athlete).available).toEqual(state.available);
  });

  it("DC-K4: resumes after a gap without approving empty past weeks or inventing missed sessions", async () => {
    const base = walkthrough();
    const athlete: Evidence = { ...example, live: true, asOf: "2027-03-03", history: [
      ...example.history, { date: "2027-02-22", sport: "swim", minutes: 33 },
      { date: "2027-03-02", sport: "bike", minutes: 36 },
    ] };
    const reply = await consult({ athlete, state: base, action: "next", mode: "manual", question: "Resume training" },
      async (_, raw, schema) => {
        const brief = JSON.parse(raw);
        expect(brief.weekStartingMonday).toBe("2027-03-01");
        expect(brief.previousWeek.week).toBe(base.week);
        expect(brief.previousWeek.sessions.every((s: { status: string }) => s.status === "unknown")).toBe(true);
        expect(brief.recent.at(-1).minutes).toEqual({ swim: 33 });
        expect(brief.remainingMinutes).toBe(324);
        expect(brief.availableDays).toEqual(["Thu", "Sat"]);
        expect(JSON.stringify(schema)).not.toContain('"Mon"');
        const plan = nextReply(25).proposal;
        return { seasonReview, message: explanation, followUp: null,
          proposal: { ...plan, week: { Thu: plan.week.Mon, Sat: [] } } };
      });
    const draft = reload(respond(athlete, base, "Resume training", reply, "next"));
    expect(draft.draft?.week).toBe("2027-03-01");
    expect(draft.accepted).toEqual(base.accepted);
    expect(draft.archive).toHaveLength(0);
    expect(planningState(draft, "adjust", undefined, athlete).week).toBe("2027-03-01");
    expect(decide(draft, false, athlete).accepted).toEqual(base.accepted);
    const resumed = decide(draft, true, athlete);
    expect(resumed.week).toBe("2027-03-01");
    expect(resumed.archive.map(w => w.week)).toEqual([base.week]);
    expect(resumed.accepted?.sessions.map(s => s.day)).toEqual(["Thu"]);
    expect(() => decide(draft, true, { ...athlete, asOf: "2027-03-08" })).toThrow();
  });

  it("DC-K4: approving early keeps today's prescription and skip separate until the local week rolls over", () => {
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-13" };
    const state = walkthrough();
    const ride = { ...state.accepted!.sessions[3]!, id: crypto.randomUUID() };
    state.regularDays = ["Mon", "Wed"];
    state.accepted = { ...state.accepted!, sessions: [ride] };
    const nextRide = { ...ride, id: crypto.randomUUID(), day: "Mon" as const };
    const future = { ...state.accepted, sessions: [nextRide] };
    const early = reload(decide({ ...state, pending: future,
      draft: { week: "2027-02-15", reason: "Next week", available: ["Mon"] } }, true, athlete));
    expect(thisWeeksApproval(early, athlete)?.plan.sessions).toEqual([ride]);
    expect(thisWeeksApproval(early, athlete)?.warning).toBeNull();
    expect(thisWeeksApproval(early, { ...athlete, absences: [{ from: athlete.asOf, until: athlete.asOf }] })?.warning).toBeTruthy();
    const skipped = reportSkip(athlete, early, ride.id, "Away");
    expect(skipped.skips).toEqual([{ sessionId: ride.id, reason: "Away" }]);
    expect(skipped.accepted?.sessions).toEqual([nextRide]);
    expect(thisWeeksApproval(skipped, { ...athlete, asOf: "2027-02-15" })).toBeUndefined();
    expect(thisWeeksApproval(skipped, { ...athlete, asOf: "2027-02-07" })).toBeUndefined();
  });

  it("DC-K4: this week's remaining workout moves without touching next week's draft or approval", () => {
    const athlete: Evidence = { ...example, live: true, asOf: "2027-02-09" };
    const state = walkthrough();
    const ride = { ...state.accepted!.sessions[3]!, id: crypto.randomUUID(), day: "Thu" as const };
    state.available = ["Wed", "Thu", "Sat"];
    state.regularDays = ["Wed", "Sat"];
    state.accepted = { ...state.accepted!, sessions: [ride] };
    const future = { ...state.accepted, sessions: [{ ...ride, id: crypto.randomUUID() }] };
    const drafted = { ...state, pending: future, draft: { week: "2027-02-15", reason: "Next week", available: ["Thu" as const] } };
    const approved = reload(decide(drafted, true, athlete));

    for (const [held, kept] of [
      [drafted, (s: Journal) => [s.pending, s.draft]],
      [approved, (s: Journal) => [s.accepted, s.week]],
    ] as const) {
      const days = moveDays(athlete, held, state.week, ride.id);
      expect(days).toContain("Sat");
      expect(days).not.toContain("Mon");
      const moved = reload(moveWorkout(athlete, held, ride.id, "2027-02-11", "Sat"));
      const plan = moved.week === state.week ? moved.accepted : moved.archive.at(-1)!.plan;
      expect(plan?.sessions).toEqual([{ ...ride, day: "Sat" }]);
      expect(kept(moved)).toEqual(kept(held));
      expect(moved.messages.at(-1)).toMatchObject({ role: "decision", week: state.week });
      // The ID and date name one workout of this week.
      expect(() => moveWorkout(athlete, held, ride.id, "2027-02-18", "Sat")).toThrow();
      expect(() => moveWorkout(athlete, held, future.sessions[0]!.id, "2027-02-11", "Sat")).toThrow();
      expect(moveDays(athlete, held, "2027-02-15", future.sessions[0]!.id)).toEqual([]);
      // Calendar limits hold as they do for any plan.
      const away = { ...athlete, absences: [{ from: "2027-02-13", until: "2027-02-13" }] };
      expect(moveDays(away, held, state.week, ride.id)).not.toContain("Sat");
      expect(moveDays({ ...athlete, asOf: "2027-02-12" }, held, state.week, ride.id)).toEqual([]);
      expect(moveDays(athlete, reportSkip({ ...athlete, asOf: "2027-02-11" }, held, ride.id, "Away"), state.week, ride.id)).toEqual([]);
    }
    // With nothing drafted ahead, the ordinary change of the week is the way.
    expect(moveDays(athlete, state, state.week, ride.id)).toEqual([]);
  });

  it("DC-K4: a new week stays separate through revision, decline and intervening results", async () => {
    const state = walkthrough();
    const first = state.accepted!.sessions[0]!;
    const result = { session: first, minutes: 24, effort: 9, feedback: "Stopped early", sets: [] };
    const proposed = await consult({ athlete: example, state, action: "next", question: "Review" }, async () => nextReply(35));
    const open = reload(respond(example, state, "Review", proposed, "next"));
    expect(open.week).toBe("2027-02-08");
    expect(open.archive).toEqual([]);
    expect(open.accepted).toEqual(state.accepted);
    const revised = await consult({ athlete: example, state: open, action: "adjust", question: "Shorter" }, async (_, input) => {
      expect(JSON.parse(input)).toMatchObject({ weekStartingMonday: "2027-02-15", proposedNotAccepted: { sessions: [{ minutes: 35 }] } });
      return { ...nextReply(20), proposal: { ...nextReply(20).proposal, changes: { refs: ["S1"], reason: "Shorten the effort." } } };
    });
    const review = respond(example, open, "Shorter", revised, "adjust");
    expect(review.draft?.week).toBe("2027-02-15");
    const declined = reload(decide(review, false));
    expect(declined.accepted).toEqual(state.accepted);
    expect(declined.decisions.map(d => d.outcome)).toEqual(["superseded", "declined"]);
    expect(context(example, declined).decisions[0]?.outcome).toBe("declined");
    const late = recordResult(review, result);
    expect(() => decide(late, true)).toThrow();
    expect(late.results).toEqual([result]);
    expect(late.archive).toHaveLength(0);
    const accepted = reload(decide(review, true));
    expect(accepted.week).toBe("2027-02-15");
    expect(accepted.accepted?.sessions[0]?.minutes).toBe(20);
    expect(accepted.archive[0]?.plan).toEqual(state.accepted);
    expect(() => decide(accepted, true)).toThrow();
  });

  it("distinguishes missing, skipped and short workouts and never debits them to next week", async () => {
    let state = walkthrough();
    const [first, strength] = state.accepted!.sessions;
    state = recordResult(state, { session: first!, minutes: 0, effort: null, feedback: "Travel", sets: [] });
    state = recordResult(state, { session: strength!, minutes: 17, effort: 8, feedback: "Cut it short",
      sets: [{ exercise: "Goblet squat", reps: 4, kg: 16 }] });
    const athlete = { ...example, bookings: [
      { date: "2027-02-10", minutes: 55, sport: "swim", title: "Pool" },
      { date: "2027-02-16", minutes: 30, sport: "swim", title: "Pool" },
    ] };
    const preview = planningState(state, "next");
    const ctx = context(athlete, preview);
    expect(ctx.previousWeek?.sessions.map(s => [s.status, s.actualMinutes])).toEqual([
      ["skipped", 0], ["completed", 17], ["unknown", null], ["unknown", null],
    ]);
    expect(ctx.previousWeek?.unreportedBookings).toEqual([athlete.bookings[0]]);
    expect(ctx.recent.at(-1)).toMatchObject({ minutes: null, strength: { logged: { "Goblet squat": [1, 4, 16] } } });
    expect(ctx.last.at(-1)).toMatchObject({ date: "2027-02-09", sets: state.results[1]?.sets });
    expect(ctx.remainingMinutes).toBe(330);
    const proposal = await consult({ athlete, state, action: "next", question: "Review" }, async () => nextReply(40));
    const next = decide(respond(athlete, state, "Review", proposal, "next"), true);
    expect(completed(next, next.accepted!.sessions[0]!)).toBeUndefined();
    expect(context(athlete, next).previousWeek).toEqual(ctx.previousWeek);
  });

  it("retains the reason for an earlier skipped workout and identifies which sport went unreported", () => {
    const state = walkthrough();
    const plan = state.accepted!;
    const skipped = { session: plan.sessions[3]!, minutes: 0, effort: null, feedback: "Away on business", sets: [] };
    state.archive = [{ week: "2027-01-25", plan, results: [skipped] }, { week: "2027-02-01", plan, results: [] }];
    const first = context(example, reload(state)).trends[0]!;
    expect(first.outcomes).toMatchObject([{ sport: "bike", status: "skipped", feedback: skipped.feedback }]);
    expect(first.unreported).toBe(3);
    expect(first.unreportedSessions.map(s => s.sport)).toEqual(["run", "strength", "run"]);
  });

  it("keeps the intended effort beside older results even when every workout lasted the prescribed time", () => {
    const trend = (purpose: string) => {
      const state = walkthrough();
      state.archive = ["2027-01-18", "2027-01-25", "2027-02-01"].map((week, i) => {
        const intent = i === 2 ? "Easy" : purpose;
        const session = { ...state.accepted!.sessions[0]!, sport: "swim" as const, title: "Swim",
          purpose: intent, steps: [intent === "Easy" ? "Relaxed lengths" : "Hard repeats with easy recoveries"] };
        delete session.stepMinutes;
        return { week, plan: { ...state.accepted!, sessions: [session] },
          results: [{ session, minutes: 40, effort: 8, feedback: "", sets: [] }] };
      });
      return context(example, reload(state)).trends;
    };
    const hard = trend("Intervals"), easy = trend("Easy");
    expect(hard.at(-1)).toEqual(easy.at(-1));
    expect(hard[0]?.outcomes[0]).toMatchObject({ effort: 8, planned: 40, minutes: 40,
      purpose: "Intervals", steps: ["Hard repeats with easy recoveries"] });
    expect(easy[0]?.outcomes[0]).toMatchObject({ effort: 8, purpose: "Easy", steps: ["Relaxed lengths"] });
  });

  it("keeps one-off travel out of the usual schedule and excludes an unavailable day at generation", async () => {
    const state = walkthrough();
    const available = state.available.filter(d => d !== "Sat");
    const proposal = await consult({ athlete: example, state, action: "next", available, question: "Away" }, async (_, data, schema) => {
      expect(JSON.parse(data).availableDays).toEqual(["Mon", "Tue", "Thu"]);
      expect(JSON.stringify(schema)).not.toContain('"Sat"');
      const output = nextReply(30);
      return { ...output, proposal: { ...output.proposal, week: { Mon: output.proposal.week.Mon, Tue: [], Thu: [] } } };
    });
    const open = respond(example, state, "Away", proposal, "next", available);
    expect(decide(open, false).available).toEqual(state.available);
    const accepted = decide(open, true);
    expect(accepted.available).toEqual(available);
    expect(planningState(accepted, "next").available).toEqual(state.available);
    const updated = changePreferences(accepted, { available: state.available, delegated: [], reminders: ["Prefer morning sessions"] });
    expect(updated.available).toEqual(available);
    expect(planningState(updated, "next").available).toEqual(state.available);
  });

  it("replays 29 weeks through two events, a plateau, a skipped week, travel and a held-out schedule change", async () => {
    const athlete: Evidence = { ...example, asOf: "2026-12-27", history: [],
      goals: [{ sport: "run", title: "First race", date: "2027-04-16" }, { sport: "bike", title: "Second race", date: "2027-07-09" }],
      weeklyLimit: 220, allowsDoubles: false,
      absences: [{ from: "2027-03-01", until: "2027-03-07" }],
      bookings: [{ date: "2027-06-03", title: "Reserved swim", sport: "swim", minutes: 35 }] };
    let state = walkthrough();
    state.week = "2026-12-28";
    state.available = [...days];
    const phases = ["2027-02-07", "2027-04-16", "2027-04-25", "2027-06-27", "2027-07-09"]
      .map((through, i) => ({ through, focus: `Phase ${i}`, rationale: `Goal ${i}` }));
    const after = { through: "2027-07-18", focus: "Recovery", rationale: "Check the outcome before rebuilding",
      outlook: { sports: [], checkpoint: "Reassess after rest" } };
    state.accepted = { ...state.accepted!, phases };
    const seenWeeks = new Set<string>();
    let previousTotal = 0;
    for (let i = 0; i < 29; i++) {
      const expected = new Date(Date.UTC(2026, 11, 28 + 7 * i)).toISOString().slice(0, 10);
      expect(state.week).toBe(expected);
      expect(state.accepted?.phases).toEqual(i === 28 ? [{ ...after, rationale: `Recovery ${after.rationale}` }] : phases.filter(p => p.through >= expected));
      expect(state.results).toEqual([]);
      expect(state.archive).toHaveLength(i);
      seenWeeks.add(state.week);
      if (expected === "2027-03-01") expect(state.accepted?.sessions).toEqual([]);
      if (expected === "2027-05-31") expect(state.accepted?.sessions.some(s => s.day === "Thu")).toBe(false);
      previousTotal = 0;
      for (const s of state.accepted!.sessions) {
        const skipped = i === 5 || (i === 18 && s.sport === "bike");
        const minutes = skipped ? 0 : i === 8 ? 12 : s.minutes;
        const effort = skipped ? null : i >= 10 && i <= 12 ? 8 : 4;
        state = recordResult(state, { session: s, minutes, effort, feedback: skipped ? "Away" : "", sets: [] });
        previousTotal += minutes;
      }
      if (i === 28) break;
      const model: Model = async (_, body) => {
        const data = JSON.parse(body);
        expect(data.problem, `unexpected repair in week ${i + 1}`).toBeUndefined();
        expect(data.previousWeek.recordedMinutes).toBe(previousTotal);
        expect(data.previousWeek.week).toBe(expected);
        expect(data.recorded).toEqual([]);
        expect(data.remainingMinutes).toBe(i === 21 ? 185 : 220);
        if (i === 15) expect(data.goals.map((g: { sport: string }) => g.sport)).toEqual(["bike"]);
        if (i === 27) {
          expect(data.goals).toEqual([]);
          expect(data.previousWeek.events).toEqual([athlete.goals[1]]);
          expect(data.approvedPhases).toBeUndefined();
        }
        if (i === 12) expect(data.last.filter((s: { effort: number }) => s.effort === 8)).toHaveLength(9);
        if (i === 12) expect(data.trends.slice(-3).map((t: { outcomes: { effort: number }[] }) =>
          t.outcomes.map(row => row.effort))).toEqual([[8, 8, 8], [8, 8, 8], [8, 8, 8]]);
        // Independent fixture response, not a production coaching rule or an assessment of model quality.
        const travel = i === 8;
        const week: Record<string, unknown[]> = travel ? {} : { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
        if (!travel) {
          if (i === 21) delete week.Thu;
          const work = (sport: Session["sport"], minutes: number) => [{ sport, minutes, purpose: "Test", steps: ["Easy"], stepMinutes: null }];
          week.Mon = work("run", 25);
          week.Tue = work("strength", 35);
          week.Sat = work("bike", i >= 10 && i <= 12 ? 40 : 65);
        }
        const horizon = i === 27 ? { milestones: [{ ...after, rationale: "Recovery",
          outlook: { ...after.outlook, paused: [], restReason: after.rationale } }] } : { milestones: null, revision: null };
        if (travel) return {
          seasonReview, message: { basedOn: [], why: "Travel takes the whole week.",
            tradeoff: "Keeping the break clear pauses running, cycling and strength rather than squeezing extra work around travel." },
          proposal: { ...horizon, week, intent: [], restReason: "Away all week.",
            paused: ["run", "bike", "strength"].map(sport => ({ sport, reason: "No available days." })),
            progression: "This planned week away interrupts the usual easy running, cycling and controlled strength work.",
            reassess: "Check availability before returning." },
        };
        return { ...(i !== 27 && { seasonReview }), message: explanation, proposal: { ...horizon, ...active,
          intent: ["run", "strength", "bike"],
          week, progression: `Block ${i}`, reassess: "Compare next effort" } };
      };
      const proposal = await consult({ athlete, state, action: "next", question: "Next" }, model);
      if (i === 8) {
        expect(proposal.message).toContain("pauses running");
        expect(proposal.proposal?.block).toContain("week away");
        expect(proposal.proposal?.sessions).toEqual([]);
      }
      const draft = reload(respond(athlete, state, "Next", proposal, "next"));
      expect(draft.week).toBe(expected);
      state = reload(decide(draft, true));
    }
    expect(seenWeeks.size).toBe(29);
    expect(state.week).toBe("2027-07-12");
  });
});

describe("durable recall", () => {
  it("keeps dated endurance history beyond the recent window, without inflating current training", () => {
    const older = { date: "2025-02-01", sport: "bike", minutes: 280, metres: 82000 };
    const past = { date: "2026-08-11", sport: "bike", minutes: 170, metres: 60000 };
    const heldOut = { date: "2026-09-01", sport: "swim", minutes: 61, metres: 2200 };
    const future = { date: "2027-02-10", sport: "bike", minutes: 400, metres: 120000 };
    const recent = Array.from({ length: 16 }, (_, i) => ({ date: `2027-01-${12 + i}`, sport: "bike", minutes: 35 }));
    const before = context({ ...example, history: recent }, walkthrough());
    const after = context({ ...example, history: [older, past, heldOut, ...recent, future] }, walkthrough());
    expect(after.pastEndurance).toEqual([older, past, heldOut]);
    expect(after.last).toEqual(before.last);
    expect(after.recent).toEqual(before.recent);
    expect(after.remainingMinutes).toEqual(before.remainingMinutes);
  });

  it.each(["strength", "hyrox"])("keeps the lead-in to identical recent %s results before the first approval", async sport => {
    const exercise = sport === "strength" ? "Front squat" : "Sled push";
    const weeks = ["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"];
    const historyFor = async (values: number[]) => {
      const sessions = weeks.map((date, i) => ({
        date, sport, minutes: 40, effort: 6, refs: [`private-${i}`],
        sets: [sport === "strength" ? { exercise, kg: values[i]!, reps: 5, rpe: 7 }
          : { exercise, seconds: values[i]!, metres: 25 }],
      }));
      const other = Array.from({ length: 16 }, (_, i) => ({
        date: `2027-01-${13 + i}`, minutes: 25, sport: "strength",
        sets: [{ exercise: "Bench press", reps: 5, kg: 55 }],
      }));
      const athlete: Evidence = { ...example, live: true, history: [...sessions, ...other],
        maxes: sport === "strength" ? [{ exercise, kg: 90, loadable: true }] : [] };
      const state = { ...walkthrough(), accepted: null };
      let brief = "";
      await consult({ athlete, state, action: "discuss", question: "What should change?" }, async (_, data) => {
        brief = data;
        return { message: "Review only" };
      });
      expect(brief).not.toContain("private-");
      const recent = JSON.parse(brief).last as Evidence["history"];
      return recent.flatMap(s => s.sets?.filter(set => set.exercise === exercise).map(set => set.kg ?? set.seconds) ?? []);
    };
    for (const values of [[35, 40, 45, 45], [55, 50, 45, 45]]) {
      expect(await historyFor(values)).toEqual(values);
    }
  });

  it("keeps comparable sessions across sports when a busy fortnight crowds out a less frequent sport", () => {
    const pool = [
      { date: "2027-01-05", sport: "swim", minutes: 30, metres: 1200, effort: 4 },
      { date: "2027-01-12", sport: "swim", minutes: 30, metres: 1350, effort: 6 },
    ];
    const recent = Array.from({ length: 15 }, (_, i) => ({
      date: `2027-01-${16 + i}`, sport: "bike", minutes: 45,
    }));
    const state = walkthrough();
    const athlete = { ...example, history: [...pool, ...recent] };
    const data = context(athlete, state);
    expect(data.last.filter(s => s.sport === "swim")).toEqual(pool);
    expect(data.last.filter(s => s.sport === "bike")).toHaveLength(14);
    const changed = context({ ...athlete, history: [pool[0]!, { ...pool[1]!, effort: 8 }, ...recent] }, state);
    expect(changed.last[1]?.effort).toBe(8);
    expect(changed.last.slice(2)).toEqual(data.last.slice(2));
  });

  it("preserves missing durations and older effort and distance without counting the same sport twice", () => {
    const history = [
      { date: "2027-01-04", sport: "row", minutes: null, metres: 800, effort: 7 },
      { date: "2027-01-05", sport: "row", minutes: 25, metres: 5200 },
      ...Array.from({ length: 16 }, (_, i) => ({ date: `2027-01-${12 + i}`, sport: "row", minutes: 30 })),
    ];
    const data = context({ ...example, history }, walkthrough());
    const week = data.recent.find(w => w.week === "2027-01-04");
    expect(week?.minutes).toEqual({ row: 25 });
    expect(week?.sessions).toEqual(history.slice(0, 2));
    expect(data.last).toHaveLength(14);
  });

  it("uses the open question to retrieve older evidence even when the answer is just yes", async () => {
    const older = { date: "2025-12-01", sport: "strength", minutes: 20, sets: [{ exercise: "Landmine press", reps: 6 }] };
    const athlete = { ...example, history: [older, ...example.history, ...Array.from({ length: 15 },
      () => ({ date: example.asOf, sport: "run", minutes: 20 }))] };
    const state = { ...walkthrough(), question: { action: "adjust" as const, week: walkthrough().week, text: "Is the landmine available?" } };
    await consult({ athlete, state, action: "adjust", mode: "answer", question: "Yes" }, async (_, raw) => {
      expect(JSON.parse(raw).earlier).toContainEqual(older);
      return { seasonReview, decision: "keep", message: "Keep the plan.", followUp: null, proposal: null };
    });
  });

  it("keeps the question with a saved reply and forgets only that answer, even when two replies were identical", () => {
    const pool = "Will you have pool access?", commute = "Can you cycle to work?";
    const reply = (state: Journal, followUp: string) => {
      const asked = respond(example, state, "Check", { message: "One detail", followUp, proposal: null });
      return respond(example, asked, "Yes", { message: "Understood", proposal: null }, "discuss", undefined, "answer");
    };
    const state = reply(reply(walkthrough(), pool), commute);
    const first = state.messages.findIndex(m => m.text === "Yes");
    const second = state.messages.findLastIndex(m => m.text === "Yes");
    const legacy = changePreferences({ ...state, reminders: ["Yes"] }, {
      available: state.available, delegated: [], reminders: [],
    });
    expect(context(example, legacy).recentAnswers).toEqual([]);
    const saved = reload(rememberMessage(rememberMessage(state, first, true), second, true));
    const [poolLine, commuteLine] = context(example, saved).standingInstructions;
    expect(poolLine).toContain(pool);
    expect(commuteLine).toContain(commute);
    const edited = changePreferences(saved, { available: state.available, delegated: [], reminders: [commuteLine!] });
    for (const next of [edited, rememberMessage(saved, first, false)]) {
      const data = context(example, reload(next), "pool access");
      expect(data.recentAnswers).toMatchObject([{ text: commute, answer: "Yes" }]);
      expect(data.standingInstructions).toEqual([commuteLine]);
      expect(JSON.stringify(data)).not.toContain(pool);
      expect(data.conversation.filter(m => m.text === "Yes")).toHaveLength(1);
      expect(rememberMessage(next, first, true).reminders).toContain(poolLine);
    }
  });

  it("recalls an older planning answer together with its question after unrelated follow-ups", () => {
    const prompt = "How long can you use the velodrome on Fridays?";
    let state = walkthrough();
    for (const text of [prompt, prompt, ...Array.from({ length: 7 }, (_, i) => `How was session ${i}?`)]) {
      state = respond(example, state, "Review", { message: "One detail", proposal: null, followUp: text }, "adjust");
      const answer = text !== prompt ? "Fine" : state.answers.length ? "45 minutes" : "30 minutes";
      state = respond(example, state, answer,
        { message: "Noted", proposal: null }, "adjust", undefined, "answer");
    }
    const query = "Plan my velodrome work";
    const data = context(example, reload(state), query);
    expect(data.recentAnswers).toHaveLength(4);
    expect(data.historicalAnswers).toMatchObject([{ text: prompt, answer: "45 minutes", week: state.week }]);
    const index = state.messages.findIndex(m => m.text === "45 minutes");
    const forgotten = rememberMessage(rememberMessage(state, index, true), index, false);
    const after = context(example, reload(forgotten), query);
    expect(after.historicalAnswers).toEqual([]);
    expect(JSON.stringify(after)).not.toContain("45 minutes");
  });

  it("DC-K4: keeps a bounded older discussion for generic questions, but not a withdrawn statement", () => {
    const preference = "The downstairs room has a rowing machine.";
    let state = respond(example, walkthrough(), preference, { message: "Noted", proposal: null });
    for (let i = 0; i < 7; i++)
      state = respond(example, state, `Other topic ${i}`, { message: "Noted", proposal: null });
    const brief = context(example, reload(state), "What should I consider?");
    expect(brief.earlierConversation?.some(m => m.text === preference)).toBe(true);
    expect(brief.earlierConversation!.length).toBeLessThanOrEqual(40);
    const index = state.messages.findIndex(m => m.text === preference);
    state = rememberMessage(rememberMessage(state, index, true), index, false);
    expect(JSON.stringify(context(example, reload(state), "What should I consider?"))).not.toContain(preference);
  });

  it("DC-K4: a later correction reaches planning with the restriction it lifts, however it is worded", () => {
    const restriction = "My bike is broken, so no rides for now.";
    const lifted = "The repair is complete. Outdoor sessions are fine again.";
    const chat = (state: Journal, line: string) => respond(example, state, line, { message: "Noted", proposal: null });
    let state = chat(chat(walkthrough(), restriction), lifted);
    for (let i = 0; i < 30; i++) state = chat(state, `Swim note ${i}`);
    const said = (rows: { text: string }[] | undefined) => rows!.map(m => m.text).filter(t => t === restriction || t === lifted);
    const brief = context(example, reload(state), "Plan my bike week");
    expect(said(brief.earlierConversation)).toEqual([restriction, lifted]);
    // Far enough back to leave the latest statements, it still travels with what recalls the restriction.
    for (let i = 30; i < 60; i++) state = chat(state, `Swim note ${i}`);
    expect(said(context(example, reload(state), "Plan my bike week").earlierConversation)).toEqual([restriction, lifted]);
  });

  it("DC-K4: a linked correction replaces the old statement however far apart they were said", async () => {
    const restriction = "My bike is broken, so no rides for now.";
    const lifted = "The repair is complete. Outdoor sessions are fine again.";
    const chat = (state: Journal, line: string, memory?: { lasting?: true; replaces?: number[] }) =>
      respond(example, state, line, { message: "Noted", proposal: null, ...(memory && { memory }) });
    // The restriction arrives with a plan request, so only its lasting mark keeps it within reach.
    let state = respond(example, walkthrough(), restriction,
      { message: "Draft", proposal: null, memory: { lasting: true } }, "adjust");
    const old = state.messages.findIndex(m => m.text === restriction);
    for (let i = 0; i < 60; i++) state = chat(state, `Swim note ${i}`);
    const standing = context(example, reload(state), "Plan my week");
    expect(standing.carriedStatements).toMatchObject([{ text: restriction, statement: `s${old}` }]);

    const request = { athlete: example, state, question: lifted, action: "discuss" as const };
    const reply = await consult(request, async instructions => {
      expect(instructions).toContain("In replaces");
      return { message: "Good to hear", followUp: null,
        memory: { lasting: true, replaces: [`s${old}`, "s9999", "elsewhere"] } };
    });
    expect(reply.memory).toEqual({ lasting: true, replaces: [old] });
    state = respond(example, state, lifted, reply);
    const current = state.messages.findIndex(m => m.text === lifted);
    for (let i = 60; i < 180; i++) state = chat(state, `Swim note ${i}`);
    const brief = context(example, reload(state), "Plan my week");
    expect(brief.carriedStatements).toMatchObject([
      { text: restriction, statement: `s${old}`, replacedBy: `s${current}` },
      { text: lifted, statement: `s${current}` },
    ]);
    expect(brief.carriedStatements![1]).not.toHaveProperty("replacedBy");
    expect(brief.carriedStatements!.map(m => m.status)).toEqual(["replaced", "current"]);

    // Forgetting the correction must not make the restriction current again.
    const forgotten = rememberMessage(rememberMessage(state, current, true), current, false);
    const after = JSON.stringify(context(example, reload(forgotten), "Plan my week"));
    expect(after).not.toContain(restriction);
    expect(after).not.toContain(lifted);

    const shown = browserSnapshot({ scope: "a".repeat(64), revision: "b".repeat(64), version: null, state,
      athlete: example } as never);
    expect(JSON.stringify(shown.state.messages)).not.toMatch(/"lasting"|"replaces"/);
    expect(shown.state.messages).toHaveLength(state.messages.length);
  });

  it("DC-K4 held out: a statement keeps its status when recalled, and an unsent reference replaces nothing", async () => {
    const rule = "No trail running on weekdays.";
    const passing = "Trail running felt odd on Sunday.";
    const chat = (state: Journal, line: string, memory?: { lasting?: true; replaces?: number[] }) =>
      respond(example, state, line, { message: "Noted", proposal: null, ...(memory && { memory }) });
    let state = chat(walkthrough(), "My old flat had no shower.");
    const unsent = state.messages.findIndex(m => m.role === "athlete");
    state = chat(state, rule, { lasting: true });
    state = chat(state, passing);
    for (let i = 0; i < 80; i++) state = chat(state, `Swim note ${i}`);
    const ask = context(example, reload(state), "Can I go trail running on Tuesday?");
    expect(ask.historicalStatements).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: rule, status: "current" }),
      expect.objectContaining({ text: passing, status: "historical" }),
    ]));

    const reply = await consult({ athlete: example, state, question: "Swam today.", action: "discuss" }, async (_, raw) => {
      expect(raw).not.toContain(`"s${unsent}"`);
      return { message: "Good", followUp: null, memory: { lasting: false, replaces: [`s${unsent}`] } };
    });
    expect(reply.memory).toBeUndefined();

    // A long chain of corrections brings only its ends.
    let chain = chat(walkthrough(), "Rides start at 6.", { lasting: true });
    for (let i = 7; i < 200; i++) chain = chat(chain, `Rides start at ${i}.`,
      { replaces: [chain.messages.findLastIndex(m => m.role === "athlete")] });
    for (let i = 0; i < 80; i++) chain = chat(chain, `Swim note ${i}`);
    expect(context(example, reload(chain), "Plan my week").carriedStatements!.map(m => m.text))
      .toEqual(["Rides start at 198.", "Rides start at 199."]);
  });

  it("DC-K4: a pinned statement can be replaced, and is no longer sent as an instruction", async () => {
    const pinned = "I can only use the gym on Sundays.";
    const typed = "Keep answers short.";
    const chat = (state: Journal, line: string) =>
      respond(example, state, line, { message: "Noted", proposal: null });
    let state = chat(walkthrough(), pinned);
    const old = state.messages.findIndex(m => m.text === pinned);
    state = rememberMessage(state, old, true, "2027-12-31");
    state = { ...state, reminders: [...state.reminders, typed] };
    for (let i = 0; i < 85; i++) state = chat(state, `Swim note ${i}`);
    expect(context(example, reload(state), "Plan my week")).toMatchObject({
      standingInstructions: [pinned, typed],
      carriedStatements: [{ statement: `s${old}`, status: "current" }],
    });

    const correction = "The gym is open to me every day now.";
    const reply = await consult({ athlete: example, state, question: correction, action: "discuss" },
      async () => ({ message: "Good", followUp: null, memory: { lasting: true, replaces: [`s${old}`] } }));
    state = respond(example, state, correction, reply);
    const current = state.messages.findIndex(m => m.text === correction);
    expect(context(example, reload(state), "Plan my week").standingInstructions).toEqual([typed]);

    const forgotten = rememberMessage(rememberMessage(state, current, true), current, false);
    expect(forgotten.reminders).toEqual([pinned, typed]);
    const brief = context(example, reload(forgotten), "Plan my week");
    expect(brief.standingInstructions).toEqual([typed]);
    expect(brief).not.toHaveProperty("instructionsValidThrough.0");
    expect(JSON.stringify(brief)).not.toContain(pinned);
    // Remembering it again says it still holds.
    expect(context(example, reload(rememberMessage(forgotten, old, true)), "Plan my week").standingInstructions)
      .toContain(pinned);
  });

  it("DC-K4: expired older instructions and their quoted accepted rationale stay out of generic recall", () => {
    const preference = "Use the community track this week.";
    let state = respond(example, walkthrough(), preference, { message: `Noted: ${preference}`, proposal: null });
    const index = state.messages.findIndex(m => m.text === preference);
    state = rememberMessage(state, index, true, "2027-01-01");
    state.decisions.push({ week: state.week, outcome: "accepted", proposal: state.accepted!, reason: `Noted: ${preference}` });
    for (let i = 0; i < 16; i++)
      state = respond(example, state, `Different sport ${i}`, { message: "Noted", proposal: null });
    state = expireReminders(state, "2027-01-02");
    expect(JSON.stringify(context(example, reload(state), "What should I consider?"))).not.toContain(preference);
  });

  it("DC-K4: withdrawing a newer accepted rationale does not restore an older one for that week", () => {
    let state = walkthrough();
    const proposal = state.accepted!;
    state = respond(example, state, "Use the court", { message: "New choice", proposal: null });
    state = rememberMessage(state, state.messages.findIndex(m => m.text === "Use the court"), false);
    state.decisions = [
      { week: state.week, outcome: "accepted", proposal, reason: "Old choice" },
      { week: state.week, outcome: "accepted", proposal, reason: "New choice" },
      ...["2027-01-18", "2027-01-25", "2027-02-01"].map(week =>
        ({ week, outcome: "accepted" as const, proposal, reason: "Later choice" })),
    ];
    expect(context(example, state, "What should I consider?").earlierAcceptedDecisions).toBeUndefined();
  });

  it("DC-K4: retains older accepted decisions without restoring a later replacement or declined change", () => {
    const state = walkthrough();
    const proposal = state.accepted!;
    const decisions = [
      { week: "2027-01-04", proposal, outcome: "accepted" as const, reason: "Earlier decision" },
      { week: "2027-01-11", proposal, outcome: "accepted" as const, reason: "Replaced decision" },
      { week: "2027-01-18", proposal, outcome: "declined" as const, reason: "Declined change" },
      { week: "2027-01-11", proposal, outcome: "accepted" as const, reason: "Replacement" },
      { week: "2027-01-25", proposal, outcome: "accepted" as const, reason: "Later decision" },
      { week: "2027-02-01", proposal, outcome: "accepted" as const, reason: "Latest decision" },
    ];
    const data = context(example, { ...state, decisions }, "What should I consider?");
    expect(data.earlierAcceptedDecisions).toEqual([{ week: "2027-01-04", reason: "Earlier decision" }]);
  });

  it("held out: retrieves older athlete words about returning sports and the latest answer, not a declined change", async () => {
    const athlete = { ...example, goals: [...example.goals, { title: "Velodrome", sport: "bike", date: null }] };
    const statement = "I handle a run after a ride better than the reverse.";
    const prompt = "How much velodrome access do you have?";
    let state = respond(athlete, walkthrough(), statement, { message: "Noted", proposal: null });
    const change = "Replace every ride with a run.";
    state = decide(respond(athlete, state, change, { message: "Change", proposal: state.accepted }, "adjust"), false);
    for (const [i, answer] of ["One hour", "Half an hour", ...Array.from({ length: 8 }, () => "Fine")].entries()) {
      const followUp = i < 2 ? prompt : `How was run ${i}?`;
      state = respond(athlete, state, "Review", { message: "Check", proposal: null, followUp }, "adjust");
      state = respond(athlete, state, answer, { message: "Noted", proposal: null }, "adjust", undefined, "answer");
      state = respond(athlete, state, `Run number ${i}`, { message: "Noted", proposal: null });
    }
    const read = async (s: Journal, mode: "manual" | "automatic") => {
      let input = "";
      await consult({ athlete: { ...athlete, live: true, asOf: "2027-02-15" }, state: { ...reload(s), reviewDue: true },
        question: "Plan next week", action: "next", mode },
        async (_, raw) => {
          input = raw;
          return { ...nextReply(30), followUp: null, ...(mode === "automatic" && { decision: "revise" }) };
        });
      expect(input).not.toContain(change);
      expect(input).not.toContain("One hour");
      return JSON.parse(input);
    };
    const index = state.messages.findIndex(m => m.text === "Half an hour");
    const forget = (s: Journal, i: number) => rememberMessage(rememberMessage(s, i, true), i, false);
    for (const mode of ["manual", "automatic"] as const) {
      const brief = await read(state, mode);
      expect(brief.historicalStatements).toHaveLength(3);
      expect(brief.historicalStatements[0]).toMatchObject({ week: state.week, text: statement });
      expect(brief.historicalAnswers).toHaveLength(3);
      expect(brief.historicalAnswers[0]).toMatchObject({ week: state.week, text: prompt, answer: "Half an hour" });
      const removed = JSON.stringify(await read(forget(forget(state, index), 0), mode));
      expect(removed).not.toContain(statement);
      expect(removed).not.toContain("Half an hour");
    }
  });

  it("DC-K4: a fresh answer can repeat a forgotten one without restoring the old exchange", () => {
    const prompt = "Which facility?";
    const answer = (state: Journal, message: string) => {
      const asked = respond(example, state, "Access", { message: "Check first", followUp: prompt, proposal: null });
      return respond(example, asked, "Outdoor track", { message, proposal: null }, "discuss", undefined, "answer");
    };
    const first = answer(walkthrough(), "Old advice");
    const i = first.messages.findIndex(m => m.text === "Outdoor track");
    const removed = reload(rememberMessage(rememberMessage(first, i, true), i, false));
    expect(context(example, removed).recentAnswers).toEqual([]);
    const fresh = reload(answer(removed, "New advice"));
    const latest = fresh.messages.findLastIndex(m => m.text === "Outdoor track");
    for (const state of [fresh, reload(rememberMessage(fresh, latest, true))]) {
      const brief = context(example, state, prompt);
      expect(brief.recentAnswers).toMatchObject([{ text: prompt, answer: "Outdoor track" }]);
      expect(brief.conversation.filter(m => m.text === "Outdoor track")).toHaveLength(1);
      expect(brief.conversation.some(m => m.text === "New advice")).toBe(true);
      expect(JSON.stringify(brief)).not.toContain("Old advice");
      expect(state.messages[i]?.withdrawn).toBe(true);
    }
    const legacy = reload(fresh);
    legacy.answers.unshift({ week: "2027-01-11", action: "discuss", text: "Any equipment?", answer: "None" });
    expect(context(example, legacy).recentAnswers.map(a => a.answer)).toEqual(["None", "Outdoor track"]);
    const ambiguous = reload(fresh);
    ambiguous.answers.pop();
    expect(context(example, ambiguous).recentAnswers).toEqual([]);
    expect(JSON.stringify(context(example, ambiguous))).not.toContain("Outdoor track");
  });

  it("does not restore an earlier answer through recent chat after its correction is withdrawn", () => {
    let state = walkthrough();
    for (const answer of ["Velodrome", "Outdoor track"]) {
      const asked = respond(example, state, "Access", { message: "Check first", followUp: "Which facility?", proposal: null });
      state = respond(example, asked, answer, { message: `Noted: ${answer}`, proposal: null }, "discuss", undefined, "answer");
    }
    const i = state.messages.findIndex(m => m.text === "Outdoor track");
    const next = reload(rememberMessage(rememberMessage(state, i, true), i, false));
    expect(JSON.stringify(context(example, next, "Which facility?"))).not.toMatch(/Velodrome|Outdoor track/);
    expect(next.answers).toHaveLength(2);
  });

  it("recalls a relevant older discussion and exercise but not a withdrawn instruction or a discarded proposal", () => {
    const old = "I use the red hills route for gravel climbs.";
    const corrected = "Use the canal path instead.";
    const chat = (state: Journal, line: string) => respond(example, state, line, { message: `Discussed ${line}`, proposal: null });
    let state = chat(walkthrough(), old);
    state = rememberMessage(state, 0, true);
    state = chat(state, "My gravel bike has a small chainring.");
    state = decide(respond(example, state, "Gravel tempo request", { message: "Trial", proposal: state.accepted }), false);
    for (let i = 0; i < 10; i++) state = chat(state, `Unrelated ${i}`);
    const changed = changePreferences(state, { available: state.available, reminders: [corrected], delegated: [] });
    const athlete = { ...example, history: [
      { date: "2026-03-04", sport: "strength", minutes: 36, sets: [{ exercise: "Zercher squat", reps: 3, kg: 40 }] },
      ...Array.from({ length: 20 }, () => example.history[0]!), ...example.history,
    ] };
    const data = context(athlete, reload(changed), "Gravel climbs and Zercher history");
    expect(data.historicalStatements.map(m => m.text)).toEqual(["My gravel bike has a small chainring."]);
    expect(data.standingInstructions).toEqual([corrected]);
    expect(JSON.stringify(data)).not.toContain(old);
    expect(data.earlier[0]?.sets?.[0]?.exercise).toBe("Zercher squat");
    expect(data.decisions[0]?.outcome).toBe("declined");
  });

  it("retains a correction made while adjusting a week without reviving a declined request or requiring a keyword", () => {
    const correction = "Monday was short because my bike had a flat tyre.";
    const discarded = "Replace Friday with hill repeats.";
    const base = walkthrough();
    const adjusted = decide(respond(example, base, correction, { message: `Maintain the block. ${correction}`, proposal: base.accepted }, "adjust"), true);
    const index = adjusted.messages.findIndex(m => m.text === correction);
    let state = decide(respond(example, adjusted, discarded, { message: "A different session", proposal: base.accepted }, "adjust"), false);
    for (let i = 0; i < 9; i++) state = respond(example, state, `Topic ${i}`, { message: "Discussed", proposal: null });
    const next = (s: Journal) => context(example, planningState(reload(s), "next"), "Plan my next week");
    const data = next(state);
    expect(data.conversation.some(m => m.text === correction)).toBe(false);
    expect(JSON.stringify(data)).toContain(correction);
    expect(JSON.stringify(data)).not.toContain(discarded);
    const forgotten = rememberMessage(rememberMessage(state, index, true), index, false);
    expect(JSON.stringify(next(forgotten))).not.toContain(correction);
    expect(next(forgotten).decisions).toMatchObject([{ outcome: "accepted" }, { outcome: "declined", reason: "A different session" }]);
    expect(forgotten.decisions).toEqual(state.decisions);
  });

  describe("automatic review and follow-up", () => {
    it("DC-K4: offers review for a conflicting booking without claiming new results or revising past work", async () => {
      const state = walkthrough();
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10", allowsDoubles: false,
        bookings: [{ date: "2027-02-11", sport: "swim", title: "Pool", minutes: 35 }] };
      expect(reviewReady(state, athlete)).toBe(true);
      expect(reviewReady(state, { ...athlete, allowsDoubles: true })).toBe(false);
      expect(reviewReady(state, { ...athlete, asOf: "2027-02-12" })).toBe(false);
      expect(reviewReady({ ...state, pending: state.accepted }, athlete)).toBe(false);
      expect(state.reviewDue).toBeUndefined();
      const request = { athlete, state, action: reviewAction(state, athlete), mode: "automatic" as const, question: "Review" };
      const ask = await consult(request, async () => ({
        seasonReview, decision: "ask", message: "Check the booking", followUp: "Can you move the run?", proposal: null,
      }));
      const asked = reload(respond(athlete, state, request.question, ask, request.action, undefined, "automatic"));
      expect(reviewReady(asked, athlete)).toBe(false);
      expect(asked.accepted).toEqual(state.accepted);
    });

    it("DC-K4: a changed limit can require reviewing the season even if the remaining week fits", () => {
      const state = walkthrough();
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10", weeklyLimit: 180 };
      expect(remainingConflict(athlete, state, state.accepted!)).toBeNull();
      expect(reviewReady(state, athlete)).toBe(true);
      expect(reviewReady(state, { ...athlete, weeklyLimit: 195 })).toBe(false);
      expect(reviewReady(state, { ...athlete, asOf: "2027-03-08" })).toBe(false);
    });

    it("DC-K4: keeps a week only if the remaining work still fits the athlete's days and session limits", async () => {
      const state = { ...reload(walkthrough()), reviewDue: true };
      // Isolate the remaining 30-minute run from a longer future phase target.
      state.accepted!.phases[0]!.outlook!.sports[0] = { ...sampleOutlook.sports[0]!, minutes: 60, longestMinutes: 30 };
      const original = reload(state);
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10" };
      const review = (changes: Partial<Evidence>) => consult({
        state, athlete: { ...athlete, ...changes }, action: "adjust", mode: "automatic", question: "Review",
      }, async () => ({ seasonReview, decision: "keep", message: "Stay with the plan", proposal: null, followUp: null }));
      const away = { from: "2027-02-13", until: "2027-02-14" };
      await expect(review({ absences: [{ ...away, modality: "swim" }] })).resolves.toMatchObject({ proposal: null });
      await expect(review({ absences: [{ ...away, modality: "bike" }] })).rejects.toThrow();
      await expect(review({ limits: [{ modality: "run", maxMinutes: 30 }] })).resolves.toMatchObject({ proposal: null });
      await expect(review({ limits: [{ modality: "run", maxMinutes: 29 }] })).rejects.toThrow();
      const bookings = [{ date: "2027-02-11", sport: "swim", title: "Pool", minutes: 25 }];
      await expect(review({ bookings, allowsDoubles: true })).resolves.toMatchObject({ proposal: null });
      await expect(review({ bookings, allowsDoubles: false })).rejects.toThrow();
      expect(state.accepted).toEqual(original.accepted);
    });

    it("DC-K4: reviews a limit covering future training, not a one-off change, without displacing approved work", () => {
      const state = walkthrough();
      const original = reload(state);
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10" };
      const cap = { modality: "run", maxMinutes: 30 };
      expect(remainingConflict({ ...athlete, limits: [cap] }, state, state.accepted!)).toBeNull();
      expect(reviewReady(state, { ...athlete, limits: [cap] })).toBe(true);
      expect(reviewReady(state, { ...athlete, limits: [{ ...cap, from: "2027-02-15" }] })).toBe(true);
      expect(reviewReady(state, { ...athlete, limits: [{ ...cap, until: "2027-02-14" }] })).toBe(false);
      expect(reviewReady(state, { ...athlete, limits: [{ ...cap, maxMinutes: 40 }] })).toBe(false);
      expect(state).toEqual(original);
    });

    it("DC-K4: asks or proposes when there is no week to keep, including after clarification", async () => {
      const athlete = { ...example, live: true as const, asOf: "2027-02-17" };
      const state = { ...walkthrough(), reviewDue: true };
      const automatic = { athlete, state, action: reviewAction(state, athlete), mode: "automatic" as const, question: "Review" };
      const keep = async () => ({ seasonReview, decision: "keep", message: "Keep it", proposal: null, followUp: null });
      await expect(consult(automatic, keep)).rejects.toThrow();
      const ask = await consult(automatic, async () => ({
        seasonReview, decision: "ask", message: "Check availability", followUp: "Can you ride?", proposal: null,
      }));
      const asked = reload(respond(athlete, state, "Review", ask, automatic.action, undefined, "automatic"));
      const answer = { athlete, state: asked, action: answerAction(asked, athlete), mode: "answer" as const, question: "Yes" };
      await expect(consult(answer, keep)).rejects.toThrow();
      expect(asked.accepted).toEqual(state.accepted);
      expect(asked.pending).toBeNull();
    });

    it("keeps the intent of elapsed workouts separate from remaining work until a result is matched", () => {
      const state = walkthrough();
      const athlete = { ...example, live: true as const, asOf: "2027-02-11" };
      const data = context(athlete, state);
      expect(data.accepted?.sessions.map(s => s.day)).toEqual(["Thu", "Sat"]);
      expect(data.elapsedWithoutConfirmedResult).toEqual(state.accepted!.sessions.slice(0, 2));
      expect(data.confirmedResults).toEqual([]);
      expect(data.remainingMinutes).toBe(athlete.weeklyLimit);
    });

    it("DC-K4: can remove remaining work after a logged overrun but cannot add another minute", async () => {
      const state = { ...walkthrough(), reviewDue: true };
      state.accepted!.phases[0]!.outlook = { ...sampleOutlook, sports: sampleOutlook.sports.filter(s => s.sport !== "bike") };
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-10", weeklyLimit: 120,
        history: [{ date: "2027-02-08", sport: "bike", minutes: 125 }] };
      const request = { athlete, state, action: "adjust" as const, mode: "automatic" as const, question: "Review" };
      const response = (extra: boolean) => ({
        seasonReview, decision: "revise", followUp: null, message: explanation,
        proposal: { ...active, changes: { refs: ["S3", "S4"], reason: "The logged time already exceeds the limit." },
          intent: extra ? ["run"] : [], revision: null, milestones: null, progression: "Hold", reassess: "Review next week", week: {
          Thu: extra ? nextReply(1).proposal.week.Mon : [], Sat: [],
        } },
      });
      const answer = await consult(request, async () => response(false));
      await expect(consult(request, async () => ({
        seasonReview, decision: "keep", message: "No change", followUp: null, proposal: null,
      }))).rejects.toThrow();
      const draft = reload(respond(athlete, state, "Review", answer, "adjust", undefined, "automatic"));
      expect(draft.pending?.sessions.map(s => s.day)).toEqual(["Mon", "Tue"]);
      expect(total(athlete, draft, draft.pending!).minutes).toBe(125);
      expect(draft.accepted).toEqual(state.accepted);
      expect(context(athlete, state).remainingMinutes).toBe(0);
      await expect(consult(request, async () => response(true))).rejects.toThrow();
      const booked = { ...athlete, bookings: [{ date: "2027-02-12", sport: "swim", title: "Swim", minutes: 30 }] };
      await expect(consult({ ...request, athlete: booked }, async () => response(false))).rejects.toThrow();
    });

    it("answers a discussion without switching into planning or discarding a separate next-week proposal", async () => {
      const base = walkthrough();
      const next = await consult({ athlete: example, state: base, action: "next", question: "Plan next week" }, async () => nextReply(35));
      const draft = respond(example, base, "Plan next week", next, "next");
      const asked = reload(respond(example, draft, "Where can I ride?", {
        message: "Choose by surface.", proposal: null, followUp: "Is the path paved?",
      }, "discuss"));
      const action = answerAction(asked);
      expect(action).toBe("discuss");
      const reply = await consult({ athlete: example, state: asked, action, mode: "answer", question: "Yes" }, async (_, raw) => {
        expect(JSON.parse(raw).weekStartingMonday).toBe(base.week);
        return { message: "Use the path.", followUp: null };
      });
      const resolved = reload(respond(example, asked, "Yes", reply, action, undefined, "answer"));
      expect(resolved.question).toBeUndefined();
      expect(resolved.pending).toEqual(draft.pending);
      expect(resolved.draft).toEqual(draft.draft);
      expect(resolved.decisions).toEqual(draft.decisions);
      expect(resolved.accepted).toEqual(base.accepted);
    });

    it("DC-K4: a follow-up sees the proposed week and a keep answer neither approves nor deletes it", async () => {
      const state = walkthrough();
      const available = state.available.filter(day => day !== "Sat");
      const proposed = await consult({ athlete: example, state, action: "next", available, question: "Away this weekend" }, async () => {
        const draft = nextReply(30);
        return { ...draft, followUp: null,
          proposal: { ...draft.proposal, week: { Mon: draft.proposal.week.Mon, Tue: [], Thu: [] } } };
      });
      // Older journals can still hold a question alongside a proposed week.
      const asked = reload(respond(example, state, "Away this weekend", { ...proposed, followUp: "Is Thursday still available?" }, "next", available));
      const action = answerAction(asked);
      const reply = await consult({ athlete: example, state: asked, action, mode: "answer", question: "Yes" }, async (_, body) => {
        const brief = JSON.parse(body);
        expect(brief.availableDays).toEqual(available);
        expect(brief.proposedNotAccepted.sessions[0].minutes).toBe(30);
        expect(brief.weekStartingMonday).toBe(asked.draft!.week);
        return { seasonReview, decision: "keep", message: "Keep the proposed week.", proposal: null, followUp: null };
      });
      const answered = reload(respond(example, asked, "Yes", reply, action, undefined, "answer"));
      expect(answered.pending).toEqual(asked.pending);
      expect(answered.accepted).toEqual(state.accepted);
      expect(decide(answered, true).week).toBe(asked.draft!.week);
    });

    it("stops sending a remembered answer when it is corrected in preferences or forgotten in chat", () => {
      const line = "Keep Wednesdays free for travel.";
      const asked = respond(example, walkthrough(), "Review", {
        message: "Check availability", followUp: "When are you away?", proposal: null,
      }, "discuss");
      const answered = respond(example, asked, line, { message: "Understood", proposal: null }, "adjust", undefined, "answer");
      const index = answered.messages.findIndex(m => m.text === line);
      const saved = rememberMessage(answered, index, true);
      expect(context(example, saved).recentAnswers[0]?.answer).toBe(line);
      const corrected = changePreferences(saved, {
        available: saved.available, delegated: saved.delegated, reminders: ["Keep Fridays free instead."],
      });
      for (const next of [corrected, rememberMessage(saved, index, false)]) {
        expect(JSON.stringify(context(example, reload(next), "Travel on Wednesdays"))).not.toContain(line);
      }
    });

    it("persists an open decision through reload and uses an explicit answer to propose, not approve, a change", async () => {
      const base = walkthrough();
      let state = recordResult(base, { session: base.accepted!.sessions[0]!, minutes: 18, effort: 9, feedback: "Stopped", sets: [] });
      const question = "How did the next easy effort feel?";
      const request = { athlete: example, state, action: reviewAction(state), mode: "automatic" as const, question: "Review" };
      const output = await consult(request, async (_, raw) => {
        expect(JSON.parse(raw).recorded[0]).toMatchObject({ minutes: 18, effort: 9 });
        return { seasonReview, decision: "ask", message: "Hold for now", followUp: question, proposal: null };
      });
      state = reload(respond(example, state, "Review", output, request.action, undefined, "automatic"));
      expect(state.question?.text).toBe(question);
      expect(state.messages.map(m => m.role)).toEqual(["coach"]);
      expect(state.accepted).toEqual(base.accepted);
      expect(() => respond(example, state, "Review", output, request.action, undefined, "automatic")).toThrow();
      const line = "Still unusually hard";
      const action = answerAction(state);
      const revision = await consult({ athlete: example, state, question: line, action, mode: "answer" }, async (_, raw) => {
        expect(JSON.parse(raw)).toMatchObject({ openQuestion: { text: question }, answerToOpenQuestion: line });
        return { seasonReview, decision: "revise", message: explanation, followUp: null, proposal: {
          ...active, changes: { refs: ["S2", "S3", "S4"], reason: "Leave just one short easy effort." },
          intent: ["run"], revision: null, milestones: null, progression: "Hold", reassess: "Compare next effort",
          week: { Mon: [], Tue: [], Thu: [{ sport: "run", purpose: "Easy", minutes: 15, steps: ["Walk as needed"], stepMinutes: null }], Sat: [] },
        } };
      });
      state = reload(respond(example, state, line, revision, action, undefined, "answer"));
      expect(state.question).toBeUndefined();
      expect(context(example, state).recentAnswers).toMatchObject([{ text: question, answer: line }]);
      expect(state.pending?.sessions.map(s => s.minutes)).toEqual([40, 15]);
      expect(state.pending?.phases).toEqual(base.accepted?.phases);
      expect(state.accepted).toEqual(base.accepted);
      expect(decide(state, false).results[0]?.minutes).toBe(18);
    });

    it("reviews the next week only when every planned result is known and keeps the log on failure", async () => {
      let state = walkthrough();
      for (const session of state.accepted!.sessions) {
        expect(reviewAction(state)).toBe("adjust");
        state = recordResult(state, { session, minutes: 0, effort: null, feedback: "Away", sets: [] });
      }
      expect(reviewAction(state)).toBe("next");
      await expect(consult({ athlete: example, state, action: "next", mode: "automatic", question: "Review" },
        async () => { throw Error("offline"); })).rejects.toThrow("offline");
      expect(reload(state).results).toHaveLength(4);
      expect(state.reviewDue).toBe(true);
      expect(state.pending).toBeNull();
    });

    it.each(["ask", "revise"])("refuses a %s verdict without the matching action", async decision => {
      const state = { ...walkthrough(), reviewDue: true };
      await expect(consult({ athlete: example, state, action: "adjust", mode: "automatic", question: "Review" },
        async () => ({ seasonReview, decision, message: "Incomplete", followUp: null, proposal: null }))).rejects.toThrow();
    });

    it("reserves newly observed training once, invalidates stale proposals and does not assume a completion link", () => {
      const athlete: Evidence = { ...example, live: true, asOf: "2027-02-08",
        history: [...example.history, { date: "2027-02-08", sport: "run", minutes: 23 }] };
      const initial = walkthrough();
      const draft = respond(example, initial, "Plan", { message: "Draft", proposal: initial.accepted });
      const changed = refreshRecord(draft, true);
      expect(changed.pending).toEqual(draft.pending);
      expect(changed.draft?.stale).toBe(true);
      expect(changed.reviewDue).toBe(true);
      expect(changed.results).toEqual([]);
      expect(context(athlete, changed).remainingMinutes).toBe(337);
      // The 23 logged minutes count once, and the unconfirmed planned run keeps its 40.
      expect(total(athlete, changed, changed.accepted!).minutes).toBe(218);
      expect(context(athlete, planningState(changed, "next")).previousWeek?.recordedMinutes).toBe(23);
      expect(reviewAction(changed, { ...athlete, asOf: "2027-02-15" })).toBe("next");
    });
  });
});
