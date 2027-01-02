import { describe, expect, it } from "vitest";
import { absenceText, byGoalDate, goalDates, goalDetails, goalTitle, limitText, priorityLabels, seasonTimeline, weeklyView, workoutInstructions } from "./record";
import { demand } from "./recall";
import { checkProposal, decide, dismissQuestion, editableSessions, optionsForDay, proposalIsCurrent, recheckRecord, remainingConflict, total } from "./training";
import { workoutTargets, type Live } from "./live";
import { example, walkthrough } from "./sample";
import { currentReview, goalPractice, liftIndex, liftPractice, progressComparison, targetLifts } from "./progress-comparison";
import { prescribeLifts } from "./strength";

const goal = { title: "Goal", sport: "run", date: null };

describe("training record wording", () => {
  it("DC-K4: counts native sessions once and never uses the day to infer completion", () => {
    const state = walkthrough();
    const date = "2027-02-09";
    const pool = { date, title: "Pool swim", sport: "swim", minutes: 40 };
    const completed = { ...pool, status: "completed" as const, ref: "pool", id: "tue" };
    const extra = { date, sport: "swim", minutes: 20, refs: ["extra"] };
    const athlete = { ...example, live: true as const, asOf: "2027-02-10", bookings: [{ ...pool, date: "2027-02-12", id: "fri" }],
      history: [extra, { date, sport: "swim", minutes: 32, refs: ["watch", "pool"] }] };
    const run = state.accepted!.sessions[2]!;
    const week = weeklyView(athlete, state, state.week, [run], [completed]);
    expect(week.entries.map(e => e.actual?.minutes)).toEqual([32, undefined, undefined]);
    expect(week).toMatchObject({ completed: 1, extra: [extra], minutes: 122, estimated: true });
    const missing = weeklyView({ ...athlete, history: [extra] }, state, state.week, [run], [completed]);
    expect(missing).toMatchObject({ completed: 0, extra: [extra], minutes: 90 });
    const other = { ...run, sport: "swim" as const, day: "Tue" as const, id: "second" };
    state.links = [{ sessionId: "second", refs: ["extra"] }];
    const linked = weeklyView(athlete, state, state.week, [run, other], [completed]);
    expect(linked).toMatchObject({ completed: 2, extra: [], minutes: 122 });
    state.links = [{ sessionId: "second", refs: ["watch"] }];
    expect(weeklyView(athlete, state, state.week, [run, other], [completed])).toMatchObject({
      completed: 1, extra: [extra], minutes: 122, entries: [{ item: other }, { item: run }, { booking: athlete.bookings[0] }],
    });
  });

  it("DC-K4: same-sport logs count beside the approved session until one is confirmed as it", () => {
    const state = { ...walkthrough(), pending: null, draft: undefined };
    const planned = state.accepted!.sessions[0]!;
    planned.id = "33333333-3333-4333-8333-333333333333";
    const athlete = (history: object[], more: object = {}) =>
      ({ ...example, live: true as const, asOf: state.week, history: history as typeof example.history, ...more });
    const log = (minutes: number | null, ref: string) => ({ date: state.week, sport: planned.sport, minutes, refs: [ref] });
    const view = (a: ReturnType<typeof athlete>, s = state) => ({
      editable: editableSessions(a, s).some(row => row.session.title === planned.title),
      addable: optionsForDay(a, s, planned.day),
      week: weeklyView(a, s, s.week, s.accepted!.sessions).minutes,
      total: total(a, s, { sessions: s.accepted!.sessions }).minutes,
    });
    const before = view(athlete([]));
    // Neither length nor a missing duration says which workout a log was.
    for (const logs of [[log(12, "a")], [log(planned.minutes, "a")], [log(null, "a")], [log(planned.minutes, "a"), log(12, "b")]]) {
      const logged = logs.reduce((sum, s) => sum + (s.minutes ?? 0), 0);
      expect(view(athlete(logs))).toMatchObject({ editable: true, week: before.week + logged, total: before.total + logged });
    }
    const confirmed = { ...state, links: [{ sessionId: planned.id!, refs: ["a"] }] };
    expect(view(athlete([log(12, "a")]), confirmed)).toMatchObject({ editable: false, week: before.week - planned.minutes + 12 });
    // With one session a day, the log fills the day; the approved workout still counts.
    expect(view(athlete([log(12, "a")], { allowsDoubles: false }))).toMatchObject(
      { addable: [], editable: true, week: before.week + 12, total: before.total + 12 });
  });

  function occupiedDay(sport: "run" | "bike", allowsDoubles: boolean) {
    const base = walkthrough();
    const { lifts: _, stepMinutes: __, ...first } = base.accepted!.sessions[0]!;
    const kept = { ...first, sport, id: "33333333-3333-4333-8333-333333333333" };
    const { loading: ___, ...plan } = base.accepted!;
    const state = { ...base, pending: null, draft: undefined, accepted: { ...plan, sessions: [kept] } };
    const athlete = { ...example, live: true as const, asOf: state.week, allowsDoubles, external: [], bookings: [],
      limits: [], history: [{ date: state.week, sport, minutes: 6, refs: ["a"] }] };
    return { athlete, state, plan, kept, elsewhere: state.available.find(d => d !== kept.day)!,
      draft: { week: state.week, available: state.available, reason: "Update" } };
  }
  const replacement = "44444444-4444-4444-8444-444444444444";

  it("DC-K4: with no doubles an occupied day takes no new or revised workout", () => {
    for (const sport of ["run", "bike"] as const) {
      const { athlete, state, plan, kept, elsewhere, draft } = occupiedDay(sport, false);
      const check = (next: typeof kept) => () => checkProposal(athlete, state, { ...plan, sessions: [next] });
      expect(optionsForDay(athlete, state, kept.day)).toEqual([]);
      // The approval stands and is flagged; a copy of it under another ID is new work.
      expect(remainingConflict(athlete, state, state.accepted)).toMatch(/Only one workout/);
      expect(weeklyView(athlete, state, state.week, state.accepted.sessions).entries).toHaveLength(1);
      expect(total(athlete, state, state.accepted).minutes).toBe(kept.minutes + 6);
      expect(check(kept)).not.toThrow();
      expect(check({ ...kept, id: replacement })).toThrow(/Only one workout/);
      expect(check({ ...kept, minutes: kept.minutes + 6 })).toThrow(/Only one workout/);
      expect(check({ ...kept, day: elsewhere })).not.toThrow();
      const drafted = (next: typeof kept) => ({ ...state, pending: { ...plan, sessions: [next] }, draft });
      expect(proposalIsCurrent(drafted({ ...kept, id: replacement }), athlete)).toBe(false);
      expect(proposalIsCurrent(drafted({ ...kept, day: elsewhere }), athlete)).toBe(true);
      const live: Live = { scope: "a".repeat(64), revision: "b".repeat(64), version: "55555555-5555-4555-8555-555555555555",
        state, athlete, canConsult: true, sync: false, reviewing: false };
      expect(workoutTargets(live).map(w => w.sessionId)).toEqual([kept.id]);
      // A question left unanswered doesn't hold back changing one chosen workout.
      const asked = { ...state, question: { text: "Any pain?", week: state.week, action: "plan" as const } };
      expect(workoutTargets({ ...live, state: asked }).map(w => w.sessionId)).toEqual([kept.id]);
      const dismissed = dismissQuestion(asked, "Any pain?");
      expect([dismissed.question, dismissed.answers, dismissed.accepted]).toEqual([undefined, asked.answers, asked.accepted]);
      expect(() => dismissQuestion(asked, "Another question")).toThrow();
    }
  });

  it("DC-K4: with doubles an unlinked log leaves a drafted workout approvable and editable, and adds none", () => {
    for (const sport of ["run", "bike"] as const) {
      const { athlete, state, plan, kept, draft } = occupiedDay(sport, true);
      const other = { ...kept, sport: "swim" as const, day: "Sat" as const, id: replacement };
      const approved = { ...state, accepted: { ...plan, sessions: [other] } };
      const drafted = { ...approved, pending: { ...plan, sessions: [kept, other] }, draft };
      expect(proposalIsCurrent(drafted, athlete)).toBe(true);
      expect(decide(recheckRecord(athlete, drafted, true), true, athlete).accepted?.sessions).toHaveLength(2);
      expect(() => checkProposal(athlete, drafted, { ...plan, sessions: [{ ...kept, minutes: kept.minutes + 6 }, other] }))
        .not.toThrow();
      expect(optionsForDay(athlete, approved, kept.day)).not.toContain(sport);
      const linked = { ...drafted, links: [{ sessionId: kept.id, refs: ["a"] }] };
      expect(editableSessions(athlete, linked).map(r => r.session.id)).toEqual([other.id]);
      const booked = { ...athlete, bookings: [{ date: state.week, sport, title: "Held", minutes: 30 }] };
      expect(proposalIsCurrent(drafted, booked)).toBe(false);
    }
  });

  it("keeps distinct doubles, untimed bookings and stated reservations in the same view", () => {
    const state = walkthrough();
    const pool = { date: state.week, sport: "swim", title: "Pool", minutes: null };
    const athlete = { ...example, live: true as const, asOf: state.week,
      history: [{ date: state.week, sport: "run", minutes: 10 }], fixedMinutes: { run: 60 },
      bookings: [pool, { ...pool, minutes: 35 }] };
    const run = state.accepted!.sessions[0]!;
    const week = weeklyView(athlete, state, state.week, [run, { ...run, sport: "swim" }]);
    expect(week.entries.map(e => e.minutes)).toEqual([null, 35, 40]);
    expect(week).toMatchObject({ completed: 0, extra: athlete.history, minutes: 95, unknown: true, reserved: [{ minutes: 10 }] });
  });

  it("uses stated distances only for the relevant sport and retains event precedence", () => {
    const swim = { ...goal, sport: "swim", distanceKm: 1.5 };
    expect(demand(swim, "swim")?.metres).toBe(1500);
    expect(demand(swim, "bike")).toBeNull();
    expect(demand({ ...swim, eventRecord: { targetDistanceKm: 2 } }, "swim")?.metres).toBe(2000);
    expect(goalTitle({ ...swim, title: "Lake — 1.5 km" })).toBe("Lake — 1500 m");
    expect(goalTitle({ ...swim, title: "Lake — 2 km" })).toBe("Lake — 2 km");
    expect(goalDetails({ ...swim, eventRecord: { targetDistanceKm: 2 } })).toEqual(["Target: 2000 m"]);
  });

  it("DC-K4: copies ordered steps and prescribed doses, not the record, identifiers or prior sets", () => {
    const session = walkthrough().accepted!.sessions[1]!;
    const item = { ...session, id: "private-id", notes: "private-note", steps: ["Warm up", "Lift", "Rest", "Lift"],
      lifts: prescribeLifts([{ exercise: "Front squat", kg: 90, loadable: true }], ["Front squat"], { week: 1, recovery: false }) };
    const text = workoutInstructions("2027-02-09", item);
    expect(text).toContain("9 Feb 2027");
    expect(text).toContain("40 min");
    expect(text).toContain("Front squat");
    expect(text).toContain("67.5 kg");
    expect(text).toContain("1. Warm up\n2. Lift\n3. Rest\n4. Lift");
    expect(text).not.toMatch(/private|90 kg/);
    const timed = workoutInstructions("2027-02-08", walkthrough().accepted!.sessions[0]!);
    expect(timed).toMatch(/0:00–10:00.*\n10:00–34:00.*\n34:00–40:00/);
  });

  it("shows conflicting priorities separately, with no inferred priority or duration", () => {
    expect(goalDetails(goal)).toEqual([]);
    const same = goalDetails({ ...goal, statedPriority: "B", eventRecord: { priority: "B" } });
    expect(same).toEqual([priorityLabels.B]);
    const conflict = goalDetails({ ...goal, statedPriority: "A", statedExpectedMinutes: 390,
      eventRecord: { priority: "B", targetDistanceKm: 155, avgPowerW: 165 } });
    expect(conflict[0]).toContain(`${priorityLabels.A} in Coach · ${priorityLabels.B} in Events`);
    expect(conflict[0]).toContain("6 h 30 min");
    expect(conflict[1]).toMatch(/155 km.*165 W/);
    const ride = { ...goal, title: "Harbour loop — 155 km" };
    expect(goalDetails({ ...ride, eventRecord: { targetDistanceKm: 155 } })).toEqual([]);
    expect(goalDetails({ ...ride, eventRecord: { targetDistanceKm: 55 } }).join(" ")).toContain("55 km");
    expect(goalDetails({ ...goal, eventRecord: { paceSecPerKm: 304 } }).join(" ")).toContain("5:04/km");
  });

  it("counts the first phase from its approval and places the goal at its actual date", () => {
    const state = walkthrough();
    const plan = state.accepted!;
    state.archive.push({ week: state.week, plan, results: [] });
    state.week = "2027-02-22";
    const timeline = seasonTimeline(plan, state, { ...example, asOf: "2027-02-24" });
    expect(timeline[0]).toMatchObject({ from: "2027-02-08", featured: true, position: "Week 3 of 4", goals: [] });
    expect(timeline[1]).toMatchObject({ from: "2027-03-08", featured: false, goals: [example.goals[0]] });
  });

  it("DC-K4: compares similar distances and names every difference instead of assuming equal effort", () => {
    const run = { sport: "run", date: "2027-02-01", minutes: 27, metres: 5000, effort: 5, watch: { ascentM: 40 } };
    const next = { ...run, date: "2027-02-07", minutes: 26 };
    const read = (change: object) => progressComparison([run, { ...next, ...change }], goal, "run");
    expect(read({})?.basis).toEqual([
      "1 Feb 2027 · 27:00 · Effort 5/10 · 40 m ascent", "7 Feb 2027 · 26:00 · Effort 5/10 · 40 m ascent",
    ]);
    expect(read({})?.change).toBe("1 min faster at the same effort (5/10)");
    for (const change of [{ effort: 4 }, { effort: undefined, unverifiedLogRpe: 5 }]) {
      expect(read(change)?.change).toMatch(/faster.*effort/i);
      expect(read(change)?.change).not.toContain("same effort");
    }
    expect(read({ metres: 4900 })?.change).toMatch(/s\/km faster/);
    // A recent like-for-like effort is the reference, not an old one that matches the distance to the metre.
    const old = { ...run, date: "2026-03-01", minutes: 30 };
    expect(progressComparison([old, { ...run, metres: 4950 }, next], goal, "run")?.basis[0]).toMatch(/^1 Feb 2027/);
    // Held out: a hillier course is shown without calling it faster or slower.
    expect(read({ watch: { ascentM: 90 } })?.change).toBe("Different ascent");
    for (const change of [{ metres: 6000 }, { mayBeSetSpan: true as const }, { setting: "indoor" as const },
      { watch: { ascentM: 40, intervals: { repeats: 5, workMetres: 1000 } } }])
      expect(read(change)).toBeUndefined();
  });

  it("DC-K4: sets outings without a distance side by side by length only", () => {
    const ride = { sport: "bike", date: "2027-02-01", minutes: 60 };
    const longer = { ...ride, date: "2027-02-07", minutes: 75 };
    expect(progressComparison([ride, longer], goal, "bike")?.change).toBe("15 min longer than before");
    expect(progressComparison([ride, { ...longer, setting: "indoor" as const }], goal, "bike")).toBeUndefined();
  });

  it("uses only moving time at the same pool length, including triathlon practice", () => {
    const swim = { sport: "swim", date: "2027-02-01", minutes: 35, metres: 1200, effort: 6, watch: { movingSeconds: 1700, poolLengthM: 25 } };
    const next = { ...swim, date: "2027-02-08", watch: { movingSeconds: 1620, poolLengthM: 25 } };
    const tri = { ...goal, sport: "triathlon" };
    expect(progressComparison([swim, next], tri, "swim")?.basis[1]).toContain("27:00");
    expect(progressComparison([swim, { ...next, watch: { ...next.watch, poolLengthM: 50 } }], tri, "swim")).toBeUndefined();
  });

  it("counts only repeated sets of the same lift, reps and load", () => {
    const goal = { sport: "strength", title: "Meet", date: null, eventRecord: { targetLiftsKg: { squat: 100, deadlift: 85 } } };
    const set = { exercise: "Conventional Deadlift", kg: 42, reps: 5 };
    const work = { sport: "strength", date: "2027-02-01", minutes: null, sets: [set, { ...set, reps: 4 }] };
    const next = { ...work, date: "2027-02-06", sets: [{ ...set }, { ...set }, { ...set, kg: 45 }, { ...set, exercise: "Squat" }] };
    const history = [example.history[0]!, work, next];
    const index = liftIndex(history, [{ workout: 1, set: 0, lift: "deadlift" }, { workout: 1, set: 1, lift: "deadlift" },
      { workout: 2, set: 0, lift: "deadlift" }, { workout: 2, set: 1, lift: "deadlift" }, { workout: 2, set: 2, lift: "deadlift" }]);
    const practice = history.slice(1);
    const [squat, deadlift] = targetLifts(goal).map(({ lift }) => liftPractice(practice, index, lift));
    expect(squat?.row).toBeUndefined();
    expect(deadlift?.comparison?.basis).toEqual(["1 Feb 2027 · 1 × 5 at 42 kg", "6 Feb 2027 · 2 × 5 at 42 kg"]);
    expect(liftPractice(practice, new Map(), "deadlift").row).toBeUndefined();
    expect(goalPractice(history, { ...goal, eventRecord: { targetTotalKg: 300 } }, "strength").row).toBeUndefined();
  });

  it("uses recent practice at the actual target instead of comparing an unrelated distance or estimated time", () => {
    const workout = { sport: "run", date: "2027-02-01", minutes: 27, metres: 5000, effort: 5 };
    const latest = { ...workout, date: "2027-02-07", minutes: 45, metres: 8000 };
    const history = [workout, { ...workout, date: "2027-02-02" }, latest];
    expect(goalPractice(history, goal, "run").row).toBe(latest);
    expect(goalPractice(history, { ...goal, distanceKm: 5 }, "run").comparison).toBeDefined();
    const estimated = { ...workout, date: "2027-02-06", mayBeSetSpan: true as const };
    const exact = goalPractice([...history.slice(0, 2), estimated, latest], { ...goal, distanceKm: 5 }, "run");
    expect(exact.row).toBe(estimated);
    expect(exact.comparison).toBeUndefined();
  });

  it("keeps the most recent open-water swim instead of presenting an old pair of pool swims as the latest result", () => {
    const tri = { ...goal, sport: "triathlon" };
    const pool = { sport: "swim", date: "2027-02-01", minutes: 28, metres: 1400, effort: 6, watch: { movingSeconds: 1500, poolLengthM: 25 } };
    const lake = { ...pool, date: "2027-02-07", watch: { movingSeconds: 1600, openWater: true as const } };
    const latest = goalPractice([pool, { ...pool, date: "2027-02-03" }, lake], tri, "swim");
    expect(latest.row).toBe(lake);
    expect(latest.comparison).toBeUndefined();
  });

  it("DC-K4: keeps only the applicable approved phase checkpoint, never a proposal or prior phase", () => {
    const state = walkthrough();
    const athlete = { ...example, asOf: state.week, live: true as const };
    state.approvedGoals = athlete.goals;
    const active = state.accepted!.phases[0]!;
    state.pending = structuredClone(state.accepted);
    state.pending!.phases[0]!.outlook!.checkpoint = "Proposed only";
    expect(currentReview(athlete, state)).toEqual({ checkpoint: active.outlook!.checkpoint, reassess: state.accepted!.reassess });
    expect(currentReview({ ...athlete, asOf: "2027-02-15" }, state)).toBeUndefined();
    expect(currentReview({ ...athlete, limitations: ["Knee"] }, state)).toBeUndefined();
    expect(currentReview({ ...athlete, goals: [goal] }, state)).toBeUndefined();
    active.outlook!.sports = [{ ...active.outlook!.sports[0]!, sport: "swim" }];
    expect(currentReview(athlete, state)?.checkpoint).toBeUndefined();
  });

  it("keeps a fitness block end apart from an event date, with years", () => {
    expect(goalDates({ ...goal, startsOn: "2026-12-28", blockThrough: "2027-02-21" })).toBe("Fitness block 28 Dec 2026 – 21 Feb 2027");
    expect(goalDates({ ...goal, blockThrough: "2027-02-21" })).toBe("Fitness block to 21 Feb 2027");
    expect(goalDates({ ...goal, date: "2028-06-18" })).toBe("Event 18 Jun 2028");
    expect(goalDates({ ...goal, date: "2028-06-18", targetOnly: true })).toBe("Target 18 Jun 2028");
    expect(goalDates({ ...goal, date: "2028-06-18", startsOn: "2027-01-04" })).toBe("From 4 Jan 2027 · Event 18 Jun 2028");
  });

  it("does not invent a date that was not given", () => {
    expect(goalDates(goal)).toBe("No date");
    expect(goalDates({ ...goal, startsOn: "2027-01-04" })).toBe("From 4 Jan 2027");
    expect(limitText({ modality: "bike", maxMinutes: 60 })).toBe("Ride · up to 60 min");
  });

  it("orders blocks from their start, then dated goals, leaving undated goals last", () => {
    const event = { ...goal, date: "2027-02-14" };
    const block = { ...goal, startsOn: "2027-01-10", blockThrough: "2027-03-01" };
    expect([goal, event, block].toSorted(byGoalDate)).toEqual([block, event, goal]);
  });

  it("states what a limit or absence covers", () => {
    expect(limitText({ modality: "run", maxMinutes: 45, days: ["Tue", "Thu"], until: "2027-01-10" }))
      .toBe("Run · up to 45 min · Tue, Thu · Until 10 Jan 2027");
    expect(absenceText({ from: "2026-12-30", until: "2027-01-02" })).toBe("All training · 30 Dec 2026 – 2 Jan 2027");
    expect(absenceText({ modality: "swim", from: "2027-01-05", until: "2027-01-05" })).toBe("Swim · 5 Jan 2027");
  });
});
