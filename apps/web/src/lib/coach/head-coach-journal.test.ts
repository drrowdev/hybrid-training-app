import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { consult, context } from "../../../../coach/src/head-coach";
import { example, walkthrough } from "../../../../coach/src/sample";
import { browserSnapshot, changeWorkout, InterruptedConsultation, liveSnapshot, updateProposal, workoutTargets, type Command } from "../../../../coach/src/live";
import { WorkoutChangeRejected } from "../../../../coach/src/proposal-edit";
import { answerAction, changedGoals, PlanningBlocked, reviewReady, sessionDate } from "../../../../coach/src/training";
import { CoachingDisabled, handleJournal, JournalConflict, snapshot, standingOf } from "./head-coach-journal";
import { liveRecord } from "./head-coach-live";
import { forecastBinding, trialBinding, TrialLimit } from "./head-coach-trial";

const record = liveRecord(example, "fixture", true);
type Storage = Parameters<typeof handleJournal>[0];
function fixture() {
  const state = walkthrough();
  state.pending = state.accepted;
  state.draft = { week: state.week, available: state.available, reason: "Change the plan" };
  let row: { version: string; definition: Parameters<Storage["replace"]>[1] } = { version: randomUUID(),
    definition: { state, basis: record.basis, training: record.training, standing: standingOf(record.athlete), asOf: example.asOf } };
  const store: Storage = {
    async read() { return structuredClone(row); },
    async replace(version, definition) {
      if (version !== row.version) throw new JournalConflict();
      row = { version: randomUUID(), definition };
      return row;
    },
  };
  const submit = (command: Command) => ({ version: row.version, revision: record.revision, command });
  return { store, submit, state };
}

