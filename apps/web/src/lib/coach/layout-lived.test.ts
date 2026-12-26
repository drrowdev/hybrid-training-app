import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { fusedSessions, fusedSessionsWithSources, fusedWeeklyLoad } from "./load-fusion";
import { acceptedVsLived, earlierPractice, layoutVsLived, livedSoFar, programDaysFromExport, remainingPlan, runOverlaps, USUAL_WEEKS, usualSessionsOf, usualTrainingDays } from "./layout-lived";
import { datedWeeksByModality } from "./skeleton-plan";
import { syntheticExport } from "./synthetic-athlete";
import { weekToRows } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { LayoutSession, WeekLayout } from "./week-layout";

// The synthetic athlete lifts on Monday and Thursday, swims on Tuesday and Saturday, runs on Wednesday and Friday and rests on Sunday, with one lighter week without the Thursday lift and the Saturday swim (30 November).
const AS_OF = "2027-01-17";
const raw = syntheticExport({ asOf: AS_OF });
const sessions = fusedSessions(raw);
const LAST = "2027-01-11";

const sess = (modality: LayoutSession["modality"], minutes: number, title = `${modality} session`): LayoutSession => ({ modality, title, minutes, intensity: "moderate" });
const layoutOf = (weekStart: string, days: Partial<Record<string, LayoutSession[]>>, reasons = ["PRIVATE REASON"]): WeekLayout => ({
  weekStart, reasons, days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [], ...days } as WeekLayout["days"],
});
const accepted = layoutOf(LAST, { Mon: [sess("strength", 60)], Tue: [sess("swim", 40)], Wed: [sess("run", 45)], Thu: [sess("strength", 55)], Fri: [sess("run", 50)], Sat: [sess("swim", 40)], Sun: [sess("run", 30, "Easy run")] });

it("DC-K4: reviews only a Coach run on the athlete's current day, not a placeholder or another week", () => {
  const day = "2027-01-13";
  const planned = (held: boolean) => layoutOf(LAST, { Wed: [{ ...sess("run", 45), ...(held && { held: true as const }) }] });
  expect(runOverlaps(raw, planned(false), day, [])).toHaveLength(1);
  expect(runOverlaps(raw, planned(true), day, [])).toEqual([]);
  expect(runOverlaps(raw, planned(false), addDaysToYmd(day, -7), [])).toEqual([]);
  expect(runOverlaps(raw, layoutOf(LAST, { Wed: [sess("bike", 45)] }), day, [])).toEqual([]);
});

it("DC-K4: an outside run reserves time without carrying Coach instructions into the review", () => {
  const held = { ...sess("run", 35), held: true as const, note: "Old condition", brick: true as const };
  const review = layoutVsLived(layoutOf(LAST, { Sat: [held] }), [], AS_OF);
  expect(review?.days[0]?.layout).toEqual([{ ...sess("run", 35), held: true }]);
});

it("DC-K4: keeps linked stations, lifting conditions and issued swim sets separate from evidence of completion", () => {
  const circuit = { ...sess("hyrox", 30), note: "Stop if technique slips.", parts: [{ kind: "circuit" as const,
    name: "Transitions", rounds: 3, movements: [{ slug: "farmer-carry-kb", metres: 40 }, { slug: "wall-ball", reps: 10 }] }] };
  const lift = { ...sess("strength", 40), note: "Keep two reps in reserve." };
  const swim = { ...sess("swim", 25), held: true as const, steps: ["10 x 50 m steady"], metres: 500 };
  const review = (issued: boolean) => layoutVsLived(layoutOf(LAST, { Tue: [circuit, lift],
    Sat: [{ ...swim, ...(issued && { setBy: "swim_plan" as const }) }] }), [], AS_OF);
  expect(review(true)?.days).toMatchObject([{ layout: [circuit, lift], did: {} },
    { layout: [{ ...swim, setBy: "swim_plan" }], did: {} }]);
  expect(review(false)?.days[1]?.layout).toEqual([{ ...sess("swim", 25), held: true }]);
});

