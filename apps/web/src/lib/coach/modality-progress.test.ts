import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, effortFromExport } from "./effort-facts";
import { fallingModalities, modalityProgressFromExport, PROGRESS_PROMPT, progressForBrief, WATCH_EFFORT_PROMPT } from "./modality-progress";
import { prepareModelPayload } from "./outbound";
import type { RoadmapFacts } from "./roadmap-candidate";
import { roadmapBrief, ROADMAP_SYSTEM } from "./roadmap-ask";
import { SWIM_PROMPT } from "./swim-facts";
import { numbersNotGiven, weeklyNoteBrief, weeklyNotePrompt } from "./weekly-note";

// A Tuesday: the week of Monday 2026-11-23 has begun and is not a week yet.
const EXPORTED_AT = "2026-11-24T10:00:00Z";
type Activity = { day: string; sport: string; minutes: number; load?: number; at?: string };
const exportOf = (activities: Activity[], timezone = "UTC") => ({
  exported_at: EXPORTED_AT, profile: { timezone },
  garmin_activities: activities.map((activity) => ({ started_at: activity.at ?? `${activity.day}T07:00:00Z`, sport: activity.sport, duration_s: activity.minutes * 60, distance_m: 1000, summary: activity.load !== undefined ? { activityTrainingLoad: activity.load } : {} })),
});