describe("profile continuity", () => {
  it("DC-K4: moves this week's workout beside next week's draft, but not one with an open or started log", async () => {
    const { store, state, submit } = fixture();
    const now = { ...record, athlete: { ...record.athlete, asOf: "2027-02-09" } };
    const open = state.accepted!.sessions.find(s => sessionDate(state.week, s.day) >= now.athlete.asOf)!;
    open.id = randomUUID();
    state.draft = { week: "2027-02-15", available: state.available, reason: "Next week" };
    const day = state.available.find(d => d !== open.day && sessionDate(state.week, d) >= now.athlete.asOf)!;
    state.accepted!.sessions = [open];
    const saved = (await store.read())!;
    await store.replace(saved.version, { ...saved.definition, state });
    const move: Command = { kind: "move", sessionId: open.id, date: sessionDate(state.week, open.day), day };
    const send = (data: typeof record) => handleJournal(store, data, submit(move), vi.fn(), Date.now());
    for (const held of [{ activeWorkouts: [open.id] }, { startedWorkouts: [open.id] }])
      await expect(send({ ...now, ...held })).rejects.toThrow(JournalConflict);
    const moved = await send(now);
    expect(moved.state.accepted?.sessions[0]?.day).toBe(day);
    expect(moved.state.pending).toEqual(state.pending);
  });

  it.each(["approved", "pending"] as const)("DC-K4: changes or removes one of this week's workouts while next week is %s", async status => {
    const { store, state, submit } = fixture();
    const now = { ...record, athlete: { ...record.athlete, asOf: state.week } };
    const plan = { ...state.accepted!, sessions: state.accepted!.sessions.map(s => ({ ...s, id: randomUUID() })) };
    const future = { ...plan, sessions: plan.sessions.map(s => ({ ...s, id: randomUUID(), title: `Later ${s.title}` })) };
    const week = state.week, nextWeek = new Date(Date.parse(week) + 7 * 86_400_000).toISOString().slice(0, 10);
    const ahead = status === "approved"
      ? { ...state, week: nextWeek, accepted: future, pending: null, draft: undefined, archive: [{ week, plan, results: [] }] }
      : { ...state, accepted: plan, pending: future, draft: { week: nextWeek, available: state.available, reason: "Next week" } };
    const saved = (await store.read())!;
    await store.replace(saved.version, { ...saved.definition, state: ahead });
    const send = (command: Command, answer = vi.fn(), data: Parameters<typeof handleJournal>[1] = now) =>
      handleJournal(store, data, submit(command), answer, Date.now() + 120_000);
    const chosen = plan.sessions[0]!.id;
    // A browser names the workout as its latest view shows it.
    const change = async (text: string) => changeWorkout(workoutTargets(snapshot(now, await store.read(), Date.now()))
      .find(t => t.sessionId === chosen)!, text);
    const edit = (sessions: typeof plan.sessions) => vi.fn(async () => ({ message: "Changed", proposal: { ...plan, sessions } }));
    const replaced = edit(plan.sessions.map((s, i) => i ? s : { ...s, title: "Short run", minutes: 20, stepMinutes: [5, 10, 5] }));

    // The other week's workout and a date that isn't its own can't be named.
    const original = await change("Shorter");
    for (const wrong of [{ sessionId: future.sessions[0]!.id, date: nextWeek }, { sessionId: chosen, date: nextWeek }])
      await expect(send({ ...original, workout: wrong }, replaced)).rejects.toThrow(JournalConflict);
    await expect(send(original, replaced, { ...now, startedWorkouts: [chosen] })).rejects.toThrow(JournalConflict);
    expect(replaced).not.toHaveBeenCalled();

    const proposed = await send(original, replaced);
    expect(proposed.state.draft?.week).toBe(week);
    const usable = proposed.state.draft!.available;
    expect(usable).toEqual([...new Set(usable)]);
    expect(proposed.state.pending?.sessions[0]?.title).toBe("Short run");
    // Browsers that only know the strict shape can read it, and still see the other approval.
    const sent = liveSnapshot.parse(JSON.parse(JSON.stringify(browserSnapshot(proposed, true, true, true, true))));
    expect(sent.state).not.toHaveProperty("later");
    if (status === "approved") expect(sent.state.archive.find(w => w.week === nextWeek)?.plan).toEqual(future);

    for (const accept of [true, false]) {
      const decided = await send({ kind: "decide", accept });
      const current = status === "approved" ? decided.state.archive.find(w => w.week === week)!.plan : decided.state.accepted!;
      expect(current.sessions[0]?.title).toBe(accept ? "Short run" : plan.sessions[0]!.title);
      expect(status === "approved" ? decided.state.accepted : decided.state.pending).toEqual(future);
      if (status === "pending") expect(decided.state.draft?.week).toBe(nextWeek);
      expect(decided.state.week).toBe(status === "approved" ? nextWeek : week);      if (accept) {
        await store.replace((await store.read())!.version, { ...(await store.read())!.definition, state: ahead });
        await send(await change("Shorter"), replaced);
      }
    }

    // An unanswered change lapses with its week and the later work comes back.
    const removed = await send(await change("Remove this one"), edit(plan.sessions.slice(1)));
    expect(removed.state.pending?.sessions.map(s => s.id)).not.toContain(chosen);
    const monday = snapshot({ ...now, athlete: { ...now.athlete, asOf: nextWeek } }, await store.read(), Date.now());
    expect(status === "approved" ? monday.state.accepted : monday.state.pending).toEqual(future);
    expect(monday.state.decisions.at(-1)).toMatchObject({ outcome: "superseded", week });
  });

  it.each(["preferences", "next week", "the week after"] as const)(
    "DC-K4: a change to %s while this week's edit is open is judged against the held next week", async change => {
      const { store, state, submit } = fixture();
      const now = { ...record, athlete: { ...record.athlete, asOf: state.week } };
      const plan = { ...state.accepted!, sessions: state.accepted!.sessions.map(s => ({ ...s, id: randomUUID() })) };
      const day = (n: number) => new Date(Date.parse(state.week) + n * 86_400_000).toISOString().slice(0, 10);
      const saved = (await store.read())!;
      await store.replace(saved.version, { ...saved.definition,
        state: { ...state, accepted: plan, draft: { week: day(7), available: state.available, reason: "Next week" } } });
      const send = (command: Command, data: Parameters<typeof handleJournal>[1] = now) => handleJournal(store, data, submit(command),
        vi.fn(async () => ({ message: "Changed", proposal: { ...plan, sessions: plan.sessions.slice(1) } })), Date.now() + 120_000);
      const target = workoutTargets(snapshot(now, await store.read(), Date.now())).find(t => t.sessionId === plan.sessions[0]!.id)!;
      await send(changeWorkout(target, "Remove this one"));
      if (change === "preferences") {
        await send({ kind: "preferences", available: state.available, delegated: state.delegated, reminders: ["No long runs"] });
      } else {
        const date = day(change === "next week" ? 8 : 15);
        const revision = "b".repeat(64);
        const booked = { ...now, revision, basis: revision, legacyBasis: revision, athlete: { ...now.athlete,
          bookings: [...now.athlete.bookings, { date, sport: "bike", title: "Club ride", minutes: 30, timeBasis: "stated" as const }] } };
        await handleJournal(store, booked, { ...submit({ kind: "sync" }), revision }, vi.fn(), Date.now());
        const declined = await handleJournal(store, booked, { ...submit({ kind: "decide", accept: false }), revision },
          vi.fn(), Date.now());
        expect(!!declined.state.draft?.stale).toBe(change === "next week");
        return;
      }
      expect((await send({ kind: "decide", accept: false })).state.draft?.stale).toBe(true);
    });

  it("DC-K4: keeps explicit week-day intent across a follow-up but hides it from older strict tabs", async () => {
    const { store, state, submit } = fixture();
    state.pending = null;
    delete state.draft;
    const answer = vi.fn(async () => ({ message: "Check the venue", proposal: null, followUp: "Which venue?" }));
    const current = await handleJournal(store, record, submit({ kind: "consult", action: "adjust", mode: "manual",
      question: "Move the sessions", available: state.available, daysEdited: true }), answer, Date.now() + 120_000);
    expect(current.state.question?.daysEdited).toBe(true);
    expect(context(current.athlete, current.state).availableDaysBasis).toBe("week override");
    expect(browserSnapshot(current, true, true, true).state.question).not.toHaveProperty("daysEdited");
    expect(browserSnapshot(current, true, true, true, true).state.question?.daysEdited).toBe(true);
    expect(current.state.daysConfirmed).toBeUndefined();
  });
  it("DC-K4: adding the structured equivalent of a stated distance preserves the approved season and pending draft", async () => {
    const { store } = fixture();
    const saved = (await store.read())!;
    const goals = example.goals.map((goal, i) => i ? goal : { ...goal, title: "Hills — 12 km" });
    saved.definition.state.approvedGoals = goals;
    saved.definition.basis = liveRecord({ ...example, goals }, "fixture").basis;
    const withDistance = (distanceKm: number) => liveRecord({ ...example, goals: goals.map((goal, i) =>
      i ? goal : { ...goal, distanceKm, title: `Hills — ${distanceKm} km` }) }, "fixture");
    const current = snapshot(withDistance(12), saved, Date.now());
    expect(current.sync).toBe(false);
    expect(current.state.draft?.stale).toBeUndefined();
    expect(changedGoals(current.athlete, current.state)).toBeUndefined();
    const changed = snapshot(withDistance(18), saved, Date.now());
    expect(changed.sync).toBe(true);
    expect(changed.state.draft?.stale).toBe(true);
    expect(changedGoals(changed.athlete, changed.state)).toBeDefined();
  });

  it("DC-K4: corrected or unrelated history keeps a valid draft approvable, while a changed limit or a clashing log does not", async () => {
    const { store, state } = fixture();
    const model = vi.fn();
    const send = (data: typeof record, command: Command, version: string | null) =>
      handleJournal(store, data, { version, revision: data.revision, command }, model, Date.now());
    // The first load of a proposal saved without a fingerprint records one.
    const saved = (await store.read())!;
    delete saved.definition.standing;
    await store.replace(saved.version, saved.definition);
    expect(snapshot(record, await store.read(), Date.now()).sync).toBe(true);
    const updated = await send(record, { kind: "sync" }, (await store.read())!.version);
    expect((await store.read())!.definition.standing).toBeDefined();
    const pending = updated.state.pending;
    expect(updated.state.draft?.stale).toBeUndefined();
    const live = (changes: object) => liveRecord({ ...example, ...changes }, "fixture", true);
    const older = { date: "2023-11-02", sport: "walk", minutes: 45, refs: ["older"] };
    for (const history of [[...example.history, { ...older, sport: "bike" }], example.history.map(h => ({ ...h, effort: 9 }))]) {
      const view = snapshot(live({ history }), await store.read(), Date.now());
      expect(view.state.draft?.stale).toBeUndefined();
      expect(view.state.reviewDue).toBeUndefined();
      expect(view.state.pending).toEqual(pending);
    }
    const day = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
    const planned = pending!.sessions[0]!;
    const date = new Date(Date.parse(state.week) + day[planned.day] * 86_400_000).toISOString().slice(0, 10);
    // A long unplanned session takes the week over the athlete's stated limit.
    const clash = live({ asOf: date, history: [...example.history,
      { date, sport: planned.sport, minutes: 600, refs: ["long"] }] });
    expect(snapshot(clash, await store.read(), Date.now()).state.draft?.stale).toBe(true);
    for (const changes of [{ weeklyLimit: 600 }, { limitations: ["Sore calf"] }])
      expect(snapshot(live(changes), await store.read(), Date.now()).state.draft?.stale).toBe(true);
    const harmless = live({ history: [...example.history, older] });
    const view = snapshot(harmless, await store.read(), Date.now());
    const approved = await send(harmless, { kind: "decide", accept: true }, view.version);
    expect(approved.state.accepted).toEqual(pending);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: an edited chat memory withdraws the original and leaves days unstated until explicitly set", async () => {
    const { store, state, submit } = fixture();
    state.messages = [{ role: "athlete", text: "Keep Sundays free" }];
    const model = vi.fn();
    const send = (command: Command) => handleJournal(store, record, submit(command), model, Date.now());
    const prefs = { kind: "preferences" as const, available: state.available, delegated: [], reminders: ["Keep Sunday mornings free"] };
    const saved = await send({ ...prefs, fromMessage: 0, reminderExpiry: [{ line: prefs.reminders[0]!, until: example.asOf }] });
    expect(saved.state.messages[0]?.withdrawn).toBe(true);
    expect(saved.state.reminders).toEqual(prefs.reminders);
    expect(saved.state.daysConfirmed).toBeUndefined();
    const forgot = await send({ ...prefs, reminders: [], confirmDays: true });
    expect(forgot.state.messages[0]?.withdrawn).toBe(true);
    expect(forgot.state.reminderExpiry).toEqual([]);
    expect(browserSnapshot(forgot, true).state).not.toHaveProperty("daysConfirmed");
    expect(browserSnapshot(forgot, true, true).state.daysConfirmed).toBe(true);
    expect(model).not.toHaveBeenCalled();
  });
});

