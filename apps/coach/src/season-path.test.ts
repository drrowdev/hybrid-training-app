import { expect, it } from "vitest";
import { consult } from "./head-coach";
import { example } from "./sample";
import { crowdedLines, horizonLines, seasonBrief, shortfallLines } from "./season-path";
import { decide, journal, openings, planningState, respond, reviewReady, seasonConflict, start, type Evidence, type Journal } from "./training";

const athlete: Evidence = { ...example, goals: [{ sport: "bike", date: "2027-03-14", title: "Road race" }] };
const state = start(athlete);
const phase = (through: string, minutes: number) => ({ through, focus: "Endurance", rationale: "Build gradually.",
  outlook: { sports: [{ sport: "bike" as const, minutes, longestMinutes: minutes, sessions: 1, intensity: "Easy" }],
    paused: [], restReason: null, checkpoint: "Compare effort on the same stretch." } });

it("DC-K4: reconcile only a future example whose long workouts compete for the same day", async () => {
  const limited = { ...athlete, allowsDoubles: false, limits: ["swim", "bike"].map(modality => ({
    modality, days: ["Tue" as const, "Thu" as const], maxMinutes: 40,
  })) };
  const first = phase("2027-02-21", 40);
  const milestone = phase("2027-03-14", 70);
  const combined = { ...milestone.outlook, sports: [...milestone.outlook.sports,
    { sport: "swim", minutes: 85, longestMinutes: 45, sessions: 2, intensity: "Steady" }] };
  const draft = { message: { why: "Your ride felt hard.", tradeoff: "Keep it comfortable.", basedOn: [] },
    followUp: null, proposal: { progression: "Endurance", reassess: "Compare effort on familiar climbs.",
      milestones: [first, { ...milestone, outlook: combined }], paused: [], restReason: null, intent: ["bike"],
      week: { Mon: [{ sport: "bike", minutes: 35, purpose: "Easy", steps: ["Flat route"], stepMinutes: [35] }] } } };
  const request = { state: { ...state, regularDays: ["Tue" as const, "Thu" as const, "Sat" as const] },
    action: "plan" as const, available: ["Mon" as const], question: "Plan", mode: "manual" as const };
  const shorter = { ...combined, sports: [combined.sports[0]!, { ...combined.sports[1]!, minutes: 80, longestMinutes: 40 }] };
  const result = await consult({ ...request, athlete: limited }, async (_, raw, schema) => {
    const brief = JSON.parse(raw);
    expect(brief.regularDays).toEqual(request.state.regularDays);
    expect(brief.availableDays).toEqual(["Mon"]);
    if (!brief.problem) return draft;
    expect(schema.required).toEqual(["outlook"]);
    expect(brief.repairContext.phase).toBe(2);
    for (const day of request.state.regularDays) expect(brief.problem).toContain(day);
    return { outlook: shorter };
  });
  expect(result.proposal?.phases.map(p => p.outlook?.sports)).toEqual([first.outlook.sports, shorter.sports]);
  expect(result.proposal?.sessions).toMatchObject([{ day: "Mon", sport: "bike", minutes: 35 }]);
  await expect(consult({ ...request, athlete: limited }, async (_, raw) =>
    JSON.parse(raw).problem ? { outlook: combined } : draft)).rejects.toMatchObject({
    code: "session_limit", path: ["proposal", "milestones", 1, "outlook"],
  });
  for (const changes of [{ allowsDoubles: true }, { limits: limited.limits.slice(1) }]) {
    const accepted = await consult({ ...request, athlete: { ...limited, ...changes } }, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return draft;
    });
    expect(accepted.proposal?.phases[1]?.outlook?.sports).toEqual(combined.sports);
  }
});

it("DC-K4: warn when each sport fits alone but no week holds them together", () => {
  const days = ["Tue" as const, "Thu" as const, "Sat" as const];
  const base: Journal = { ...state, week: "2027-02-15", regularDays: days, available: days };
  const record: Evidence = { ...athlete, allowsDoubles: false, weeklyLimit: 180 };
  const p = phase("2027-02-28", 90);
  const ride = p.outlook.sports[0]!;
  const both = [{ ...p, outlook: { ...p.outlook, sports: [{ ...ride, sport: "run" as const, minutes: 60, longestMinutes: 60 }, ride] } }];
  const swims = (minutes: number): Evidence => ({ ...record, bookings: ["2027-02-16", "2027-02-23"].map(date =>
    ({ date, sport: "swim" as const, title: "Club", minutes, timeBasis: "stated" as const })) });
  const away = (...dates: string[]): Evidence => ({ ...swims(30), absences: dates.map(date => ({ from: date, until: date })) });
  expect(crowdedLines(swims(30), base, both)).toEqual([]);
  expect(crowdedLines(swims(31), base, both)).toEqual([
    "Run and Ride: the example week through 28 Feb 2027 doesn't fit together. It needs 150 min; the 180-minute weekly limit leaves at most 149 min beside booked and other training."]);
  expect(crowdedLines(away("2027-02-18", "2027-02-25"), base, both)[0]).toContain("It needs 2 separate days");
  // One week that holds the whole example is enough.
  expect(crowdedLines(away("2027-02-18"), base, both)).toEqual([]);
  expect(crowdedLines({ ...away("2027-02-18", "2027-02-25"), allowsDoubles: true }, base, both)).toEqual([]);
});

