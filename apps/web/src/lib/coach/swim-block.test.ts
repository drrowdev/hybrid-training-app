import { describe, expect, it } from "vitest";
import type { SwimCourseWorkout } from "@hta/domain";
import { checkSwimBlock, dayNamesOf, parseSwimBlock, poolCourseOf, previousSwimsOf, swimBlockBrief, swimLimitations, SWIM_BLOCK_SYSTEM, swimBlockRetryTask, type BlockCheckInput, type BlockDraft } from "./swim-block";
import { elapsedPoolPace } from "./swim-facts";
import { parseSwimCourseFile } from "../swim/course-file";
import { planPrivateSwimCourse } from "../swim/course-planning";
import { parseSetupForm } from "../swim/forms";
import { formDataOf, previewDigestOf, storedPreviewOf, swimFormOf } from "./swim-choice";
import { activeSwimsFit, proposedSwimWeek, scheduledSwims, swimPlanWeek, withSwimPlan } from "./swim-plan";
import { swimTimeConflicts } from "./swim-availability";
import { checkLayout, layoutOf } from "./week-layout";
import { layoutVsLived } from "./layout-lived";
import { scheduledSessions, sessionCheck } from "./coach-decisions";
import type { CompleteSwimFacts } from "./swim-choice";
import { COACH_WEEKS, fixtureCourse } from "./swim-proposal-fixtures";

const facts: CompleteSwimFacts = {
  poolM: 25, comfortableMetres: { value: 800, from: "x" }, strokes: { value: ["freestyle", "backstroke"], basis: "stated" }, equipment: { value: ["pull_buoy", "fins"], basis: "stated" }, experience: { value: "regular", basis: "stated" },
};
const input = (over: Partial<BlockCheckInput> = {}): BlockCheckInput => ({
  start: "2027-01-18", weeks: 3, weekdays: [2, 5], poolM: 25, facts, sessionLimits: [], unavailable: [], metresPerMinute: 36, recentWeekMetres: null, ...over,
});
const weeks = (rows: readonly (readonly SwimCourseWorkout[])[] = COACH_WEEKS): BlockDraft["weeks"] => rows.map((week) => ({ workouts: [...week] }));
const draft = (over: Partial<BlockDraft> = {}): BlockDraft => ({ weeks: weeks(), reasons: ["The first week is easy swimming with drills."], ...over });
const refused = (over: Partial<BlockDraft>, on: Partial<BlockCheckInput> = {}): string[] => {
  const result = checkSwimBlock(draft(over), input(on));
  if (result.ok) throw new Error("accepted");
  return result.reasons;
};
/** One swim changed, everything else as the fixture has it. */
const withSwim = (week: number, index: number, swim: SwimCourseWorkout): BlockDraft["weeks"] => weeks(COACH_WEEKS.map((row, w) => row.map((entry, s) => (w === week && s === index ? swim : entry))));
const swimWith = (main: SwimCourseWorkout["sections"][number]["items"][number]): SwimCourseWorkout => ({
  title: "Changed", sections: [{ kind: "warmup", label: "Warm-up", rounds: 1, items: [{ repeats: 1, distanceMetres: 200, stroke: "freestyle", effort: "easy", equipment: [] }] }, { kind: "main", label: "Main set", rounds: 1, items: [main] }, { kind: "cooldown", label: "Cool-down", rounds: 1, items: [{ repeats: 1, distanceMetres: 100, stroke: "choice", effort: "easy", equipment: [] }] }],
});