describe("an open workout log", () => {
  function today() {
    const { store, state } = fixture();
    for (const item of state.accepted!.sessions) item.id = randomUUID();
    const open = state.accepted!.sessions[0]!;
    const other = state.accepted!.sessions[1]!;
    const live = { ...record, activeWorkouts: [open.id!] };
    const model = vi.fn();
    const send = async (command: Command) => handleJournal(store, live,
      { version: (await store.read())!.version, revision: live.revision, command }, model, Date.now());
    const propose = async (edit: (sessions: typeof state.accepted & object) => void, week = state.week) => {
      const saved = (await store.read())!;
      const pending = structuredClone(saved.definition.state.accepted!);
      edit(pending);
      await store.replace(saved.version, { ...saved.definition, state: { ...saved.definition.state, pending,
        draft: { week, available: state.available, reason: "Change" } } });
    };
    return { store, state, open, other, live, send, propose };
  }

  it.each([
    ["removes", (sessions: { id?: string }[], id: string) => { sessions.splice(sessions.findIndex(s => s.id === id), 1); }],
    ["moves", (sessions: { id?: string; day?: string }[], id: string) => { sessions.find(s => s.id === id)!.day = "Sun"; }],
    ["rewrites", (sessions: { id?: string; minutes?: number }[], id: string) => { sessions.find(s => s.id === id)!.minutes = 20; }],
  ])("DC-K4: a proposal that %s the workout being logged can be declined, not accepted", async (_, edit) => {
    const { open, send, propose, state } = today();
    await propose(plan => edit(plan.sessions, open.id!));
    await expect(send({ kind: "decide", accept: true })).rejects.toThrow(JournalConflict);
    const declined = await send({ kind: "decide", accept: false });
    expect(declined.state.pending).toBeNull();
    expect(declined.state.accepted).toEqual(state.accepted);
  });

  it("DC-K4: accepts changes to other workouts, and an early approval of another week", async () => {
    const same = today();
    await same.propose(plan => { plan.sessions.find(s => s.id === same.other.id)!.minutes = 20; });
    expect((await same.send({ kind: "decide", accept: true })).state.accepted?.sessions.find(s => s.id === same.open.id))
      .toEqual(same.open);

    const next = today();
    await next.propose(plan => { plan.sessions = plan.sessions.filter(s => s.id !== next.open.id); }, "2027-02-15");
    const accepted = await next.send({ kind: "decide", accept: true });
    expect(accepted.state.week).toBe("2027-02-15");
    expect(accepted.state.archive.at(-1)?.plan.sessions).toContainEqual(next.open);
  });

  it("DC-K4: keeps the duration the athlete gives for a log recorded without one", async () => {
    const { store } = fixture();
    const ref = "d".repeat(64);
    const live = { ...record, athlete: { ...record.athlete, live: true as const,
      history: [{ date: record.athlete.asOf, sport: "strength", minutes: null, refs: [ref] }] } };
    const send = async (minutes: number | null) => handleJournal(store, live,
      { version: (await store.read())!.version, revision: live.revision, command: { kind: "time", ref, minutes } }, vi.fn(), Date.now());
    const saved = await send(45);
    expect(saved.athlete.history[0]?.minutes).toBe(45);
    expect(snapshot(live, await store.read(), Date.now()).athlete.history[0]?.minutes).toBe(45);
    expect(browserSnapshot(saved, true, true, true, true).state).not.toHaveProperty("times");
    await expect(send(0)).rejects.toThrow();
    expect((await send(50)).athlete.history[0]).toMatchObject({ minutes: 50, statedTime: true });
    expect((await send(null)).athlete.history[0]?.minutes).toBeNull();
  });

  it("DC-K4: neither a skip nor another log takes the place of the open one", async () => {
    const { open, send, live, store } = today();
    await expect(send({ kind: "skip", sessionId: open.id!, reason: "Tired" })).rejects.toThrow(JournalConflict);
    await expect(send({ kind: "match", sessionId: open.id!, ref: "a".repeat(64) })).rejects.toThrow(JournalConflict);
    const shown = snapshot(live, await store.read(), Date.now());
    expect(shown.activeWorkouts).toEqual([open.id]);
    expect(browserSnapshot(shown, true, true, false)).not.toHaveProperty("activeWorkouts");
  });
});