it("DC-K4: a short stated booking doesn't take the long workout's place, and two short ones don't either", () => {
  const base: Journal = { ...state, week: "2027-02-15", regularDays: ["Tue", "Sat"], available: ["Tue", "Sat"] };
  const p = phase("2027-02-28", 80);
  const ride = p.outlook.sports[0]!;
  const both = [{ ...p, outlook: { ...p.outlook, sports: [ride, { ...ride, sport: "swim" as const, minutes: 70, longestMinutes: 70 }] } }];
  const saturdays = (...minutes: number[]): Evidence => ({ ...athlete, allowsDoubles: false, weeklyLimit: 150,
    bookings: ["2027-02-20", "2027-02-27"].flatMap(date => minutes.map(m =>
      ({ date, sport: "bike" as const, title: "Club", minutes: m, timeBasis: "stated" as const }))) });
  expect(crowdedLines(saturdays(80), base, both)).toEqual([]);
  expect(crowdedLines(saturdays(25), base, both)[0]).toContain("at most 125 min");
  expect(crowdedLines(saturdays(30, 30), base, both)[0]).toContain("doesn't fit together");
  // One sport alone, with no stated steps to report it.
  expect(crowdedLines(saturdays(25), { ...base, regularDays: ["Sat"], available: ["Sat"] }, [p])).toEqual([
    "Ride: the example week through 28 Feb 2027 doesn't fit around your days, limits and other training."]);
});