it("held out: a moved ride, a missing log and partial coverage are distinct against the same earlier prescription", () => {
  const layout = layoutOf(LAST, { Sat: [{ ...sess("bike", 90), note: "Practise eating on the bike." }] });
  const row = { status: "approved", weekStart: LAST, layout };
  const ride = { started_at: `${AS_OF}T11:00:00Z`, sport: "cycling", garmin_activity_id: 1,
    duration_s: 4800, distance_m: 32000, summary: { directWorkoutRpe: 70 } };
  const history = (activities: typeof ride[], through = AS_OF) => {
    const record = { exported_at: `${AS_OF}T20:00:00Z`, profile: { timezone: "UTC" }, garmin_activities: activities };
    return earlierPractice([row, { ...row, status: "pending" }], "2027-01-18", fusedSessionsWithSources(record), record, through);
  };
  const [done] = history([ride]);
  expect(done).toMatchObject({ prescribed: [{ date: "2027-01-16", minutes: 90 }],
    logged: [{ date: AS_OF, minutes: 80, cardio: { distanceM: 32000 }, effort: { rpe: 7 } }] });
  expect(history([])).toMatchObject([{ prescribed: done!.prescribed, logged: [], coverage: "complete" }]);
  expect(history([ride], "2027-01-16")).toMatchObject([{ prescribed: done!.prescribed, logged: [], coverage: "incomplete" }]);
});

