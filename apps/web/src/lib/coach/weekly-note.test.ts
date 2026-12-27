import { describe, expect, it } from "vitest";
import type { Revision } from "./accepted-roadmap";
import type { LivedAccount } from "./lived-vs-roadmap";
import type { ModalityMinutes } from "./progression-eval";
import { numbersNotGiven, parseWeeklyNote, WEEKLY_NOTE_SYSTEM, weeklyNoteBrief, weeklyNotePrompt } from "./weekly-note";
import type { WeekRead } from "./week-read";

const mins = (values: Partial<ModalityMinutes>): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...values });
const week = (weekStart: string, minutes: Partial<ModalityMinutes>, kind = "build") => {
  const full = mins(minutes);
  return { weekStart, kind, race: false, phase: 0, minutes: full, total: Object.values(full).reduce((sum, value) => sum + value, 0), effort: 0 };
};
const revision = (weeks: ReturnType<typeof week>[], start: string, extra: Partial<Revision> = {}) => ({
  id: "r2", facts: { start, events: [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "Open" }], recent: [], held: { mobility: 75 } }, skeleton: { weeks }, intents: [], unavailable: [], ...extra,
}) as unknown as Revision;
const lived: LivedAccount = {
  asOf: "2026-11-22", plannedTotal: 340, livedTotal: 484,
  weeks: [{ weekStart: "2026-11-16", kind: "return", planned: mins({ strength: 55, bike: 60 }), lived: mins({ strength: 197, swim: 117 }), plannedTotal: 115, livedTotal: 314 }],
};

