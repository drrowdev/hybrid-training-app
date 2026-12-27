import { describe, expect, it } from "vitest";
import { planPrivateSwimCourse } from "@/lib/swim/course-planning";
import { SWIM_PLAN_ID, swimPlanRows } from "./swim-plan-fixtures";
import { fixtureCourse, storedSwimPlan } from "./swim-proposal-fixtures";
import { activeSwimsFit, proposedSwimWeek, swimPlanWeek, withSwimPlan } from "./swim-plan";
import { SWIM_COURSE_VERSION } from "@hta/domain";
import { checkLayout, MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, type DraftLayout } from "./week-layout";

const WEEK = "2027-01-18";
const rows = (over: Parameters<typeof swimPlanRows>[0] = { start: WEEK }) => swimPlanRows(over);
const week = (export_: Record<string, unknown>, today = "2027-01-17") => swimPlanWeek(export_, WEEK, today);

it("DC-K4: reserves elapsed time including rests for the same issued distance, not just its initial estimate", () => {
  const issued = rows({ start: WEEK, budget: 30, weekdays: [2] });
  const swim = (minutes: number) => week({ ...issued, exported_at: "2027-01-17T10:00:00Z", garmin_activities: [
    { garmin_activity_id: 1, started_at: "2027-01-12T07:00:00Z", sport: "lap_swimming", duration_s: minutes * 60,
      distance_m: 1325, summary: { poolLength: 2500, movingDuration: minutes * 48 } },
  ] })!.sessions[0]!;
  expect(swim(55)).toMatchObject({ day: "Tue", minutes: 55, metres: 1325 });
  expect(swim(25).minutes).toBe(30);
});

it("DC-SW9: an active plan is checked again against current limitations, not against historical swims", () => {
  const raw = { ...rows(), limitations: [{ region: "shoulder_scapular", resolved_at: null }] };
  expect(activeSwimsFit(raw, WEEK, WEEK)).toBe(false);
  expect(activeSwimsFit(raw, WEEK, "2027-01-23")).toBe(true);
  expect(activeSwimsFit({ ...raw, limitations: [] }, WEEK, WEEK)).toBe(true);
});

describe("the swims of a swimming plan that was proposed and not yet accepted, in a week", () => {
  const proposed = (week_: string, today: string, over: Parameters<typeof storedSwimPlan>[1] = {}) => storedSwimPlan({}, over).then((plan) => proposedSwimWeek(plan, week_, today));

  it("are the plan's swims of the week, each on its day, held to the plan's minutes, with the module's own lines", async () => {
    const plan = await proposed(WEEK, "2027-01-17");
    expect(plan?.sessions.map((swim) => [swim.day, swim.date, swim.minutes, swim.intensity])).toEqual([["Tue", "2027-01-19", 45, "moderate"], ["Fri", "2027-01-22", 45, "moderate"]]);
    expect(plan!.sessions[0]!.title).toMatch(/ · \d+ m$/);
    expect(plan!.sessions[0]!.lines.length).toBeGreaterThan(0);
  });

  it("are those still to come when the week has begun, and none when the plan has no swim left in it", async () => {
    expect((await proposed(WEEK, "2027-01-20"))!.sessions.map((swim) => swim.day)).toEqual(["Fri"]);
    expect((await proposed(WEEK, "2027-01-22"))!.sessions.map((swim) => swim.day)).toEqual(["Fri"]);
    expect((await proposed(WEEK, "2027-01-23"))).toEqual({ sessions: [] });
  });

  it("are none, and the coach lays the swims out itself, when the plan does not reach the week: one that begins after it, and one that ended before it", async () => {
    expect(await proposed("2027-01-11", "2027-01-10")).toBeNull();
    expect(await proposed("2027-03-01", "2027-02-28")).toBeNull();
  });

  it("are as hard as the main set of each, kept with the preview, and moderate for a plan kept without it", async () => {
    const plan = await storedSwimPlan();
    plan.preview.weeks[0]!.swims[0]!.intensity = "hard";
    delete plan.preview.weeks[0]!.swims[1]!.intensity;
    expect(proposedSwimWeek(plan, WEEK, "2027-01-17")!.sessions.map((swim) => swim.intensity)).toEqual(["hard", "moderate"]);
  });

  it("are the plan's own minutes, within what a session may be, and a swim's own where the coach put them to it", async () => {
    const short = await storedSwimPlan({ sessionMinutes: 5 });
    const long = await storedSwimPlan({ sessionMinutes: 600 });
    expect(proposedSwimWeek(short, WEEK, "2027-01-17")!.sessions.map((swim) => swim.minutes)).toEqual([MIN_SESSION_MINUTES, MIN_SESSION_MINUTES]);
    expect(proposedSwimWeek(long, WEEK, "2027-01-17")!.sessions.map((swim) => swim.minutes)).toEqual([MAX_SESSION_MINUTES, MAX_SESSION_MINUTES]);
    const timed = await storedSwimPlan();
    timed.preview.weeks[0]!.swims[0]!.minutes = 33;
    expect(proposedSwimWeek(timed, WEEK, "2027-01-17")!.sessions.map((swim) => swim.minutes)).toEqual([33, 45]);
  });
});