describe("reading the coach's answer as weeks of swims", () => {
  const reply = { weeks: fixtureCourse(3).weeks, reasons: ["One.", "Two.", "Three.", "Four."] };

  it("reads each swim with the swimming module's own schema, and at most three reasons", () => {
    const read = parseSwimBlock(`Here: ${JSON.stringify(reply)}`);
    expect(read).toMatchObject({ draft: { reasons: ["One.", "Two.", "Three."] } });
    expect("draft" in read && read.draft.weeks).toHaveLength(3);
  });

  it("says which swim could not be read, and why, and repairs nothing", () => {
    const broken = JSON.parse(JSON.stringify(reply)) as typeof reply;
    (broken.weeks[1]!.workouts[0]!.sections[1]!.items[0] as { stroke: string }).stroke = "sidestroke";
    const read = parseSwimBlock(JSON.stringify(broken));
    expect(read).toHaveProperty("errors");
    expect((read as { errors: string[] }).errors[0]).toMatch(/^Week 2, swim 1: /);
    for (const text of ["no swims here", "{not json}", "[1]", JSON.stringify({ reasons: [] }), JSON.stringify({ weeks: [{}] }), JSON.stringify({ weeks: [{ workouts: [{ title: "x", sections: [] }] }] })]) {
      expect(parseSwimBlock(text), text).toHaveProperty("errors");
    }
  });
});