describe("prospective evaluation", () => {
  const off = liveRecord({ ...example, asOf: "2027-02-10", history: [] }, "fixture");
  const week = "2027-02-15";
  function afterTrial() {
    const { state, store } = fixture();
    const proposal = state.accepted!;
    const reason = "Previous advice";
    state.decisions = [{ outcome: "superseded", week: state.week, proposal, reason }];
    state.messages = [
      { role: "athlete", week: state.week, action: "plan", text: "Build my season around my goals. Give me the first week of workouts and explain the trade-offs." },
      { role: "coach", week: state.week, action: "plan", text: reason },
    ];
    state.accepted = state.pending = null;
    delete state.draft;
    state.regularDays = ["Tue", "Thu"];
    state.reminders = ["Bring goggles"];
    state.delegated = ["run"];
    const model = vi.fn(async () => ({ message: "Forecast", proposal: { ...proposal, sessions: [] } }));
    const request = async (record = off, target = week) => {
      const version = (await store.read())!.version;
      const body = { version, revision: record.revision, command: { kind: "forecast" } };
      const binding = forecastBinding(record.scope, record.revision, version, target);
      return { binding, run: (authorization = binding) => handleJournal(store, record, body, model, Date.now() + 10000, authorization) };
    };
    return { state, store, model, request };
  }

  it("DC-K4: one next-week evaluation keeps the prior journal and its pending sync intact", async () => {
    const { store, model, request } = afterTrial();
    const before = await store.read();
    expect(snapshot(off, before, Date.now()).sync).toBe(true);
    const { run, binding } = await request();
    const outcomes = await Promise.allSettled([run(), run()]);
    expect(outcomes.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const result = outcomes.find(r => r.status === "fulfilled")!;
    expect(result.value.forecast).toMatchObject({ week, message: "Forecast" });
    expect(result.value.state.pending).toBeNull();
    expect(model).toHaveBeenCalledOnce();
    expect(model).toHaveBeenCalledWith(expect.objectContaining({
      week, decisions: [], messages: [], pending: null, accepted: null, available: ["Tue", "Thu"],
      delegated: ["run"], reminders: ["Bring goggles"],
    }), expect.objectContaining({ action: "plan", mode: "manual", available: ["Tue", "Thu"] }), true);
    const after = await store.read();
    expect(after?.definition).toEqual(before?.definition);
    expect(after?.version).not.toBe(before?.version);
    await expect((await request()).run(binding)).rejects.toThrow(CoachingDisabled);
    expect(model).toHaveBeenCalledOnce();
  });

  it.each([false, true])("does not depend on a post-inference write for the outcome (refused: %s)", async refused => {
    const { store, model, request } = afterTrial();
    const before = await store.read();
    const claim = store.replace.bind(store);
    vi.spyOn(store, "replace").mockImplementationOnce(claim).mockRejectedValue(new JournalConflict());
    if (refused) model.mockRejectedValueOnce(new TrialLimit());
    const { run, binding } = await request();
    if (refused) await expect(run()).rejects.toThrow(TrialLimit);
    else await expect(run()).resolves.toMatchObject({ forecast: { week } });
    expect(store.replace).toHaveBeenCalledOnce();
    expect((await store.read())?.definition).toEqual(before?.definition);
    await expect((await request()).run(binding)).rejects.toThrow(CoachingDisabled);
    expect(model).toHaveBeenCalledOnce();
  });

  it("requires the exact future week, owner, revision and an untouched superseded trial", async () => {
    const { state, store, model, request } = afterTrial();
    const before = await store.read();
    const { run } = await request();
    for (const key of [trialBinding(off.scope, off.revision, before!.version),
      forecastBinding("other", off.revision, before!.version, week),
      forecastBinding(off.scope, "older", before!.version, week),
      forecastBinding(off.scope, off.revision, before!.version, state.week)]) {
      await expect(run(key)).rejects.toThrow(CoachingDisabled);
    }
    await expect((await request({ ...off, canConsult: true })).run()).rejects.toThrow(CoachingDisabled);
    state.question = { action: "plan", text: "Which event?", week: state.week };
    await expect(run()).rejects.toThrow(CoachingDisabled);
    delete state.question;
    state.accepted = state.decisions[0]!.proposal;
    await expect(run()).rejects.toThrow(CoachingDisabled);
    state.accepted = null;
    state.decisions[0]!.outcome = "declined";
    await expect(run()).rejects.toThrow(CoachingDisabled);
    expect(model).not.toHaveBeenCalled();
    expect((await store.read())?.version).toBe(before?.version);
  });

  it("DC-K4: preserves the claim when a booking plus outside work alone exceeds the stated limit", async () => {
    const { store, model, request } = afterTrial();
    const before = await store.read();
    const athlete = { ...off.athlete, weeklyLimit: 90, external: [{ sport: "bike", days: [], minutes: 60 }],
      bookings: [{ date: "2027-02-16", sport: "swim", title: "Booked", minutes: 35 }] };
    await expect((await request(liveRecord(athlete, "fixture"))).run()).rejects.toThrow(PlanningBlocked);
    expect(await store.read()).toEqual(before);
    expect(model).not.toHaveBeenCalled();
    await (await request(liveRecord({ ...athlete, weeklyLimit: 95 }, "fixture"))).run();
    expect(model).toHaveBeenCalledOnce();
  });

  it("DC-D5: a blocked upcoming week costs nothing; provider failure consumes the authorization", async () => {
    const { store, model, request } = afterTrial();
    const before = await store.read();
    const blocked = liveRecord({ ...off.athlete, bookings: [{ date: week, sport: "swim", title: "Pool", minutes: null }] }, "fixture");
    await expect((await request(blocked)).run()).rejects.toThrow(PlanningBlocked);
    expect(await store.read()).toEqual(before);
    expect(model).not.toHaveBeenCalled();
    model.mockRejectedValueOnce(Error("Interrupted"));
    const { run, binding } = await request();
    await expect(run()).rejects.toThrow("Interrupted");
    await expect((await request()).run(binding)).rejects.toThrow(CoachingDisabled);
    expect((await store.read())?.definition).toEqual(before?.definition);
    expect(model).toHaveBeenCalledOnce();
  });
});

describe("server-owned Head Coach commands", () => {
  it("DC-K4: a focused request keeps the original draft if another workout changes; clarification remains a discussion", async () => {
    const { state, store, submit } = fixture();
    for (const s of state.pending!.sessions) s.id = randomUUID();
    const before = snapshot(record, await store.read(), Date.now());
    const intent = changeWorkout(workoutTargets(before)[2]!, "Shorten this one.");
    const changed = structuredClone(state.pending!);
    changed.sessions[0]!.purpose = "Run hard.";
    changed.sessions[2]!.purpose = "Keep it easy.";
    await expect(handleJournal(store, record, submit(intent), async () =>
      ({ message: "A new week.", proposal: changed }), Date.now() + 10000)).rejects.toBeInstanceOf(WorkoutChangeRejected);
    expect((await store.read())!.definition.state).toEqual(before.state);
    const after = await handleJournal(store, record, submit(intent), async () =>
      ({ message: "Check the time.", proposal: null, followUp: "How long do you have?" }), Date.now() + 10000);
    expect(after.state.pending).toEqual(before.state.pending);
    expect(answerAction(after.state, after.athlete)).toBe("discuss");
  });
  it("DC-K4: preserves the draft on an unsuccessful update, then checks and approves only the explicit replacement", async () => {
    const { store, submit, state } = fixture();
    const original = structuredClone(state);
    const line = "Keep Monday free.";
    const model = vi.fn();
    const send = (command: Command) => handleJournal(store, record, submit(command), model, Date.now() + 10000);
    const saved = await send({ kind: "preferences", available: ["Tue", "Thu", "Sat"], delegated: [], reminders: [line] });
    const update = updateProposal(saved.state, saved.athlete);
    expect(saved.state.pending).toEqual(original.pending);
    expect(saved.state.draft?.stale).toBe(true);
    expect(update.available).toEqual(["Tue", "Thu", "Sat"]);
    const accept = { kind: "decide", accept: true } as const;
    await expect(send(accept)).rejects.toThrow(JournalConflict);
    expect(model).not.toHaveBeenCalled();
    model.mockRejectedValueOnce(Error("Offline")).mockResolvedValueOnce({ message: "Still on Monday", proposal: original.pending });
    for (const reason of ["Offline", "Mon"]) {
      await expect(send(update)).rejects.toThrow(reason);
      const reopened = snapshot(record, await store.read(), Date.now());
      expect(reopened.reviewing).toBe(false);
      expect(reopened.state).toEqual(saved.state);
      await expect(send(accept)).rejects.toThrow(JournalConflict);
    }
    model.mockImplementationOnce(async (state, intent) => consult({ athlete: record.athlete, state, ...intent }, async (_, data) => {
      expect(JSON.parse(data)).toMatchObject({ proposalOutOfDate: true, standingInstructions: [line],
        availableDays: update.available, approvedPhases: original.accepted!.phases, goals: example.goals,
        proposedNotAccepted: original.pending });
      return { seasonReview: { comparison: "Similar effort", path: "Keep the block", decision: "retain" },
        message: { why: "Your available days changed.", tradeoff: "Pair the run with strength.", basedOn: [] },
        followUp: null, proposal: { moves: [{ ref: "S1", day: "Tue" }], reassess: "Compare the combined effort." } };
    }));
    const updated = await send(update);
    expect(updated.state.draft?.stale).toBeUndefined();
    expect(updated.state.accepted).toEqual(original.accepted);
    expect(updated.state.pending?.sessions.map(s => s.day)).toEqual(["Tue", "Tue", "Thu", "Sat"]);
    expect(updated.state.decisions).toMatchObject([{ outcome: "superseded", proposal: original.pending }]);
    const approved = await send(accept);
    expect(approved.state.accepted).toEqual(updated.state.pending);
    expect(approved.state.pending).toBeNull();
    expect(model).toHaveBeenCalledTimes(3);
  });

  it("DC-K4: an instruction expires after its last local day, including recall of the message and reply", async () => {
    const { store, state, submit } = fixture();
    const line = "Use the hotel gym.";
    state.messages = [{ role: "athlete", text: line }, { role: "coach", text: `Noted: ${line}` }];
    const model = vi.fn();
    const send = (command: Command) => handleJournal(store, record, submit(command), model, Date.now());
    const until = example.asOf;
    const pinned = await send({ kind: "remember", index: 0, keep: true, until });
    expect(context(pinned.athlete, pinned.state).standingInstructions).toEqual([line]);
    expect(JSON.stringify(context(pinned.athlete, pinned.state, "", undefined, true))).not.toContain(line);
    const legacy = await send({ kind: "preferences", available: state.available, delegated: [], reminders: [line, "Prefer mornings"] });
    expect(legacy.state.reminderExpiry).toEqual([{ line, until }]);
    const later = liveRecord({ ...example, asOf: state.week }, "fixture", true);
    const expired = snapshot(later, await store.read(), Date.now());
    expect(expired.sync).toBe(true);
    expect(expired.state.reminders).toEqual(["Prefer mornings"]);
    expect(expired.state.messages[0]?.text).toEqual(line);
    expect(JSON.stringify(context(later.athlete, expired.state, line))).not.toContain(line);
    const synced = await handleJournal(store, later, { version: expired.version, revision: later.revision,
      command: { kind: "sync" } }, model, Date.now());
    expect(synced.sync).toBe(false);
    expect(synced.state.pending).toEqual(state.pending);
    expect(synced.state.draft?.stale).toBe(true);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: expiry alone invalidates a fresh draft; an explicit removal of the expiry keeps it current", async () => {
    const { store, state, submit } = fixture();
    const line = "Train outdoors";
    const expiry = { line, until: example.asOf };
    const preferences = { kind: "preferences" as const, available: state.available, delegated: [], reminders: [line] };
    const proposal = structuredClone(state.accepted!);
    proposal.phases[0]!.focus = "Outdoor running";
    const model = vi.fn(async () => ({ message: "Run outdoors", proposal }));
    const send = (command: Command) => handleJournal(store, record, submit(command), model, Date.now() + 10000);
    for (const invalid of [[{ ...expiry, line: "Other" }], [expiry, expiry], [{ line, until: "2027-02-06" }]])
      await expect(send({ ...preferences, reminderExpiry: invalid })).rejects.toThrow(JournalConflict);
    const timed = await send({ ...preferences, reminderExpiry: [expiry] });
    expect(browserSnapshot(timed).state).not.toHaveProperty("reminderExpiry");
    expect(browserSnapshot(timed, true).state.reminderExpiry).toEqual([expiry]);
    const later = liveRecord({ ...example, asOf: state.week }, "fixture", true);
    for (const expired of [true, false]) {
      const saved = expired ? timed : await send({ ...preferences, reminderExpiry: [] });
      const updated = await send(updateProposal(saved.state, saved.athlete));
      expect(updated.state.draft?.stale).toBeUndefined();
      const after = snapshot(later, await store.read(), Date.now());
      expect(after.state.pending).toEqual(updated.state.pending);
      expect(after.sync).toBe(expired);
      expect(!!after.state.draft?.stale).toBe(expired);
      expect(after.state.reminders).toEqual(expired ? [] : [line]);
    }
  });

  it("DC-D5, DC-K4: rechecks invalid legacy work with a matching revision and still permits declining it", async () => {
    const { state, store, submit } = fixture();
    state.pending = structuredClone(state.pending);
    state.pending!.sessions[0]!.minutes++;
    const model = vi.fn();
    const send = (command: Command) => handleJournal(store, record, submit(command), model, Date.now());
    const before = await store.read();
    await expect(send({ kind: "decide", accept: true })).rejects.toThrow(JournalConflict);
    expect(await store.read()).toEqual(before);
    const declined = await send({ kind: "decide", accept: false });
    expect(declined.state.decisions).toMatchObject([{ outcome: "declined", proposal: state.pending }]);
    expect(declined.state.accepted).toEqual(state.accepted);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: a reprint of the approved week needs no second approval, while a changed one does", async () => {
    const { store, submit, state } = fixture();
    for (const s of state.accepted!.sessions) s.id = randomUUID();
    const reprint = structuredClone(state.accepted!);
    reprint.sessions.forEach(s => delete s.id);
    const changed = structuredClone(reprint);
    changed.phases[0]!.focus = "Steady running";
    const model = vi.fn();
    const ask = (proposal: typeof reprint) => {
      model.mockResolvedValueOnce({ message: "Keep the week.", proposal });
      const intent = { kind: "consult", mode: "manual", action: "adjust", question: "Check the week.", available: state.available } as const;
      return handleJournal(store, record, submit(intent), model, Date.now() + 10000);
    };
    const different = await ask(changed);
    expect(different.state.pending?.phases[0]?.focus).toBe("Steady running");
    const before = (await store.read())!;
    const lost = new InterruptedConsultation(snapshot(record, before, Date.now()),
      { kind: "consult", mode: "manual", action: "adjust", question: "Check the week.", available: state.available });
    const same = await ask(reprint);
    expect(same.state.pending).toBeNull();
    expect(same.state.draft).toBeUndefined();
    expect(same.state.accepted).toEqual(before.definition.state.accepted);
    // Only the draft that really was replaced is recorded; nothing is marked as approved.
    expect(same.state.decisions.map(d => d.outcome)).toEqual(["superseded", "superseded"]);
    expect(lost.answeredBy(same)).toBe(true);
    const again = await ask(reprint);
    expect(again.state.pending).toBeNull();
    expect(again.state.decisions).toEqual(same.state.decisions);
  });

  it("matches an interrupted answer to the open question and saved exchange, even when no proposal follows", async () => {
    const { state, store, submit } = fixture();
    state.question = { text: "Which course?", action: "discuss", week: state.week };
    const before = snapshot(record, await store.read(), Date.now());
    const intent = { kind: "consult", mode: "answer", action: "discuss", question: "The flat one.", available: state.available } as const;
    const lost = new InterruptedConsultation(before, intent);
    const after = await handleJournal(store, record, submit(intent), async () =>
      ({ message: "Compare the flat routes.", proposal: null }), Date.now() + 10000);
    expect(lost.answeredBy(after)).toBe(true);
    expect(after.state.pending).toEqual(state.pending);
    expect(lost.answeredBy({ ...after, state: { ...after.state, answers: [] } })).toBe(false);
    expect(new InterruptedConsultation(before, { ...intent, question: "The steep one." }).answeredBy(after)).toBe(false);
    expect(new InterruptedConsultation(before, { ...intent, mode: "manual" }).answeredBy(after)).toBe(false);
  });

  it("identifies only the newly saved consultation after losing the response, not a claim or a different plan", async () => {
    const { state, store, submit } = fixture();
    state.pending = null;
    delete state.draft;
    const before = snapshot(record, await store.read(), Date.now());
    const intent = { kind: "consult" as const, action: "plan" as const, mode: "manual" as const,
      question: "  Plan my week  ", available: state.available };
    const lost = new InterruptedConsultation(before, intent);
    await handleJournal(store, record, submit(intent), async () => {
      expect(lost.answeredBy(snapshot(record, await store.read(), Date.now()))).toBe(false);
      return { message: "Ready", proposal: state.accepted! };
    }, Date.now() + 10000);
    const after = snapshot(record, await store.read(), Date.now());
    expect(lost.answeredBy(after)).toBe(true);
    expect(lost.answeredBy({ ...after, scope: "another owner" })).toBe(false);
    expect(lost.answeredBy({ ...after, revision: "another record" })).toBe(false);
    for (const change of [{ available: ["Tue"] as const }, { question: "A different request" }, { action: "next" as const }]) {
      const different = { ...intent, ...change, available: [...(change.available ?? intent.available)] };
      expect(new InterruptedConsultation(before, different).answeredBy(after)).toBe(false);
    }
  });

  it("DC-K4: allows taking back an untimed outside sport without buying a plan or bypassing the weekly limit", async () => {
    const { store, state } = fixture();
    state.delegated = ["run"];
    const live = liveRecord({ ...example, external: [{ sport: "run", days: ["Wed"], minutes: null }] }, "fixture", true);
    const model = vi.fn();
    const post = (version: string | null, command: Command) =>
      handleJournal(store, live, { version, revision: live.revision, command }, model, Date.now() + 10000);
    const saved = await post((await store.read())!.version, {
      kind: "preferences", available: state.available, delegated: [], reminders: ["Prefer a quiet trail"],
    });
    expect(saved.state.delegated).toEqual([]);
    expect(saved.state.reminders).toEqual(["Prefer a quiet trail"]);
    expect(saved.state.accepted).toEqual(state.accepted);
    await expect(post(saved.version, { kind: "consult", action: "adjust", mode: "manual",
      available: state.available, question: "Change my week" })).rejects.toThrow(PlanningBlocked);
    expect((await store.read())?.version).toBe(saved.version);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: a reader reopening a newer approval preserves its goals across unrelated edits", async () => {
    const { store, state, submit } = fixture();
    const goals = [{ ...example.goals[0]!, statedPriority: "C" as const }];
    state.approvedGoals = goals;
    const reopen = async () => liveSnapshot.parse(JSON.parse(JSON.stringify(snapshot(record, await store.read(), Date.now()))));
    expect((await reopen()).state.approvedGoals).toEqual(goals);
    const model = vi.fn();
    await handleJournal(store, record, submit({ kind: "preferences", available: state.available,
      delegated: [], reminders: ["Bring goggles"] }), model, Date.now());
    expect((await reopen()).state.approvedGoals).toEqual(goals);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: records and undoes a missed workout across devices while consultations are off", async () => {
    const { store, state } = fixture();
    const sessionId = randomUUID();
    state.accepted!.sessions[0]!.id = sessionId;
    const off = liveRecord({ ...example, asOf: state.week }, "fixture");
    const view = async () => snapshot(off, await store.read(), Date.now());
    const model = vi.fn();
    const send = (version: string | null, command: Command) =>
      handleJournal(store, off, { version, revision: off.revision, command }, model, Date.now());
    const before = await view();
    const skip = { kind: "skip", sessionId, reason: "Flight delayed" } as const;
    await expect(send(before.version, { ...skip, sessionId: randomUUID() })).rejects.toThrow();
    await send(before.version, skip);
    const saved = await view();
    expect(saved.state.skips).toEqual([{ sessionId, reason: skip.reason }]);
    expect(saved.state.pending).toEqual(before.state.pending);
    expect(saved.state.draft?.stale).toBe(true);
    expect(saved.state.decisions).toEqual([]);
    expect(saved.state.accepted).toEqual(before.state.accepted);
    expect(saved.state.results).toEqual([]);
    expect(saved.state.reviewDue).toBe(true);
    const undo = { ...skip, reason: null };
    await expect(send(before.version, undo)).rejects.toThrow(JournalConflict);
    await send(saved.version, undo);
    expect((await view()).state.skips ?? []).toEqual([]);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: binds a single first proposal to the owner, evidence and journal without enabling chat or approval", async () => {
    const { store, submit, state } = fixture();
    const proposal = state.accepted!;
    state.accepted = state.pending = null;
    delete state.draft;
    const off = liveRecord(example, "fixture");
    const body = submit({ kind: "trial" });
    const approved = trialBinding(off.scope, off.revision, body.version);
    const model = vi.fn(async () => ({ message: "Draft", proposal }));
    const deadline = Date.now() + 10000;
    for (const binding of [undefined, trialBinding("different", off.revision, body.version),
      trialBinding(off.scope, "older", body.version)]) {
      await expect(handleJournal(store, off, body, model, deadline, binding)).rejects.toThrow(CoachingDisabled);
    }
    const chat = submit({ kind: "consult", action: "discuss", mode: "manual", question: "Why?", available: state.available });
    await expect(handleJournal(store, off, chat, model, deadline, approved)).rejects.toThrow(CoachingDisabled);
    expect(model).not.toHaveBeenCalled();
    const attempts = await Promise.allSettled([0, 1].map(() => handleJournal(store, off, body, model, deadline, approved)));
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    expect(model).toHaveBeenCalledOnce();
    expect(model).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "plan", mode: "manual" }), true);
    const view = snapshot(off, await store.read(), Date.now());
    expect(view.state.pending?.sessions).toHaveLength(proposal.sessions.length);
    expect(view.state.accepted).toBeNull();
    expect(view.canConsult).toBe(false);
  });

  it("does not rearm a consumed trial when the provider fails and the journal reopens", async () => {
    const { store, submit, state } = fixture();
    state.accepted = state.pending = null;
    delete state.draft;
    const off = liveRecord(example, "fixture");
    const body = submit({ kind: "trial" });
    const approved = trialBinding(off.scope, off.revision, body.version);
    const failed = vi.fn(async () => { throw Error("timeout"); });
    const deadline = Date.now() + 10000;
    await expect(handleJournal(store, off, body, failed, deadline, approved)).rejects.toThrow("timeout");
    await expect(handleJournal(store, off, submit({ kind: "trial" }), failed, deadline, approved)).rejects.toThrow(CoachingDisabled);
    expect(failed).toHaveBeenCalledOnce();
  });

  it("rejects client-authored state and approvals based on older training without calling the model", async () => {
    const { store, submit, state } = fixture();
    const approve = submit({ kind: "decide", accept: true });
    const model = vi.fn();
    await expect(handleJournal(store, record, { ...approve, state }, model, Date.now())).rejects.toThrow();
    const changed = liveRecord({ ...example, weeklyLimit: 100 }, "fixture");
    await expect(handleJournal(store, changed, approve, model, Date.now())).rejects.toThrow(JournalConflict);
    const fresh = snapshot(changed, await store.read(), Date.now());
    expect(fresh.state.pending).toEqual(state.pending);
    expect(fresh.state.draft?.stale).toBe(true);
    await expect(handleJournal(store, changed, { ...approve, revision: fresh.revision }, model, Date.now())).rejects.toThrow(JournalConflict);
    expect(fresh.state.accepted).toEqual(state.accepted);
    expect(model).not.toHaveBeenCalled();
  });

  it("DC-K4: a changed goal offers review without a new workout, a model call or a new approval", async () => {
    const { store, submit } = fixture();
    const model = vi.fn();
    const accepted = await handleJournal(store, record, submit({ kind: "decide", accept: true }), model, Date.now());
    const updated = liveRecord({ ...example, goals: example.goals.map(g => g.sport === "bike"
      ? { ...g, eventRecord: { avgPowerW: 165 } } : g) }, "fixture", true);
    const synced = await handleJournal(store, updated, { version: accepted.version, revision: updated.revision,
      command: { kind: "sync" } }, model, Date.now());
    expect(synced.state.reviewDue).toBeUndefined();
    expect(synced.state.accepted).toEqual(accepted.state.accepted);
    expect(reviewReady(synced.state, updated.athlete)).toBe(true);
    expect(reviewReady(synced.state, record.athlete)).toBe(false);
    expect(model).not.toHaveBeenCalled();
    const review = { version: synced.version, revision: updated.revision, command: { kind: "consult", mode: "automatic",
      action: "adjust", question: "Review", available: synced.state.available } };
    model.mockResolvedValue({ message: "Review the ride.", followUp: "Is this the right target?", proposal: null });
    const asked = await handleJournal(store, updated, review, model, Date.now() + 10000);
    expect(reviewReady(asked.state, updated.athlete)).toBe(false);
    expect(asked.state.accepted).toEqual(accepted.state.accepted);
    expect(model).toHaveBeenCalledOnce();
  });

  it("keeps a proposal across midnight but flags it once its first session has passed", async () => {
    const { store } = fixture();
    const row = await store.read();
    const on = (asOf: string) => snapshot(liveRecord({ ...example, asOf }, "fixture"), row, Date.now());
    expect(on("2027-02-08").state.pending).not.toBeNull();
    expect(on("2027-02-08").state.draft?.stale).toBeUndefined();
    expect(on("2027-02-09").state.pending).toEqual(row?.definition.state.pending);
    expect(on("2027-02-09").state.draft?.stale).toBe(true);
  });

  it("DC-K4: retains an expired empty draft when moving an unstarted journal to the current local week", async () => {
    const { store, state } = fixture();
    state.accepted = null;
    state.pending!.sessions = [];
    const later = liveRecord({ ...example, asOf: "2027-03-07" }, "fixture");
    const next = snapshot(later, await store.read(), Date.now());
    expect(next.sync).toBe(true);
    expect(next.state.week).toBe("2027-03-01");
    expect(next.state.pending).toEqual(state.pending);
    expect(next.state.draft).toMatchObject({ week: state.week, stale: true });
    expect(next.state.decisions).toEqual([]);
    expect(updateProposal(next.state, later.athlete).action).toEqual("plan");
    expect(next.state.archive).toEqual([]);
    expect(next.state.reviewDue).toBeUndefined();
  });

  it("DC-K4: a first draft stays open on the Monday its week starts", async () => {
    const { store, state } = fixture();
    state.accepted = null;
    const monday = liveRecord({ ...example, asOf: state.week }, "fixture");
    const next = snapshot(monday, await store.read(), Date.now());
    expect(next.state.week).toBe(state.week);
    expect(next.state.pending).toEqual(state.pending);
  });

  it("DC-K4: a booking after the drafted week leaves the draft open, one inside it does not", async () => {
    const { store, state } = fixture();
    const row = await store.read();
    const booked = (date: string) => snapshot(liveRecord({ ...example,
      bookings: [...example.bookings, { date, sport: "bike", minutes: 30, title: "Club ride" }] }, "fixture"), row, Date.now());
    const after = sessionDate(state.week, "Sun").replace(/^\d{4}/, y => `${Number(y) + 1}`), within = sessionDate(state.week, "Thu");
    expect(booked(after).state.draft?.stale).toBeUndefined();
    expect(booked(within).state.draft?.stale).toBe(true);
  });

  it("DC-K4: changing or removing a booking after the drafted week leaves the draft open", async () => {
    const { store, state } = fixture();
    const row = (await store.read())!;
    const next = (date: string) => sessionDate(date, "Sun").replace(/^\d{4}/, y => `${Number(y) + 1}`);
    const ride = { date: next(state.week), sport: "bike" as const, minutes: 30, title: "Club ride" };
    const before = liveRecord({ ...example, bookings: [...example.bookings, ride] }, "fixture");
    const saved = { ...row, definition: { ...row.definition, basis: before.basis, standing: standingOf(before.athlete) } };
    const after = (bookings: typeof example.bookings) => snapshot(liveRecord({ ...example,
      bookings: [...example.bookings, ...bookings] }, "fixture"), saved, Date.now()).state.draft?.stale;
    expect(after([{ ...ride, minutes: 45 }])).toBeUndefined();
    expect(after([])).toBeUndefined();
    expect(after([{ ...ride, date: sessionDate(state.week, "Thu") }])).toBe(true);
  });

  it("DC-K4: an automatic review cannot claim an outstanding question or a pending decision", async () => {
    const { store, submit, state } = fixture();
    state.reviewDue = true;
    const model = vi.fn();
    const body = submit({ kind: "consult", mode: "automatic", action: "adjust", question: "Review", available: state.available });
    await expect(handleJournal(store, record, body, model, Date.now() + 10000)).rejects.toThrow(JournalConflict);
    state.pending = null;
    delete state.draft;
    state.question = { text: "Are you travelling?", week: state.week, action: "adjust" };
    await expect(handleJournal(store, record, body, model, Date.now() + 10000)).rejects.toThrow(JournalConflict);
    expect(model).not.toHaveBeenCalled();
    expect((await store.read())?.version).toBe(body.version);
    delete state.question;
    model.mockResolvedValue({ message: "Continue", proposal: null });
    const done = await handleJournal(store, record, body, model, Date.now() + 10000);
    expect(model).toHaveBeenCalledOnce();
    expect(done.state.reviewDue).toBeUndefined();
  });

  it("DC-D5: checks the returning athlete's target week before claiming a review, retaining the due review", async () => {
    const { state, store } = fixture();
    delete state.draft;
    state.pending = null;
    state.reviewDue = true;
    const returning = (date: string) => liveRecord({ ...example, asOf: "2027-03-03",
      bookings: [{ date, sport: "bike", title: "Club ride", minutes: null }] }, "fixture", true);
    const before = await store.read();
    const model = vi.fn(async () => ({ message: "Check availability", followUp: "Will you train?", proposal: null }));
    const submit = (record: ReturnType<typeof returning>) => handleJournal(store, record, {
      version: before!.version, revision: record.revision,
      command: { kind: "consult", mode: "automatic", action: "next", question: "Review", available: state.available },
    }, model, Date.now() + 10000);
    await expect(submit(returning("2027-03-06"))).rejects.toThrow(PlanningBlocked);
    expect(model).not.toHaveBeenCalled();
    expect(await store.read()).toEqual(before);
    const answered = await submit(returning("2027-03-13"));
    expect(model).toHaveBeenCalledOnce();
    expect(answered.state.question?.week).toBe("2027-03-01");
    expect(answered.state.accepted).toEqual(state.accepted);
  });

  it("releases failed review claims without losing logs, pending decisions or enabling a duplicate send", async () => {
    const { store, submit, state } = fixture();
    const attempt = submit({ kind: "consult", mode: "manual", action: "discuss", question: "Why?", available: state.available });
    const failed = vi.fn(async () => { throw Error("Provider unavailable"); });
    await expect(handleJournal(store, record, attempt, failed, Date.now() + 10000)).rejects.toThrow("Provider unavailable");
    const reopened = snapshot(record, await store.read(), Date.now());
    expect(reopened.reviewing).toBe(false);
    expect(reopened.state).toEqual(state);
    await expect(handleJournal(store, record, attempt, failed, Date.now() + 10000)).rejects.toThrow(JournalConflict);
    expect(failed).toHaveBeenCalledOnce();
  });
});