describe("the swims of the athlete's swimming plan in a week", () => {
  it("are the active plan's workouts of the week, each on its day, with what the plan says of it", () => {
    const plan = week(rows({ start: WEEK, weekdays: [2, 5] }));
    expect(plan?.sessions.map((swim) => [swim.day, swim.date])).toEqual([["Tue", "2027-01-19"], ["Fri", "2027-01-22"]]);
    const [first] = plan!.sessions;
    expect(first).toMatchObject({ minutes: 45, intensity: "moderate", title: "Technique & base · 1325 m" });
    expect(first!.lines).toEqual([
      "Warm-up: 100 m freestyle",
      "Preparation: 4 × 25 m kick with kickboard, 2 × 25 m freestyle with pull buoy",
      "Main set: 20 × 50 m freestyle, steady, rest 25 s",
      "Loosen off: 25 m your choice",
      "Cool-down: 50 m your choice",
    ]);
  });

  describe("written by the coach", () => {
    const setup = { goal: "technique_base" as const, experience: "recreational" as const, course: { numerator: 25, denominator: 1, unit: "m" as const }, knownStrokes: ["freestyle" as const, "backstroke" as const], equipment: ["pull_buoy" as const, "fins" as const], recentComfortableLengths: 16, sessionBudgetMinutes: null };
    const planned = planPrivateSwimCourse({ source: fixtureCourse(1), setup, startDate: WEEK, weekdays: [2, 5], poolChoices: [] });
    const coachRows = {
      swim_plans: [{ id: SWIM_PLAN_ID, status: "active", started_on: WEEK, ends_on: "2027-01-24" }],
      swim_workouts: planned.workouts.map((row, index) => ({ id: `w${index}`, plan_id: SWIM_PLAN_ID, scheduled_date: row.scheduled_date, status: "scheduled", definition: row.definition })),
    };
    const swum = { exported_at: "2027-01-17T10:00:00Z", garmin_activities: [{ garmin_activity_id: 1, started_at: "2027-01-12T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: 2500, movingDuration: 1900 } }] };

    it("uses recent elapsed pace and leaves a legacy swim without a timing basis unknown", () => {
      // 1500 m in 40 minutes is 37.5 m a minute: the first swim is 1100 m.
      expect(week({ ...coachRows, ...swum })!.sessions.map((swim) => swim.minutes)).toEqual([30, 32]);
      expect(week(coachRows)!.sessions.map((swim) => swim.minutes)).toEqual([null, null]);
    });

    it("DC-K4: an old layout cannot use a five-minute placeholder to pass a weekly limit", () => {
      const held = withSwimPlan({ days: {}, reasons: ["Pool sessions."] }, week(coachRows));
      const checked = checkLayout(held, { weekStart: WEEK, unavailable: [], sessionLimits: [], externalRuns: false });
      if (!checked.ok) throw new Error(checked.reasons.join());
      expect(activeSwimsFit(coachRows, WEEK, WEEK, checked.layout)).toBe(true);
      const cap = { availability: { maxWeeklyMinutes: 120 } };
      expect(activeSwimsFit(coachRows, WEEK, WEEK, checked.layout, cap)).toBe(false);
      for (const swim of Object.values(checked.layout.days).flat()) {
        delete swim.swimTimeUnknown;
        swim.minutes = MIN_SESSION_MINUTES;
      }
      expect(activeSwimsFit(coachRows, WEEK, WEEK, checked.layout, cap)).toBe(false);
      expect(activeSwimsFit({ ...coachRows, ...swum }, WEEK, WEEK, checked.layout, cap)).toBe(false);
    });

    it("take the pace from the longer record when the athlete has not swum in the last weeks", () => {
      const earlier = { ...swum, garmin_activities: [{ ...swum.garmin_activities[0]!, started_at: "2026-12-01T07:00:00Z" }] };
      expect(week({ ...coachRows, ...earlier })!.sessions.map((swim) => swim.minutes)).toEqual([30, 32]);
    });

    it("are the coach's own titles and lines, with what each is swum with and the drill it named", () => {
      const [first, second] = week({ ...coachRows, ...swum })!.sessions;
      expect(first).toMatchObject({ title: "Easy technique with drills · 1100 m" });
      expect(first!.lines).toContain("Drills: 4 × 50 m freestyle (catch-up)");
      expect(second!.lines).toContain("Main set: 4 × 200 m freestyle with pull buoy, steady, rest 30 s");
    });
  });

  it("are in the plan's own units: yards are not turned into metres", () => {
    const [first] = week(rows({ start: WEEK, unit: "yd" }))!.sessions;
    expect(first!.title).toMatch(/yd$/);
    expect(first!.lines.join(" ")).toMatch(/yd/);
    expect(first!.lines.join(" ")).not.toMatch(/\d m\b/);
  });

  it("are named by the plan: an imported course by its own title, and the plan's intent for the day is the swim's hardness", () => {
    const all = rows({ start: WEEK, weekdays: [2, 5] });
    const [tuesday, friday] = all.swim_workouts;
    const changed = { ...all, swim_workouts: [
      { ...tuesday!, definition: { ...tuesday!.definition, courseSource: { title: "Pool intervals" }, intent: "hard" } },
      { ...friday!, definition: { ...friday!.definition, intent: "recovery" } },
    ] };
    const sessions = week(changed)!.sessions;
    expect(sessions.map((swim) => [swim.title, swim.intensity])).toEqual([["Pool intervals · 1325 m", "hard"], ["Technique & base · 1325 m", "easy"]]);
    expect(week({ ...all, swim_workouts: [{ ...tuesday!, definition: { ...tuesday!.definition, intent: "unknown" } }] })!.sessions[0]!.intensity).toBe("moderate");
  });

  it("are as hard as the efforts of their main set when the plan gave the day no intent, and are not made harder than the plan said they are", () => {
    const all = rows({ start: WEEK, weekdays: [2] });
    const [tuesday] = all.swim_workouts;
    const issued = tuesday!.definition.issued as unknown as { sections: { kind: string; items: Record<string, unknown>[] }[] };
    const withEffort = (effort: string, intent?: string) => ({
      ...all,
      swim_workouts: [{ ...tuesday!, definition: { ...tuesday!.definition, intent: intent ?? "unknown", issued: { ...issued, sections: issued.sections.map((section) => (section.kind === "main" ? { ...section, items: section.items.map((item) => ({ ...item, effort })) } : section)) } } }],
    });
    const hardness = (effort: string, intent?: string) => week(withEffort(effort, intent))!.sessions[0]!.intensity;
    expect([hardness("easy"), hardness("steady"), hardness("brisk"), hardness("threshold"), hardness("sprint")]).toEqual(["easy", "moderate", "moderate", "hard", "hard"]);
    // What the plan said of the day is its own word and is kept.
    expect(hardness("threshold", "easy")).toBe("easy");
  });

  it("are none when no active plan covers the week, so that the coach lays the swims out itself: varying only the plan", () => {
    expect(week({})).toBeNull();
    expect(week(rows({ start: WEEK, status: "paused" }))).toBeNull();
    expect(week(rows({ start: WEEK, status: "finished" }))).toBeNull();
    // A plan that has ended before the week, and one that starts after it.
    expect(week(rows({ start: "2027-01-04", weeks: 1 }))).toBeNull();
    expect(week(rows({ start: "2027-01-25", weeks: 1 }))).toBeNull();
    expect(week(rows({ start: WEEK }))).not.toBeNull();
  });

  it("are an empty list, and not null, when the plan covers the week and has no swim left in it", () => {
    const all = rows({ start: WEEK, weekdays: [2, 5] });
    expect(week(all, "2027-01-23")).toEqual({ sessions: [] });
    // The plan's own week index decides nothing: only its dates do.
    expect(week({ ...all, swim_workouts: [] })).toEqual({ sessions: [] });
  });

  it("leave out a swim that is done, skipped or on a day that has gone, and another plan's", () => {
    const all = rows({ start: WEEK, weekdays: [1, 3, 5] });
    const [monday, wednesday, friday] = all.swim_workouts;
    const changed = { ...all, swim_workouts: [{ ...monday!, status: "completed" }, { ...wednesday!, status: "skipped" }, friday!, { ...friday!, id: "x", plan_id: "another-plan", scheduled_date: "2027-01-20" }] };
    expect(week(changed)!.sessions.map((swim) => swim.day)).toEqual(["Fri"]);
    expect(week(rows({ start: WEEK, weekdays: [1, 3, 5] }), "2027-01-20")!.sessions.map((swim) => swim.day)).toEqual(["Wed", "Fri"]);
    expect(week({ ...all, swim_workouts: [{ ...monday!, status: "started" }] })!.sessions.map((swim) => swim.day)).toEqual(["Mon"]);
  });

  it("leave out a workout the module wrote that cannot be read, and keep the rest", () => {
    const all = rows({ start: WEEK, weekdays: [2, 5] });
    const [tuesday, friday] = all.swim_workouts;
    const damaged = { ...tuesday!, definition: { ...tuesday!.definition, issued: { kind: "swim_workout", sections: "none" } } };
    expect(week({ ...all, swim_workouts: [damaged, friday!] })!.sessions.map((swim) => swim.day)).toEqual(["Fri"]);
  });

  it("DC-SW3: retains generated budgets and calibrated estimates but never treats rest accounting as elapsed time", () => {
    const all = rows({ start: WEEK, weekdays: [2, 5], budget: 60 });
    expect(week(all)!.sessions[0]!.minutes).toBe(60);
    const [tuesday, friday] = all.swim_workouts;
    // An imported course has no time budget, whatever an older import kept in it.
    const imported = (workout: typeof tuesday) => ({ ...workout!, definition: { ...workout!.definition, issued: { ...workout!.definition.issued, snapshot: { ...workout!.definition.issued.snapshot, versions: { ...workout!.definition.issued.snapshot.versions, generator: SWIM_COURSE_VERSION } }, budget: { minutes: 60, accountedMs: 25 * 60_000 } } } });
    expect(week({ ...all, swim_workouts: [imported(tuesday), friday!] })!.sessions.map((swim) => swim.minutes)).toEqual([null, 60]);
    const issued = (workout: typeof tuesday, budget: Record<string, unknown>, estimatedMs: number | null) => ({ ...workout!, definition: { ...workout!.definition, issued: { ...workout!.definition.issued, budget, estimatedMs } } });
    const bounded = week({ ...all, swim_workouts: [issued(tuesday, { minutes: null, accountedMs: 20 * 60_000 + 1 }, null), issued(friday, { minutes: null, accountedMs: 900_000 }, 31 * 60_000)] })!;
    expect(bounded.sessions.map((swim) => swim.minutes)).toEqual([null, 31]);
  });
});

describe("a layout draft with the swimming plan's swims in it", () => {
  const plan = week(rows({ start: WEEK, weekdays: [2, 5] }));
  const draft: DraftLayout = {
    days: {
      Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }],
      Tue: [{ modality: "swim", title: "Easy swim", minutes: 40, intensity: "easy", steps: ["200 m easy"] }, { modality: "strength", title: "Upper", minutes: 45, intensity: "moderate" }],
      Wed: [{ modality: "swim", title: "Another swim", minutes: 30, intensity: "easy", held: true }],
    },
    reasons: ["One reason."],
  };

  it("leaves out every swim the coach wrote and puts the plan's on their days, held, marked, with their lines", () => {
    const next = withSwimPlan(draft, plan);
    expect(next.days["Wed"]).toEqual([]);
    expect(next.days["Mon"]).toEqual(draft.days["Mon"]);
    expect(next.days["Tue"]!.map((session) => session.title)).toEqual(["Upper", "Technique & base · 1325 m"]);
    expect(next.days["Tue"]![1]).toMatchObject({ modality: "swim", minutes: 45, held: true, setBy: "swim_plan", steps: plan!.sessions[0]!.lines });
    expect(next.days["Fri"]).toEqual([expect.objectContaining({ modality: "swim", held: true, setBy: "swim_plan" })]);
    expect(next.reasons).toEqual(["One reason."]);
  });

  it("leaves the coach's swims alone when no plan covers the week, and puts none in when the plan has none", () => {
    expect(withSwimPlan(draft, null)).toBe(draft);
    const none = withSwimPlan(draft, { sessions: [] });
    expect(Object.values(none.days).flat().some((session) => session.modality === "swim")).toBe(false);
  });
});