describe("how hard the watch found the weeks, for running and riding", () => {
  it("gives the complete weeks only, oldest first, with the weeks nobody trained in", () => {
    const effort = effortFromExport(exportOf([
      { day: "2026-11-23", sport: "running", minutes: 60, load: 200 },
      { day: "2026-11-10", sport: "running", minutes: 40, load: 80 },
      { day: "2026-11-12", sport: "running", minutes: 20, load: 40 },
    ]))!;
    const run = effort.find((entry) => entry.modality === "run")!;
    expect(run.weeks).toHaveLength(EFFORT_WEEKS);
    expect(run.weeks.at(-1)!.weekStart).toBe("2026-11-16");
    expect(run.weeks.map((week) => week.weekStart)).toEqual([...run.weeks.map((week) => week.weekStart)].sort());
    expect(run.weeks.find((week) => week.weekStart === "2026-11-09")).toEqual({ weekStart: "2026-11-09", sessions: 2, sessionsWithLoad: 2, minutes: 60, loadPoints: 120 });
    expect(run.weeks.at(-1)).toEqual({ weekStart: "2026-11-16", sessions: 0, sessionsWithLoad: 0, minutes: 0, loadPoints: 0 });
    // The Monday of the week in progress is in no week given, and its session is not read for how hard a minute was either.
    expect(run.weeks.reduce((sum, week) => sum + week.minutes, 0)).toBe(60);
    expect(run.sessionsWithLoad).toBe(2);
    expect(run.loadPerMinute.recent).toBe(2);
  });

  it("reads only running and riding, and not lifting, swimming or anything the athlete has not said what it is", () => {
    const effort = effortFromExport(exportOf([
      { day: "2026-11-02", sport: "strength_training", minutes: 60, load: 40 }, { day: "2026-11-03", sport: "lap_swimming", minutes: 30, load: 40 },
      { day: "2026-11-04", sport: "indoor_cardio", minutes: 30, load: 40 }, { day: "2026-11-05", sport: "cycling", minutes: 90, load: 120 },
    ]))!;
    expect(effort.map((entry) => entry.modality)).toEqual(["bike"]);
    expect(effortFromExport(exportOf([{ day: "2026-11-02", sport: "strength_training", minutes: 60, load: 40 }]))).toBeNull();
    expect(effortFromExport({})).toBeNull();
  });

  it("gives how hard a minute was in the recent weeks and in the weeks before, from the middle of each session's load per minute", () => {
    const recent = (day: string, load: number) => ({ day, sport: "running", minutes: 40, load });
    const effort = effortFromExport(exportOf([
      recent("2026-10-26", 80), recent("2026-11-02", 120), recent("2026-11-09", 200), { day: "2026-09-14", sport: "running", minutes: 50, load: 100 },
      { day: "2026-09-21", sport: "running", minutes: 50, load: 50 }, { day: "2026-09-28", sport: "running", minutes: 50, load: 150 }, { day: "2026-10-05", sport: "running", minutes: 50, load: 350 },
    ]))!.find((entry) => entry.modality === "run")!;
    expect(EFFORT_RECENT_WEEKS).toBe(4);
    // Recent: 2, 3 and 5 per minute; earlier: 2, 1, 3 and 7. The middle of each, not the mean of each.
    expect(effort.loadPerMinute).toEqual({ recent: 3, earlier: 2.5 });
    expect(effort.sessionsWithLoad).toBe(7);
  });

  it("counts a session with no load in the minutes and not in the load, and says a week whose sessions had none has no figure and not a figure of nothing", () => {
    const effort = effortFromExport(exportOf([{ day: "2026-11-10", sport: "running", minutes: 30 }, { day: "2026-11-11", sport: "running", minutes: 30, load: 60 }, { day: "2026-11-12", sport: "running", minutes: 30, load: -5 }, { day: "2026-11-03", sport: "running", minutes: 30 }]))!.find((entry) => entry.modality === "run")!;
    expect(effort.weeks.find((week) => week.weekStart === "2026-11-09")).toMatchObject({ sessions: 3, sessionsWithLoad: 1, minutes: 90, loadPoints: 60 });
    expect(effort.weeks.find((week) => week.weekStart === "2026-11-02")).toMatchObject({ sessions: 1, sessionsWithLoad: 0, minutes: 30, loadPoints: null });
    expect(effort.sessionsWithLoad).toBe(1);
    const none = effortFromExport(exportOf([{ day: "2026-11-10", sport: "running", minutes: 30 }]))!.find((entry) => entry.modality === "run")!;
    expect(none.loadPerMinute).toEqual({ recent: null, earlier: null });
  });

  it("puts a session on the athlete's own day: one after midnight where they live is on that day and not on the day before in UTC", () => {
    // 20:00 UTC on Sunday 15 November is 09:00 on Monday 16 November in Auckland.
    const session = { day: "2026-11-15", sport: "running", minutes: 30, load: 60, at: "2026-11-15T20:00:00Z" };
    const inWeek = (timezone: string, weekStart: string) => effortFromExport(exportOf([session], timezone))!.find((entry) => entry.modality === "run")!.weeks.find((week) => week.weekStart === weekStart)!.sessions;
    expect(inWeek("Pacific/Auckland", "2026-11-16")).toBe(1);
    expect(inWeek("Pacific/Auckland", "2026-11-09")).toBe(0);
    expect(inWeek("UTC", "2026-11-09")).toBe(1);
    expect(inWeek("Not/AZone", "2026-11-09")).toBe(1);
  });
});