describe("the weekly note", () => {
  it("DC-K4: distinguishes an observed effort rating from an accepted threshold and the scale denominator", () => {
    const decision = { modality: "run", metric: "sessions", minimum: 1, timing: "weekly",
      why: "Check the shorter outing.", expected: "Familiar effort.", review: "Compare with the usual 4/10." };
    const rating = { date: "2026-11-18", basis: "stated", source: "watch", rpe: 8 };
    const review = (reason: string, criterion?: string, evidenceIndexes = [0]) => {
      const parsed = parseWeeklyNote(JSON.stringify({ summary: "Review.", questions: [], decisionReviews: [
        { ref: "d0", action: "adjust", reason, evidenceIndexes, ...(criterion && { nextCheck: { weekStart: "2026-11-23", criterion } }) },
      ] }), { kind: "weekly-note", training: { weekly: { lived: lived.weeks, ahead: [{ weekStart: "2026-11-23" }],
        decisionHistory: [{ ref: "d0", weekStart: "2026-11-16", decision, delivery: "logged", logged: { status: "fulfilled", value: 1 },
          evidence: [rating, { date: rating.date, basis: "measured", distanceM: 4000, seconds: 1500 }] }] } } });
      if (!("note" in parsed)) throw new Error(parsed.errors.join());
      return parsed.note.decisionReviews![0]!;
    };
    const reason = "You rated the shorter run 8/10.";
    const criterion = "If the next run feels close to 4/10, consider a second easy outing.";
    expect(review(reason, criterion)).toMatchObject({ action: "adjust", reason, evidence: [rating], nextCheck: { criterion } });
    expect(review("You rated the run 4/10.", criterion)).toMatchObject({ action: "unknown", delivery: "logged" });
    expect(review("You rated the run 1/10.").action).toBe("unknown");
    expect(review(reason, criterion, [1]).action).toBe("unknown");
    expect(review(`${reason} You ran 10 km.`, criterion).action).toBe("unknown");
    const unsupported = review(reason, "If effort reaches 9/10, shorten the run.");
    expect(unsupported).toMatchObject({ action: "adjust", reason, evidence: [rating] });
    expect(unsupported.nextCheck).toBeUndefined();
  });

  it("DC-K4: carries a dated success criterion into the note only for the reviewed week and cited evidence", () => {
    const decision = { modality: "bike", metric: "sessions", minimum: 2, timing: "weekly", why: "Split the rides.",
      expected: "Lower effort at the same pace.", review: "Compare the next easy ride." };
    const reason = "After splitting the rides, you rated the shorter one 6. Keep the split.";
    const criterion = "If effort rises on the same route at the same pace, I’ll shorten the ride.";
    const review = (index: number, weekStart = "2026-11-23", result = reason, observed = "2026-11-16") => {
      const parsed = parseWeeklyNote(JSON.stringify({ summary: "The rest of the week went to plan.", questions: [],
        decisionReviews: [{ ref: "d0", action: "continue", reason: result, evidenceIndexes: [index], nextCheck: { weekStart, criterion } }] }),
      { kind: "weekly-note", training: { weekly: { lived: lived.weeks, ahead: [{ weekStart: "2026-11-23" }],
        decisionHistory: [{ ref: "d0", weekStart: observed, decision, logged: { status: "fulfilled", value: 2 },
          evidence: [{ date: "2026-11-18", basis: "stated", rpe: 6, source: "tapped" }] }] } } });
      if (!("note" in parsed)) throw new Error(parsed.errors.join());
      return parsed.note;
    };
    expect(review(0).summary).toContain(reason);
    expect(review(0).summary).toContain(criterion);
    expect(review(0).decisionReviews?.[0]?.nextCheck).toEqual({ weekStart: "2026-11-23", criterion });
    expect(review(1).summary).not.toContain(reason);
    expect(review(0, "2027-06-07").summary).not.toContain(criterion);
    expect(review(0, undefined, "You rated it 9.").summary).not.toContain(criterion);
    expect(review(0, undefined, "You rated it 9.").decisionReviews?.[0]?.action).toBe("unknown");
    expect(review(0, undefined, reason, "2026-11-09").summary).not.toContain(reason);
  });
  it("keeps a block assessment only against shared observations, with gaps unknown and no extra authority for the model", () => {
    const row = { date: "2026-11-18", modality: "bike", minutes: 60, rpe: 6, basis: "stated" };
    const block = { from: "2026-11-09", through: "2026-11-22", complete: true,
      intent: { purpose: "Sustain power", stimulus: "Long repeats", expectedResponse: "Lower stated effort", criteria: "Extend if still improving" },
      weeks: [{ did: mins({ bike: 60 }) }], observations: { b1: row } };
    const parse = (refs: string[], shared: unknown = block, action = "extend") => {
      const result = parseWeeklyNote(JSON.stringify({ summary: "Review.", questions: [],
        blockReview: { assessment: "Check effort against power.", action, next: "Repeat the ride.", refs, evidence: [{ rpe: 1 }], complete: false },
      }), { kind: "weekly-note", training: { weekly: { block: shared } } });
      if (!("note" in result)) throw new Error(result.errors.join("; "));
      return result.note.blockReview;
    };
    expect(parse(["b1", "b1"])).toMatchObject({ action: "extend", complete: true, evidence: [row] });
    for (const refs of [[], ["b1", "missing"], ["constructor"]]) expect(parse(refs)).toBeUndefined();
    expect(parse(["b1"], null)).toBeUndefined();
    const gap = { ...block, weeks: [...block.weeks, { did: null }] };
    expect(parse(["b1"], gap)).toBeUndefined();
    expect(parse([], gap, "unknown")).toMatchObject({ action: "unknown", evidence: [] });
  });

  it.each([[60, -40, 67], [140, 40, -29]])("distinguishes the plan gap from next week's change after %i minutes", (did, gap, rise) => {
    const read: WeekRead = {
      weekStart: "2027-01-11", load: { did, planned: 100, vsPlanPct: gap, vsFourWeeks: null, vsLargerOfTwoBefore: null },
      nextWeek: { weekStart: "2027-01-18", total: 100, before: 100, vsWeekGoneByPct: rise },
      events: [], gaps: [], modalities: [], basis: { load: "", rise: "" },
    };
    const brief = weeklyNoteBrief({ before, head, lived, read });
    const reply = JSON.stringify({ summary: "Jan. 31 is coming. You were {{vsPlan}}. Next week is {{nextVsLogged}}.", questions: [] });
    const parsed = parseWeeklyNote(reply, brief);
    if (!("note" in parsed)) throw new Error(parsed.errors.join("; "));
    expect(parsed.note.evidence).toMatchObject([
      { period: read.weekStart, metric: "vsPlan", value: gap, unit: "%" },
      { period: read.nextWeek!.weekStart, metric: "nextVsLogged", value: rise, unit: "%" },
    ]);
    expect(parsed.note.summary).toContain(`${Math.abs(rise)}% ${rise < 0 ? "below" : "above"}`);
    expect(numbersNotGiven(parsed.note, JSON.stringify(brief))).toEqual([]);
    expect(parseWeeklyNote(reply.replace("{{vsPlan}}", "{{fourWeeks}}"), brief)).toHaveProperty("errors");
  });
  const before = revision([week("2026-11-23", { strength: 70, bike: 60 }), week("2026-11-30", { strength: 80, bike: 70 })], "2026-11-16");
  const head = revision([week("2026-11-23", { strength: 70, bike: 0 }), week("2026-11-30", { strength: 65, bike: 45 }, "build"), week("2026-12-07", { strength: 90 }), week("2026-12-14", { strength: 95 }), week("2026-12-21", { strength: 50 })], "2026-11-23", {
    intents: [{ id: "p1", role: "build", from: "2026-11-23", until: "2026-12-13", objective: "Build.", targets: { strength: 90 }, basis: "assumed" }, { id: "p0", role: "return", from: "2026-11-09", until: "2026-11-22", objective: "Over.", targets: {}, basis: "assumed" }],
    doses: [{ event: "2027-04-16", modality: "hyrox", minimum: { peakWeekMinutes: 80 }, recommended: { peakWeekMinutes: 120 }, basis: "derived", why: "Why." }, { event: "2026-10-01", modality: "hyrox", minimum: {}, recommended: {}, basis: "assumed", why: "Gone." }],
  });
  type Weekly = { lived: unknown[]; ahead: Record<string, unknown>[]; season: { phases: { from: string }[]; eventAsks: { event: string }[] }; held?: unknown };
  const brief = () => (weeklyNoteBrief({ before, head, lived }).training as { weekly: Weekly }).weekly;

  it("DC-K4: compares a flat build and a real progression against the same derived guide, excluding race week", () => {
    const plan = (peak: number) => {
      const changed = revision([week("2026-11-23", { hyrox: 35 }), week("2026-11-30", { hyrox: peak }), week("2027-04-12", { hyrox: 150 })], head.facts.start, { doses: head.doses });
      changed.facts.events = [{ kind: "hyrox", date: "2026-12-13", priority: "A" }];
      changed.doses = [{ ...head.doses![0]!, event: "2026-12-13" }];
      return weeklyNoteBrief({ before, head: changed, lived }).training;
    };
    expect(plan(35)).toMatchObject({ weekly: { season: { preparation: [{ firstBuildMinutes: 35, peakBuildMinutes: 35,
      guide: { basis: "derived", comparisons: [{ plan: 35, status: "below minimum" }] } }] } } });
    expect(plan(90)).toMatchObject({ weekly: { season: { preparation: [{ peakBuildMinutes: 90,
      guide: { comparisons: [{ plan: 90, status: "meets minimum" }] } }] } } });
  });

  it("distinguishes a smaller prescription from an uncompleted one without assuming recovery", () => {
    const layout = { weekStart: lived.weeks[0]!.weekStart, days: [], week: { strength: { layout: 40, did: 40 }, bike: { layout: 45, did: 30 } } };
    const account = { ...lived, weeks: [{ ...lived.weeks[0]!, lived: mins({ strength: 40, bike: 30 }), livedTotal: 70 }] };
    const input = { before, head, lived: account, layout };
    expect(weeklyNoteBrief(input).training).toMatchObject({ weekly: { delivery: [
      { modality: "strength", seasonMinutes: 55, acceptedLayoutMinutes: 40, loggedMinutes: 40 },
    ] } });
    expect(weeklyNoteBrief({ ...input, recordEnds: "2026-11-17" }).training).not.toHaveProperty("weekly.delivery");
  });

  it("held out: separates triathlon legs and does not invent preparation during a taper", () => {
    const changed = revision([week("2026-11-23", { bike: 30, swim: 15 }, "taper")], head.facts.start);
    changed.facts.events = [{ kind: "triathlon", priority: "A", date: "2026-12-06" }];
    const training = weeklyNoteBrief({ before, head: changed, lived }).training;
    expect(training).toMatchObject({ weekly: { season: { preparation: ["swim", "bike", "run"].map((modality) => ({
      modality, buildWeeks: 0, peakBuildMinutes: null,
    })) } } });
  });

  it("shows the weeks that went by with what was planned and done, and the weeks ahead with what the same week held before, only what is more than nothing", () => {
    expect(brief().lived).toEqual([{ weekStart: "2026-11-16", kind: "return", planned: { strength: 55, bike: 60 }, did: { strength: 197, swim: 117 }, plannedTotal: 115, didTotal: 314 }]);
    expect(brief().ahead).toHaveLength(4);
    expect(brief().ahead[0]).toMatchObject({ weekStart: "2026-11-23", total: 70, minutes: { strength: 70 }, before: { total: 130, minutes: { strength: 70, bike: 60 } } });
    expect(brief().ahead[2]).not.toHaveProperty("before");
    expect(weeklyNoteBrief({ before, head, lived, weeks: 2 }).training).toMatchObject({ weekly: { ahead: [{}, {}] } });
  });

  it("keeps the season context without prompting a weekly verdict against distant volume guides", () => {
    expect(brief().season.phases.map((phase) => phase.from)).toEqual(["2026-11-23"]);
    expect(brief().season.eventAsks).toEqual([]);
    expect(brief().season).not.toHaveProperty("preparation");
    expect(brief().season).toMatchObject({ events: [{ date: "2027-04-16" }] });
    expect(brief().season).toMatchObject({ goalOutlook: [{ event: "2027-04-16", remainingBuildWeeks: 5,
      legs: [{ modality: "hyrox", allocatedBuildWeeks: 0 }] }] });
    expect(brief().held).toEqual({ mobility: 75 });
    expect(brief()).not.toHaveProperty("unavailable");
  });

  it("DC-K4: privately rechecks a distant ride against available build weeks without treating its estimate as a race verdict", () => {
    const event = "2027-03-14";
    const now = revision([week("2026-11-23", { bike: 70 }), week("2027-02-08", { bike: 180 }), week("2027-03-08", { bike: 250 })],
      head.facts.start, { doses: [{ event, modality: "bike", minimum: { peakWeekMinutes: 150 }, recommended: {},
        basis: "assumed", why: "A provisional training estimate." }] });
    now.facts.events = [{ kind: "ride", priority: "A", date: event }];
    const read = () => weeklyNoteBrief({ before: head, head: now, lived }).training;
    const expected = (plan: number) => ({ weekly: { season: { goalOutlook: [{ legs: [{ priorEstimate: {
      basis: "assumed", comparisons: [{ plan, minimum: 150 }],
    } }] }], eventAsks: [] } } });
    expect(read()).toMatchObject(expected(180));
    expect(read()).toMatchObject({ weekly: { season: { buildDistribution: [{ event, allocatedBuilds: 2,
      withoutBusiestBuild: { lostWeek: "2027-02-08", peakMinutes: 70, remainingMinutes: 70 } }] } } });
    now.unavailable = [{ modality: "bike", from: "2027-02-08", until: "2027-02-14" }];
    expect(read()).toMatchObject(expected(70));
    expect(read()).toMatchObject({ weekly: { season: { buildDistribution: [{ event, allocatedBuilds: 1,
      withoutBusiestBuild: { lostWeek: "2026-11-23", peakMinutes: 0, remainingMinutes: 0 } }] } } });
    expect(read()).not.toHaveProperty("weekly.racePreparation");
    expect(read()).not.toHaveProperty("weekly.figures");
  });

  it("DC-K4: weighs later opportunities on an ordinary week, including a continuing goal but not past races or deferred goals", () => {
    const now = revision([week("2026-11-23", { run: 45 }), week("2026-11-30", {}, "deload"),
      week("2027-01-04", { bike: 80, swim: 30 }), week("2027-01-11", { run: 45, bike: 120 })], head.facts.start);
    now.facts.events = [
      { kind: "run", priority: "A", date: "2026-11-15" },
      { kind: "triathlon", name: "Endurance", priority: "B", date: "2026-11-08", goal: true, horizon: true },
      { kind: "ride", priority: "A", date: "2027-01-15" },
      { kind: "swim", priority: "B", date: "2027-02-01", goal: true, from: "2027-01-18" },
      { kind: "general", priority: "B", date: "2027-03-01" },
    ];
    now.unavailable = [{ modality: "swim", from: "2026-11-23", until: "2026-11-29" }];
    const was = structuredClone(now);
    was.skeleton.weeks[0]!.minutes.run = 60;
    was.skeleton.weeks[2]!.minutes.bike = 55;
    const brief = weeklyNoteBrief({ before: was, head: now, lived });
    expect(brief.training).toMatchObject({ weekly: { season: { goalOutlook: [
      { ongoing: "Endurance", remainingBuildWeeks: 3, legs: [
        { modality: "swim", availableBuildWeeks: 2, inDetail: 0, firstAllocation: "2027-01-04" },
        { modality: "bike", changeInBuildMinutes: 25 }, { modality: "run", changeInBuildMinutes: -15 },
      ] },
      { event: "2027-01-15", remainingBuildWeeks: 2, legs: [{ modality: "bike", allocatedBuildWeeks: 1 }] },
      { event: "2027-03-01", legs: [] },
    ] } } });
    expect(brief.training).not.toHaveProperty("weekly.season.preparation");
    expect(brief.training).not.toHaveProperty("weekly.racePreparation");
    expect(brief.training).not.toHaveProperty("weekly.figures");
  });

  it("holds nothing of sleep, variability, resting heart rate or stress, and the instructions leave how the athlete is to the athlete", () => {
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Do not infer illness, tiredness, motivation or recovery from minutes/);
  });

  it("carries what the application read of the week, and nothing when it read none", () => {
    const read = { weekStart: "2026-11-16", load: { did: 314, planned: 115, vsPlanPct: 173 }, gaps: [{ modality: "bike", did: 0, planned: 60, direction: "under", forNextEvent: false }] } as unknown as WeekRead;
    expect(weeklyNoteBrief({ before, head, lived, read }).training).toMatchObject({ weekly: { read } });
    expect(brief()).not.toHaveProperty("read");
    expect(weeklyNoteBrief({ before, head, lived, read: null }).training).not.toHaveProperty("weekly.read");
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, read }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("carries the layout the athlete accepted for the week gone by against what they did, and nothing when none was, and the task says what it is", () => {
    const layout = { weekStart: "2026-11-16", days: [{ day: "Mon" as const, date: "2026-11-16", layout: [{ modality: "strength" as const, title: "Strength", minutes: 60, intensity: "moderate" as const }], did: { strength: 70 } }], week: { strength: { layout: 60, did: 70 } } };
    expect(weeklyNoteBrief({ before, head, lived, layout }).training).toMatchObject({ weekly: { layout } });
    expect(brief()).not.toHaveProperty("layout");
    expect(weeklyNoteBrief({ before, head, lived, layout: null }).training).not.toHaveProperty("weekly.layout");
    const { system } = weeklyNotePrompt(weeklyNoteBrief({ before, head, lived, layout }));
    expect(weeklyNotePrompt(weeklyNoteBrief({ before, head, lived })).system).not.toContain("weekly.layout");
    expect(system).toMatch(/what was proposed/);
    expect(system).toMatch(/is not blamed/);
    expect(system).toMatch(/sessions lists each session on its own with its kind and minutes, the exercises and sets of a strength or HYROX session/);
    expect(system).toMatch(/the distance, time moving and average heart rate of a cardio session/);
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, layout }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("tells the coach the runs are set elsewhere, with their days and what the athlete told of them, only when they are, and the instructions ask for one run and no more", () => {
    const runs = { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }], told: [{ date: "2026-12-12", text: "90 min long run" }] };
    expect(weeklyNoteBrief({ before, head, lived, runs }).training).toMatchObject({ weekly: { runs: { setElsewhere: true, by: "Runna", days: runs.days, told: runs.told } } });
    expect(brief()).not.toHaveProperty("runs");
    expect(weeklyNoteBrief({ before, head, lived, runs: null }).training).not.toHaveProperty("weekly.runs");
    expect(weeklyNoteBrief({ before, head, lived, runs: { days: [], told: [] } }).training).not.toHaveProperty("weekly.runs.by");
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/brief\.training\.weekly\.runs/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Do not ask for a whole calendar or information already available/);
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, runs }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("tells the coach where the watch's record ends only when it does, with or without anything else the watch shows, and the instructions say what that means for the weeks", () => {
    expect(weeklyNoteBrief({ before, head, lived })).not.toHaveProperty("garmin");
    expect(weeklyNoteBrief({ before, head, lived, recordEnds: "2026-12-03" })).toMatchObject({ garmin: { endsOn: "2026-12-03" } });
    expect(weeklyNoteBrief({ before, head, lived, recordEnds: "2026-12-03" }).garmin).not.toHaveProperty("progress");
    const tried = { on: "2026-12-10", time: "09:36", why: "Garmin couldn't be reached." };
    expect(weeklyNoteBrief({ before, head, lived, recordEnds: "2026-12-03", lastTried: tried }).garmin).toEqual({ endsOn: "2026-12-03", lastTried: tried });
    expect(weeklyNoteBrief({ before, head, lived, lastTried: tried })).not.toHaveProperty("garmin");
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/brief\.garmin\.lastTried/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/brief\.garmin\.endsOn/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Never infer missed sessions from missing data/);
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, recordEnds: "2026-12-03" }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("tells the coach what a verdict rests on, and asks only for decision-relevant missing information rather than gaps", () => {
    const prompt = weeklyNotePrompt(weeklyNoteBrief({ before, head, lived }));
    const instructions = `${prompt.system} ${prompt.task}`;
    expect(instructions).not.toMatch(/no week rises faster|holds (?:the rise|them) to the cited limits|rise a study supports/i);
    expect(instructions).toMatch(/warns of fast rises/i);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/never call a week safe or unsafe/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/never say that the athlete can or cannot do the event/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/A gap, even one marked forNextEvent, is a clue, not an instruction to ask/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Ask zero questions when nothing material is missing/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Performance never changes accepted weeks automatically/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/When there is no read, no complete week has gone by: give no verdict/);
    // DC-P4: how they are is theirs to say, so what they wrote of an injury, pain or illness is asked about until a later statement ends it, and an ended one is left out.
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/injury, pain or illness is still open until a later statement ends it/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/An ended one is not mentioned/);
    // The six-week typical week is what the plan's checks read against, not what the weeks ahead are built from, and the coach is not told it is.
    expect(WEEKLY_NOTE_SYSTEM).not.toContain("typicalWeek");
  });

  it("tells the coach what the athlete has done above the plan, week after week, only when they have, as a measure and with its rule; says the weeks ahead are not raised for it; and asks for a proposal to raise them unless the plan holds less of it for a reason", () => {
    const ahead = { weeks: 3, since: "2026-11-09", modalities: [{ modality: "bike" as const, planned: 100, did: 130 }] };
    expect(weeklyNoteBrief({ before, head, lived, ahead }).training).toMatchObject({ weekly: { aheadOfPlan: { weeks: 3, since: "2026-11-09", modalities: ahead.modalities, basis: "measured", rule: expect.stringContaining("15%") } } });
    expect(weeklyNoteBrief({ before, head, lived, ahead: null }).training).not.toHaveProperty("weekly.aheadOfPlan");
    expect(weeklyNoteBrief({ before, head, lived }).training).not.toHaveProperty("weekly.aheadOfPlan");
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/they stay at or below the accepted weeks/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Unless the weeks ahead hold less of that modality for a reason the plan states/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/no verdict on how they are/);
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, ahead }))).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("tells the coach how their steady runs and rides and their best efforts have moved in the tier each belongs to, with the rule for what to do with it, and nothing when there is none (ADR 0104)", () => {
    const response = {
      efficiency: [{ modality: "run" as const, measure: "metres per heartbeat, grade-adjusted" as const, recent: { sessions: 5, median: 1.02 }, before: { sessions: 9, median: 1.12 }, changePct: -8.9, scatterPct: 3.1, reading: "falling" as const }],
      bestEfforts: [{ modality: "run" as const, effort: "fastest 5 km" as const, unit: "seconds" as const, recent: 1700, before: 1800, efforts: { recent: 3, before: 4 }, reading: "better" as const }],
    };
    const progress = { lifts: [], notRead: [], effort: [], swim: null, response };
    const shown = weeklyNoteBrief({ before, head, lived, progress });
    expect(shown.health).toEqual({ progress: { basis: "measured", efficiency: response.efficiency } });
    expect(shown.garmin).toEqual({ progress: { basis: "measured", bestEfforts: response.bestEfforts } });
    expect(shown.training).not.toHaveProperty("weekly.progress");
    expect(weeklyNoteBrief({ before, head, lived, progress: { ...progress, response: null } })).not.toHaveProperty("health");
    expect(weeklyNoteBrief({ before, head, lived, progress: { ...progress, response: { efficiency: [], bestEfforts: response.bestEfforts } } })).not.toHaveProperty("health");
    // The record's end and the best efforts share the watch's tier.
    expect(weeklyNoteBrief({ before, head, lived, progress, recordEnds: "2026-12-03" }).garmin).toMatchObject({ endsOn: "2026-12-03", progress: { bestEfforts: response.bestEfforts } });
    // What the coach is told: how it responded decides what the plan does with what they did, and more than the plan is not evidence of being ahead.
    expect(weeklyNotePrompt(shown).system).toMatch(/brief\.health\.progress\.efficiency/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/More than the plan is what they took on and is no evidence that they are ahead/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/A modality whose efficiency has fallen is not listed/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/ask one question about what else changed in those weeks/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/propose easing that modality only when what they told you or did since argues for it, and raise nothing in it/);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/A week they did less than the plan with efficiency rising is kept and not made up/);
    expect(JSON.stringify(shown)).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
  });

  it("tells the coach the efforts the athlete rated, from their watch and their taps, as what they stated, within each modality, and nothing when there are none", () => {
    const efforts = {
      sessions: [
        { date: "2026-12-03", modality: "run" as const, minutes: 50, rpe: 5, source: "watch" as const },
        { date: "2027-01-12", modality: "run" as const, minutes: 48, rpe: 8, source: "tapped" as const },
      ],
      byModality: [{ modality: "run" as const, recent: { sessions: 4, median: 8 }, before: { sessions: 5, median: 5 } }],
    };
    const shown = weeklyNoteBrief({ before, head, lived, efforts });
    expect((shown.training as { weekly: Record<string, unknown> }).weekly["effortRatings"]).toEqual({ basis: "stated", ...efforts });
    expect(shown).not.toHaveProperty("health");
    expect(shown).not.toHaveProperty("garmin");
    expect(brief()).not.toHaveProperty("effortRatings");
    expect(weeklyNoteBrief({ before, head, lived, efforts: null }).training).not.toHaveProperty("weekly.effortRatings");
    expect(JSON.stringify(shown)).not.toMatch(/sleep|hrv|resting|stress|readiness/i);
    // One rating moved and nothing else: only what the brief says of the ratings changes.
    const moved = { ...efforts, sessions: [efforts.sessions[0]!, { ...efforts.sessions[1]!, rpe: 6 }] };
    const other = weeklyNoteBrief({ before, head, lived, efforts: moved });
    expect(JSON.stringify(other)).not.toEqual(JSON.stringify(shown));
    expect(JSON.stringify(weeklyNoteBrief({ before, head, lived, efforts: { ...moved, sessions: efforts.sessions } }))).toEqual(JSON.stringify(shown));
    // What the coach is told: the ratings are the athlete's own and are compared within a modality; higher beside falling efficiency is a question and not a verdict.
    const { system } = weeklyNotePrompt(shown);
    expect(system).toMatch(/brief\.training\.weekly\.effortRatings, when present, is stated by the athlete/);
    expect(system).toMatch(/source \(watch, the rating they gave on their watch, or tapped, in the app\)/);
    expect(system).toMatch(/is the strain to ask about: say the two figures in one clause, ask one question about what changed, never say how they are/);
    expect(weeklyNotePrompt(weeklyNoteBrief({ before, head, lived })).system).not.toContain("effortRatings");
  });

  it("names in the instructions every part of the brief it tells the coach to read", () => {
    const efforts = { sessions: [{ date: "2027-01-12", modality: "run" as const, minutes: 48, rpe: 8, source: "tapped" as const }], byModality: [{ modality: "run" as const, recent: { sessions: 1, median: 8 }, before: { sessions: 0, median: null } }] };
    const everything = (weeklyNoteBrief({ before, head: { ...head, unavailable: [{ modality: "bike", from: "2026-12-01", until: "2026-12-14" }] }, lived, efforts, ahead: { weeks: 3, since: "2026-11-09", modalities: [{ modality: "bike", planned: 100, did: 130 }] }, answered: [{ proposedOn: "2026-11-29", change: "Hold the week.", answer: "declined" }] }).training as { weekly: Record<string, unknown> }).weekly;
    const { system: instructions } = weeklyNotePrompt({ kind: "weekly-note", training: { weekly: everything } });
    for (const key of Object.keys(everything).filter((name) => name !== "today")) expect(instructions, key).toContain(key);
    // The figures of the ratings are named too.
    for (const key of Object.keys(everything["effortRatings"] as Record<string, unknown>)) expect(instructions, key).toContain(key);
    for (const key of ["date", "modality", "minutes", "rpe", "source", "recent", "before", "median"]) expect(instructions, key).toContain(key);
  });

  it("DC-K4: rejects missing, premature or out-of-window review dates without rewriting the requested dose", () => {
    const weekStart = "2026-11-30";
    const item = { metric: "longRide", modality: "bike", minimum: 85, timing: "weekly", from: weekStart, until: "2026-12-06",
      why: "Familiar duration.", expected: "Sustainable effort.", review: "Extend if comfortable." };
    const review = { modality: "bike", weekStart, criterion: item.review };
    const read = (followUps: object[], commitments = [item]) => parseWeeklyNote(JSON.stringify({
      summary: "Review.", questions: [], change: { summary: "Restore the long ride.", commitments, followUps },
    }), weeklyNoteBrief({ before, head, lived }));
    expect(read([review])).toMatchObject({ note: { adjustment: { commitments: [item], followUps: [review] } } });
    for (const rows of [[], [{ ...review, weekStart: "2026-11-23" }], [{ ...review, weekStart: "2026-12-21" }], [{ ...review, modality: "swim" }]]) {
      expect(read(rows)).toMatchObject({ note: { summary: "Review.", change: null, adjustmentFailed: true } });
    }
    expect(read([review], [{ ...item, until: "2027-01-31" }])).toMatchObject({ note: { change: null, adjustmentFailed: true } });
    const final = structuredClone(head);
    final.facts.events = [{ date: "2026-12-05", kind: "ride", priority: "A" }];
    final.skeleton.weeks = final.skeleton.weeks.slice(0, 2);
    const last = (until: string) => parseWeeklyNote(JSON.stringify({ summary: "Review.", questions: [],
      change: { summary: "Keep the ride.", commitments: [{ ...item, until }], followUps: [review] } }),
    weeklyNoteBrief({ before, head: final, lived }));
    expect(last("2026-12-05")).toMatchObject({ note: { adjustment: { commitments: [{ until: "2026-12-05" }] } } });
    expect(last("2026-12-06")).toMatchObject({ note: { adjustmentFailed: true, change: null } });
  });

  it("reads a note as written and reports one that is not, without repairing it", () => {
    expect(parseWeeklyNote(JSON.stringify({ summary: " Did more. ", questions: ["Why no riding?"], suggestion: null }))).toEqual({ note: { summary: "Did more.", questions: ["Why no riding?"], suggestion: null, change: null } });
    expect(parseWeeklyNote(`Here: ${JSON.stringify({ summary: "x", questions: [], suggestion: "Swap riding for swimming.", change: " Hold the week. " })}`)).toEqual({ note: { summary: "x", questions: [], suggestion: "Swap riding for swimming.", change: "Hold the week." } });
    expect(parseWeeklyNote(JSON.stringify({ summary: "x", questions: [], suggestion: null, change: "  " }))).toEqual({ note: { summary: "x", questions: [], suggestion: null, change: null } });
    expect(parseWeeklyNote("no")).toEqual({ errors: ["The reply holds no note."] });
    expect(parseWeeklyNote(JSON.stringify({ summary: "", questions: [], suggestion: null }))).toEqual({ errors: ["The note has no summary."] });
    expect(parseWeeklyNote(JSON.stringify({ summary: "x", questions: ["", 3], suggestion: null }))).toEqual({ errors: ["The questions are not a list of questions."] });
    expect(parseWeeklyNote(JSON.stringify({ summary: "x", questions: [], suggestion: 4 }))).toEqual({ errors: ["The suggestion is neither text nor null."] });
    expect(parseWeeklyNote(JSON.stringify({ summary: "x", questions: [], suggestion: null, change: ["a"] }))).toEqual({ errors: ["The change is neither text nor null."] });
  });

  it("keeps grouped distances intact after a month and does not count a date's year as evidence", () => {
    const verify = (summary: string) => numbersNotGiven({ summary, questions: [], suggestion: null },
      JSON.stringify({ date: "2024-07-04", distanceM: 2150 }));
    expect(verify("July 2,150 m swim on 4 July 2024.")).toEqual([]);
    expect(verify("July 2,350 m swim in July 2024.")).toEqual(["2350"]);
    expect(verify("July 4, 2024: 2024 kg")).toEqual(["2024"]);
  });

  it("checks rounded distances and paces from the same workout without accepting unrelated figures", () => {
    const verify = (summary: string) => numbersNotGiven({ summary, questions: [], suggestion: null },
      JSON.stringify({ sessions: [{ distanceM: 8779, seconds: 3118 }, { loggedDistanceM: 12345 }], total: 8850 }));
    expect(verify("8.78 km at 5:55/km and 12,35 km")).toEqual([]);
    expect(verify("51:58")).toEqual([]);
    expect(verify("51:58/km")).toContain("58");
    expect(verify("51:59")).toContain("59");
    expect(verify("8.77 km, 8.85 km, 8.78 kg, 8.78")).toEqual(["8.77", "8.85", "8.78"]);
    expect(verify("8.780 km at 5:56/km")).toContain("56");
    expect(verify("8.780 km")).toEqual(["8.78"]);
  });

  it("counts a number in a proposed change with the others, and tells the coach what the athlete answered to the ones before", () => {
    expect(numbersNotGiven({ summary: "Fine.", questions: [], suggestion: null, change: "Hold the week to 412 minutes." }, JSON.stringify({ total: 400, sessionRef: "s412" }))).toEqual(["412"]);
    const brief = weeklyNoteBrief({ before, head, lived, answered: [{ proposedOn: "2026-11-29", change: "Hold the week.", answer: "declined" }] });
    expect((brief.training as { weekly: Record<string, unknown> }).weekly["answeredChanges"]).toEqual([{ proposedOn: "2026-11-29", change: "Hold the week.", answer: "declined" }]);
    expect((weeklyNoteBrief({ before, head, lived }).training as { weekly: Record<string, unknown> }).weekly).not.toHaveProperty("answeredChanges");
  });
});