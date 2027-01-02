import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { context } from "../../../../coach/src/head-coach";
import { Progress } from "../../../../coach/src/Progress";
import { linkedWorkout, matchChoices, optionsForDay, start, weekOf, withTimes, type Journal, type Session } from "../../../../coach/src/training";
import { historicalFingerprint } from "./comparison-inputs";
import { liveConsult, liveRecord } from "./head-coach-live";
import { readEvidence } from "../../../scripts/head-coach-evidence";
import { readHeadCoachRecord } from "./head-coach-record";
import type { Send } from "./provider";
import { watchSessionIdOf } from "./workout-id";
import { COACH_PROGRAM_ID } from "@hta/domain";
import { editLimit, readLimits } from "./head-coach-limit-edit";
import { programBookings } from "./head-coach-program-bookings";
import { weeklyView } from "../../../../coach/src/record";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
type Row = Record<string, unknown>;

const owned = (row: Row): Row => ({ user_id: USER, ...row });
const reported = (row: Row): Row => ({ ...row, provenance: "reported" });

function tables(): Record<string, Row[]> {
  return {
    profiles: [{ id: USER, timezone: "Europe/Helsinki", display_name: "PRIVATE NAME" }],
    movements: [{ id: "squat", user_id: null, slug: "back-squat", display_name: "Back squat" }],
    sessions: [
      owned({ id: "done", performed_at: "2027-01-05T10:00:00Z", completed_at: "2027-01-05T11:00:00Z", duration_min: 60, session_rpe: 7, title: "PRIVATE TITLE" }),
      owned({ id: "open", performed_at: "2027-01-06T10:00:00Z", completed_at: null, duration_min: 45 }),
      owned({ id: watchSessionIdOf(9), performed_at: "2027-01-07T10:00:00Z", completed_at: "2027-01-07T11:00:00Z", deleted_at: "2027-01-07T12:00:00Z" }),
    ],
    set_logs: [
      { id: "s1", session_id: "done", movement_id: "squat", reps: 5, weight_kg: 100, set_kind: "main" },
      { id: "s2", session_id: "done", movement_id: "squat", reps: 5, weight_kg: 100, set_kind: "main" },
      { id: "s3", session_id: "done", movement_id: "squat", reps: 8, weight_kg: 40, set_kind: "warmup" },
    ],
    cardio_logs: [],
    planned_sessions: [owned({ id: "future", prescription: { meta: { note: "PRIVATE PLAN" } }, completed_session_id: null })],
    training_maxes: [owned({ id: "tm", movement_id: "squat", one_rm_kg: 140 })],
    limitations: [],
    priority_events: [],
    swim_plans: [owned({ id: "plan", status: "active", started_on: "2027-01-01", ends_on: "2027-03-01" })],
    swim_workouts: [
      owned({ id: "00000000-0000-4000-8000-000000000021", plan_id: "plan", status: "scheduled", scheduled_date: "2027-01-12", definition: { title: "PRIVATE SETS" } }),
      owned({ id: "w2", plan_id: "plan", status: "scheduled", scheduled_date: "2027-01-01" }),
    ],
    garmin_activities: [
      // 00:30 local on the 9th.
      owned({ garmin_activity_id: 8, sport: "running", started_at: "2027-01-08T22:30:00Z", duration_s: 1800, distance_m: 5000, summary: { startLatitude: 60.123456, averageHR: 140 } }),
      owned({ garmin_activity_id: 9, sport: "cycling", started_at: "2027-01-07T10:00:00Z", duration_s: 3600 }),
    ],
    wellness: [owned({ date: "2027-01-05", hrv: "PRIVATE HRV" })],
    coach_state: [owned({ intake: {
      availability: reported({ maxWeeklyMinutes: 480 }),
      restrictions: reported({ none: true, reportedOn: "2027-01-02" }),
      goals: {
        events: [reported({ name: "Spring race", date: "2027-04-01", kind: "run" }), { name: "PRIVATE GUESS", date: "2027-05-01" }],
        constraints: [reported({ text: "Mornings only" }), { text: "PRIVATE INFERENCE" }],
      },
    } })],
    coach_memory: [],
    coach_proposals: [owned({ id: "p", items: ["PRIVATE PROPOSAL"] })],
  };
}

function capture(rows: Record<string, Row[]> = tables(), digest?: string) {
  const bytes = Buffer.from(JSON.stringify({
    format: "coach-replay/v1", capturedAt: "2027-01-10T12:00:00.000Z", userId: USER,
    tables: Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, list.map((row) => JSON.stringify(row))])),
  }));
  return `snapshot_status,snapshot_sha256,snapshot_base64\ncaptured,${digest ?? createHash("sha256").update(bytes).digest("hex")},${bytes.toString("base64")}\n`;
}

describe("head coach evidence", () => {
  it("keeps completed training and reported statements, oldest first", () => {
    expect(readEvidence(capture())).toEqual({
      asOf: "2027-01-10",
      goals: [{ title: "Spring race", date: "2027-04-01", sport: "run" }],
      weeklyLimit: 480,
      external: [], limits: [], absences: [], allowsDoubles: null,
      preferences: ["Mornings only"],
      limitations: [],
      history: [
        { date: "2027-01-05", sport: "strength", minutes: 60, mayBeSetSpan: true, effort: 7, sets: [{ exercise: "Back squat", reps: 5, kg: 100 }, { exercise: "Back squat", reps: 5, kg: 100 }] },
        { date: "2027-01-09", sport: "run", minutes: 30, metres: 5000 },
      ],
      bookings: [{ date: "2027-01-12", sport: "swim", title: "Pool swim", minutes: null }],
      maxes: [{ exercise: "Back squat", kg: 140 }],
    });
  });

  it("leaves out identifiers, identity, GPS, wellness and earlier coach output", () => {
    expect(JSON.stringify(readEvidence(capture()))).not.toMatch(/PRIVATE|1111|60\.12|averageHR/);
  });

  it("marks only an external-load compound lift's max as usable for weights", () => {
    const rows = tables();
    const lifts = [["back-squat", true], ["biceps-curl", false], ["weighted-pull-up", true], ["pull-up-overhand", true]] as const;
    rows.movements = lifts.map(([slug, compound]) => ({ id: slug, user_id: null, slug, display_name: slug, is_compound: compound }));
    rows.set_logs = [];
    rows.training_maxes = lifts.map(([slug]) => owned({ id: slug, movement_id: slug, one_rm_kg: 100 }));
    expect(readEvidence(capture(rows)).maxes.filter(m => m.loadable).map(m => m.exercise)).toEqual(["back-squat"]);
  });

  it("lists active and unconfirmed restrictions", () => {
    const rows = tables();
    rows.limitations = [
      owned({ id: "l1", region: "knee", severity: "moderate", kind: "Knee strain", affected_movement_ids: ["squat"], resolved_at: null }),
      owned({ id: "l2", region: "elbow_forearm", severity: "mild", resolved_at: "2027-01-01T00:00:00Z" }),
    ];
    const active = readEvidence(capture(rows)).limitations;
    expect(active).toHaveLength(1);
    expect(active[0]).toContain("Back squat");

    const unknown = tables();
    unknown.coach_state = [];
    expect(readEvidence(capture(unknown)).limitations).toHaveLength(1);
  });

  const withIntake = (change: Row) => {
    const rows = tables();
    Object.assign(rows.coach_state![0]!.intake as Row, change);
    return rows;
  };

  it("DC-K4: reserves only stated, fixed commitments and sums them per sport", () => {
    const rows = withIntake({ commitments: [
      reported({ modality: "swim", minutesPerWeek: 30, held: true }),
      reported({ modality: "swim", minutesPerWeek: 45, held: true }),
      reported({ modality: "bike", minutesPerWeek: 100, held: false }),
      { modality: "strength", minutesPerWeek: 50, held: true, provenance: "inferred" },
    ] });
    const { athlete } = liveRecord(readEvidence(capture(rows)), USER);
    expect(athlete.fixedMinutes).toEqual({ swim: 75 });
    expect(context(athlete, start(athlete)).reservedForSport).toEqual({ swim: 75 });
  });

  it("keeps reported scheduling constraints separate from free text", () => {
    const rows = withIntake({
      runSchedule: reported({ source: "external", days: [{ day: "Thu", kind: "long" }] }),
      sessionLimits: [reported({ modality: "bike", maxMinutes: 50, days: ["Fri"] })],
      unavailable: [reported({ from: "2027-01-12", until: "2027-01-14" })],
      sameDayTraining: reported({ allowsTwoADays: false }),
    });
    expect(readEvidence(capture(rows))).toMatchObject({
      external: [{ sport: "run", days: ["Thu"], minutes: null }],
      limits: [{ modality: "bike", maxMinutes: 50, days: ["Fri"] }],
      absences: [{ from: "2027-01-12", until: "2027-01-14" }],
      allowsDoubles: false,
    });
  });

  it("lets a dated none supersede undated and older statements, and ignores unreported ones", () => {
    const rows = withIntake({ limitations: [
      reported({ area: "left hip", status: "old" }),
      reported({ area: "right calf", reportedOn: "2026-12-01" }),
      { area: "shoulder", provenance: "history" },
    ] });
    expect(readEvidence(capture(rows)).limitations).toEqual([]);
  });

  it("keeps what is newer than the none, and what is still avoided or active", () => {
    const rows = withIntake({
      limitations: [reported({ area: "ankle", reportedOn: "2027-01-08" }), { area: "shoulder", provenance: "history" }],
      avoid: [reported({ label: "box jumps", slugs: ["box-jump"], reportedOn: "2026-11-01" })],
    });
    rows.limitations = [owned({ id: "l1", region: "knee", severity: "mild", resolved_at: null })];
    const lines = readEvidence(capture(rows)).limitations;
    expect(lines).toHaveLength(3);
    expect(lines.join("\n")).toMatch(/knee[\s\S]*ankle[\s\S]*box jumps/);
    expect(lines.join("\n")).not.toMatch(/shoulder|unreadable/);
  });

  it.each([
    [undefined, []],
    ["2028-01-01", []],
    ["2026-06-01", ["Get stronger", "Swim weekly"]],
    ["2027-01-03", ["Get stronger", "Swim weekly"]],
  ])("keeps confirmed free-text goals with the date they were stated (%s)", (reportedOn, kept) => {
    const rows = withIntake({ goals: reported({ main: "Get stronger", alsoWants: ["Swim weekly"], reportedOn }) });
    const { goals } = readEvidence(capture(rows));
    expect(goals.map((goal) => goal.title)).toEqual(kept);
    expect(goals.every((goal) => goal.statedOn === reportedOn)).toBe(true);
  });

  it("gives an unknown duration as null", () => {
    const rows = tables();
    rows.sessions![0]!.duration_min = null;
    expect(readEvidence(capture(rows)).history[0]).toMatchObject({ date: "2027-01-05", minutes: null });
  });

  it("estimates a booked swim from the recorded pool pace, and not without one", () => {
    const rows = tables();
    rows.swim_workouts![0]!.definition = { modifications: [], issued: {
      kind: "swim_workout", focus: "technique_base", totalLengths: 80, estimatedMs: null, budget: { minutes: null, accountedMs: 0 },
      snapshot: { course: { unit: "m", numerator: 25, denominator: 1 }, versions: { generator: "test" } },
      sections: [{ kind: "main", label: "PRIVATE SETS", rounds: 1, items: [{ repeats: 1, lengths: 80, stroke: "freestyle", equipment: [], effort: "easy" }] }],
    } };
    expect(readEvidence(capture(rows)).bookings[0]).toMatchObject({ title: expect.stringMatching(/^Pool swim · 2[,\s]?000 m$/), minutes: null });

    rows.garmin_activities!.push(owned({ garmin_activity_id: 10, sport: "lap_swimming", started_at: "2027-01-03T08:00:00Z", duration_s: 2400, distance_m: 1600 }));
    expect(readEvidence(capture(rows)).bookings[0]).toMatchObject({ date: "2027-01-12", minutes: 50 });
  });

  it("refuses a body that does not match its digest", () => {
    expect(() => readEvidence(capture(tables(), "0".repeat(64)))).toThrow("integrity");
  });

  it.each([
    ["another account's row", (rows: Record<string, Row[]>) => rows.wellness!.push({ user_id: OTHER })],
    ["a set of an unowned session", (rows: Record<string, Row[]>) => rows.set_logs!.push({ session_id: "foreign", movement_id: "squat" })],
  ])("refuses %s", (_, mix) => {
    const rows = tables();
    mix(rows);
    expect(() => readEvidence(capture(rows))).toThrow("account_scope");
  });
});