describe("what the coach is shown of the record beyond minutes", () => {
  const lifts = (weeks: number, slug = "bench") => {
    const monday = Date.parse("2026-08-31T00:00:00Z");
    const day = (week: number) => new Date(monday + week * 7 * 86_400_000).toISOString().slice(0, 10);
    return {
      sessions: Array.from({ length: weeks }, (_, week) => ({ id: `s${week}`, performed_at: `${day(week)}T08:00:00Z`, completed_at: `${day(week)}T09:00:00Z`, deleted_at: null })),
      set_logs: Array.from({ length: weeks }, (_, week) => ({ id: `l${week}`, session_id: `s${week}`, movement: { slug }, weight_kg: 100, reps: 1, rpe: 9, set_kind: "main", skipped: false, prescribed: { percentTm: 80 } })),
      training_maxes: [{ movement: { slug }, one_rm_kg: 125, tm_percent: 100, source: "scheduled_progression", updated_at: "2026-11-16T09:00:00Z" }],
    };
  };
  const raw = { ...exportOf([{ day: "2026-11-10", sport: "running", minutes: 40, load: 100 }]), ...lifts(6) };

  it("has the lifts the program holds a max for in one tier and the watch's effort in another, with every figure from the record and a name the prompts give", () => {
    const progress = modalityProgressFromExport(raw)!;
    expect(progress.lifts.map((lift) => lift.slug)).toEqual(["bench"]);
    const shown = progressForBrief(progress) as { training: { lifts: Record<string, unknown>[]; basis: string }; health: { watchEffort: Record<string, unknown>[]; basis: string } };
    expect(shown.training.basis).toBe("measured");
    expect(shown.training.lifts[0]).toMatchObject({ lift: "bench", activeWeeks: 6, reading: "within scatter", bestEstimateKg: 100, bestNearFailureKg: 100, storedOneRepMaxKg: 125, oneRepMaxSource: "scheduled_progression", oneRepMaxUpdatedOn: "2026-11-16", storedOverNearFailurePct: 125 });
    expect(shown.training.lifts[0]).not.toHaveProperty("includesBodyweight");
    expect(shown.training).not.toHaveProperty("watchEffort");
    expect(shown.health.watchEffort[0]).toMatchObject({ modality: "run", sessionsWithLoad: 1 });
    const named = (value: Record<string, unknown>) => Object.keys(value);
    for (const key of [...named(shown.training), ...named(shown.training.lifts[0]!), ...named((shown.training.lifts[0] as { bestSet: Record<string, unknown> }).bestSet)]) expect(PROGRESS_PROMPT, key).toContain(key);
    for (const key of [...named(shown.health), ...named(shown.health.watchEffort[0]!), ...named((shown.health.watchEffort[0] as { weeks: Record<string, unknown>[] }).weeks[0]!)]) expect(PROGRESS_PROMPT + WATCH_EFFORT_PROMPT, key).toContain(key);
    expect(PROGRESS_PROMPT + WATCH_EFFORT_PROMPT).not.toContain("heartRateZones");
    expect(PROGRESS_PROMPT).toContain("8.5");
  });

  it("names a lift whose weight cannot be read against its max and shows none of it, leaves out an accessory with no max, and has nothing for an athlete with neither lifts nor runs", () => {
    const noPrescription = { ...lifts(6), set_logs: lifts(6).set_logs.map((set) => ({ ...set, prescribed: null })) };
    const named = modalityProgressFromExport({ exported_at: EXPORTED_AT, ...noPrescription })!;
    expect(named.lifts).toEqual([]);
    expect(named.notRead).toEqual(["bench"]);
    expect(progressForBrief(named)).toEqual({ training: { basis: "measured", notRead: ["bench"] } });
    expect(modalityProgressFromExport({ exported_at: EXPORTED_AT })).toBeNull();
    expect(modalityProgressFromExport({ exported_at: EXPORTED_AT, ...lifts(6), training_maxes: [] })).toBeNull();
  });

  it("names the modalities whose response has fallen: steady runs or rides by efficiency and lifting by any main lift's reading, and no others", () => {
    const trend = (modality: "run" | "bike", reading: "rising" | "falling" | "within noise") => ({ modality, measure: "metres per heartbeat, grade-adjusted" as const, recent: { sessions: 5, median: 1 }, before: { sessions: 8, median: 1 }, changePct: 0, scatterPct: 3, reading });
    const lift = (reading: "rising" | "falling" | "within scatter") => ({ reading }) as never;
    const some = (efficiency: ReturnType<typeof trend>[], lifts: never[]) => ({ lifts, response: { efficiency, bestEfforts: [] } });
    expect([...fallingModalities(some([trend("run", "falling"), trend("bike", "rising")], [lift("rising")]))]).toEqual(["run"]);
    expect([...fallingModalities(some([trend("bike", "falling")], [lift("within scatter"), lift("falling")]))].sort()).toEqual(["bike", "strength"]);
    expect(fallingModalities(some([trend("run", "within noise")], [lift("within scatter")])).size).toBe(0);
    expect(fallingModalities({ lifts: [], response: null }).size).toBe(0);
    expect(fallingModalities(null).size).toBe(0);
  });

  it("is what the roadmap and the weekly note are told of, and shown, and the watch's effort goes only with the Garmin and health consents", () => {
    expect(ROADMAP_SYSTEM).toContain(PROGRESS_PROMPT);
    expect(ROADMAP_SYSTEM).toContain(WATCH_EFFORT_PROMPT);
    const progress = modalityProgressFromExport(raw)!;
    const context = assembleCoachContext({
      today: "2026-11-24", limitations: { read: "ok", active: 0 }, goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
      programs: [], upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000, swim: { plans: 0 },
    });
    const facts = { start: "2026-11-30", events: [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "Open" }], recent: [{ strength: 60, run: 30 }] } as unknown as RoadmapFacts;
    const brief = roadmapBrief({ today: "2026-11-24", facts, weeklyTime: { minutes: 400, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, progress });
    const send = (consent: { granted: boolean; garmin?: boolean }) => prepareModelPayload({ today: "2026-11-24", context, memory: [], limitations: [], brief }, consent).body;
    // The lifts are the athlete's own log and go with the training numbers; the watch's load is derived from heart rate.
    expect(send({ granted: false })).toContain("storedOneRepMaxKg");
    expect(send({ granted: false })).not.toContain("watchEffort");
    expect(send({ granted: true })).not.toContain("watchEffort");
    expect(send({ granted: false, garmin: true })).not.toContain("watchEffort");
    expect(send({ granted: true, garmin: true })).toContain("watchEffort");
  });

  it("sends the swims with the Garmin consent alone: they are the watch's metres and time and not a heart-rate figure, and are told to the roadmap and the weekly note", () => {
    expect(ROADMAP_SYSTEM).toContain(SWIM_PROMPT);
    const withSwim = { ...raw, garmin_activities: [...raw.garmin_activities, { started_at: "2026-11-10T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1000, summary: { movingDuration: 1500, poolLength: 2500 } }] };
    const progress = modalityProgressFromExport(withSwim)!;
    const shown = progressForBrief(progress);
    expect(weeklyNotePrompt({ kind: "weekly-note", garmin: { progress: shown.garmin } }).system).toContain(SWIM_PROMPT);
    expect(shown.garmin).toMatchObject({ basis: "measured", swim: { pace: { poolLengthM: 25, recent: 150 } } });
    expect(JSON.stringify(shown.training)).not.toContain("pacePer100m");
    expect(JSON.stringify(shown.health)).not.toContain("pacePer100m");
    const named = (value: Record<string, unknown>) => Object.keys(value);
    const swim = (shown.garmin as { swim: { weeks: Record<string, unknown>[]; pace: Record<string, unknown> } }).swim;
    for (const key of [...named(swim), ...named(swim.weeks[0]!), ...named(swim.pace)]) expect(SWIM_PROMPT, key).toContain(key);
    const context = assembleCoachContext({
      today: "2026-11-24", limitations: { read: "ok", active: 0 }, goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
      programs: [], upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000, swim: { plans: 0 },
    });
    const facts = { start: "2026-11-30", events: [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "Open" }], recent: [{ strength: 60, run: 30 }] } as unknown as RoadmapFacts;
    const brief = roadmapBrief({ today: "2026-11-24", facts, weeklyTime: { minutes: 400, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, progress });
    const send = (consent: { granted: boolean; garmin?: boolean }) => prepareModelPayload({ today: "2026-11-24", context, memory: [], limitations: [], brief }, consent).body;
    expect(send({ granted: true })).not.toContain("pacePer100m");
    expect(send({ granted: false })).not.toContain("pacePer100m");
    expect(send({ granted: false, garmin: true })).toContain("pacePer100m");
    expect(send({ granted: false, garmin: true })).not.toContain("watchEffort");
  });

  it("is carried by the weekly note brief in both tiers when there is something for each, and in neither when there is nothing", () => {
    const brief = (progress: unknown) => (weeklyNoteBrief as unknown as (input: unknown) => { training: { weekly: Record<string, unknown> }; health?: { progress: unknown } })({
      before: { facts: { start: "2026-11-23", events: [] }, skeleton: { weeks: [] }, intents: [] },
      head: { facts: { start: "2026-11-30", events: [] }, skeleton: { weeks: [] }, intents: [], unavailable: [] }, lived: { asOf: "2026-11-22", weeks: [] }, progress,
    });
    const none = brief(null);
    expect(Object.keys(none.training.weekly)).not.toContain("progress");
    expect(none.health).toBeUndefined();
    const some = brief(modalityProgressFromExport(raw));
    const { system } = weeklyNotePrompt({ kind: "weekly-note", ...some });
    expect(system).toContain(PROGRESS_PROMPT);
    expect(system).toContain(WATCH_EFFORT_PROMPT);
    expect(system).not.toContain(SWIM_PROMPT);
    expect(weeklyNotePrompt({ kind: "weekly-note", training: some.training }).system).not.toContain(WATCH_EFFORT_PROMPT);
    expect(Object.keys(some.training.weekly)).toContain("progress");
    expect(some.health).toHaveProperty("progress");
  });
});

describe("the numbers a note states", () => {
  const note = (summary: string, extra: { questions?: string[]; suggestion?: string | null } = {}) => ({ summary, questions: extra.questions ?? [], suggestion: extra.suggestion ?? null });
  it("are listed when they are nowhere in what the coach was given, and not when they are, however they are written", () => {
    const payload = JSON.stringify({ did: { strength: 197 }, scatterKg: 4.2, ride: "41 min", weekStart: "2026-11-16" });
    expect(numbersNotGiven(note("You did 197 minutes of lifting, 4.2 kg is your usual swing and the ride was 41 minutes on 16 Nov."), payload)).toEqual([]);
    expect(numbersNotGiven(note("You did 197 minutes, 40% more than planned."), payload)).toEqual(["40"]);
    expect(numbersNotGiven(note("Fine.", { questions: ["Was 250 minutes too much?"], suggestion: "Try 5,5 kg more" }), payload).sort()).toEqual(["250", "5.5"].sort());
    expect(numbersNotGiven(note("4,20 kg."), payload)).toEqual([]);
    // A thousands separator is one: 3,600 m is the 3600 the payload holds, and 1,150 is not one and a half.
    const swum = JSON.stringify({ weeks: [{ metres: 3600 }, { metres: 1150 }], poolLengthsM: [25,50] });
    expect(numbersNotGiven(note("You swam 3,600 m after 1,150 m and then 12,345,678 m."), swum)).toEqual(["12345678"]);
    expect(numbersNotGiven(note("Pools of 25 and 50 m."), swum)).toEqual([]);
    // In JSON a comma only separates: [25,50] holds 25 and 50 and not 25.5, and [1,150] holds 1 and 150 and not 1,150.
    expect(numbersNotGiven(note("About 25,5 m."), swum)).toEqual(["25.5"]);
    expect(numbersNotGiven(note("Some 1,150 m."), JSON.stringify({ metres: [1, 150] }))).toEqual(["1150"]);
    // A payload that is not JSON is read as text.
    expect(numbersNotGiven(note("You did 197 minutes."), "197 minutes")).toEqual([]);
    // A share below the plan is held with its sign and said without it: 79% under is the -79 the payload holds, and a number that is nowhere is still listed.
    const below = JSON.stringify({ vsPlanPct: -79 });
    expect(numbersNotGiven(note("You were 79% under plan."), below)).toEqual([]);
    expect(numbersNotGiven(note("You were 80% under plan."), below)).toEqual(["80"]);
  });

  it("checks direction against the signed percentage, not just the magnitude", () => {
    const below = JSON.stringify({ vsPlanPct: -40 });
    const above = JSON.stringify({ vsPlanPct: 40 });
    for (const claim of ["Your volume went up 40%.", "40% over plan", "+40%", "A 40% rise"]) {
      expect(numbersNotGiven(note(claim), below)).toEqual(["40"]);
      expect(numbersNotGiven(note(claim), above)).toEqual([]);
    }
    for (const claim of ["Volume fell by 40%.", "40% under plan", "40 percent less", "A drop of 40%"]) {
      expect(numbersNotGiven(note(claim), below)).toEqual([]);
      expect(numbersNotGiven(note(claim), above)).toEqual(["40"]);
    }
    expect(numbersNotGiven(note("-40% and −40%"), below)).toEqual([]);
    expect(numbersNotGiven(note("Down 40% over two weeks (-40% over that period)."), below)).toEqual([]);
    expect(numbersNotGiven(note("-40%"), above)).toEqual(["-40"]);
    expect(numbersNotGiven(note("-40% above plan"), below)).toEqual(["-40"]);
    expect(numbersNotGiven(note("Up 40%"), JSON.stringify({ minutes: 40, vsPlanPct: -40 }))).toEqual(["40 %"]);
  });

  it("keeps signed athlete text, decimal commas and unrelated ranges distinct", () => {
    const given = JSON.stringify({ reported: "Efficiency decreased by 6,25%.", changeKg: -2.5, reps: [8, 12] });
    expect(numbersNotGiven(note("Down 6.25%; −2,5 kg; 8-12 reps."), given)).toEqual([]);
    expect(numbersNotGiven(note("Up 6.25%", { questions: ["+2.5 kg?"] }), given)).toEqual(["6.25", "2.5"]);
    expect(numbersNotGiven(note("It fell to 17%."), "17%")).toEqual([]);
    expect(numbersNotGiven(note("17% above plan"), "17% below plan")).toEqual(["17"]);
  });

  it("do not match on the day of a date: 24 kg is not given because the payload has the 24th of a month", () => {
    const payload = JSON.stringify({ weekStart: "2026-11-24", other: "11-24", scatterKg: 4.2 });
    expect(numbersNotGiven(note("You lifted 24 kg."), payload)).toEqual(["24"]);
    expect(numbersNotGiven(note("On 24 Nov and November 24 and 2026-11-24 the scatter was 4.2 kg."), payload)).toEqual([]);
    expect(numbersNotGiven(note("The 3rd Dec and 1st Jan."), payload)).toEqual([]);
  });

  it("hold a number in kilograms or kilometres to a figure in those units, and say which unit it was not found in: 40 kg is not the 40 minutes the payload has", () => {
    const payload = JSON.stringify({ did: { run: 40 }, lifts: [{ lift: "bench-press-flat", topKg: 95, note: "100 kg for 3" }], ride: { distanceKm: 62 } });
    expect(numbersNotGiven(note("You ran 40 minutes."), payload)).toEqual([]);
    expect(numbersNotGiven(note("You ran 40 kg."), payload)).toEqual(["40 kg"]);
    expect(numbersNotGiven(note("Bench at 95 kg, after 100 kg."), payload)).toEqual([]);
    expect(numbersNotGiven(note("A ride of 40 km."), payload)).toEqual(["40 km"]);
    expect(numbersNotGiven(note("A ride of 62 km, and 62 minutes."), payload)).toEqual([]);
    // Only a unit the payload names is held to: 95 reps is matched by its number, and a number that is nowhere is listed as it always was.
    expect(numbersNotGiven(note("You did 95 reps and 41 kg."), payload)).toEqual(["41"]);
  });

  it("hold a share to a figure that is one, and say so: 40% is not the 40 minutes the payload has", () => {
    const payload = JSON.stringify({ did: { run: 40 }, load: { vsPlanPct: -12, rise: { limitPct: 10 } } });
    expect(numbersNotGiven(note("You were 40% over plan."), payload)).toEqual(["40 %"]);
    expect(numbersNotGiven(note("You were 12% under plan, within a 10% rise."), payload)).toEqual([]);
    expect(numbersNotGiven(note("You ran 40 minutes."), payload)).toEqual([]);
    // A share nobody gave is listed as before, and 40% is not the 40 minutes of a payload that holds no share at all.
    expect(numbersNotGiven(note("You were 33% over plan."), payload)).toEqual(["33"]);
    expect(numbersNotGiven(note("You were 40% over plan."), JSON.stringify({ did: { run: 40 } }))).toEqual(["40 %"]);
  });
});