it("DC-K4 held out: every stated rise needs a week that also holds the other sport", () => {
  const base: Journal = { ...state, week: "2027-02-15", regularDays: ["Tue", "Thu"], available: ["Tue", "Thu"] };
  const first = phase("2027-02-14", 60);
  const next = phase("2027-02-28", 80);
  const ride = next.outlook.sports[0]!;
  const phases = [
    { ...first, outlook: { ...first.outlook, sports: [...first.outlook.sports, { ...ride, sport: "run" as const, minutes: 40, longestMinutes: 40 }] } },
    { ...next, outlook: { ...next.outlook, sports: [ride, { ...ride, sport: "run" as const, minutes: 60, longestMinutes: 60 }],
      bridge: { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-14", fromMinutes: 60 } } },
  ];
  const record: Evidence = { ...athlete, allowsDoubles: false, history: [] };
  expect(crowdedLines(record, base, phases)).toEqual([]);
  expect(crowdedLines({ ...record, absences: [{ from: "2027-02-18", until: "2027-02-18" }] }, base, phases)).toEqual([
    "Ride and Run: together, the Ride steps reach about 70 min by 28 Feb 2027, not 80. Run has no stated steps, so that rise is unchecked."]);
});

it("DC-K4: the order of shared room decides how far the steps get", () => {
  const days = ["Wed" as const, "Sun" as const];
  const base: Journal = { ...state, week: "2027-02-15", regularDays: days, available: days };
  const before = phase("2027-02-14", 50);
  const target = phase("2027-03-07", 75);
  const swim = { ...target.outlook.sports[0]!, sport: "swim" as const };
  const ride = { ...swim, sport: "bike" as const, minutes: 40, longestMinutes: 40 };
  const phases = [
    { ...before, outlook: { ...before.outlook, sports: [{ ...swim, minutes: 50, longestMinutes: 50 }, ride] } },
    { ...target, outlook: { ...target.outlook, sports: [swim, ride],
      bridge: { sport: "swim" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-14", fromMinutes: 50 } } },
  ];
  // Tuesday's bookings leave this much of 130 min for the swim beside the ride.
  const room = (...swims: number[]) => crowdedLines({ ...athlete, allowsDoubles: false, weeklyLimit: 130, history: [],
    bookings: swims.map((minutes, i) => ({ date: ["2027-02-16", "2027-02-23", "2027-03-02"][i]!, sport: "strength" as const,
      title: "Club", minutes: 130 - 40 - minutes, timeBasis: "stated" as const })) }, base, phases);
  expect(room(55, 65, 75)).toEqual([]);
  expect(room(60, 70, 75)).toEqual([]);
  for (const short of [room(60, 60, 75), room(75, 70, 60)]) expect(short).toEqual([
    "Swim and Ride: together, the Swim steps reach about 70 min by 7 Mar 2027, not 75."]);
});

it("DC-K4: dated session limits leave both long workouts one shared day", () => {
  const base: Journal = { ...state, week: "2027-02-15", regularDays: ["Mon", "Sun"], available: ["Mon", "Sun"] };
  const p = phase("2027-02-28", 90);
  const ride = p.outlook.sports[0]!;
  const both = [{ ...p, outlook: { ...p.outlook, sports: [{ ...ride, sport: "swim" as const }, ride] } }];
  const limits = ["swim", "bike"].map(modality => ({ modality, days: ["Mon" as const], maxMinutes: 45 }));
  const record: Evidence = { ...athlete, allowsDoubles: false };
  expect(crowdedLines({ ...record, limits }, base, both)[0]).toContain("time and the days");
  expect(crowdedLines(record, base, both)).toEqual([]);
});

it("DC-K4 held out: count outside days once, not a dated booking or a delegated programme", () => {
  const usual: Journal = { ...state, regularDays: ["Tue", "Thu"], available: ["Mon", "Wed", "Fri"] };
  const record: Evidence = { ...athlete, allowsDoubles: false,
    external: [{ sport: "strength", days: ["Tue"], minutes: 30 }],
    bookings: [{ date: "2027-02-18", sport: "swim", title: "Pool", minutes: 30 }] };
  const p = phase("2027-03-14", 50);
  const ride = p.outlook.sports[0]!;
  const strength = { ...ride, sport: "strength" as const, minutes: 30, longestMinutes: 30 };
  const twoRides = { ...ride, sessions: 2, minutes: 80 };
  const conflict = (sports: (typeof ride | typeof strength)[], journal = usual) =>
    seasonConflict(record, journal, [{ ...p, outlook: { ...p.outlook, sports } }]);
  expect(conflict([ride, strength])).toBeNull();
  expect(conflict([twoRides])).not.toBeNull();
  const delegated = { ...usual, delegated: ["strength"] };
  expect(conflict([twoRides], delegated)).toBeNull();
  expect(conflict([twoRides, strength], delegated)).not.toBeNull();
});

it("DC-K4: the supporting sessions must fit in whole minutes as well as the longest outing", () => {
  const usual: Journal = { ...state, regularDays: ["Tue", "Thu", "Sat"] };
  const p = phase("2027-03-14", 50);
  const estimate = { ...p, outlook: { ...p.outlook, sports: [{ ...p.outlook.sports[0]!, sessions: 3, minutes: 111 }] } };
  const conflict = (maxMinutes: number) => seasonConflict({ ...athlete, allowsDoubles: false,
    limits: [{ modality: "bike", days: ["Tue", "Thu"], maxMinutes }] }, usual, [estimate]);
  expect(conflict(30.5)).not.toBeNull();
  expect(conflict(31)).toBeNull();
});

it("DC-K4: a lost week changes the remaining steps, not the approved estimates or the athlete's limits", () => {
  const phases = [phase("2027-02-14", 155), phase("2027-03-07", 200)];
  const paths = (absences: Evidence["absences"]) => seasonBrief({ ...athlete, absences }, state, phases).paths;
  expect(paths([])[1]).toMatchObject({ openWeeks: 3, evenStepMinutes: 15, withoutLastMinutes: 185,
    losingOneWeek: { riseMinutes: 30, between: ["2027-02-08", "2027-02-22"] } });
  const away = { from: "2027-02-22", until: "2027-02-28" };
  expect(paths([away])[1]).toMatchObject({ openWeeks: 2, evenStepMinutes: 23, withoutLastMinutes: 178 });
  expect(paths([{ ...away, modality: "swim" }])).toEqual(paths([]));
  expect(phases[1]!.outlook.sports[0]!.longestMinutes).toBe(200);
});

it("DC-K4: reconcile the coach's own impossible progression in the affected outlook only", async () => {
  const before = phase("2027-02-14", 155);
  const build = phase("2027-03-07", 200);
  const bridge = { sport: "bike", maxStepMinutes: 15, easierWeeks: 1 };
  const draft = { message: { why: "Your longer ride felt harder.", tradeoff: "Save speed for later.", basedOn: [] },
    followUp: null, proposal: { progression: "Build endurance", reassess: "Check the last climb.",
      milestones: [before, { ...build, outlook: { ...build.outlook, bridge } }, phase("2027-03-14", 40)],
      paused: [], restReason: null, intent: ["bike"], week: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [],
        Sat: [{ sport: "bike", minutes: 85, purpose: "Easy", steps: ["Flat route"], stepMinutes: [85] }], Sun: [] } } };
  const input = { athlete, state, action: "plan" as const, question: "Plan the season.", mode: "manual" as const };
  const result = await consult(input, async (_, raw, schema) => {
    const brief = JSON.parse(raw);
    expect(brief.preparation.events[0].openWeeks).toBe(4);
    if (!brief.problem) return draft;
    expect(schema.required).toEqual(["outlook"]);
    expect(brief.repairContext.phase).toBe(2);
    return { outlook: { ...phase(build.through, 185).outlook, bridge } };
  });
  expect(result.proposal?.phases.map(p => p.outlook?.sports[0]?.longestMinutes)).toEqual([155, 185, 40]);
  expect(result.proposal?.sessions[0]?.minutes).toBe(85);
  await expect(consult(input, async (_, raw) => JSON.parse(raw).problem ?
    { outlook: { ...build.outlook, bridge } } : draft)).rejects.toMatchObject({ code: "season_review" });

  const accepted = decide(respond(athlete, state, input.question, result, "plan"), true, athlete);
  const approved = journal.parse(JSON.parse(JSON.stringify(accepted)));
  expect(approved.accepted?.phases[1]?.outlook?.bridge).toEqual({ ...bridge, after: before.through, fromMinutes: 155 });
  const original = structuredClone(approved);
  const away = { from: "2027-02-22", until: "2027-02-28" };
  const changed = { ...athlete, live: true as const, absences: [away] };
  expect(reviewReady(approved, changed)).toBe(true);
  expect(reviewReady(approved, { ...changed, absences: [{ ...away, modality: "run" }] })).toBe(false);
  expect(reviewReady(approved, { ...changed, absences: [{ ...away, until: "2027-02-27" }] })).toBe(false);
  const returning = { ...approved, week: "2027-02-01" };
  expect(reviewReady(returning, { ...changed, asOf: "2027-02-10" })).toBe(true);
  expect(reviewReady(returning, { ...changed, asOf: "2027-02-15" })).toBe(false);
  const offered = await consult({ athlete: changed, state: approved, action: "adjust", mode: "automatic", question: "Review" },
    async (_, raw, schema) => {
      const brief = JSON.parse(raw);
      expect(brief.preparation.paths.find((item: { through: string }) => item.through === build.through))
        .toMatchObject({ openWeeks: 2, approvedSteps: { increases: 2, easierWeeks: 1, spareWeeks: -1,
          spareWeeksIfBlockedWeeksWereEasier: 0, reachableMinutes: 170 } });
      expect(schema).toMatchObject({ properties: { decision: { enum: ["ask", "revise"] } } });
      return { decision: "revise", message: draft.message, followUp: null,
        proposal: { ...draft.proposal, intent: [], changes: { refs: [], reason: "Protect the easier week." },
          week: Object.fromEntries(Object.keys(draft.proposal.week).map(day => [day, []])),
          milestones: [before, { ...build, outlook: { ...phase(build.through, 170).outlook, bridge } }, phase("2027-03-14", 40)] } };
    });
  const revision = respond(changed, approved, "Review", offered, "adjust", undefined, "automatic");
  expect(revision.accepted).toEqual(original.accepted);
  expect(revision.pending?.sessions).toEqual(approved.accepted?.sessions);
  expect(revision.pending?.phases[1]?.outlook?.sports[0]?.longestMinutes).toBe(170);
  expect(decide(revision, false, changed).accepted).toEqual(original.accepted);
  expect(decide(revision, true, changed).accepted).toEqual(revision.pending);
  expect(approved).toEqual(original);
});

it("DC-K4: a kept season still states the approved step that no longer fits, without cutting it", async () => {
  const record: Evidence = { ...athlete, live: true, asOf: "2027-02-22",
    history: [{ date: "2027-02-17", sport: "bike", minutes: 65 }] };
  const through = "2027-03-14";
  const entry = phase(through, 135);
  const bridge = { sport: "bike" as const, maxStepMinutes: 15, easierWeeks: 1, after: "2027-02-07", fromMinutes: 90 };
  const journalWith = (target: number): Journal => ({ ...start(record), week: "2027-02-22", accepted: {
    sessions: [], block: "Build", reassess: "Check effort",
    phases: [{ ...entry, outlook: { ...phase(through, target).outlook, bridge } }] } });
  const retain = { seasonReview: { comparison: "Much the same.", path: "On course.", decision: "retain" },
    message: "Keep the plan.", proposal: null, followUp: "Which day suits a long ride?" };
  const run = async (state: Journal) => {
    let brief: ReturnType<typeof seasonBrief> | undefined;
    const reply = await consult({ athlete: record, state, action: "adjust", mode: "manual", question: "How is it going?" },
      async (_, raw) => { brief = JSON.parse(raw).preparation; return retain; });
    return { reply, path: brief!.paths[0]! };
  };
  const behind = await run(journalWith(135));
  expect(behind.path.approvedSteps).toMatchObject({ spareWeeks: -3, reachableMinutes: 95 });
  expect(behind.reply.message).toMatch(/135 min.*65 min.*95 min/);
  expect(behind.reply.proposal).toBeNull();
  // The same record against a target the steps still reach adds nothing.
  expect((await run(journalWith(95))).reply.message).toBe(retain.message);
});

it("DC-K4 held out: later targets follow a missed step; improving, declining and missing records differ", () => {
  const phases = [
    { ...phase("2027-02-28", 100), outlook: { ...phase("2027-02-28", 100).outlook,
      bridge: { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-07", fromMinutes: 70 } } },
    { ...phase("2027-03-14", 120), outlook: { ...phase("2027-03-14", 120).outlook,
      bridge: { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-28", fromMinutes: 100 } } },
  ];
  const paths = (minutes?: number) => seasonBrief({ ...athlete, asOf: "2027-02-22",
    history: minutes ? [{ date: "2027-02-17", sport: "bike", minutes }] : [] },
  { ...state, week: "2027-02-22" }, phases).paths;
  const improving = paths(90);
  expect(improving.map(p => [p.basis, p.from.value])).toEqual([
    ["longest timed session in a representative recent week", 90], ["phase estimate", 100]]);
  expect(improving[1]).toMatchObject({ lastRecordedWeek: { week: "2027-02-15", value: 90 } });
  const declining = paths(40);
  expect(declining[0]?.approvedSteps).toMatchObject({ spareWeeks: -5, reachableMinutes: 50 });
  expect(declining[1]).toMatchObject({ basis: "reachable after an earlier shortfall", from: { value: 50 },
    approvedSteps: { reachableMinutes: 60 } });
  expect(paths().map(p => p.basis)).toEqual(["phase estimate"]);
});

it("DC-K4: a first-phase progression is checked from recorded work and says when no week is spare", async () => {
  const record: Evidence = { ...athlete, asOf: "2027-02-08",
    history: [{ date: "2027-02-03", sport: "bike", minutes: 90 }] };
  const input = { athlete: record, state: { ...state, week: "2027-02-08" }, action: "plan" as const,
    question: "Plan the season.", mode: "manual" as const };
  const draft = (easierWeeks: number) => ({ message: { why: "Your ride went well.", tradeoff: "Less speed.", basedOn: [] },
    followUp: null, proposal: { progression: "Build endurance", reassess: "Check the last climb.",
      milestones: [{ ...phase("2027-02-28", 120), outlook: { ...phase("2027-02-28", 120).outlook,
        bridge: { sport: "bike", maxStepMinutes: 15, easierWeeks } } }, phase("2027-03-14", 60)],
      paused: [], restReason: null, intent: ["bike"],
      week: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [],
        Sat: [{ sport: "bike", minutes: 90, purpose: "Easy", steps: ["Flat route"], stepMinutes: [90] }], Sun: [] } } });
  const tight = await consult(input, async () => draft(1));
  expect(tight.proposal?.phases[0]?.rationale).toContain("105 min");
  expect(tight.proposal?.phases[0]?.outlook?.bridge).toMatchObject({ after: "2027-02-07", fromMinutes: 90 });
  expect((await consult(input, async () => draft(0))).proposal?.phases[0]?.rationale).not.toContain("105 min");
});

it("DC-K4: one short week doesn't become the start of a progression; a sustained change does", () => {
  const through = "2027-03-14";
  const now = { ...state, week: "2027-02-22" };
  const start = (...weeks: [string, number][]) => seasonBrief({ ...athlete, asOf: "2027-02-22",
    history: weeks.map(([date, minutes]) => ({ date, sport: "bike" as const, minutes })) }, now, [phase(through, 150)]).paths[0]?.from;
  const established: [string, number][] = [["2027-02-03", 120], ["2027-02-10", 125]];
  expect(start(...established, ["2027-02-17", 25])).toEqual({ week: "2027-02-01", value: 120 });
  expect(start(...established, ["2027-02-17", 135])).toEqual({ week: "2027-02-15", value: 135 });
  expect(start(["2027-02-03", 120], ["2027-02-10", 40], ["2027-02-17", 45])).toEqual({ week: "2027-02-15", value: 45 });
  // Held out: an old long outing across a gap, and one outside the window, are history rather than a start.
  expect(start(["2026-12-23", 140], ["2026-12-30", 140], ["2027-02-17", 50])).toEqual({ week: "2027-02-15", value: 50 });
  expect(start(["2026-09-02", 200], ["2027-02-17", 50])).toEqual({ week: "2027-02-15", value: 50 });
  // Two observations can't show a sustained change, so the earlier one stays the comparison.
  expect(start(["2027-02-10", 100], ["2027-02-17", 15])).toEqual({ week: "2027-02-08", value: 100 });
  expect(start(["2027-02-03", 100], ["2027-02-10", 15], ["2027-02-17", 15])).toEqual({ week: "2027-02-15", value: 15 });
  // Held out: another sport with only two observations, shown with the shorter latest week beside it.
  const sparse = seasonBrief({ ...athlete, asOf: "2027-02-22", history: [
    { date: "2027-02-03", sport: "swim", minutes: 55 }, { date: "2027-02-17", sport: "swim", minutes: 20 }] }, now,
  [{ through, focus: "Swim", rationale: "Steady", outlook: { checkpoint: "Compare",
    sports: [{ sport: "swim", sessions: 1, minutes: 120, longestMinutes: 120, intensity: "Easy" }],
    bridge: { sport: "swim", maxStepMinutes: 1, easierWeeks: 0, after: "2027-02-21", fromMinutes: 55 } } }]);
  expect(sparse.paths[0]).toMatchObject({ from: { value: 55 }, lastRecordedWeek: { value: 20 } });
  expect(shortfallLines(sparse)[0]).toMatch(/From 55 min .*reached 20 min/);
});

it("DC-K4: lifting minutes aren't a load path, and distance arithmetic carries its source", () => {
  const record: Evidence = { ...athlete, goals: [
    { sport: "strength", date: null, blockThrough: "2027-03-14", title: "Lifting" },
    { sport: "run", date: "2027-03-14", title: "Half", distanceKm: 21 },
  ], history: [
    { date: "2027-02-01", sport: "strength", minutes: 95 },
    { date: "2027-02-02", sport: "run", minutes: 50, metres: 7000 },
  ] };
  const lifting = { ...phase("2027-03-14", 60), outlook: { sports: [
    { sport: "strength" as const, minutes: 120, longestMinutes: 100, sessions: 2, intensity: "Moderate" }],
    paused: [], restReason: null, checkpoint: "Compare the same sets." } };
  const { events, paths } = seasonBrief(record, { ...state, week: "2027-02-08" }, [lifting]);
  expect(paths).toEqual([]);
  expect(events.find(e => e.sport === "strength")).not.toHaveProperty("longest");
  expect(events.find(e => e.goalIndex === 1 && e.sport === "run"))
    .toMatchObject({ atRecordedPace: { minutes: 150, from: "2027-02-02", setting: "not stated" },
      lastRecordedWeek: { value: 50 } });
  // A farther indoor session doesn't become the basis for speed over a course.
  const indoor = { date: "2027-02-03", sport: "run" as const, minutes: 40, metres: 9000, setting: "indoor" as const };
  const pace = (history: Evidence["history"]) =>
    seasonBrief({ ...record, history }, { ...state, week: "2027-02-08" }, []).events
      .find(e => e.goalIndex === 1 && e.sport === "run");
  expect(pace([...record.history, indoor])).toMatchObject({ atRecordedPace: { minutes: 150, from: "2027-02-02" } });
  expect(pace([indoor])).not.toHaveProperty("atRecordedPace");
});

it("DC-K4: respect a dated cap on the available days without making it a permanent limit", async () => {
  const cap = { modality: "bike", maxMinutes: 155, from: "2027-02-15", until: "2027-02-28" };
  const limited = { ...athlete, live: true as const, limits: [cap] };
  const bridge = { sport: "bike" as const, maxStepMinutes: 15, easierWeeks: 1 };
  const build = (minutes: number) => {
    const p = phase("2027-03-07", minutes);
    return { ...p, outlook: { ...p.outlook, bridge } };
  };
  const draft = { message: { why: "Your longer ride felt harder.", tradeoff: "Save speed for later.", basedOn: [] },
    followUp: null, proposal: { progression: "Build endurance", reassess: "Check the last climb.",
      milestones: [phase("2027-02-14", 155), build(185), phase("2027-03-14", 40)],
      paused: [], restReason: null, intent: ["bike"],
      week: { Sat: [{ sport: "bike", minutes: 85, purpose: "Easy", steps: ["Flat route"], stepMinutes: [85] }] } } };
  const input = { athlete, state, available: ["Sat" as const], action: "plan" as const, question: "Plan", mode: "manual" as const };
  const original = await consult(input, async () => draft);
  const approved = decide(respond(athlete, state, input.question, original, "plan", input.available), true, athlete);
  expect(reviewReady(approved, limited)).toBe(true);
  expect(reviewReady(approved, { ...limited, limits: [{ ...cap, until: "2027-02-21" }] })).toBe(false);
  expect(reviewReady(approved, { ...limited, limits: [{ ...cap, maxMinutes: 170 }] })).toBe(false);
  expect(reviewReady(approved, { ...limited, limits: [{ ...cap, modality: "swim" }] })).toBe(false);
  const weekends = { ...limited, limits: [{ ...cap, days: ["Sat" as const] }] };
  expect(reviewReady(approved, weekends)).toBe(false);
  expect(reviewReady({ ...approved, regularDays: ["Sat"] }, weekends)).toBe(true);
  const revised = await consult({ ...input, athlete: limited }, async (_, raw, schema) => {
    const brief = JSON.parse(raw);
    if (!brief.problem) return draft;
    expect(schema.required).toEqual(["outlook"]);
    expect(brief.repairContext.phase).toBe(2);
    return { outlook: build(170).outlook };
  });
  expect(revised.proposal?.phases[1]?.outlook?.sports[0]?.longestMinutes).toBe(170);
  expect(revised.proposal?.sessions).toEqual(original.proposal?.sessions);
});

it("DC-K4: a booked week may cover one step, not two, and shares only dates and durations for judgment", () => {
  const before = phase("2027-02-14", 155);
  const build = phase("2027-03-07", 185);
  const bridge = { sport: "bike" as const, maxStepMinutes: 15, easierWeeks: 1, after: before.through, fromMinutes: 155 };
  const phases = [before, build, phase("2027-03-14", 40)].map(({ outlook: { sports, checkpoint }, ...p }) =>
    ({ ...p, outlook: { sports, checkpoint, ...(p.through === build.through && { bridge }) } }));
  const weekends: Journal = { ...state, regularDays: ["Sat"], accepted: { sessions: [], phases, block: "Build", reassess: "Check effort" } };
  const held = { date: "2027-02-27", sport: "bike", title: "Group ride", minutes: 170, id: "00000000-0000-4000-8000-000000000001" };
  const booked = { ...athlete, live: true as const, allowsDoubles: false, bookings: [held] };
  expect(reviewReady(weekends, booked)).toBe(false);
  // A week taken by another sport isn't an easier week.
  const swim = { ...held, sport: "swim" };
  expect(reviewReady(weekends, { ...booked, bookings: [swim] })).toBe(true);
  const multiple = { ...booked, bookings: [held, { ...held, date: "2027-02-28", minutes: null }] };
  const path = seasonBrief(multiple, weekends, phases).paths.find(p => p.through === build.through);
  expect(path).toMatchObject({ openWeeks: 2, approvedSteps: { increases: 2, spareWeeks: -1,
    spareWeeksIfBlockedWeeksWereEasier: 0 } });
  expect(path?.approvedSteps?.bookedWeeksToCheck).toEqual([{ week: "2027-02-22", bookings: [
    { date: held.date, minutes: 170 }, { date: "2027-02-28", minutes: null },
  ] }]);
  const gone = { from: "2027-03-01", until: "2027-03-07" };
  expect(reviewReady(weekends, { ...multiple, absences: [gone] })).toBe(true);
  const mixed: Journal = { ...weekends, regularDays: ["Mon", "Sat"] };
  const limited: Evidence = { ...booked, limits: [{ modality: "bike", days: ["Mon"], maxMinutes: 155 }],
    absences: [{ from: "2027-02-20", until: "2027-02-20" }] };
  expect(reviewReady(mixed, limited)).toBe(false);
  expect(seasonBrief(limited, mixed, phases).paths.find(p => p.through === build.through)?.approvedSteps)
    .toMatchObject({ limitedToMinutes: 170, spareWeeks: 0, includingBookings: { spareWeeks: 0 } });
  expect(reviewReady(mixed, { ...limited, bookings: [{ ...held, minutes: 30 }] })).toBe(false);
  expect(reviewReady(mixed, { ...limited, bookings: [{ ...held, sport: "swim" }] })).toBe(true);
  expect(reviewReady(mixed, { ...limited, absences: [...limited.absences, { from: "2027-03-06", until: "2027-03-06" }] })).toBe(true);
  expect(reviewReady(mixed, { ...limited, limits: [...limited.limits,
    { modality: "bike", from: held.date, until: held.date, maxMinutes: 160 }] })).toBe(true);
  expect(reviewReady(mixed, { ...limited, bookings: [{ ...held, minutes: null }] })).toBe(false);
});

it("DC-K4 held out: don't treat an earlier estimated swim or a missed week as measured progress", () => {
  const swimmer: Evidence = { ...example, live: true, asOf: "2027-02-21", goals: [],
    history: [{ date: "2027-02-10", sport: "swim", minutes: 30 }, { date: "2027-02-17", sport: "swim", minutes: 32, metres: 1200 }] };
  const first = { ...start(swimmer), week: "2027-02-15" };
  const through = "2027-03-14";
  const entry = { through, focus: "Swim", rationale: "Steady", outlook: {
    checkpoint: "Compare effort", sports: [{ sport: "swim" as const, sessions: 1, minutes: 50, longestMinutes: 50, intensity: "Easy" }],
    bridge: { sport: "swim" as const, maxStepMinutes: 5, easierWeeks: 1, after: "2027-02-07", fromMinutes: 30 } } };
  const active = { ...first, accepted: { sessions: [], phases: [entry], block: "Endurance", reassess: "Review" } };
  const next = planningState(active, "next", undefined, swimmer);
  const path = seasonBrief(swimmer, next, [entry]).paths[0];
  expect(path).toMatchObject({ openWeeks: 3, from: { value: 32 }, toMinutes: 50,
    approvedSteps: { increases: 4, maxStepMinutes: 5, easierWeeks: 1, elapsed: 2, minimumEasierWeeksLeft: 0, spareWeeks: -1 } });
  expect(seasonConflict(swimmer, next, [entry])).toBeNull();
  const capped = { ...swimmer, history: [{ date: "2027-02-17", sport: "swim", minutes: 35 }],
    limits: [{ modality: "swim", maxMinutes: 35, from: "2027-02-22", until: "2027-02-28" }] };
  expect(seasonBrief(capped, next, [entry]).paths[0]?.approvedSteps).toMatchObject({ spareWeeks: 0, limitedToMinutes: 45 });
  expect(seasonConflict(capped, next, [entry])).toBeNull();
  expect(seasonBrief({ ...swimmer, history: [] }, next, [entry]).paths).toEqual([]);
  const { bridge: _, ...old } = entry.outlook;
  const legacy = journal.parse({ ...active, accepted: { ...active.accepted, phases: [{ ...entry, outlook: old }] } });
  expect(seasonBrief(swimmer, next, legacy.accepted!.phases).paths[0]).not.toHaveProperty("approvedSteps");
});

it("DC-K4 held out: one triathlon deadline, independent leg availability, distances and recorded efforts", () => {
  const goal = { sport: "triathlon", date: "2027-02-28", title: "Multisport",
    course: { distance: "custom", runKm: 6, rideKm: 25, swimMetres: 850, from: "athlete" } };
  const record = { ...athlete, goals: [{ ...goal, targetOnly: true as const }], allowsDoubles: false,
    bookings: [{ date: "2027-02-15", sport: "swim", title: "Club", minutes: 40 }],
    absences: [{ modality: "bike", from: "2027-02-22", until: "2027-02-28" }],
    history: [...athlete.history, { sport: "bike", date: "2027-02-23", minutes: 150, metres: 50000 }] };
  const limited = { ...state, regularDays: ["Mon" as const] };
  const { events } = seasonBrief(record, limited, []);
  expect(events.find(e => e.sport === "bike")).toMatchObject({ openWeeks: 1, goalDistance: { metres: 25000 }, farthest: null });
  expect(events.find(e => e.sport === "swim")).toMatchObject({ openWeeks: 2, goalDistance: { metres: 850 }, longest: null });
  expect(events.find(e => e.sport === "run")).toMatchObject({ openWeeks: 2, goalDistance: { metres: 6000 },
    farthest: { date: "2027-02-01", metres: 6500, effort: 4 } });
  const race = seasonBrief({ ...record, goals: [goal] }, limited, []);
  expect(race.events.find(e => e.sport === "run")?.openWeeks).toBe(1);
});

it("DC-K4: a week still under way can raise a progression's start, never lower it", () => {
  const start = (monday: number) => seasonBrief({ ...athlete, asOf: "2027-02-22", history: [
    { date: "2027-02-03", sport: "bike" as const, minutes: 100 }, { date: "2027-02-10", sport: "bike" as const, minutes: 100 },
    { date: "2027-02-17", sport: "bike" as const, minutes: 15 }, { date: "2027-02-22", sport: "bike" as const, minutes: monday },
  ] }, { ...state, week: "2027-03-01" }, [phase("2027-03-14", 150)]).paths[0]?.from.value;
  expect(start(10)).toBe(100);
  expect(start(130)).toBe(130);
});

it("DC-K4: a target already reached this week isn't reported as out of reach", () => {
  const record: Evidence = { ...athlete, live: true, asOf: "2027-02-24",
    history: [{ date: "2027-02-17", sport: "bike", minutes: 60 }, { date: "2027-02-23", sport: "bike", minutes: 130 }] };
  const bridge = { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-28", fromMinutes: 60 };
  const entry = phase("2027-03-07", 120);
  const phases = [{ ...entry, outlook: { ...entry.outlook, bridge } }, phase("2027-03-14", 60)];
  const now = { ...start(record), week: "2027-02-22" };
  expect(shortfallLines(seasonBrief(record, now, phases))).toEqual([]);
  expect(seasonConflict(record, now, phases)).toBeNull();
  const short = { ...record, history: record.history.slice(0, 1) };
  expect(seasonConflict(short, now, phases)).toMatch(/no longer fits/);
});

it("DC-K4: a phase with no open week doesn't erase the length reached before it", () => {
  const record: Evidence = { ...athlete, goals: [{ sport: "bike", date: "2027-05-30", title: "Road race" }],
    history: [{ date: "2027-02-03", sport: "bike", minutes: 100 }],
    absences: [{ modality: "bike", from: "2027-02-15", until: "2027-02-28" }] };
  const now = { ...start(record), week: "2027-02-15" };
  const bridge = { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-14", fromMinutes: 100 };
  const away = phase("2027-02-28", 110);
  const back = phase("2027-03-14", 120);
  const { paths } = seasonBrief(record, now, [{ ...away, outlook: { ...away.outlook, bridge } },
    { ...back, outlook: { ...back.outlook, bridge: { ...bridge, after: "2027-02-28", fromMinutes: 110 } } }]);
  expect(paths[1]?.from.value).toBe(100);
  expect(shortfallLines({ paths: paths.slice(1) } as Parameters<typeof shortfallLines>[0])).toEqual([]);
});

it("DC-K4: recorded work keeps its share of the weekly limit, and a stated booking length holds", () => {
  const record: Evidence = { ...athlete, live: true, asOf: "2027-03-02", weeklyLimit: 120,
    goals: [{ ...athlete.goals[0]!, date: "2027-04-11" }],
    history: [{ date: "2027-03-01", sport: "swim", minutes: 50 }] };
  const now = { ...start(record), week: "2027-03-01", available: ["Wed" as const], regularDays: ["Wed" as const] };
  expect(openings(record, now)("bike", "2027-03-01", "2027-03-07")).toEqual([{ week: "2027-03-01", maxMinutes: 70 }]);

  const stated: Evidence = { ...athlete, weeklyLimit: 90, history: [{ date: "2027-02-03", sport: "bike", minutes: 100 }],
    bookings: ["2027-02-24", "2027-03-03"].map(date => ({ date, sport: "bike" as const, title: "Group ride", minutes: 50, timeBasis: "stated" as const })) };
  const next = { ...start(stated), week: "2027-02-22", available: ["Wed" as const], regularDays: ["Wed" as const] };
  const bridge = { sport: "bike" as const, maxStepMinutes: 10, easierWeeks: 0, after: "2027-02-21", fromMinutes: 100 };
  const entry = phase("2027-03-07", 120);
  const [line] = shortfallLines(seasonBrief(stated, next, [{ ...entry, outlook: { ...entry.outlook, bridge } }]));
  expect(line).toContain("more than 50 min");
  expect(line).not.toContain("about 100");
});

it("DC-K4: a goal nothing can check is listed, and a season short of an ongoing block says so", () => {
  const goals: Evidence["goals"] = [{ sport: "row", date: "2027-03-20", title: "2 km test" },
    { sport: "run", date: null, startsOn: "2027-07-01", blockThrough: "2027-10-31", title: "Autumn running" }];
  const record = { ...athlete, goals };
  expect(seasonBrief(record, start(record), []).unchecked).toEqual([0]);
  expect(horizonLines(record, start(record), [phase("2027-05-31", 60)])[0]).toMatch(/^Autumn running: this season ends/);
  expect(horizonLines(record, start(record), [phase("2027-10-31", 60)])).toEqual([]);
});

it("DC-K4: bookings use the weekly limit, and only an event that matters takes a sport's week", () => {
  const record: Evidence = { ...athlete, weeklyLimit: 180,
    bookings: ["2027-03-02", "2027-03-09"].map(date => ({ date, sport: "swim" as const, title: "Club", minutes: 90 })),
    goals: [{ ...athlete.goals[0]!, date: "2027-04-11" }, { sport: "run", date: "2027-03-20", title: "Fun run", statedPriority: "C" as const }] };
  const weeks = (sport: "bike" | "run") => openings(record, start(record))(sport, "2027-03-01", "2027-03-21");
  expect(weeks("bike")).toEqual([{ week: "2027-03-01", maxMinutes: 90 }, { week: "2027-03-08", maxMinutes: 90 },
    { week: "2027-03-15", maxMinutes: 180 }]);
  expect(weeks("run")?.map(w => w.week)).toEqual(["2027-03-01", "2027-03-08"]);
});