/** Answers only the columns asked for, and never more than a thousand rows, as the database does. */
function database(rows: Record<string, Row[]>, failing?: string) {
  const asked: { table: string; columns: string }[] = [];
  const field = (row: Row, path: string) => path.split("->").reduce<unknown>((part, key) =>
    part && typeof part === "object" ? (part as Row)[key] : undefined, row);
  const columnsOf = (row: Row, columns: string): Row => Object.fromEntries(columns.split(/,(?![^(]*\))/).map((column) => {
    const [name, path] = column.trim().split(":");
    if (name === "movement") {
      const found = rows.movements!.find((movement) => movement.id === row.movement_id);
      return [name, found ? { id: found.id, slug: found.slug, display_name: found.display_name, is_compound: found.is_compound } : null];
    }
    return [name, field(row, path ?? name!) ?? null];
  }));
  const from = (table: string) => {
    const filters: ((row: Row) => boolean)[] = [];
    const orders: string[] = [];
    let columns = "";
    let page = [0, 999] as [number, number];
    let one = false;
    const query = {
      select(value: string) { columns = value; asked.push({ table, columns }); return query; },
      eq(column: string, value: unknown) { filters.push((row) => row[column] === value); return query; },
      is(column: string) { filters.push((row) => row[column] == null); return query; },
      contains(column: string, value: { laps: { splitType: string }[] }) {
        filters.push(row => {
          const laps = field(row, `${column}->laps`);
          return Array.isArray(laps) && value.laps.every(part => laps.some(lap => lap.splitType === part.splitType));
        });
        return query;
      },
      not(column: string, operator: string, value: null) {
        expect([operator, value]).toEqual(["is", null]);
        filters.push(row => field(row, column) != null);
        return query;
      },
      in(column: string, values: unknown[]) { filters.push((row) => values.includes(row[column])); return query; },
      gte(column: string, value: string) { filters.push((row) => String(row[column]) >= value); return query; },
      order(column: string) { orders.push(column); return query; },
      range(first: number, last: number) { page = [first, last]; return query; },
      maybeSingle() { one = true; return query; },
      then(resolve: (value: unknown) => unknown) {
        if (table === failing) return resolve({ data: null, error: { message: "PRIVATE FAILURE" } });
        const found = (rows[table] ?? []).filter((row) => filters.every((test) => test(row))).sort((a, b) =>
          orders.reduce((order, column) => order || String(a[column] ?? "").localeCompare(String(b[column] ?? ""), "en", { numeric: true }), 0));
        const data = found.slice(page[0], Math.min(page[1] + 1, page[0] + 1000)).map((row) => columnsOf(row, columns));
        return resolve({ data: one ? data[0] ?? null : data, error: null });
      },
    };
    return query;
  };
  const rpc = async (name: string) => {
    asked.push({ table: name, columns: "" });
    if (name === failing) return { data: null, error: { code: "XX000", message: "PRIVATE FAILURE" } };
    return { data: { revision: "synthetic", entries: rows.training_schedule ?? [] }, error: null };
  };
  return { own: { from, rpc } as unknown as SupabaseClient, asked };
}