it("reviews a rescheduled ride and a skipped swim separately from the accepted days and the lived record", () => {
  const layout = layoutOf(LAST, { Mon: [{ ...sess("bike", 30), parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Ride", effort: "easy", seconds: 1800 }] }] }] });
  const { rows } = weekToRows(layout, { proposalId: "p1", weekIndex: 0, today: LAST, catalog: seedCatalog() });
  const exported = { profile: { timezone: "America/Los_Angeles" }, training_blocks: [{ id: "block", started_on: LAST }],
    planned_sessions: [{ ...rows[0], block_id: "block", planned_at: "2027-01-14T01:00:00Z" }],
    swim_workouts: [{ scheduled_date: "2027-01-14", status: "skipped" }] };
  const review = acceptedVsLived([{ id: "p1", status: "approved", weekStart: LAST, layout, scheduling: "partial" }], LAST, [], AS_OF, exported);
  expect(review?.days[0]).toMatchObject({ day: "Mon", layout: [{ modality: "bike" }], did: {} });
  expect(review?.scheduling).toBe("partial");
  expect(review?.calendar).toEqual([{ date: "2027-01-13", modality: "bike", minutes: 30, fromLayout: true, status: "scheduled" }, { date: "2027-01-14", modality: "swim", status: "skipped" }]);
});

describe("the athlete's sessions, one each", () => {
  it("add up, week by week, to the weekly load the plan is read against", () => {
    const weekly = fusedWeeklyLoad(raw, 12);
    for (const week of weekly) {
      const own = sessions.filter((entry) => entry.date >= week.weekStart && entry.date <= addDaysToYmd(week.weekStart, 6) && entry.minutes > 0);
      expect(own.length, week.weekStart).toBe(week.sessions);
      expect(Math.round(own.reduce((sum, entry) => sum + entry.minutes, 0)), week.weekStart).toBe(week.minutes);
    }
    expect(weekly.at(-1)).toMatchObject({ weekStart: LAST, sessions: 6, minutes: 123 + 90 + 80 });
  });
});

describe("the day a session was on, where the athlete lives", () => {
  // Sunday 17 January at 19:30 in Los Angeles is Monday 18 January 03:30 in UTC.
  const lateSunday = { garmin_activity_id: 1, started_at: "2027-01-18T03:30:00Z", sport: "running", duration_s: 45 * 60 };
  const exportOf = (timezone: string | null) => ({ ...raw, exported_at: "2027-01-24T18:00:00Z", profile: { ...(raw["profile"] as Record<string, unknown>), ...(timezone ? { timezone } : {}) }, sessions: [], set_logs: [], garmin_activities: [lateSunday] });
  const late = (timezone: string | null) => fusedSessions(exportOf(timezone));

  it("is the athlete's own day, and the day in UTC is kept beside it", () => {
    expect(late("America/Los_Angeles")).toEqual([{ date: "2027-01-18", day: "2027-01-17", modality: "run", minutes: 45 }]);
    // Varying one input: with no time zone in the profile the two days are the same.
    expect(late(null)).toEqual([{ date: "2027-01-18", day: "2027-01-18", modality: "run", minutes: 45 }]);
  });

  it("puts a session near local midnight on the Sunday it was done and in the week that Sunday ends, when it is read against a layout", () => {
    const sundays = late("America/Los_Angeles");
    expect(livedSoFar(sundays, "2027-01-11", "2027-01-18")).toEqual([{ day: "Sun", date: "2027-01-17", did: { run: 45 }, sessions: [{ modality: "run", minutes: 45 }] }]);
    expect(livedSoFar(sundays, "2027-01-18", "2027-01-25")).toEqual([]);
    const read = layoutVsLived(accepted, sundays, "2027-01-18")!;
    expect(read.days.find((entry) => entry.day === "Sun")).toMatchObject({ date: "2027-01-17", did: { run: 45 } });
    expect(read.week["run"]).toEqual({ layout: 125, did: 45 });
    // In UTC it would be a Monday run of the week that has begun: the same session read the other way.
    expect(livedSoFar(late(null), "2027-01-18", "2027-01-25")).toEqual([{ day: "Mon", date: "2027-01-18", did: { run: 45 }, sessions: [{ modality: "run", minutes: 45 }] }]);
  });

  it("is the Sunday they usually train on, and not a Monday of the week to come", () => {
    const usual = usualTrainingDays(late("America/Los_Angeles"), "2027-01-18");
    expect(usual?.days).toEqual({ Sun: { trainedIn: 1, sessions: { run: 1 } } });
    expect(usualTrainingDays(late(null), "2027-01-18")).toBeNull();
  });

  it("is the athlete's own day for an app session the watch did not record too", () => {
    const logged = { id: "s1", performed_at: "2027-01-18T03:30:00Z", completed_at: "2027-01-18T04:30:00Z", deleted_at: null, duration_min: 55 };
    const sessionsOf = fusedSessions({ ...exportOf("America/Los_Angeles"), garmin_activities: [], sessions: [logged], set_logs: [{ session_id: "s1", movement: { slug: "bench-press-flat" }, weight_kg: 80, reps: 5, set_kind: "main", skipped: false }] });
    expect(sessionsOf).toEqual([{ date: "2027-01-18", day: "2027-01-17", modality: "strength", minutes: 55 }]);
  });

  it("counts a session in the week of the day it was on where the athlete lives, and in the week of its UTC date when the profile holds no time zone", () => {
    const weeks = fusedWeeklyLoad(exportOf("America/Los_Angeles"), 2);
    expect(weeks.map((week) => [week.weekStart, week.minutes])).toEqual([["2027-01-11", 45], ["2027-01-18", 0]]);
    // Varying one input: the same session and export with no time zone is a Monday run of the week that has begun.
    expect(fusedWeeklyLoad(exportOf(null), 2).map((week) => [week.weekStart, week.minutes])).toEqual([["2027-01-11", 0], ["2027-01-18", 45]]);
  });

  it("ends the load at the athlete's own day of the export, so a session after local midnight that UTC calls the day before is counted and not left out", () => {
    // Monday 18 January 00:30 in Helsinki is Sunday 17 January 22:30 in UTC; the export is made a few minutes later.
    const helsinki = { ...exportOf("Europe/Helsinki"), exported_at: "2027-01-17T22:40:00Z", garmin_activities: [{ ...lateSunday, started_at: "2027-01-17T22:30:00Z" }] };
    expect(fusedWeeklyLoad(helsinki, 2).map((week) => [week.weekStart, week.minutes])).toEqual([["2027-01-11", 0], ["2027-01-18", 45]]);
    expect(fusedWeeklyLoad({ ...helsinki, profile: { ...(helsinki.profile as object), timezone: "UTC" } }, 2).map((week) => [week.weekStart, week.minutes])).toEqual([["2027-01-04", 0], ["2027-01-11", 45]]);
  });
});

describe("what is left of the plan's week for the days that remain", () => {
  const plan = { strength: 125, run: 90, hyrox: 5, swim: 80 };

  it("is the plan's minutes by kind less what they did on the days before, floored at nothing", () => {
    const soFar = livedSoFar(sessions, LAST, "2027-01-14");
    expect(remainingPlan(plan, soFar)).toEqual({ strength: 60, run: 50, hyrox: 5, swim: 40, mobility: 0, bike: 0 });
    expect(remainingPlan({ strength: 40 }, soFar)).toMatchObject({ strength: 0 });
    expect(remainingPlan(plan, [])).toMatchObject(plan);
  });
});

describe("the layout the athlete accepted, as every reader takes it", () => {
  const other = layoutOf(LAST, { Mon: [sess("strength", 30)] }, ["Later."]);
  const kept = (status: string, layout: WeekLayout) => ({ status, weekStart: layout.weekStart, layout });

  it("is the latest of those accepted for the week against what they did, and none when there is none", () => {
    expect(acceptedVsLived([kept("approved", accepted), kept("pending", other)], LAST, sessions, AS_OF)?.week["strength"]).toEqual({ layout: 115, did: 123 });
    expect(acceptedVsLived([kept("approved", accepted), kept("approved", other)], LAST, sessions, AS_OF)?.week["strength"]).toEqual({ layout: 30, did: 123 });
    for (const status of ["pending", "rejected", "stale", "superseded"]) expect(acceptedVsLived([kept(status, accepted)], LAST, sessions, AS_OF), status).toBeNull();
    expect(acceptedVsLived([kept("approved", accepted)], "2027-01-18", sessions, AS_OF)).toBeNull();
  });
});

describe("what the athlete usually does of each kind", () => {
  const WEEK = "2027-01-18";
  const at = (back: number, offset: number) => addDaysToYmd(WEEK, -7 * back + offset);
  const record = (modality: string, back: number, offset: number, minutes: number) => ({ date: at(back, offset), day: at(back, offset), modality, minutes });
  // Eight complete weeks of a lift on Monday and another on Thursday, 60 and 50 minutes.
  const lifting = Array.from({ length: 8 }, (_, index) => index + 1).flatMap((back) => [record("strength", back, 0, 60), record("strength", back, 3, 50)]);

  it("says how many sessions of a kind a week they usually do and how long one is, over the complete weeks, in fives of minutes", () => {
    expect(usualSessionsOf(lifting as never, WEEK)).toEqual({ weeks: 8, kinds: { strength: { perWeek: 2, minutes: 55 } } });
    const withRun = [...lifting, ...[1, 2, 3, 4].map((back) => record("run", back, 2, 47))];
    expect(usualSessionsOf(withRun as never, WEEK)).toMatchObject({ weeks: 8, kinds: { run: { perWeek: 0.5, minutes: 45 } } });
    // Only the weeks asked for are read, and a session of a few minutes is a glitch of the record and not a session.
    expect(usualSessionsOf(lifting as never, WEEK, { weeks: 3 })).toEqual({ weeks: 3, kinds: { strength: { perWeek: 2, minutes: 55 } } });
    const glitch = [...lifting, record("strength", 1, 1, 3), record("strength", 2, 1, 3), record("strength", 3, 1, 3)];
    expect(usualSessionsOf(glitch as never, WEEK)).toEqual(usualSessionsOf(lifting as never, WEEK));
  });

  it("leaves out a kind with too few sessions to say, and kinds the plan has none for, and is nothing when there is nothing to read", () => {
    const few = [...lifting, record("swim", 2, 1, 40), record("swim", 5, 1, 40), record("walk", 1, 1, 30), record("walk", 2, 1, 30), record("walk", 3, 1, 30)];
    const usual = usualSessionsOf(few as never, WEEK)!;
    expect(Object.keys(usual.kinds)).toEqual(["strength"]);
    expect(usualSessionsOf([], WEEK)).toBeNull();
    expect(usualSessionsOf([record("swim", 1, 0, 40)] as never, WEEK)).toBeNull();
  });

  it("is read over the weeks the record has when it holds fewer than asked for", () => {
    expect(usualSessionsOf(lifting.filter((entry) => entry.date >= at(3, 0)) as never, WEEK)).toEqual({ weeks: 3, kinds: { strength: { perWeek: 2, minutes: 55 } } });
  });

  it("leaves out a week the watch's record does not reach the end of, so that a gap in the record is not a week of doing nothing", () => {
    // The last three weeks hold nothing because the record stops at the end of the fifth week back.
    const gap = lifting.filter((entry) => entry.date < at(3, 0));
    const recordEnds = addDaysToYmd(at(4, 0), 6);
    expect(usualSessionsOf(gap as never, WEEK)).toMatchObject({ kinds: { strength: { perWeek: 1.5 } } });
    expect(usualSessionsOf(gap as never, WEEK, { recordEnds })).toEqual({ weeks: 5, kinds: { strength: { perWeek: 2, minutes: 55 } } });
    // A record that reaches the end of the last week leaves every week in.
    expect(usualSessionsOf(lifting as never, WEEK, { recordEnds: addDaysToYmd(WEEK, -1) })).toEqual(usualSessionsOf(lifting as never, WEEK));
  });
});

describe("the days the athlete usually trains on", () => {
  it("says for each weekday in how many of the latest complete weeks they trained and with what, and leaves out the days they did not", () => {
    const usual = usualTrainingDays(sessions, "2027-01-18");
    expect(usual).toMatchObject({ weeks: USUAL_WEEKS });
    expect(usual!.days["Mon"]).toEqual({ trainedIn: 8, sessions: { strength: 8 } });
    expect(usual!.days["Tue"]).toEqual({ trainedIn: 8, sessions: { swim: 8 } });
    // The lighter week of 30 November has no Thursday lift and no Saturday swim.
    expect(usual!.days["Wed"]).toEqual({ trainedIn: 8, sessions: { run: 8 } });
    expect(usual!.days["Thu"]).toEqual({ trainedIn: 7, sessions: { strength: 7 } });
    expect(usual!.days["Sat"]).toEqual({ trainedIn: 7, sessions: { swim: 7 } });
    expect(usual!.days).not.toHaveProperty("Sun");
  });

  it("is read over the weeks asked for, and over the weeks the record has when it holds fewer", () => {
    expect(usualTrainingDays(sessions, "2027-01-18", 3)).toMatchObject({ weeks: 3, days: { Wed: { trainedIn: 3 } } });
    const recent = sessions.filter((entry) => entry.date >= "2027-01-04");
    expect(usualTrainingDays(recent, "2027-01-18")).toMatchObject({ weeks: 2, days: { Mon: { trainedIn: 2 } } });
  });

  it("is nothing when the record holds no session before the week, or only ones the plan has no kind for", () => {
    expect(usualTrainingDays([], "2027-01-18")).toBeNull();
    expect(usualTrainingDays(sessions.filter((entry) => entry.date >= "2027-01-18"), "2027-01-18")).toBeNull();
    expect(usualTrainingDays([{ date: "2027-01-12", day: "2027-01-12", modality: "walk", minutes: 30 }], "2027-01-18")).toBeNull();
  });
});

describe("what they did on the days of the week already gone by", () => {
  it("is by day in minutes by kind, and each session on its own, for the days before today, and nothing before the week has begun", () => {
    expect(livedSoFar(sessions, LAST, "2027-01-14")).toEqual([
      { day: "Mon", date: "2027-01-11", did: { strength: 65 }, sessions: [{ modality: "strength", minutes: 65 }] },
      { day: "Tue", date: "2027-01-12", did: { swim: 40 }, sessions: [{ modality: "swim", minutes: 40 }] },
      { day: "Wed", date: "2027-01-13", did: { run: 40 }, sessions: [{ modality: "run", minutes: 40 }] },
    ]);
    expect(livedSoFar(sessions, LAST, LAST)).toEqual([]);
  });

  it("keeps two runs on a day as two sessions, the longest first, with the day's minutes the sum of them", () => {
    const runs = ["2027-01-13T05:30:00Z", "2027-01-13T16:00:00Z"].map((started_at, index) => ({ garmin_activity_id: 10 + index, started_at, sport: "running", duration_s: (index === 0 ? 25 : 43) * 60 }));
    const twice = fusedSessions({ ...raw, exported_at: "2027-01-14T18:00:00Z", sessions: [], set_logs: [], garmin_activities: runs });
    expect(livedSoFar(twice, LAST, "2027-01-14")).toEqual([{ day: "Wed", date: "2027-01-13", did: { run: 68 }, sessions: [{ modality: "run", minutes: 43 }, { modality: "run", minutes: 25 }] }]);
    // Varying one input: the same minutes in one run are one session.
    const once = fusedSessions({ ...raw, exported_at: "2027-01-14T18:00:00Z", sessions: [], set_logs: [], garmin_activities: [{ ...runs[0], duration_s: 68 * 60 }] });
    expect(livedSoFar(once, LAST, "2027-01-14")[0]).toMatchObject({ did: { run: 68 }, sessions: [{ modality: "run", minutes: 68 }] });
  });

  it("orders the sessions of a day by kind and leaves out what rounds to no minute and kinds the plan has none for", () => {
    const day = "2027-01-13";
    const mixed = [
      { date: day, day, modality: "swim" as const, minutes: 30 }, { date: day, day, modality: "strength" as const, minutes: 20 }, { date: day, day, modality: "walk" as const, minutes: 50 }, { date: day, day, modality: "run" as const, minutes: 0.3 },
    ];
    expect(livedSoFar(mixed, LAST, "2027-01-14")[0]!.sessions).toEqual([{ modality: "strength", minutes: 20 }, { modality: "swim", minutes: 30 }]);
  });
});

describe("the layout they accepted against what they did", () => {
  it("is by day what the layout had and what they did in minutes by kind, and for the week by kind", () => {
    const read = layoutVsLived(accepted, sessions, AS_OF)!;
    expect(read.weekStart).toBe(LAST);
    expect(read.days).toHaveLength(7);
    expect(read.days[0]).toEqual({ day: "Mon", date: "2027-01-11", layout: [{ modality: "strength", title: "strength session", minutes: 60, intensity: "moderate" }], did: { strength: 65 }, sessions: [{ modality: "strength", minutes: 65 }] });
    // A day they did nothing on that the layout had something for is shown with nothing done, and one they did something on that it did not is shown with nothing laid out.
    expect(read.days[6]).toEqual({ day: "Sun", date: "2027-01-17", layout: [{ modality: "run", title: "Easy run", minutes: 30, intensity: "moderate" }], did: {} });
    expect(read.week).toEqual({ strength: { layout: 115, did: 123 }, run: { layout: 125, did: 90 }, swim: { layout: 80, did: 80 } });
    const unplanned = layoutVsLived(layoutOf(LAST, { Mon: [sess("strength", 60)] }), sessions, AS_OF)!;
    expect(unplanned.days.find((entry) => entry.day === "Tue")).toEqual({ day: "Tue", date: "2027-01-12", layout: [], did: { swim: 40 }, sessions: [{ modality: "swim", minutes: 40 }] });
  });

  it("lists each session of a day on its own with what the record holds of it when it is given the record, and not otherwise", () => {
    const withSources = fusedSessionsWithSources(raw);
    const monday = layoutVsLived(accepted, withSources, AS_OF, raw)!.days[0]!;
    expect(monday.sessions).toEqual([{ modality: "strength", minutes: 65, exercises: expect.any(Array) }]);
    expect(monday.sessions![0]!.exercises![0]).toMatchObject({ slug: expect.any(String), sets: expect.any(Array) });
    // Varying one input: without the record the same session is its kind and minutes.
    expect(layoutVsLived(accepted, withSources, AS_OF)!.days[0]!.sessions).toEqual([{ modality: "strength", minutes: 65 }]);
    // Two runs on a day are two sessions, and a run carries its distance, time and pace.
    const day = "2027-01-13";
    const runs = [
      { garmin_activity_id: 7, started_at: `${day}T05:30:00Z`, sport: "running", duration_s: 1500, distance_m: 5000, summary: { averageHR: 140, movingDuration: 1500 } },
      { garmin_activity_id: 8, started_at: `${day}T16:00:00Z`, sport: "running", duration_s: 2580, distance_m: 8000, summary: { averageHR: 146, movingDuration: 2580 } },
    ];
    const twoRuns = { ...raw, sessions: [], set_logs: [], garmin_activities: runs };
    const wednesday = layoutVsLived(accepted, fusedSessionsWithSources(twoRuns), AS_OF, twoRuns)!.days.find((entry) => entry.day === "Wed")!;
    expect(wednesday.sessions).toEqual([
      { modality: "run", minutes: 43, cardio: { distanceM: 8000, seconds: 2580, timeBasis: "moving", avgHr: 146, paceSecPerKm: 323 } },
      { modality: "run", minutes: 25, cardio: { distanceM: 5000, seconds: 1500, timeBasis: "moving", avgHr: 140, paceSecPerKm: 300 } },
    ]);
  });

  it("is, for the week, the minutes by kind the weekly record gives that week", () => {
    const record = datedWeeksByModality(fusedWeeklyLoad(raw, 12), AS_OF).find((week) => week.weekStart === LAST)!.minutes;
    const read = layoutVsLived(accepted, sessions, AS_OF)!;
    for (const [modality, figures] of Object.entries(read.week)) expect(figures.did, modality).toBe(record[modality as keyof typeof record]);
  });

  it("leaves out a day with neither, and the days that are not lived yet", () => {
    const quiet = layoutVsLived(layoutOf(LAST, { Mon: [sess("strength", 60)] }), sessions, AS_OF)!;
    expect(quiet.days.map((entry) => entry.day)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    const early = layoutVsLived(accepted, sessions, "2027-01-13")!;
    expect(early.days.map((entry) => entry.day)).toEqual(["Mon", "Tue", "Wed"]);
    expect(early.week["run"]).toEqual({ layout: 45, did: 40 });
  });

  it("is nothing for a week that has not begun, and says nothing of why they did what they did", () => {
    expect(layoutVsLived(accepted, sessions, "2027-01-10")).toBeNull();
    const text = JSON.stringify(layoutVsLived(accepted, sessions, AS_OF));
    expect(text).not.toContain("PRIVATE REASON");
    expect(text).not.toMatch(/reasons|because|why/i);
  });
});

describe("the days the athlete's programs plan sessions on", () => {
  const block = (over: Record<string, unknown> = {}) => ({ id: "b1", status: "active", deleted_at: null, started_on: "2027-01-06", weeks: 4, program_family: "hybrid", ...over });
  const planned = (week: number, day: number, over: Record<string, unknown> = {}) => ({ block_id: "b1", week_index: week, day_index: day, role: "main", skipped_at: null, title: "SECRET TITLE", ...over });
  const exported = (over: Record<string, unknown> = {}) => ({
    training_blocks: [block()],
    planned_sessions: [planned(1, 0), planned(1, 2), planned(1, 4), planned(1, 4, { slot: "pm" }), planned(1, 5, { role: "rest" }), planned(1, 6, { skipped_at: "2027-01-24T00:00:00Z" }), planned(0, 1), planned(2, 3)],
    ...over,
  });

  it("counts a program's sessions by weekday for the week the date falls in, from the Monday its start falls in", () => {
    // The block starts on Wednesday 6 January, so its first week is the one of Monday 4 January: 11 January is its second week (index 1) and 18 January its third.
    expect(programDaysFromExport(exported(), "2027-01-11")).toEqual([{ family: "hybrid", week: 1, days: { Mon: 1, Wed: 1, Fri: 2 } }]);
    expect(programDaysFromExport(exported(), "2027-01-18")).toEqual([{ family: "hybrid", week: 2, days: { Thu: 1 } }]);
  });

  it("leaves out a program that does not reach the week, one that is not active, and a family that is not a plain name", () => {
    expect(programDaysFromExport(exported(), "2026-12-28")).toEqual([]);
    expect(programDaysFromExport(exported(), "2027-02-08")).toEqual([]);
    expect(programDaysFromExport(exported({ training_blocks: [block({ status: "done" })] }), "2027-01-11")).toEqual([]);
    expect(programDaysFromExport(exported({ training_blocks: [block({ deleted_at: "2027-01-02" })] }), "2027-01-11")).toEqual([]);
    expect(programDaysFromExport(exported({ training_blocks: [block({ program_family: "Not A Name!" })] }), "2027-01-18")).toEqual([{ week: 2, days: { Thu: 1 } }]);
  });

  it("carries no title or other text of the athlete's", () => {
    expect(JSON.stringify(programDaysFromExport(exported(), "2027-01-11"))).not.toContain("SECRET");
  });

  it("leaves out the coach's own program, which is the layout being laid out and not a program the athlete runs", () => {
    expect(programDaysFromExport(exported({ training_blocks: [block({ program_id: "coach" })] }), "2027-01-11")).toEqual([]);
    expect(programDaysFromExport(exported({ training_blocks: [block({ program_id: "authored" })] }), "2027-01-11")).toHaveLength(1);
  });
});