describe("what the coach's weeks are held to", () => {
  it("DC-SW3: a short paced visit uses the same calendar minimum in preview and after import", () => {
    const item = { repeats: 1, distanceMetres: 25, stroke: "freestyle", effort: "easy", equipment: [] } as const;
    const visit = { title: "Short swim", sections: swimWith(item).sections.map((section) => ({ ...section, items: [item] })) };
    const choice = { weeks: 1, weekdays: [2], sessionMinutes: 30, goal: "technique" as const, reasons: [] };
    const written = checkSwimBlock(draft({ weeks: [{ workouts: [visit] }] }), input({ ...choice, metresPerMinute: 40 }));
    if (!written.ok) throw new Error(written.reasons.join());
    const start = "2027-01-18";
    const form = formDataOf(swimFormOf(choice, facts, start, written.course));
    const source = parseSwimCourseFile(String(form.get("courseFile")));
    const compiled = planPrivateSwimCourse({ source, ...parseSetupForm(form, "course"), poolChoices: [] });
    const preview = storedPreviewOf({ ...compiled.preview, overlaps: [] });
    const record = { swim_plans: [{ id: "plan", status: "active", started_on: start, ends_on: compiled.endsOn }],
      swim_workouts: compiled.workouts.map((row) => ({ ...row, plan_id: "plan", status: "scheduled" })) };
    const scheduled = swimPlanWeek(record, start, start)!.sessions[0]!;
    expect(scheduled.minutes).toBeGreaterThan(0);
    expect(preview.weeks[0]!.swims[0]!.minutes).toBe(scheduled.minutes);
  });

  it.each([null, 25])("DC-SW3/SW5: the reviewed elapsed time survives a course round-trip (metres/min: %s)", (pace) => {
    const start = "2027-01-18";
    const choice = { weeks: 1, weekdays: [2, 5], sessionMinutes: 25, goal: "technique" as const, reasons: [] };
    const workout = swimWith({ repeats: 7, distanceMetres: 75, stroke: "freestyle", effort: "steady", equipment: [], restSeconds: 20 });
    const first = { ...workout, title: "Endurance · 825 m (~20 min)", sections: workout.sections.map((section) => section.kind === "cooldown"
      ? { ...section, items: [{ ...section.items[0]!, repeats: 2, distanceMetres: 50, restSeconds: 10 }] } : section) };
    const second = { ...workout, title: "35-minute easy swim – 0.825 km" };
    const written = checkSwimBlock(draft({ weeks: [{ workouts: [first, second] }] }), input({
      ...choice, metresPerMinute: pace, visitMinutes: new Map([["2027-01-22", 35]]),
    }));
    if (!written.ok) throw new Error(written.reasons.join());
    const form = formDataOf(swimFormOf(choice, facts, start, written.course));
    const source = parseSwimCourseFile(String(form.get("courseFile")));
    const compiled = planPrivateSwimCourse({ source, ...parseSetupForm(form, "course"), poolChoices: [] });
    expect(compiled.workouts[0]!.definition.issued).toMatchObject({ estimatedMs: null, totalLengths: 33, budget: { minutes: null, accountedMs: 130000 } });
    const preview = storedPreviewOf({ ...compiled.preview, overlaps: [] });
    const expected = pace ? [33, 33] : [25, 35];
    expect(preview.weeks[0]!.swims.map((swim) => swim.minutes)).toEqual(expected);
    expect(preview.weeks[0]!.swims.map((swim) => swim.elapsedBasis)).toEqual([pace ? "pace" : "coach", pace ? "pace" : "coach"]);
    expect(preview.weeks[0]!.swims.map((swim) => swim.title)).toEqual(["Endurance", "easy swim"]);
    const record = { swim_plans: [{ id: "plan", status: "active", started_on: start, ends_on: compiled.endsOn }],
      swim_workouts: compiled.workouts.map((row) => ({ ...row, plan_id: "plan", status: "scheduled" })) };
    const proposed = proposedSwimWeek({ preview, start, sessionMinutes: 25 }, start, start);
    const active = swimPlanWeek(record, start, start);
    for (const plan of [active, proposed]) {
      expect(plan?.sessions.map((swim) => swim.minutes)).toEqual(expected);
      expect(plan?.sessions.map((swim) => swim.title)).toEqual(["Endurance · 825 m", "easy swim · 825 m"]);
    }
    expect(scheduledSwims(record, start, start, {}).map((swim) => swim.estimatedMinutes)).toEqual(expected);
    expect(swimTimeConflicts(() => 59, active!.sessions, 25)).toHaveLength(1);
    const changed = structuredClone(preview);
    changed.weeks[0]!.swims[0]!.minutes = 15;
    expect(previewDigestOf(changed)).not.toBe(previewDigestOf(preview));
    const measured = { ...record, exported_at: `${start}T07:00:00Z`,
      garmin_activities: [{ started_at: "2027-01-12T08:00:00Z", sport: "lap_swimming", distance_m: 825, duration_s: 2100, summary: { movingDuration: 1200 } }] };
    expect(swimPlanWeek(measured, start, start)?.sessions[0]?.minutes).toBe(35);
    expect(activeSwimsFit({ ...record, limitations: [{ region: "shoulder_scapular", resolved_at: null }] }, start, start)).toBe(false);
  });

  it("DC-SW3/DC-K4: an untimed legacy visit survives readback but cannot establish that a cap fits", () => {
    const weekStart = "2027-01-18";
    const facts = { weekStart, unavailable: [], sessionLimits: [], externalRuns: false };
    const plan = { sessions: [{ day: "Fri" as const, date: "2027-01-22", title: "Technique", minutes: null,
      intensity: "easy" as const, lines: ["Easy freestyle"] }] };
    const held = withSwimPlan({ days: {}, reasons: ["Technique practice."] }, plan);
    const read = checkLayout(held, facts);
    if (!read.ok) throw new Error(read.reasons.join());
    const layout = layoutOf(read.layout)!;
    expect(layout.days.Fri[0]?.swimTimeUnknown).toBe(true);
    expect(checkLayout(layout, { ...facts, statedWeeklyMinutes: 120 }).ok).toBe(false);
    expect(checkLayout(layout, { ...facts, sessionLimits: [{ modality: "swim", maxMinutes: 40 }] }).ok).toBe(false);
    expect(swimTimeConflicts(() => 120, plan.sessions, 30)).toHaveLength(1);
    const decision = { modality: "swim", metric: "minutes", timing: "weekly", minimum: 15, why: "Practice", expected: "Consistency", review: "Review" } as const;
    expect(sessionCheck(decision, weekStart, scheduledSessions(layout.days), "scheduled")).toMatchObject({ status: "unknown", value: null });
    const review = layoutVsLived(layout, [], "2027-01-24");
    expect(review?.days[0]?.layout[0]?.minutes).toBeNull();
    expect(review?.week.swim?.layout).toBeNull();
  });

  it("DC-SW3/SW9: the specialist cannot supply its own timing authority or understate rests", () => {
    const forged = { ...COACH_WEEKS[0]![0]!, elapsed: { minutes: 10, basis: "pace" } };
    expect(parseSwimBlock(JSON.stringify({ weeks: [{ workouts: [forged] }] }))).toHaveProperty("errors");
    expect(refused({}, { metresPerMinute: null, visitMinutes: new Map([["2027-01-19", 41]]), sessionMinutes: 30,
      sessionLimits: [{ modality: "swim", maxMinutes: 40 }] })).toHaveLength(1);
    expect(refused({}, { metresPerMinute: null, visitMinutes: new Map([["2027-01-19", 1]]) })).toHaveLength(1);
  });

  it("takes weeks that are written for the athlete's strokes, equipment and pool, and gives the swimming module's course", () => {
    const result = checkSwimBlock(draft(), input());
    expect(result).toMatchObject({ ok: true, course: { version: "swim-course-1", weeks: [{ workouts: [{}, {}] }, { workouts: [{}, {}] }, { workouts: [{}, {}] }] } });
    if (!result.ok) throw new Error("refused");
    expect(result.swims.map((swim) => swim.date)).toEqual(["2027-01-19", "2027-01-22", "2027-01-26", "2027-01-29", "2027-02-02", "2027-02-05"]);
    expect(result.swims[0]).toEqual({ date: "2027-01-19", metres: 1100, minutes: 31 });
  });

  it("refuses a stroke or equipment the athlete did not say they have, varying only that (DC-K4: what they said stands)", () => {
    expect(refused({ weeks: withSwim(0, 0, swimWith({ repeats: 4, distanceMetres: 100, stroke: "breaststroke", effort: "steady", equipment: [], restSeconds: 20 })) })).toEqual(["Week 1, swim 1: breaststroke is not a stroke they said they swim.", expect.stringMatching(/^Week 1, swim 1: /)]);
    expect(refused({ weeks: withSwim(0, 0, swimWith({ repeats: 4, distanceMetres: 100, stroke: "freestyle", effort: "steady", equipment: ["paddles"], restSeconds: 20 })) })[0]).toBe("Week 1, swim 1: paddles is not equipment they said they have.");
    expect(checkSwimBlock(draft({ weeks: withSwim(0, 0, swimWith({ repeats: 4, distanceMetres: 100, stroke: "freestyle", effort: "steady", equipment: ["fins"], restSeconds: 20 })) }), input()).ok).toBe(true);
    // Easy swimming in any stroke and kick are not strokes they have to have said, and a medley needs all four.
    expect(checkSwimBlock(draft({ weeks: withSwim(0, 0, swimWith({ repeats: 4, distanceMetres: 100, stroke: "kick", effort: "easy", equipment: [], restSeconds: 20 })) }), input()).ok).toBe(true);
    expect(refused({ weeks: withSwim(0, 0, swimWith({ repeats: 2, distanceMetres: 100, stroke: "individual_medley", effort: "steady", equipment: [], restSeconds: 20 })) })[0]).toMatch(/^Week 1, swim 1: an individual medley needs all four strokes/);
  });

  it("refuses a distance that is not whole lengths of their pool, varying only the distance and the pool", () => {
    const odd = swimWith({ repeats: 4, distanceMetres: 110, stroke: "freestyle", effort: "steady", equipment: [], restSeconds: 20 });
    expect(refused({ weeks: withSwim(1, 1, odd) })[0]).toMatch(/^Week 2, swim 2: /);
    expect(checkSwimBlock(draft({ weeks: withSwim(1, 1, swimWith({ repeats: 4, distanceMetres: 125, stroke: "freestyle", effort: "steady", equipment: [], restSeconds: 20 })) }), input()).ok).toBe(true);
    expect(poolCourseOf(25)).toMatchObject({ numerator: 25, denominator: 1, unit: "m" });
  });

  it("refuses weeks of another number than were asked for, a week with no swim, more swims than days, and no week with a swim on every day", () => {
    expect(refused({ weeks: weeks(COACH_WEEKS.slice(0, 2)) })).toEqual(["Write 3 weeks, and 2 were written."]);
    expect(refused({ weeks: weeks([COACH_WEEKS[0]!, [], COACH_WEEKS[2]!]) })).toEqual(["Week 2 has no swim."]);
    expect(refused({ weeks: weeks([COACH_WEEKS[0]!, [...COACH_WEEKS[1]!, COACH_WEEKS[2]![0]!], COACH_WEEKS[2]!]) })).toEqual(["Week 2 has 3 swims for 2 swim days."]);
    expect(refused({ weeks: weeks(COACH_WEEKS.map((week) => week.slice(0, 1))) })).toEqual(["One week must have a swim on each of the 2 swim days."]);
    // A lighter week with one swim is a week, when another week has them all.
    expect(checkSwimBlock(draft({ weeks: weeks([COACH_WEEKS[0]!, COACH_WEEKS[1]!, COACH_WEEKS[2]!.slice(0, 1)]) }), input()).ok).toBe(true);
  });

  it("puts a week's swims on the swim days in the order of the week from Monday: a Sunday swim is the last", () => {
    const result = checkSwimBlock(draft(), input({ weekdays: [0, 3] }));
    if (!result.ok) throw new Error("refused");
    expect(result.swims.slice(0, 2).map((swim) => swim.date)).toEqual(["2027-01-20", "2027-01-24"]);
    expect(dayNamesOf([0, 3])).toEqual(["Wed", "Sun"]);
  });

  it("DC-SW3/DC-K4: binds the sets to the exact visits, including a Friday alone and an empty week", () => {
    const schedule = { weekdaysByWeek: [[2, 5], [5], []], unavailable: [{ from: "2027-01-26", until: "2027-01-26" }] };
    const prescribed = { weeks: weeks([COACH_WEEKS[0]!, COACH_WEEKS[1]!.slice(0, 1), []]) };
    const checked = checkSwimBlock(draft(prescribed), input(schedule));
    if (!checked.ok) throw new Error(checked.reasons.join());
    expect(checked.swims.map(({ date }) => date)).toEqual(["2027-01-19", "2027-01-22", "2027-01-29"]);
    expect(refused({}, schedule)).toHaveLength(2);
    expect(refused(prescribed, { ...schedule, weekdaysByWeek: [[2, 5], [2], []] })[0]).toContain("2027-01-26");
    expect(refused(prescribed, { ...schedule, sessionLimits: [{ modality: "swim", days: ["Fri"], maxMinutes: 35 }] })[0]).toContain("Week 2");
    const limit = { modality: "swim" as const, maxMinutes: 35 };
    const through = (until: string) => input({ ...schedule, sessionLimits: [{ ...limit, from: "2027-01-25", until }] });
    expect(checkSwimBlock(draft(prescribed), through("2027-01-28")).ok).toBe(true);
    expect(checkSwimBlock(draft(prescribed), through("2027-01-29")).ok).toBe(false);
  });

  it("says weeks that are all the same swims, or swims that mostly repeat, and does not refuse them: the athlete may have asked for the same swims (DC-K4); one swim repeated once, as a test set is, is not said", () => {
    const repeats = (rows: readonly (readonly SwimCourseWorkout[])[]) => { const result = checkSwimBlock(draft({ weeks: weeks(rows) }), input()); if (!result.ok) throw new Error("refused"); return result.notes.repeats; };
    expect(repeats([COACH_WEEKS[0]!, COACH_WEEKS[0]!, COACH_WEEKS[0]!])).toBe(true);
    expect(repeats([COACH_WEEKS[0]!, [COACH_WEEKS[0]![0]!, COACH_WEEKS[0]![0]!], [COACH_WEEKS[0]![0]!, COACH_WEEKS[0]![0]!]])).toBe(true);
    expect(repeats([COACH_WEEKS[0]!, COACH_WEEKS[1]!, [COACH_WEEKS[0]![0]!, COACH_WEEKS[2]![1]!]])).toBe(false);
    expect(repeats(COACH_WEEKS)).toBe(false);
  });

  it("DC-K4: checks session limits even when the coach omits optional commentary", () => {
    expect(checkSwimBlock(draft({ reasons: [] }), input())).toMatchObject({ ok: true, reasons: [] });
    expect(checkSwimBlock(draft({ reasons: [] }), input({ sessionLimits: [{ modality: "swim", maxMinutes: 30 }] })).ok).toBe(false);
    expect(refused({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30 }] })[0]).toMatch(/^Week 1, swim 1: about 31 min at their recent pace, and the athlete can fit in 30\.$/);
    expect(refused({}, { metresPerMinute: 36.5, sessionLimits: [{ modality: "swim", maxMinutes: 30 }] })[0]).toContain("31 min");
    expect(checkSwimBlock(draft(), input({ sessionLimits: [{ modality: "swim", maxMinutes: 60 }] })).ok).toBe(true);
    expect(checkSwimBlock(draft(), input({ sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Mon"] }] })).ok).toBe(true);
    // A capped visit needs an estimate even when there is no pace history.
    expect(checkSwimBlock(draft(), input({ sessionLimits: [{ modality: "swim", maxMinutes: 30 }], metresPerMinute: null })).ok).toBe(false);
    expect(checkSwimBlock(draft(), input({ sessionLimits: [{ modality: "swim", maxMinutes: 30 }], metresPerMinute: null, sessionMinutes: 30 })).ok).toBe(true);
  });

  it("DC-SW9: checks the issued strokes against active, not historical, regional limitations", () => {
    const check = (resolved_at: string | null) => checkSwimBlock(draft(), input({ limitations: swimLimitations({ limitations: [{ region: "shoulder_scapular", resolved_at }] }) }));
    expect(check(null)).toMatchObject({ ok: false, reasons: expect.arrayContaining([expect.stringContaining("DC-SW9")]) });
    expect(check("2027-01-17").ok).toBe(true);
  });

  it("refuses swims on unavailable dates but only warns of a rise (DC-K4)", () => {
    const absent = checkSwimBlock(draft(), input({ unavailable: [{ from: "2027-01-26", until: "2027-01-31" }, { modality: "run", from: "2027-02-02", until: "2027-02-02" }] }));
    expect(absent).toMatchObject({ ok: false, reasons: [expect.stringContaining("2027-01-26"), expect.stringContaining("2027-01-29")] });
    expect(checkSwimBlock(draft(), input({ unavailable: [{ modality: "swim", from: "2027-02-02", until: "2027-02-02" }] }))).toMatchObject({ ok: false, reasons: [expect.stringContaining("2027-02-02")] });
    // The first week is 2300 m: over 1.3 times 1700, and not over 1.3 times 1800.
    expect(checkSwimBlock(draft(), input({ recentWeekMetres: 1700 }))).toMatchObject({ ok: true, notes: { firstWeek: { metres: 2300, recentMetres: 1700 } } });
    expect(checkSwimBlock(draft(), input({ recentWeekMetres: 1800 }))).toMatchObject({ ok: true, notes: { firstWeek: null } });
    expect(checkSwimBlock(draft(), input({ recentWeekMetres: null }))).toMatchObject({ ok: true, notes: { firstWeek: null } });
  });

  it("reports when a generated week's longest complete workout falls short of its season target, without refusing the block", () => {
    const result = checkSwimBlock(draft(), input({ longestSwimTargets: [50_000, null, 1000] }));
    if (!result.ok) throw new Error("refused");
    const proposedMetres = Math.max(...result.swims.filter((swim) => swim.date < "2027-01-25").map((swim) => swim.metres));
    expect(result.notes.roadmapSwimTargetShortfalls).toEqual([
      { weekStart: "2027-01-18", targetMetres: 50_000, proposedMetres },
      { weekStart: "2027-02-01", targetMetres: 1000, proposedMetres: 700 },
    ]);
  });
});

describe("what the coach is given to write the swims from", () => {
  const base = {
    today: "2027-01-17", start: "2027-01-18", weeks: 3, days: ["Tue", "Fri"], poolM: 25, goal: "technique" as const,
    facts: { comfortableMetres: 800, level: "regular", strokes: ["freestyle"], equipment: [] as string[] },
    season: [{ weekStart: "2027-01-18", kind: "build", swimMinutes: 80, aboutMetres: 2850, longestSwimMetres: 1800 }, { weekStart: "2027-01-25", kind: "easier", swimMinutes: 40, aboutMetres: 1450, longestSwimMetres: 1600 }, { weekStart: "2027-02-01", kind: "build", swimMinutes: 90, aboutMetres: 3250, longestSwimMetres: 2000 }, { weekStart: "2027-02-08", kind: "build", swimMinutes: 90, aboutMetres: 3250, longestSwimMetres: 2200 }],
    recent: null, metresPerMinute: null, unavailable: [], sessionLimits: [],
  };
  const swimOf = (brief: ReturnType<typeof swimBlockBrief>) => (brief.training as { swim: Record<string, unknown> }).swim;

  it("uses a recorded weekly distance, not a continuous swim or a missing watch week", () => {
    const brief = swimBlockBrief({ ...base, progress: { weeks: [{ weekStart: "2027-01-11", swims: 2, metres: 2125 }] } });
    const reply = JSON.stringify({ weeks: fixtureCourse(3).weeks, reasons: ["You logged {{swimDistance0}}."] });
    expect(parseSwimBlock(reply, brief)).toMatchObject({ draft: { reasons: ["You logged 2125 m swum in the week of 2027-01-11."],
      evidence: [{ unit: "m", period: "2027-01-11", value: 2125, premise: "watch swims, weekly total" }] } });
    expect(parseSwimBlock(reply, swimBlockBrief(base))).toHaveProperty("errors");
  });

  it("is the facts they told the coach, their days, the pool and the weeks it writes, and nothing it has not got", () => {
    const plain = swimOf(swimBlockBrief(base));
    expect(plain).toMatchObject({ start: "2027-01-18", weeks: 3, days: ["Tue", "Fri"], poolM: 25, facts: { comfortableMetres: 800, strokes: ["freestyle"], equipment: [] } });
    expect((plain["week"] as unknown[]).length).toBe(3);
    expect(plain["week"]).toMatchObject([{ weekStart: "2027-01-18", longestSwimMetres: 1800 }, { weekStart: "2027-01-25", longestSwimMetres: 1600 }, { weekStart: "2027-02-01", longestSwimMetres: 2000 }]);
    expect(SWIM_BLOCK_SYSTEM).toContain("whole workout, not continuous swimming");
    expect(SWIM_BLOCK_SYSTEM).toContain("not a ceiling");
    for (const key of ["recent", "metresPerMinute", "progress", "previous", "cannot", "sessionLimits", "conversation"]) expect(plain, key).not.toHaveProperty(key);
    const said = swimOf(swimBlockBrief({
      ...base, recent: { swims: 4, weeks: 6, medianMetres: 1400, medianMinutes: 39, shortestMetres: 1000, longestMetres: 1600, weekdays: [2, 5] }, metresPerMinute: 36, progress: { weeks: [] },
      previous: [{ date: "2027-01-12", title: "Swim", metres: "1400 m", status: "completed" }],
      unavailable: [{ from: "2027-01-20", until: "2027-01-21" }, { modality: "run", from: "2027-01-22", until: "2027-01-22" }, { from: "2027-06-01", until: "2027-06-02" }],
      sessionLimits: [{ modality: "swim", maxMinutes: 40, days: ["Tue"] }, { modality: "strength", maxMinutes: 60 }],
    }));
    expect(said["recent"]).toMatchObject({ medianMetres: 1400 });
    expect(said["metresPerMinute"]).toBe(36);
    expect(said["previous"]).toHaveLength(1);
    expect(said["cannot"]).toEqual([{ from: "2027-01-20", until: "2027-01-21" }]);
    expect(said["sessionLimits"]).toEqual([{ maxMinutes: 40, days: ["Tue"] }]);
  });

  it("tells the coach the day the watch's record ends when Garmin could not be reached, and nothing otherwise", () => {
    expect(swimBlockBrief({ ...base, garminEndsOn: "2027-01-13" }).garmin).toEqual({ endsOn: "2027-01-13" });
    expect(swimBlockBrief(base)).not.toHaveProperty("garmin");
  });

  it("is the metres they swim to a minute of their recent swims, rests included, else of the weeks the watch has, and none without a swim to say it", () => {
    const pace = (...garmin_activities: unknown[]) => elapsedPoolPace({ exported_at: "2027-01-17T08:00:00Z", garmin_activities });
    const recent = { started_at: "2027-01-12T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1400, summary: { movingDuration: 1800 } };
    const older = { ...recent, started_at: "2026-11-30T07:00:00Z", distance_m: 1500 };
    const open = { ...recent, sport: "open_water_swimming", distance_m: 3000 };
    const missing = { ...recent, distance_m: null, duration_s: 600 };
    expect(pace()).toBeNull();
    expect(pace(open, missing)).toBeNull();
    expect(pace(older, { ...older, distance_m: 1000, duration_s: 1800 }, open, missing)).toBe(35.7);
    expect(pace(older, recent, open, missing)).toBe(35);
  });

  it("tells the coach to write every swim of its own, from what they said, and to say nothing of how the work was done", () => {
    expect(SWIM_BLOCK_SYSTEM).toMatch(/no swim is a copy of another/);
    expect(SWIM_BLOCK_SYSTEM).toMatch(/Use only the strokes in facts\.strokes/);
    expect(SWIM_BLOCK_SYSTEM).toMatch(/do not assume a skill they did not mention/);
    expect(SWIM_BLOCK_SYSTEM).toMatch(/Never say what they can or cannot swim or do at an event/);
    expect(SWIM_BLOCK_SYSTEM).toMatch(/Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given/);
    expect(swimBlockRetryTask(["Week 2 has no swim.", "Write 3 weeks, and 2 were written."])).toMatch(/Your last answer could not be used: Week 2 has no swim; Write 3 weeks, and 2 were written\./);
  });
});

describe("what they did of the swims they were last given", () => {
  const row = (id: string, date: string, status: string, planId = "plan-1") => ({ id, plan_id: planId, scheduled_date: date, status, definition: { courseSource: { title: "Easy technique" }, issued: { totalLengths: 56, snapshot: { course: { numerator: 25, denominator: 1, unit: "m" } } } } });

  it("is the swims of the latest plan by date, each with its distance and what became of it, and none of another plan; a plan of more swims than are shown gives the latest", () => {
    const raw = { swim_plans: [{ id: "plan-0", started_on: "2026-11-01" }, { id: "plan-1", started_on: "2027-01-04" }], swim_workouts: [row("b", "2027-01-08", "scheduled"), row("a", "2027-01-05", "completed"), row("c", "2026-11-02", "completed", "plan-0")] };
    expect(previousSwimsOf(raw)).toEqual([
      { date: "2027-01-05", title: "Easy technique", metres: "1400 m", status: "completed" },
      { date: "2027-01-08", title: "Easy technique", metres: "1400 m", status: "scheduled" },
    ]);
    const many = { swim_plans: [{ id: "plan-1", started_on: "2027-01-04" }], swim_workouts: Array.from({ length: 30 }, (_, i) => row(`w${i}`, `2027-03-${String(i + 1).padStart(2, "0")}`, "completed")) };
    const latest = previousSwimsOf(many);
    expect(latest).toHaveLength(24);
    expect(latest[0]!.date).toBe("2027-03-07");
    expect(latest.at(-1)!.date).toBe("2027-03-30");
    expect(previousSwimsOf({})).toEqual([]);
    expect(previousSwimsOf({ swim_plans: [{ id: "plan-1", started_on: "2027-01-04" }], swim_workouts: [{ plan_id: "plan-1", scheduled_date: "2027-01-05", status: "completed", definition: null }] })).toEqual([{ date: "2027-01-05", title: "Swim", metres: "", status: "completed" }]);
  });
});