describe("head coach live record", () => {
  const NOW = new Date("2027-01-10T12:00:00.000Z");
  const read = (rows: Record<string, Row[]>, failing?: string) => {
    const { own, asked } = database(rows, failing);
    const intake = rows.coach_state![0]!.intake as Row;
    return { asked, record: readHeadCoachRecord(own, USER, intake, NOW) };
  };

  function record() {
    const rows = tables();
    rows.movements!.push({ id: "press", user_id: USER, slug: "press", display_name: "Press" });
    rows.training_maxes!.push(owned({ id: "tm2", movement_id: "press", one_rm_kg: 80 }));
    rows.limitations = [owned({ id: "l1", region: "knee", severity: "mild", affected_movement_ids: ["press"], resolved_at: null })];
    rows.priority_events = [owned({ id: "e1", name: "Open day", event_date: "2027-02-01", modality: "run", completed: false })];
    rows.planned_sessions!.push(owned({ id: "linked", completed_session_id: "done", prescription: { meta: { coachSession: { modality: "hyrox" } } } }));
    rows.sessions!.push(owned({ id: "strava", strava_activity_id: "1", performed_at: "2027-01-04T10:00:00Z", completed_at: "2027-01-04T11:00:00Z", duration_min: 30 }));
    rows.set_logs!.push({ id: "s4", session_id: "strava", movement_id: "squat", reps: 3, weight_kg: 90 });
    rows.coach_memory = [owned({ id: "m1", kind: "observation", topic: "effort-rated", recorded_at: "2027-01-09T10:00:00Z",
      data: { activityId: "8", date: "2027-01-09", modality: "run", minutes: 30, rpe: 6 } })];
    rows.garmin_activities!.push(owned({ garmin_activity_id: 10, sport: "lap_swimming", started_at: "2027-01-03T08:00:00Z", duration_s: 2400, distance_m: 1600 }));
    rows.swim_workouts![0]!.definition = { modifications: [], issued: {
      kind: "swim_workout", focus: "technique_base", totalLengths: 80, estimatedMs: null, budget: { minutes: null, accountedMs: 0 },
      snapshot: { course: { unit: "m", numerator: 25, denominator: 1 }, versions: { generator: "test" } },
      sections: [{ kind: "main", label: "Main", rounds: 1, items: [{ repeats: 1, lengths: 80, stroke: "freestyle", equipment: [], effort: "easy" }] }],
    } };
    return rows;
  }

  it.each(["run", "bike", "row"] as const)("DC-D5, DC-K4: attributes an explicit %s item in a hybrid programme without double charging its reservation", async sport => {
    const items = [{ movementId: "run-easy-z2", kind: "cardio_z2", durationMin: 45, meta: { modality: sport } }];
    const entry = { id: "work", programId: "hybrid", source: "primary" as const, state: "scheduled" as const,
      date: "2027-01-11", title: "PRIVATE Running programme" };
    const parent = { id: "hybrid", program_id: "authored", program_kind: "hybrid", status: "active", deleted_at: null };
    const work = { id: "work", block_id: "hybrid", role: "cardio", prescription: { items }, skipped_at: null, completed_session_id: null, slot: "am" };
    const project = (prescription: object) => programBookings([entry], [parent], [{ ...work, prescription }], [], USER, "2027-01-10")[0]!;
    const booking = project({ items });
    expect(booking).toMatchObject({ sport, slot: "am", minutes: 45, timeBasis: "estimated" });
    const source = await read(record()).record;
    const athlete = liveRecord({ ...source.athlete, asOf: "2027-01-10", history: [], external: [], bookings: [{
      sport: booking.sport, date: booking.date, minutes: booking.minutes, timeBasis: booking.timeBasis, title: "Independent workout",
    }], fixedMinutes: { [sport]: 60 }, allowsDoubles: true }, USER).athlete;
    const state = start(athlete);
    expect(weeklyView(athlete, state, state.week, [])).toMatchObject({ minutes: 60,
      reserved: [{ sport, minutes: 15 }] });
    if (sport !== "row") expect(optionsForDay(athlete, state, "Mon")).not.toContain(sport);
    expect(optionsForDay({ ...athlete, allowsDoubles: false }, state, "Mon")).toEqual([]);
    for (const extra of [{ movementId: "squat", kind: "main" }, { ...items[0], meta: {} },
      { ...items[0], meta: { modality: sport === "run" ? "bike" : "run" } }]) {
      expect(project({ items: [...items, extra] }).sport).toBe("training");
    }
    expect(project({ items: [{ ...items[0], meta: {} }] }).sport).toBe("training");
    expect(project({ items }).key).not.toBe(programBookings([entry], [parent], [{ ...work, slot: "pm" }], [], USER, "2027-01-10")[0]!.key);
  });

  it("DC-D5, DC-K4: counts independently scheduled effective workouts once and binds corrected time to their active date", async () => {
    const rows = record();
    rows.limitations = [];
    rows.swim_workouts = [];
    const intake = rows.coach_state![0]!.intake as Row;
    intake.commitments = [reported({ modality: "run", minutesPerWeek: 80, held: true })];
    rows.training_blocks = [
      owned({ id: "running", program_id: "authored", program_kind: "running", status: "active", deleted_at: null }),
      owned({ id: "shadow", program_id: COACH_PROGRAM_ID, program_kind: "hybrid", status: "active", deleted_at: null }),
    ];
    const timed = { items: [{ movementId: "run", kind: "cardio_z2", durationMin: 40 }] };
    const untimed = { items: [...timed.items, { movementId: "run", kind: "cardio_external" }] };
    rows.planned_sessions!.push(
      owned({ id: "booked", block_id: "running", role: "cardio", prescription: timed, completed_session_id: null, skipped_at: null, slot: "single" }),
      owned({ id: "unpriced", block_id: "running", role: "cardio", prescription: untimed, completed_session_id: null, skipped_at: null, slot: "single" }),
      owned({ id: "resume", block_id: "running", role: "cardio", prescription: timed, completed_session_id: "open", skipped_at: null, slot: "single" }));
    const entry = (id: string, date: string, state = "scheduled", programId = "running") => ({
      id, date, state, programId, source: "primary", title: "PRIVATE PROGRAM",
    });
    rows.training_schedule = [entry("booked", "2027-01-12"), entry("unpriced", "2027-01-13"), entry("resume", "2027-01-10", "started"),
      entry("ignored", "2027-01-14", "scheduled", "shadow"), entry("rest", "2027-01-14", "rest"),
      entry("done", "2027-01-10", "completed"), entry("paused", "2027-01-14", "paused"),
      { ...entry("swim", "2027-01-12"), source: "swim" }];
    rows.prescription_modifications = [owned({ id: "taper", kind: "taper", status: "applied", start_date: "2027-01-12",
      end_date: "2027-01-12", ramp_end_date: null, payload: { window: [{ date: "2027-01-12", volumeScale: 0.5, intensityAction: "hold" }] } })];
    const current = await read(rows).record;
    expect(current.programBookings.map(w => [w.date, w.minutes, w.timeBasis])).toEqual([
      ["2027-01-12", 20, "estimated"], ["2027-01-13", null, undefined], ["2027-01-10", 40, "estimated"],
    ]);
    const booking = current.programBookings[1]!;
    const state = start(current.athlete);
    const live = liveRecord(current.athlete, USER, true);
    const send = vi.fn<Send>(async () => ({ status: 400, headers: {}, text: "{}" }));
    const deps = { record: live, intake, identity: current.identity, deadline: Date.now() + 285_000,
      env: { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "2", COACH_AZURE_API_KEY: "unused-test-only",
        COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" },
      store: { spentInMonth: async () => 0 }, replies: { keepCost: async () => {} }, send };
    const request = { revision: live.revision, state, action: "plan", mode: "manual", question: "Plan the week" };
    await expect(liveConsult(deps, request)).rejects.toMatchObject({ section: "availability" });
    expect(send).not.toHaveBeenCalled();
    await expect(liveConsult(deps, { ...request, action: "discuss" })).rejects.toMatchObject({ code: "http" });
    const wire = JSON.parse(JSON.parse(send.mock.calls[0]![0].body).input.split("Athlete context:\n")[1]).brief.garmin;
    expect(wire.fixedBookings).toContainEqual({ date: "2027-01-12", sport: "run", title: "Independent workout",
      minutes: 20, timeBasis: "estimated", day: "Tue" });
    expect(wire.committedMinutes).toBeNull();
    expect(JSON.stringify(wire)).not.toMatch(/PRIVATE PROGRAM|bookingRef|running|unpriced/);
    const unrestricted = liveRecord({ ...current.athlete, weeklyLimit: null }, USER, true);
    await expect(liveConsult({ ...deps, record: unrestricted }, { ...request, revision: unrestricted.revision }))
      .rejects.toMatchObject({ code: "http" });
    const edited = editLimit(intake, { action: "bookingTime", key: booking.key, value: 35 }, current.athlete, state, current.programBookings);
    const after = current.source.projectGoals(edited);
    expect(after.programBookings[1]).toMatchObject({ minutes: 35, timeBasis: "stated" });
    const corrected = editLimit(edited, { action: "bookingTime", key: booking.key, value: 45 }, after.athlete, state, after.programBookings);
    expect(current.source.projectGoals(corrected).programBookings[1]).toMatchObject({ minutes: 45, timeBasis: "stated" });
    const cleared = editLimit(corrected, { action: "bookingTime", key: booking.key, value: null }, after.athlete, state, after.programBookings);
    expect(current.source.projectGoals(cleared).programBookings[1].minutes).toBeNull();
    expect(readLimits(edited, after.athlete, state, "0".repeat(64))).not.toHaveProperty("workouts");
    expect(readLimits(edited, after.athlete, state, "0".repeat(64), after.programBookings).workouts).toHaveLength(3);
    const brief = context(after.athlete, { ...state, week: "2027-01-11" });
    expect(brief.committedMinutes).toBe(80); // A reservation is a floor, not another copy of the scheduled work.
    expect(JSON.stringify(brief)).not.toMatch(/PRIVATE PROGRAM|bookingRef|running|unpriced|booked/);
    rows.training_schedule[1]!.date = "2027-01-14";
    rows.coach_state![0]!.intake = corrected;
    const moved = await read(rows).record;
    expect(moved.programBookings[1]).toMatchObject({ date: "2027-01-14", minutes: null });
    expect(() => editLimit(corrected, { action: "bookingTime", key: booking.key, value: 30 },
      moved.athlete, state, moved.programBookings)).toThrow("workout changed");
    rows.planned_sessions!.find(w => w.id === "unpriced")!.prescription = timed;
    const replaced = await read(rows).record;
    expect(replaced.programBookings[1]).toMatchObject({ minutes: 40, timeBasis: "estimated" });
    const strength = { items: [{ movementId: "main", kind: "main", sets: 3 },
      ...Array.from({ length: 8 }, (_, i) => ({ movementId: `assistance-${i}`, kind: "accessory", sets: 3 }))] };
    rows.training_blocks![0]!.program_kind = "strength";
    rows.planned_sessions!.find(w => w.id === "unpriced")!.prescription = strength;
    const rawMinutes = (await read(rows).record).programBookings[1]!.minutes!;
    rows.planned_sessions!.find(w => w.id === "unpriced")!.prescription = { ...strength, autoregVolumeScale: 0.5 };
    const scaled = (await read(rows).record).programBookings[1]!;
    expect(scaled).toMatchObject({ sport: "strength", timeBasis: "estimated" });
    expect(scaled.minutes).toBeLessThan(rawMinutes);
    expect(scaled.minutes).toBeGreaterThan(0);
    rows.training_schedule = rows.training_schedule.filter(w => w.id !== "unpriced");
    expect((await read(rows).record).programBookings).toHaveLength(2);
    const linked = rows.sessions!.find(row => row.id === "open")!;
    linked.completed_at = "2027-01-10T13:00:00Z";
    linked.strava_activity_id = "imported";
    expect((await read(rows).record).programBookings).toHaveLength(1);
    linked.completed_at = null;
    linked.deleted_at = "2027-01-10T13:00:00Z";
    expect((await read(rows).record).programBookings).toHaveLength(1);
  });

  it("DC-D5: schedule read failures are not an empty calendar and historical replay does not read the live calendar", async () => {
    await expect(read(record(), "training_schedule_read").record).rejects.toThrow("Could not load your training schedule");
    const rows = record(), { own, asked } = database(rows);
    await readHeadCoachRecord(own, USER, rows.coach_state![0]!.intake as Row, NOW, "historical");
    expect(asked.some(call => call.table.startsWith("training_schedule"))).toBe(false);
  });

  it("DC-D5, DC-K4: reconstructs a held swim and only the work known at the cutoff on both inputs", async () => {
    const rows = record();
    const before = "2027-01-01T09:00:00Z";
    const later = "2027-01-10T12:00:00.000001Z";
    const swim = "2027-01-12T09:00:00Z";
    for (const list of Object.values(rows)) for (const row of list) Object.assign(row, { created_at: before, updated_at: before });
    const booking = rows.swim_workouts![0]!;
    Object.assign(booking, { revision: 1, session_id: null });
    rows.set_logs![1]!.reps = 4;
    rows.garmin_activities!.push(owned({ garmin_activity_id: 11, sport: "walking", started_at: "2027-01-10T11:30:00Z", duration_s: 1800 }));
    const intake = rows.coach_state![0]!.intake as Row;
    const replay = () => readHeadCoachRecord(database(rows).own, USER, intake, NOW, "historical");
    const frozen = await replay();
    const digest = historicalFingerprint(frozen.source, intake);

    rows.sessions!.push(owned({ id: "later-swim", created_at: swim, performed_at: swim, completed_at: "2027-01-12T10:00:00Z" }),
      owned({ id: "crossing", created_at: before, performed_at: "2027-01-10T11:50:00Z", completed_at: later }),
      owned({ id: "backdated", created_at: later, performed_at: before, completed_at: before }));
    Object.assign(booking, { status: "completed", session_id: "later-swim", revision: 3, updated_at: swim,
      definition: { ...booking.definition as Row, resultHistory: [{ recordedAt: swim, result: { timeMs: 600_000 } }] } });
    rows.swim_workouts!.push(...["done", null, "unknown"].map(session_id => ({ ...booking, session_id })));
    rows.swim_plans!.push(owned({ id: "new", status: "active", created_at: later }));
    rows.swim_workouts!.push({ ...booking, plan_id: "new" }, { ...booking, created_at: later });
    rows.set_logs!.push({ ...rows.set_logs![0], created_at: later, reps: 99 });
    rows.cardio_logs!.push({ session_id: "done", created_at: later, modality: "run", duration_sec: 300 });
    rows.planned_sessions!.push(owned({ completed_session_id: "done", created_at: later }));
    rows.garmin_activities![0]!.fetched_at = later;
    rows.garmin_activities!.push(owned({ garmin_activity_id: 12, sport: "cycling", started_at: "2027-01-10T11:30:00Z", duration_s: 1801 }));
    rows.coach_memory!.push({ ...rows.coach_memory![0], recorded_at: later, data: { rpe: 10 } });
    rows.training_maxes!.push(owned({ movement_id: "squat", one_rm_kg: 200, updated_at: later }));
    rows.limitations![0]!.resolved_at = later;
    rows.limitations!.push(owned({ created_at: later, region: "shoulder" }));
    rows.priority_events!.push(owned({ created_at: later, name: "Later race" }));
    const { source, athlete } = await replay();
    expect(athlete).toEqual(frozen.athlete);
    expect(athlete.bookings).toMatchObject([{ date: "2027-01-12", minutes: expect.any(Number) }]);
    expect(athlete.history.at(-1)).toMatchObject({ date: "2027-01-10", sport: "walk", minutes: 30 });
    expect(source.tables.swim_workouts).toMatchObject([{ status: "scheduled", session_id: null }]);
    expect(source.tables).toEqual({ ...frozen.source.tables, swim_workouts: [{ ...frozen.source.tables.swim_workouts[0], revision: 3 }] });
    expect(historicalFingerprint(source, intake)).toBe(digest);
    source.tables.movements.reverse();
    expect(historicalFingerprint(source, Object.fromEntries(Object.entries(intake).reverse()))).toBe(digest);
    expect(historicalFingerprint(source, { ...intake, goals: {} })).not.toBe(digest);
    source.tables.set_logs.reverse();
    expect(historicalFingerprint(source, intake)).not.toBe(digest);
    source.tables.set_logs.reverse();
    source.tables.sessions[0]!.session_rpe = 8;
    expect(historicalFingerprint(source, intake)).not.toBe(digest);
    source.tables.sessions[0]!.session_rpe = 7;
    source.tables.swim_workouts[0]!.definition = {};
    expect(historicalFingerprint(source, intake)).not.toBe(digest);
  });

  /** A finished Head Coach ride logged as 32 min at effort 7, whose block was then edited. */
  function editedRide(block: Row = {}, session: Row = {}, extra: Row[] = [], item: Row = { sport: "bike" }) {
    const rows = record();
    rows.sessions!.push(owned({ id: "ride", performed_at: "2027-01-02T15:00:00Z", completed_at: "2027-01-02T15:32:00Z",
      duration_min: 32, session_rpe: 7, prescription: { meta: { headCoach: { date: "2027-01-02", item } } }, ...session }));
    rows.cardio_logs!.push({ id: "ride-block", session_id: "ride", block_index: 0, modality: "bike", duration_sec: 1680, distance_km: 10.5, rpe: 5, ...block },
      ...extra);
    return rows;
  }
  const ride = (history: { date: string }[]) => history.find((row) => row.date === "2027-01-02");

  it("reads an edited Head Coach cardio workout from its block, live and from a capture", async () => {
    const rows = editedRide();
    expect(ride((await read(rows).record).athlete.history)).toMatchObject({ minutes: 28, effort: 5 });
    expect(ride(readEvidence(capture(rows)).history)).toMatchObject({ minutes: 28, effort: 5 });
    const cleared = ride((await read(editedRide({ rpe: null })).record).athlete.history);
    expect(cleared).toMatchObject({ minutes: 28 });
    expect(cleared).not.toHaveProperty("effort");
    expect(ride(readEvidence(capture(editedRide({ rpe: null }))).history)).not.toHaveProperty("effort");
    const older = editedRide();
    delete older.cardio_logs!.at(-1)!.rpe;
    expect(ride(readEvidence(capture(older)).history)).toMatchObject({ minutes: 28, effort: 7 });
  });

  it("takes a linked watch's time and the edited effort", async () => {
    const rows = editedRide();
    rows.garmin_activities!.push(owned({ garmin_activity_id: 20, sport: "cycling", started_at: "2027-01-02T15:00:00Z", duration_s: 2100 }));
    expect(ride((await read(rows).record).athlete.history)).toMatchObject({ minutes: 35, effort: 5 });
    expect(ride(readEvidence(capture(rows)).history)).toMatchObject({ minutes: 35, effort: 5 });
  });

  it.each([
    ["not started from Head Coach", editedRide({}, { prescription: {} })],
    ["with lifting", editedRide({}, {}, [], { sport: "hyrox", lifts: [{ movement: "back-squat" }] })],
    ["with a second block", editedRide({}, {}, [{ id: "second", session_id: "ride", block_index: 1, modality: "bike", duration_sec: 240 }])],
    ["with an imported block", editedRide({ external_source: "watch-file" })],
  ])("keeps the session's own time and effort for a workout %s", async (_, rows) => {
    expect(ride((await read(rows).record).athlete.history)).toMatchObject({ minutes: 32, effort: 7 });
  });

  it("keeps a log and a recording that only share a day and a length as two, even under a link naming both", async () => {
    const rows = editedRide({}, { prescription: {}, completed_at: "2027-01-02T20:00:00Z" });
    rows.garmin_activities!.push(owned({ garmin_activity_id: 20, sport: "cycling", started_at: "2027-01-02T05:00:00Z", duration_s: 2100 }));
    const { athlete } = liveRecord((await read(rows).record).athlete, USER);
    const pair = athlete.history.filter(s => s.date === "2027-01-02");
    const log = pair.find(s => s.maybeRecorded)!;
    const recording = pair.find(s => !s.maybeRecorded)!;
    expect(pair).toHaveLength(2);
    expect(recording).toMatchObject({ minutes: 35 });
    expect(recording).not.toHaveProperty("effort");
    expect(log).toMatchObject({ minutes: 32, effort: 7, maybeRecorded: { time: expect.any(String) } });
    // A link left by the earlier automatic merge is not the athlete saying these are one workout.
    const planned: Session = { day: "Sat", sport: "bike", title: "Ride", purpose: "Endurance", minutes: 35, steps: ["Ride"], id: "planned" };
    const state = { ...start(athlete), links: [{ sessionId: "planned", refs: [...log.refs!, ...recording.refs!] }] } as Journal;
    expect(linkedWorkout(athlete, state, "2026-12-28", planned)).toBeUndefined();
    expect(withTimes(athlete, state).history.filter(s => s.date === "2027-01-02")).toHaveLength(2);
  });

  it("offers completed mixed station work for a HYROX match without counting a plain run or an unfinished circuit", async () => {
    const rows = record();
    const add = (day: number, format: string, modality: string, done = true) => {
      const date = `2027-01-0${day}`;
      const id = `quick-${day}`;
      rows.sessions!.push(owned({ id, performed_at: `${date}T06:00:00Z`, completed_at: done ? `${date}T06:30:00Z` : null,
        duration_min: 30, session_rpe: 6, prescription: { meta: { hyroxQuickFormat: format, hyroxQuickView: { title: "PRIVATE" } } } }));
      rows.cardio_logs!.push({ id, session_id: id, block_index: 0, modality, duration_sec: 1800 });
    };
    add(4, "circuit", "other_cardio");
    add(6, "compromised", "run");
    add(7, "run", "run");
    add(8, "circuit", "other_cardio", false);
    const { athlete } = liveRecord((await read(rows).record).athlete, USER);
    const week = "2027-01-04";
    const planned: Session = { day: "Mon", sport: "hyrox", title: "Station circuit", purpose: "Practise transitions", minutes: 40, steps: ["Stations"] };
    const options = matchChoices(athlete, start(athlete), week, planned);
    expect(options.map(o => o.date)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
    expect(options[0]).toMatchObject({ minutes: 30, effort: 6 });
    expect(options[0]?.sets).toBeUndefined();
    const original = readEvidence(capture(rows));
    expect(original.history.map(s => s.sport)).toEqual(athlete.history.map(s => s.sport));
    expect(athlete.history.find(s => s.date === "2027-01-07")?.sport).toBe("run");
    expect(athlete.history.some(s => s.date === "2027-01-08")).toBe(false);
    expect(JSON.stringify(athlete.history)).not.toContain("PRIVATE");
  });

  it("keeps the athlete's watch classification when a mixed session and watch entry coincide", async () => {
    const rows = record();
    const at = "2027-01-04T06:00:00Z";
    rows.sessions!.push(owned({ id: "stations", performed_at: at, completed_at: "2027-01-04T06:30:00Z", duration_min: 30,
      prescription: { meta: { hyroxQuickFormat: "circuit" } } }));
    rows.cardio_logs!.push({ id: "cardio", session_id: "stations", block_index: 0, modality: "other_cardio", duration_sec: 1800 });
    rows.garmin_activities!.push(owned({ garmin_activity_id: 88, started_at: at, sport: "indoor_cardio", duration_s: 1860 }));
    const onDay = async () => (await read(rows).record).athlete.history.filter(s => s.date === "2027-01-04");
    expect(await onDay()).toMatchObject([{ sport: "hyrox", minutes: 31 }]);
    (rows.coach_state![0]!.intake as Row).watchClassification = [reported({ sport: "indoor_cardio", otherwise: "strength", classes: [] })];
    expect(await onDay()).toMatchObject([{ sport: "strength", minutes: 31 }]);
  });

  it("distinguishes possible set timing from a watch recording even when the minutes are identical", async () => {
    const rows = record();
    const readLift = async () => {
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete)).recent.flatMap(w => w.sessions).find(s => s.date === "2027-01-05");
    };
    rows.set_logs![1]!.skipped = true;
    expect(await readLift()).toMatchObject({ minutes: 60, mayBeSetSpan: true });
    rows.set_logs![2]!.skipped = true;
    expect(await readLift()).not.toHaveProperty("mayBeSetSpan");
    rows.set_logs![1]!.skipped = false;
    rows.garmin_activities!.push(owned({ garmin_activity_id: 89, started_at: "2027-01-05T10:02:00Z",
      sport: "strength_training", duration_s: 3600 }));
    const paired = await readLift();
    expect(paired?.minutes).toBe(60);
    expect(paired).not.toHaveProperty("mayBeSetSpan");
  });

  it("does not report a possible set average as the athlete's workout effort, even after watch pairing", async () => {
    const rows = record();
    rows.set_logs![0]!.rpe = 6;
    rows.set_logs![1]!.rpe = 8;
    const readLift = async () => {
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      const data = context(athlete, start(athlete));
      return data.recent.flatMap(w => w.sessions).find(s => s.date === "2027-01-05");
    };
    expect(await readLift()).not.toHaveProperty("effort");
    expect(await readLift()).toMatchObject({ unverifiedLogRpe: 7 });
    const captured = readEvidence(capture(rows)).history.find(s => s.date === "2027-01-05");
    expect(captured?.sets?.map(s => s.rpe)).toEqual([6, 8]);
    expect(captured).not.toHaveProperty("effort");
    const watch = owned({ garmin_activity_id: 89, started_at: "2027-01-05T10:02:00Z", sport: "strength_training", duration_s: 3600 });
    rows.garmin_activities!.push(watch);
    expect(await readLift()).not.toHaveProperty("effort");
    watch.summary = { directWorkoutRpe: 50 };
    expect(await readLift()).toMatchObject({ effort: 5 });
  });

  it("counts watch strength sets in a week only where no working sets were logged", async () => {
    const strength = (id: number, started_at: string, summary: Row) => owned({ garmin_activity_id: id, started_at,
      sport: "strength_training", duration_s: 5400, summary });
    const sent = async (rows: Record<string, Row[]>) => {
      const current = await read(rows).record;
      const live = liveRecord(current.athlete, USER);
      const send = vi.fn<Send>(async () => ({ status: 400, headers: {}, text: "{}" }));
      await expect(liveConsult({ record: live, identity: current.identity, deadline: Date.now() + 285_000,
        intake: rows.coach_state![0]!.intake as Row, send,
        env: { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "2", COACH_AZURE_API_KEY: "unused-test-only",
          COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" },
        store: { spentInMonth: async () => 0 }, replies: { keepCost: async () => {} },
      }, { revision: live.revision, state: start(live.athlete), action: "discuss", mode: "manual", question: "How is my lifting?" }))
        .rejects.toMatchObject({ code: "http" });
      const wire = JSON.parse(JSON.parse(send.mock.calls[0]![0].body).input.split("Athlete context:\n")[1]).brief.garmin;
      const week = (monday: string) => wire.recent.find((w: Row) => w.week === monday);
      return { history: live.athlete.history, wire, week };
    };
    const rows = record();
    rows.garmin_activities!.push(
      strength(89, "2027-01-05T10:02:00Z", { activeSets: 18, totalSets: 31, totalReps: 140, averageHR: 150 }),
      strength(90, "2026-12-29T10:00:00Z", { totalSets: 12, totalReps: 0, activeSets: -1 }),
      strength(91, "2026-12-30T10:00:00Z", {}),
    );

    const paired = await sent(rows);
    expect(paired.history.find(s => s.date === "2027-01-05")).not.toHaveProperty("watchStrength");
    expect(paired.week("2027-01-04").strength.logged["Back squat"]).toEqual([2, 10, 100]);
    expect(paired.week("2027-01-04").strength).not.toHaveProperty("watchCounted");
    expect(paired.week("2026-12-28").strength).toEqual({ sessions: 2, watchCounted: { sessions: 1, sets: 12 }, withoutSetDetail: 1 });
    expect(paired.week("2026-12-28").minutes).toEqual({ swim: 40 });
    expect(paired.week("2026-12-28").sessions).toContainEqual(expect.objectContaining({ minutes: 90, watchStrength: { totalSets: 12 } }));

    rows.set_logs = [];
    rows.planned_sessions = [];
    const watchOnly = await sent(rows);
    expect(watchOnly.week("2027-01-04").strength).toMatchObject({ watchCounted: { sets: 18, reps: 140 } });
    expect(watchOnly.week("2027-01-04").strength).not.toHaveProperty("logged");
    expect(JSON.stringify(watchOnly.wire)).not.toMatch(/averageHR|PRIVATE/);

    rows.garmin_activities!.push(strength(92, "2027-01-06T10:00:00Z", { totalSets: 5 }));
    const partial = await sent(rows);
    expect(partial.week("2027-01-04").strength.watchCounted).toEqual({ sessions: 2, sets: 23, reps: 140, repsFrom: 1 });
  });

  it.each([
    ["virtual_ride", "indoor"],
    ["indoor_rowing", "indoor"],
    ["trail_running", "off-road"],
    ["cycling", undefined],
  ])("sends the setting only when the %s recording states it", async (type, setting) => {
    const rows = record();
    rows.garmin_activities!.push(owned({ garmin_activity_id: 92, started_at: "2027-01-06T10:00:00Z",
      sport: type, duration_s: 3000, summary: {} }));
    const { athlete } = await read(rows).record;
    const entry = athlete.history.find(s => s.date === "2027-01-06");
    expect(entry).toBeDefined();
    expect(entry?.setting).toBe(setting);
  });

  it("does not fuse separate recordings into a workout logged live, and the latest effort mark stands", async () => {
    const rows = tables();
    rows.set_logs = [];
    rows.planned_sessions = [];
    rows.sessions = [owned({ id: "evening", performed_at: "2027-01-05T14:00:00Z", completed_at: "2027-01-05T14:45:00Z", duration_min: 45, session_rpe: 3 })];
    rows.cardio_logs = [{ id: "c", session_id: "evening", block_index: 0, modality: "run", duration_sec: 2700 }];
    const morning = owned({ garmin_activity_id: 40, sport: "running", started_at: "2027-01-05T05:00:00Z", duration_s: 3000, summary: { directWorkoutRpe: 90 } });
    const warmup = owned({ garmin_activity_id: 41, sport: "running", started_at: "2027-01-05T13:50:00Z", duration_s: 360, summary: {} });
    rows.garmin_activities = [morning, warmup];
    const runs = async () => (await read(rows).record).athlete.history.filter(s => s.date === "2027-01-05");
    expect((await runs()).map(s => [s.minutes, s.effort]).sort()).toEqual([[45, 3], [50, 9], [6, undefined]].sort());

    morning.summary = {};
    const mark = (id: string, at: string, rpe: number | null) => owned({ id, kind: "observation", topic: "effort-rated", recorded_at: at,
      data: { activityId: "40", date: "2027-01-05", modality: "run", minutes: 50, rpe } });
    rows.coach_memory = [mark("m1", "2027-01-05T06:00:00Z", 8)];
    expect((await runs()).find(s => s.minutes === 50)?.effort).toBe(8);
    rows.coach_memory.push(mark("m2", "2027-01-05T07:00:00Z", null));
    expect((await runs()).find(s => s.minutes === 50)).not.toHaveProperty("effort");
  });

  it("keeps watch totals beside partial sets, marks skipped main and accessory work, and keeps measured station blocks", async () => {
    const rows = tables();
    rows.planned_sessions = [];
    rows.movements!.push({ id: "erg", user_id: null, slug: "row-erg", display_name: "Row erg" });
    rows.set_logs![1] = { ...rows.set_logs![1]!, skipped: true };
    rows.set_logs!.push({ id: "a1", session_id: "done", movement_id: "squat", reps: 12, weight_kg: 50, set_kind: "accessory" });
    rows.garmin_activities = [owned({ garmin_activity_id: 50, sport: "strength_training", started_at: "2027-01-05T10:02:00Z",
      duration_s: 3500, summary: { totalSets: 20 } })];
    const done = async () => (await read(rows).record).athlete.history.find(s => s.date === "2027-01-05");
    expect(await done()).toMatchObject({ watchStrength: { totalSets: 20 }, skippedMain: [{ exercise: "Back squat", sets: 1 }],
      sets: [{ exercise: "Back squat", reps: 12, kg: 50, accessory: true }, { exercise: "Back squat", reps: 5, kg: 100 }] });
    for (const metres of [200, 1000]) {
      rows.cardio_logs = [{ id: "c", session_id: "done", movement_id: "erg", block_index: 0, modality: "row", duration_sec: 60, distance_km: metres / 1000 }];
      expect((await done())?.blocks).toEqual([{ name: "Row erg", metres, seconds: 60 }]);
    }
  });

  it("does not fuse a recording that began after the logged workout was completed", async () => {
    const rows = tables();
    rows.set_logs = [];
    rows.planned_sessions = [];
    rows.cardio_logs = [{ id: "c", session_id: "dawn", block_index: 0, modality: "run", duration_sec: 1920 }];
    rows.garmin_activities = [owned({ garmin_activity_id: 60, sport: "running", started_at: "2027-01-05T16:17:00Z", duration_s: 2100, summary: {} })];
    // Filled in at once, and left open until later.
    for (const completed of ["2027-01-05T04:41:00Z", "2027-01-05T08:00:00Z"]) {
      rows.sessions = [owned({ id: "dawn", performed_at: "2027-01-05T04:40:00Z", completed_at: completed, duration_min: 32 })];
      expect((await read(rows).record).athlete.history.filter(s => s.date === "2027-01-05").map(s => s.minutes).sort()).toEqual([32, 35]);
    }
  });

  it("DC-K4: does not give a Head Coach workout a recording that was over before it was started", async () => {
    const rows = tables();
    rows.set_logs = [];
    rows.planned_sessions = [];
    rows.cardio_logs = [{ id: "c", session_id: "coach", block_index: 0, modality: "bike", duration_sec: 2700, rpe: 3 }];
    rows.garmin_activities = [owned({ garmin_activity_id: 70, sport: "cycling", started_at: "2027-01-05T05:00:00Z", duration_s: 3000, summary: {} })];
    const minutes = async () => (await read(rows).record).athlete.history.filter(s => s.date === "2027-01-05").map(s => s.minutes).sort();
    // Finished on time, left open, and with no length saved.
    for (const [completed, length] of [["15:45", 45], ["18:45", 45], ["18:45", null]] as const) {
      rows.sessions = [owned({ id: "coach", performed_at: "2027-01-05T15:00:00Z", completed_at: `2027-01-05T${completed}:00Z`,
        duration_min: length, session_rpe: 3, prescription: { meta: { headCoach: { item: { sport: "bike" } } } } })];
      expect(await minutes(), `${completed} ${length}`).toEqual([45, 50]);
    }
  });

  it("keeps every recorded station of a mixed workout in block order", async () => {
    const rows = tables();
    rows.planned_sessions = [];
    rows.movements!.push({ id: "erg", user_id: null, slug: "row-erg", display_name: "Row erg" });
    const block = (index: number, extra: Row) => ({ id: `c${index}`, session_id: "done", movement_id: "erg", block_index: index,
      modality: "row", duration_sec: 100 + index, ...extra });
    const blocks = async () => (await read(rows).record).athlete.history.find(s => s.date === "2027-01-05")?.blocks;
    rows.cardio_logs = [block(2, { duration_sec: 217 }), block(0, { distance_km: 0.83 }), block(1, { movement_id: null, modality: "run", distance_km: 1 })];
    expect(await blocks()).toEqual([{ name: "Row erg", metres: 830, seconds: 100 }, { name: "run", metres: 1000, seconds: 101 }, { name: "Row erg", seconds: 217 }]);
    rows.cardio_logs = Array.from({ length: 16 }, (_, i) => block(i + 1, {}));
    rows.cardio_logs.push(block(0, { movement_id: null, duration_sec: 3840 }), block(17, { duration_sec: 1 }));
    expect((await blocks())?.map(b => b.seconds)).toEqual(Array.from({ length: 16 }, (_, i) => 101 + i));
  });

  it("does not take a warm-up rating as a workout rating when the working sets have no effort", async () => {
    const rows = tables();
    rows.set_logs![2]!.rpe = 7;
    const { athlete } = await read(rows).record;
    const lift = athlete.history.find(s => s.sport === "strength");
    expect(lift?.sets).toHaveLength(2);
    expect(lift).not.toHaveProperty("effort");
    expect(lift).toMatchObject({ unverifiedLogRpe: 7 });
  });

  it("distinguishes competing priorities and an athlete's time estimate from the planner's defaults", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    const priorities = async (first: string, second: string) => {
      intake.goals = { events: [
        reported({ kind: "ride", name: "Lake loop", date: "2027-06-20", priority: second, distanceKm: 160, expectedHours: 6.5 }),
        reported({ kind: "ride", name: "Spring ride", date: "2027-02-27", distanceKm: 50 }),
        reported({ kind: "run", name: "City run", date: "2027-06-13", priority: first }),
      ] };
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete)).goals;
    };
    const run = await priorities("A", "C"), ride = await priorities("C", "A");
    expect(run).not.toEqual(ride);
    expect(ride.filter(g => g.sport === "bike")).toMatchObject([
      { date: "2027-02-27" }, { date: "2027-06-20", statedPriority: "A", statedExpectedMinutes: 390 },
    ]);
    const spring = ride.find(g => g.date === "2027-02-27");
    expect(spring).not.toHaveProperty("statedPriority");
    expect(spring).not.toHaveProperty("statedExpectedMinutes");
    expect(ride.find(g => g.sport === "run")).toMatchObject({ statedPriority: "C" });
  });

  it("keeps event targets separate from results and preserves both sources on a shared milestone", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    intake.goals = { events: [reported({ kind: "ride", name: "Bay ride", date: "2027-02-20", priority: "B" })] };
    rows.priority_events = [
      owned({ id: "race", name: "Bay ride", event_date: "2027-02-20", modality: "bike", priority: "A",
        target_performance: { targetDistanceKm: 155, targetTime: "06:30:00", avgPowerW: 165, description: "PRIVATE" },
        notes: "PRIVATE", result: { targetTime: "PRIVATE" } }),
      owned({ id: "meet", name: "Club meet", event_date: "2027-02-20", modality: "strength", priority: "C",
        target_performance: { targetTotal: 325, targetDistanceKm: 99, lifts: { squat: 120, bench: 80, PRIVATE: 999 } } }),
    ];
    const { athlete } = liveRecord((await read(rows).record).athlete, USER);
    const brief = context(athlete, start(athlete));
    expect(brief.goals).toEqual(readEvidence(capture(rows)).goals);
    expect(brief.goals).toHaveLength(2);
    expect(brief.goals[0]).toMatchObject({ statedPriority: "B",
      eventRecord: { priority: "A", targetDistanceKm: 155, targetTime: "06:30:00", avgPowerW: 165 } });
    expect(brief.goals[1]).toMatchObject({ eventRecord: { priority: "C", targetTotalKg: 325, targetLiftsKg: { squat: 120, bench: 80 } } });
    expect(JSON.stringify(brief)).not.toMatch(/PRIVATE|\"targetDistanceKm\":99/);
  });

  it("DC-K4: shows individual native lift targets from exact main sets, independent of the display name", async () => {
    const rows = tables();
    rows.priority_events = [owned({ id: "meet", name: "Club meet", event_date: "2027-03-10", modality: "strength",
      target_performance: { lifts: { squat: 115, bench: 70, deadlift: 135 } } })];
    rows.movements = [
      { id: "squat", slug: "back-squat-high-bar", display_name: "High bar · custom label" },
      { id: "pull", slug: "conventional-deadlift", display_name: "Conventional Deadlift" },
      { id: "incline", slug: "bench-press-incline", display_name: "Bench" },
      { id: "flat", slug: "bench-press-flat", display_name: "Flat bench" },
    ];
    const set = (id: string, movement_id: string, weight_kg: number, set_kind = "main") =>
      ({ id, session_id: "done", movement_id, reps: 5, weight_kg, set_kind });
    rows.set_logs = [set("a", "squat", 95), set("b", "squat", 95, "accessory"), set("c", "incline", 61),
      set("d", "pull", 110), set("e", "flat", 43, "warmup"), { ...set("f", "flat", 54), skipped: true }];
    const { athlete: source, liftTargets } = await read(rows).record;
    const { athlete, revision } = liveRecord(source, USER);
    expect(liftTargets).toEqual([{ workout: 0, set: 0, lift: "squat" }, { workout: 0, set: 3, lift: "deadlift" }]);
    const state = start(athlete);
    const html = renderToStaticMarkup(createElement(Progress, { athlete, state, liftTargets, actions: () => null, review: null, ask: undefined }));
    const meet = html.slice(html.indexOf("Club meet"), html.indexOf("</article>", html.indexOf("Club meet")));
    expect(meet).toMatch(/Squat.*115 kg.*5 reps.*95 kg.*Bench.*70 kg.*No matching set.*Deadlift.*135 kg.*5 reps.*110 kg/);
    expect(meet.match(/95 kg/g)).toHaveLength(1);
    expect(meet).not.toMatch(/61 kg|43 kg|54 kg|1 h|back-squat|conventional-deadlift/);
    expect(JSON.stringify(context(athlete, state))).not.toMatch(/liftTargets|back-squat-high-bar|conventional-deadlift/);
    rows.movements[0]!.slug = "front-squat";
    const variant = await read(rows).record;
    expect(variant.liftTargets.map(t => t.lift)).toEqual(["deadlift"]);
    expect(liveRecord(variant.athlete, USER).revision).toBe(revision);
  });

  it("keeps a fitness block's dates and course in the model brief without turning its end into a race", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    intake.goals = { events: [reported({ kind: "triathlon", name: "Sprint fitness", triDistance: "sprint",
      goal: true, horizon: true, from: "2026-12-07", date: "2027-03-14" })] };
    const { athlete } = liveRecord((await read(rows).record).athlete, USER);
    const goals = context(athlete, start(athlete)).goals;
    expect(goals[0]).toMatchObject({ date: null, startsOn: "2026-12-07", blockThrough: "2027-03-14",
      course: { swimMetres: 750, rideKm: 20, runKm: 5 } });
    expect(goals.flatMap(g => g.date ?? [])).toEqual(["2027-02-01"]);
  });

  it("DC-K4: distinguishes a reported race and ordered splits from the same ordinary recording", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    const date = "2027-01-09";
    const result = { kind: "activity-result", date, time: "00:30", startedAt: "2027-01-08T22:30:00.000Z",
      activityId: "8", recordedAs: "run", modality: "run", originalSport: "running", recordedSeconds: 1800,
      competition: true, title: "Club run", reportedOn: "2027-01-10", finish: "29:40",
      details: [{ label: "Contact", value: "PRIVATE" }],
      splits: [{ label: "First", time: "13:10" }, { label: "Second", time: "16:30" }] };
    intake.goals = { events: [reported({ name: "Club run", date, kind: "run" })] };
    const brief = async (report: Row) => {
      intake.activityResults = [report];
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete));
    };
    const training = await brief({ ...result, competition: false, finish: undefined, splits: [] });
    const race = await brief(result);
    expect(race.last).not.toEqual(training.last);
    expect(race.recent.map(w => w.minutes)).toEqual(training.recent.map(w => w.minutes));
    expect(training.recentEvents?.[0]?.completion).toBe("unknown");
    expect(race.recentEvents?.[0]?.completion).toBe("reported finish");
    expect(race.last.at(-1)).toMatchObject({ minutes: 30, reportedResult: {
      competition: true, finishSeconds: 1780, splits: [{ label: "First", seconds: 790 }, { label: "Second", seconds: 990 }],
    } });
    expect(readEvidence(capture(rows)).history.at(-1)).toMatchObject({ reportedResult: { finishSeconds: 1780 } });
    expect(JSON.stringify(race)).not.toMatch(/PRIVATE|activityId|startedAt|originalSport/);
    const corrected = await brief({ ...result, splits: result.splits.toReversed() });
    expect(corrected.last).not.toEqual(race.last);
    for (const change of [{ activityId: "9" }, { reportedOn: "2027-01-11" }, { startedAt: "2027-01-08T23:30:00Z" },
      { recordedSeconds: 1750 }, { originalSport: "indoor_cardio" }]) {
      const other = await brief({ ...result, modality: "hyrox", ...change });
      expect(other.last.at(-1)?.sport).toBe("run");
      expect(other.last.at(-1)).not.toHaveProperty("reportedResult");
      expect(other.recentEvents?.[0]?.completion).toBe("unknown");
    }
    expect((await brief({ ...result, finish: undefined })).recentEvents?.[0]?.completion).toBe("unknown");
    expect((await brief({ ...result, title: "Another race" })).recentEvents?.[0]?.completion).toBe("unknown");
    expect((await brief({ ...result, title: "CLUB—RUN" })).recentEvents?.[0]?.completion).toBe("reported finish");
    const different = await brief({ ...result, title: "Club run 10k" });
    expect(different.recentEvents?.[0]?.completion).toBe("unknown");
    expect(different.last.at(-1)?.reportedResult).toMatchObject({ finishSeconds: 1780 });
    expect((await read(rows).record).reportedCompetitions).toContainEqual({
      date, sport: "run", title: "Club run 10k", finishSeconds: 1780, basis: "stated",
    });
    intake.goals = { events: [reported({ name: "Club run", date, kind: "run" }),
      reported({ name: "Club run 10k", date, kind: "run" })] };
    expect((await brief({ ...result, title: "Club run 10k" })).recentEvents?.map(e => e.completion)).toEqual(["unknown", "reported finish"]);
    intake.goals = { events: [reported({ name: "Harbour Marathon", date, kind: "run" })] };
    expect((await brief({ ...result, title: "Harbour Half Marathon" })).recentEvents?.[0]?.completion).toBe("unknown");
    intake.goals = { events: [reported({ name: "Club run", date, kind: "run" })] };
    const mixed = await brief({ ...result, modality: "hyrox" });
    expect(mixed.last.at(-1)).toMatchObject({ sport: "hyrox", reportedResult: { finishSeconds: 1780 } });
    expect(mixed.recentEvents?.[0]?.completion).toBe("unknown");
    rows.sessions!.push(owned({ id: watchSessionIdOf(8), deleted_at: "2027-01-10T10:00:00Z" }));
    expect((await brief(result)).recentEvents?.[0]?.completion).toBe("unknown");
  });

  it("keeps recent race evidence apart from a deadline and never infers a finish from the calendar", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    intake.goals = { events: [
      reported({ name: "Winter ride", kind: "ride", date: "2027-01-09", distanceKm: 80 }),
      reported({ name: "Base fitness", kind: "triathlon", date: "2027-01-08", goal: true }),
      reported({ name: "Spring target", kind: "swim", date: "2027-03-01", goal: true }),
    ] };
    const ride = owned({ id: "ride", name: "Winter ride", event_date: "2027-01-09", modality: "bike",
      completed: false, notes: "PRIVATE", result: { description: "PRIVATE" } });
    rows.priority_events!.push(ride,
      owned({ id: "old", name: "Earlier season", event_date: "2025-02-01", completed: true }),
      owned({ id: "race", name: "Club race", event_date: "2027-01-10", modality: "row", completed: true }));
    const brief = async () => {
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete));
    };
    const before = await brief();
    expect(before.goals).toContainEqual({ title: "Spring target", date: "2027-03-01", sport: "swim", targetOnly: true });
    expect(before.recentEvents).toEqual([
      { title: "Winter ride", date: "2027-01-09", sport: "bike", completion: "unknown" },
      { title: "Club race", date: "2027-01-10", sport: "row", completion: "marked complete" },
    ]);
    ride.completed = true;
    const after = await brief();
    expect(after.recentEvents?.[0]?.completion).toBe("marked complete");
    expect(after.goals).toEqual(before.goals);
    expect(after.recent).toEqual(before.recent);
    expect(JSON.stringify(after.recentEvents)).not.toContain("PRIVATE");
  });

  it("distinguishes a max update from a test date and omits future or unrecognised provenance", async () => {
    const rows = record();
    Object.assign(rows.training_maxes![0]!, { source: "scheduled_progression", updated_at: "2027-01-08T23:00:00Z" });
    Object.assign(rows.training_maxes![1]!, { source: "PRIVATE", updated_at: "2027-01-20T10:00:00Z" });
    const { athlete } = liveRecord((await read(rows).record).athlete, USER);
    expect(athlete.maxes.find(m => m.exercise === "Back squat")).toMatchObject({
      source: "scheduled_progression", updatedOn: "2027-01-09",
    });
    expect(athlete.maxes.find(m => m.exercise === "Press")).toEqual({ exercise: "Press", kg: 80 });
  });

  it("uses the latest effective swim facts, keeping continuous distance separate from workout distance", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    intake.swimming = {
      pool: reported({ lengthM: 25, reportedOn: "2026-12-30" }),
      continuousDistance: reported({ value: "old estimate" }),
      typicalDistance: reported({ value: "1400 m per visit" }),
      equipment: reported({ value: "none", reportedOn: "2027-01-09" }),
    };
    rows.profiles![0]!.swim_profile = {
      version: 1, comfortableMetres: { value: 425, on: "2027-01-05" },
      pool: { unit: "m", numerator: 50, denominator: 1, on: "2027-01-04" },
      equipment: { value: ["paddles"], on: "2027-01-04" },
      strokes: { value: ["backstroke"], on: "2027-01-05" },
      experience: { value: "trained", on: "2027-02-01" },
      notes: "PRIVATE HISTORY",
    };
    const captureResult = await read(rows).record;
    const { athlete } = liveRecord(captureResult.athlete, USER);
    const display = captureResult.profileDetails.swimming.join("\n");
    expect(display).toContain("50 m");
    expect(display).toContain("425 m");
    expect(display).toContain("1400 m per visit");
    expect(display).not.toMatch(/old estimate|paddles|experienced|PRIVATE HISTORY|Pool length: 25 m|typicalDistance/i);
    const brief = context(athlete, start(athlete)).preferences.join("\n");
    expect(brief).toMatch(/425 m.*2027-01-05/);
    expect(brief).toMatch(/50 m/);
    expect(brief).toMatch(/backstroke/i);
    expect(brief).toContain("1400 m per visit");
    expect(brief).not.toMatch(/old estimate|paddles|experienced|PRIVATE HISTORY|Pool length: 25 m/i);
    expect(brief).toMatch(/equipment: none/i);
    expect(athlete.preferences).toEqual(readEvidence(capture(rows)).preferences);
    const profile = rows.profiles![0]!.swim_profile as Row;
    profile.comfortableMetres = { value: 550, on: "2027-02-01" };
    const before = (await read(rows).record).athlete.preferences.join("\n");
    expect(before).toContain("old estimate");
    expect(before).not.toContain("550 m");
  });

  it("keeps profile-only kit and experience out of the approval basis and avoids assumed kit", async () => {
    const rows = record();
    const initial = await read(rows).record;
    expect(initial.profileDetails.equipment).toEqual([]);
    const intake = rows.coach_state![0]!.intake as Row;
    intake.athlete = reported({ trainingBackground: "Long-distance cycling", reportedOn: "2026-12-31" });
    Object.assign(rows.profiles![0]!, { equipment: { preset: "custom", bars: { trapBarKg: 24 }, cardio: ["rower"] },
      training_experience: "intermediate_2y_5y" });
    const updated = await read(rows).record;
    expect(updated.profileDetails.equipment.join(" ")).toMatch(/24 kg.*rower/i);
    expect(updated.profileDetails.equipment.join(" ")).not.toContain("20 kg");
    expect(updated.profileDetails.background).toEqual(["Intermediate", "Long-distance cycling"]);
    expect(updated.planningProfile).toMatchObject({ equipment: expect.arrayContaining(["Trap bar: 24 kg", "Rower"]),
      experience: "Intermediate", background: "Long-distance cycling", backgroundReportedOn: "2026-12-31" });
    expect(initial.planningProfile?.equipment).toEqual([]);
    const defaults = record();
    Object.assign(defaults.profiles![0]!, { barbell_kg: "20.00", trap_bar_kg: "25.00", plate_inventory_kg: [] });
    expect((await read(defaults).record).planningProfile?.equipment).toEqual([]);
    expect(updated.planningProfile?.equipment.join(" ")).not.toContain("20 kg");
    expect(liveRecord(updated.athlete, USER).basis).toEqual(liveRecord(initial.athlete, USER).basis);
    intake.athlete = reported({ trainingYears: 0, reportedOn: "2027-01-03" });
    expect((await read(rows).record).planningProfile).toMatchObject({ trainingYears: 0, backgroundReportedOn: "2027-01-03" });
    intake.athlete = reported({ trainingYears: 6, trainingBackground: "Future note", reportedOn: "2027-02-01" });
    const future = await read(rows).record;
    expect(future.planningProfile).not.toHaveProperty("background");
    expect(future.planningProfile).not.toHaveProperty("trainingYears");
  });

  it("DC-K4: keeps an outside run schedule out of soft preferences without dropping independent constraints", async () => {
    const rows = record();
    const intake = rows.coach_state![0]!.intake as Row;
    intake.runSchedule = reported({ source: "outside", days: [{ day: "Thu", kind: "long" }] });
    const outside = await read(rows).record;
    expect(outside.athlete.external[0]).toMatchObject({ sport: "run", days: ["Thu"] });
    expect(outside.athlete.preferences).toContain("Run days: Thu (long)");
    expect(outside.modelPreferences).not.toContain("Run days: Thu (long)");
    expect(outside.modelPreferences).toContain("Mornings only (stated date unknown)");
    const live = liveRecord(outside.athlete, USER, true);
    const send = vi.fn<Send>(async () => ({ status: 400, headers: {}, text: "{}" }));
    const deps = { record: live, profile: outside.planningProfile, preferences: outside.modelPreferences,
      intake, identity: outside.identity, deadline: Date.now() + 285_000,
      env: { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "2", COACH_AZURE_API_KEY: "unused-test-only",
        COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" },
      store: { spentInMonth: async () => 0 }, replies: { keepCost: async () => {} }, send };
    for (const delegated of [[], ["run"]]) {
      await expect(liveConsult(deps, { revision: live.revision, state: { ...start(live.athlete), delegated },
        action: "discuss", mode: "manual", question: "Review the week" })).rejects.toMatchObject({ code: "http" });
      const request = JSON.parse(send.mock.calls.at(-1)![0].body);
      const brief = JSON.parse(request.input.split("Athlete context:\n")[1]).brief.garmin;
      expect(brief.preferences.join(" ")).not.toContain("Run days:");
      expect(brief.externallyProgrammed).toHaveLength(delegated.length ? 0 : 1);
    }
    (intake.goals as Row).constraints = [reported({ text: "Early sessions", reportedOn: "2027-01-03" }),
      reported({ text: "Future note", reportedOn: "2027-01-11" })];
    const dated = await read(rows).record;
    expect(dated.modelPreferences).toContain("Early sessions (stated 2027-01-03)");
    expect(dated.modelPreferences?.join(" ")).not.toContain("Future note");
    intake.runSchedule = reported({ days: [{ day: "Sat", kind: "quality" }] });
    const independent = await read(rows).record;
    expect(independent.modelPreferences).toContain("Run days: Sat (quality)");
  });

  it("DC-K4: distinguishes the planned main work of equal-time swims without copying private set instructions", async () => {
    const rows = record();
    const swim = rows.swim_workouts![0]!;
    const definition = swim.definition as Row;
    const issued = definition.issued as Row;
    const readSwim = async (effort: string) => {
      const item = { repeats: 2, lengths: 5, stroke: "freestyle", equipment: [], effort, drill: "PRIVATE" };
      issued.sections = [
        { kind: "warmup", label: "PRIVATE", rounds: 1, items: [{ ...item, effort: "brisk", lengths: 10 }] },
        { kind: "main", label: "PRIVATE", rounds: 2, items: [item, { ...item, effort: "easy", lengths: 10 }] },
      ];
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      const brief = context(athlete, start(athlete));
      expect(brief.remainingMinutes).toBe(430);
      expect(brief.recent.flatMap(w => w.sessions).filter(s => s.sport === "swim")).toHaveLength(1);
      expect(JSON.stringify(brief.fixedBookings)).not.toMatch(/PRIVATE|brisk|freestyle/);
      return brief.fixedBookings[0];
    };
    const easy = await readSwim("easy");
    const hard = await readSwim("threshold");
    expect(hard).not.toEqual(easy);
    expect(hard).toMatchObject({ plannedMain: [{ effort: "easy", distance: expect.stringMatching(/^1[,\s]?000 m$/) }, { effort: "threshold", distance: "500 m" }] });
    expect(easy).toMatchObject({ plannedMain: [{ effort: "easy", distance: expect.stringMatching(/^1[,\s]?500 m$/) }] });
    expect(await readSwim("unknown")).not.toHaveProperty("plannedMain");
    issued.snapshot = { course: { unit: "yd", numerator: 25, denominator: 1 }, versions: { generator: "test" } };
    issued.estimatedMs = 50 * 60_000;
    expect((await readSwim("sprint"))?.plannedMain?.[1]).toEqual({ effort: "sprint", distance: "500 yd" });
    issued.totalLengths = 81;
    expect(await readSwim("sprint")).not.toHaveProperty("plannedMain");
  });

  it("DC-K4: starting today's swim keeps its time and place until it is finished or skipped", async () => {
    const rows = record();
    const swim = rows.swim_workouts![0]!;
    swim.scheduled_date = "2027-01-10";
    const session = rows.sessions!.find(s => s.id === "open")!;
    session.performed_at = "2027-01-10T11:30:00Z";
    const current = async () => {
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      const state = { ...start(athlete), week: weekOf(athlete.asOf) };
      return { brief: context(athlete, state), choices: optionsForDay(athlete, state, "Sun") };
    };
    const scheduled = await current();
    Object.assign(swim, { status: "started", session_id: session.id });
    const started = await current();
    expect(started.brief.fixedBookings).toMatchObject([{ id: swim.id, minutes: 50 }]);
    expect(started.brief.remainingMinutes).toBe(scheduled.brief.remainingMinutes);
    expect(started.brief.observedThisWeek).toEqual(scheduled.brief.observedThisWeek);
    expect(started.choices).not.toContain("swim");
    expect(readEvidence(capture(rows)).bookings).toMatchObject([{ minutes: 50 }]);
    session.deleted_at = "2027-01-10T11:40:00Z";
    expect((await current()).brief.fixedBookings).toEqual([]);
    session.deleted_at = null;
    swim.status = "skipped";
    expect((await current()).choices).toContain("swim");
    swim.status = "completed";
    session.completed_at = "2027-01-10T11:55:00Z";
    expect((await current()).brief.fixedBookings).toEqual([]);
  });

  it("DC-K4: only the native source identifies the completed swim, outside the planning fingerprint", async () => {
    const rows = record();
    const date = "2027-01-05";
    for (const [id, minutes] of [["pool", 32], ["extra", 20]] as const) {
      rows.sessions!.push(owned({ id, performed_at: `${date}T${minutes === 32 ? "07" : "17"}:00:00Z`,
        completed_at: `${date}T18:00:00Z`, duration_min: minutes }));
      rows.cardio_logs!.push({ id, session_id: id, block_index: 0, modality: "swimming", duration_sec: minutes * 60 });
    }
    const original = await read(rows).record;
    const issued = { ...rows.swim_workouts![0], id: "00000000-0000-4000-8000-000000000022",
      scheduled_date: date, session_id: "pool", status: "completed", definition: {
        original: { budget: { minutes: 55 } }, issued: { budget: { minutes: 40 } },
      } };
    rows.swim_workouts!.push(issued);
    const withSource = await read(rows).record;
    const { athlete, nativeSwims } = withSource;
    expect(nativeSwims).toMatchObject([{ id: issued.id, date, status: "completed", minutes: 40, ref: athlete.history.find(w => w.minutes === 32)?.refs?.[0] }]);
    expect(nativeSwims[0]?.ref).toBeTruthy();
    expect(athlete.bookings).toHaveLength(1);
    expect(liveRecord(athlete, USER).basis).toBe(liveRecord(original.athlete, USER).basis);
    expect(JSON.stringify(context(liveRecord(athlete, USER).athlete, start(athlete)))).not.toContain(issued.id);
    rows.sessions!.find(s => s.id === "pool")!.deleted_at = NOW.toISOString();
    const deleted = await read(rows).record;
    expect(deleted.nativeSwims).toEqual([]);
    expect(liveRecord(deleted.athlete, USER).training).not.toBe(liveRecord(athlete, USER).training);
  });

  it("is the same evidence as a capture of the same records, with the name apart", async () => {
    const rows = record();
    const stored = { ...rows, sessions: [...rows.sessions!, { id: "theirs", user_id: OTHER, performed_at: "2027-01-02T10:00:00Z", completed_at: "2027-01-02T11:00:00Z", duration_min: 90 }],
      training_maxes: [...rows.training_maxes!, { id: "tm3", user_id: OTHER, movement_id: "squat", one_rm_kg: 300 }] };
    const { athlete, identity } = await read(stored).record;
    const captured = readEvidence(capture(rows));

    expect(athlete.history.every(s => s.refs?.length && s.refs.every(ref => /^[a-f0-9]{64}$/.test(ref)))).toBe(true);
    expect(athlete.history.map(s => s.refs)).toEqual((await read(stored).record).athlete.history.map(s => s.refs));
    expect(athlete.bookings[0]?.id).toBe(rows.swim_workouts![0]!.id);
    expect(captured.bookings[0]).not.toHaveProperty("id");
    expect({ ...athlete, bookings: athlete.bookings.map(b => {
      const row = { ...b };
      delete row.id;
      return row;
    }), history: athlete.history.map(s => {
      const row = { ...s };
      delete row.refs;
      delete row.time;
      return row;
    }) }).toEqual(captured);
    expect(athlete.history.map((session) => [session.sport, session.effort])).toEqual([["swim", undefined], ["hyrox", 7], ["run", 6]]);
    // 1600 m in 2400 s is 40 m a minute, so the 2000 m booking takes 50.
    expect(athlete.bookings[0]!.minutes).toBe(50);
    expect(identity).toEqual(["PRIVATE NAME"]);
  });

  it("distinguishes moving time, pool length and open water at the same swim distance and recorded time", async () => {
    const swim = async (sport: string, movingDuration: number, poolLength: number) => {
      const rows = record();
      const summary = { movingDuration, poolLength, averageHR: 150, startLatitude: 60.1, locationName: "PRIVATE" };
      Object.assign(rows.garmin_activities!.find(r => r.garmin_activity_id === 10)!, { sport, summary });
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      const brief = context(athlete, start(athlete));
      const result = brief.recent.flatMap(w => w.sessions).find(s => s.sport === "swim")!;
      const captured = readEvidence(capture(rows)).history.find(s => s.sport === "swim");
      expect(result).toEqual(captured);
      expect(JSON.stringify(brief)).not.toMatch(/PRIVATE|averageHR|startLatitude/);
      return result;
    };
    const a = await swim("lap_swimming", 1800, 2500);
    const b = await swim("lap_swimming", 2100, 2500);
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({ minutes: 40, metres: 1600, watch: { movingSeconds: 1800, poolLengthM: 25 } });
    expect(b).toMatchObject({ minutes: 40, metres: 1600, watch: { movingSeconds: 2100, poolLengthM: 25 } });
    expect(await swim("lap_swimming", 1800, 5000)).toMatchObject({ watch: { poolLengthM: 50 } });
    const open = await swim("open_water_swimming", 3000, 2500);
    expect(open).toMatchObject({ watch: { openWater: true } });
    expect(open).not.toHaveProperty("watch.movingSeconds");
    expect(open).not.toHaveProperty("watch.poolLengthM");
  });

  it.each(["running", "cycling"])("distinguishes repeated %s work from identical totals without inferring effort", async sport => {
    const rows = record();
    const activity = rows.garmin_activities!.find(a => a.garmin_activity_id === 8)!;
    Object.assign(activity, { sport, duration_s: 2700, distance_m: 8000 });
    const observed = async (laps: Row[]) => {
      activity.summary = { movingDuration: 2700, elevationGain: 40, laps };
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      const recent = context(athlete, start(athlete)).recent.flatMap(w => w.sessions).at(-1);
      expect(recent).toEqual(readEvidence(capture(rows)).history.at(-1));
      return recent;
    };
    const work = { splitType: "INTERVAL_ACTIVE", noOfSplits: 6, duration: 1080, distance: 4800, averageHR: 170 };
    const recovery = { splitType: "INTERVAL_RECOVERY", noOfSplits: 6, duration: 720, maxHR: 162 };
    const plain = await observed([]);
    const intervals = await observed([work, recovery]);
    expect(intervals).not.toEqual(plain);
    const shorter = await observed([work, { ...recovery, duration: 240 }]);
    expect(shorter).not.toEqual(intervals);
    expect(shorter).toMatchObject({ minutes: 45, metres: 8000, watch: {
      intervals: { repeats: 6, workSeconds: 1080, workMetres: 4800, recoverySeconds: 240 },
    } });
    expect(shorter?.effort).toBe(sport === "running" ? 6 : undefined);
    expect(intervals?.effort).toBe(shorter?.effort);
    const ambiguous = await observed([work, recovery, { ...recovery, splitType: "INTERVAL_REST" }]);
    expect(ambiguous?.watch?.intervals).toEqual({ repeats: 6, workSeconds: 1080, workMetres: 4800 });
    for (const duration of [undefined, 0, -1, 1800]) {
      const partial = await observed([work, { ...recovery, duration }]);
      expect(partial?.watch?.intervals).toEqual({ repeats: 6, workSeconds: 1080, workMetres: 4800 });
    }
    expect(await observed([{ ...work, distance: 9000 }, recovery])).toEqual(plain);
    expect(intervals).toMatchObject({ minutes: 45, metres: 8000, watch: {
      intervals: { repeats: 6, workSeconds: 1080, workMetres: 4800, recoverySeconds: 720 },
    } });
    expect(JSON.stringify(intervals)).not.toMatch(/averageHR|maxHR|hard|laps/);
    expect(await observed([work])).toEqual(plain);
    expect(await observed([{ ...work, duration: 90, distance: 240 }, recovery])).toEqual(plain);
    expect(await observed([{ ...work, noOfSplits: null }, recovery])).toEqual(plain);
    expect(await observed([{ ...work, duration: 3000 }, recovery])).toEqual(plain);
    const byDistance = await observed([{ ...work, duration: undefined }, recovery]);
    expect(byDistance?.watch?.intervals).toEqual({ repeats: 6, workMetres: 4800 });
    const earlier = Array.from({ length: 17 }, () => ({ splitType: "OTHER", duration: 10 }));
    expect(await observed([...earlier, work, recovery])).toEqual(intervals);
  });

  it("keeps cycling watts and terrain for earlier comparisons when identical totals hide different rides", async () => {
    const ride = async (summary: Row) => {
      const rows = record();
      rows.garmin_activities!.push(owned({ garmin_activity_id: 51, sport: "cycling", started_at: "2026-12-07T09:00:00Z",
        duration_s: 3600, distance_m: 24000, summary }));
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete)).recent.flatMap(w => w.sessions).find(s => s.sport === "bike");
    };
    const low = await ride({ averagePower: 145, elevationGain: 0 });
    const high = await ride({ avgPower: 195, elevationGain: 0 });
    expect(low).not.toEqual(high);
    expect(low).toMatchObject({ watch: { averageWatts: 145, ascentM: 0 } });
    expect(high).toMatchObject({ watch: { averageWatts: 195, ascentM: 0 } });
    expect(await ride({ elevationGain: 400, normPower: 200 })).toMatchObject({ watch: { ascentM: 400 } });
    expect(await ride({ avgPower: -5, elevationGain: -1, movingDuration: 0 })).not.toHaveProperty("watch");
  });

  it("asks for no wellness, heart rate, titles or earlier coach output", async () => {
    const { asked, record: result } = read(record());
    await result;
    expect(asked.map(({ table }) => table).filter((table) => ["wellness", "coach_state", "coach_proposals", "coach_runs"].includes(table))).toEqual([]);
    expect(asked.map(({ columns }) => columns).join()).not.toMatch(/\*|avg_hr|max_hr|title|email|notes, fatigue|summary(?!->)/);
    for (const { columns } of asked.filter(q => q.table === "sessions")) {
      expect(columns.split(/,\s*/).filter(c => c.includes("prescription"))).toEqual(["quickFormat:prescription->meta->hyroxQuickFormat",
        "headSport:prescription->meta->headCoach->item->sport", "headLifts:prescription->meta->headCoach->item->lifts"]);
    }
    const eventReads = asked.filter(q => q.table === "priority_events");
    expect(eventReads.length).toBeGreaterThan(0);
    for (const { columns } of eventReads) {
      expect(new Set(columns.split(/,\s*/))).toEqual(new Set(["name", "event_date", "modality", "priority", "completed",
        "targetDistanceKm:target_performance->targetDistanceKm", "targetTime:target_performance->targetTime",
        "paceSecPerKm:target_performance->paceSecPerKm", "avgPowerW:target_performance->avgPowerW",
        "targetTotal:target_performance->targetTotal", "squat:target_performance->lifts->squat",
        "bench:target_performance->lifts->bench", "deadlift:target_performance->lifts->deadlift"]));
    }
    const watch = asked.filter(q => q.table === "garmin_activities");
    const totals = watch.filter(q => !q.columns.includes("summary->laps"));
    expect(totals.length).toBeGreaterThan(0);
    for (const { columns } of totals) {
      expect(new Set(columns.split(/,\s*/))).toEqual(new Set(["garmin_activity_id", "started_at", "sport", "duration_s", "distance_m",
        "directWorkoutRpe:summary->directWorkoutRpe", "movingDuration:summary->movingDuration", "poolLength:summary->poolLength",
        "elevationGain:summary->elevationGain", "avgPower:summary->avgPower", "averagePower:summary->averagePower",
        "activeSets:summary->activeSets", "totalSets:summary->totalSets", "totalReps:summary->totalReps"]));
    }
    const splits = watch.filter(q => q.columns.includes("summary->laps"));
    expect(splits.length).toBeGreaterThan(0);
    for (const { columns } of splits) {
      for (const column of columns.split(/,\s*/)) {
        expect(column).toMatch(/^(garmin_activity_id|lap(\d+)(splitType|noOfSplits|duration|distance):summary->laps->\2->\3)$/);
      }
    }
  });

  it("DC-K4: preserves timed holds and measured station distance, never a distance copied from the prescription", async () => {
    const rows = record();
    rows.movements!.push({ id: "hold", slug: "plank", display_name: "Plank" }, { id: "sled", slug: "sled-pull", display_name: "Sled pull" });
    rows.set_logs = [
      { id: "a", session_id: "done", movement_id: "hold", duration_sec: 45, rpe: "6.5", notes: "PRIVATE" },
      { id: "b", session_id: "done", movement_id: "hold", duration_sec: 45, skipped: true },
      { id: "c", session_id: "done", movement_id: "sled", weight_kg: 75, prescription_item_index: 1, distance_m: 30 },
      { id: "d", session_id: "done", movement_id: "squat", reps: 4, weight_kg: 80, rpe: 8 },
    ];
    const block = { session_id: "done", movement_id: "sled", block_index: 2, duration_sec: 1, distance_km: null as number | null };
    rows.cardio_logs = [block];
    const recorded = async () => {
      const { athlete } = liveRecord((await read(rows).record).athlete, USER);
      return context(athlete, start(athlete)).last.find(s => s.sport === "hyrox")?.sets;
    };
    expect(await recorded()).toEqual([
      { exercise: "Plank", seconds: 45, rpe: 6.5 },
      { exercise: "Sled pull", kg: 75 },
      { exercise: "Back squat", reps: 4, kg: 80, rpe: 8 },
    ]);
    block.distance_km = 0.018;
    expect((await recorded())?.[1]).toEqual({ exercise: "Sled pull", kg: 75, metres: 18 });
  });

  it("reads every page of a long record", async () => {
    const rows = tables();
    for (let index = 0; index < 1100; index++) rows.set_logs!.push({ id: `more-${index}`, session_id: "done", movement_id: "squat", reps: 1 });
    for (let index = 0; index < 150; index++) {
      rows.sessions!.push(owned({ id: `old-${index}`, performed_at: "2026-10-01T10:00:00Z", completed_at: "2026-10-01T11:00:00Z", duration_min: 30 }));
      rows.set_logs!.push({ id: `old-set-${index}`, session_id: `old-${index}`, movement_id: "squat", reps: 2 });
    }
    const { athlete } = await read(rows).record;
    expect(athlete.history.flatMap((session) => session.sets ?? [])).toHaveLength(1252);
  });

  it.each(["profiles", "sessions", "garmin_activities", "set_logs", "cardio_logs", "limitations", "coach_memory", "swim_workouts", "movements"])(
    "gives nothing when %s cannot be read", async (table) => {
      await expect(read(record(), table).record).rejects.toThrow(new RegExp(`^read_${table}$`));
    });

  it("gives nothing when a logged lift names no movement it can read", async () => {
    const rows = record();
    rows.set_logs![0]!.movement_id = "gone";
    await expect(read(rows).record).rejects.toThrow("read_movements");
  });
});
