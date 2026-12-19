import { describe, expect, it } from "vitest";
import { liftProgressFromExport } from "./lift-progress";
import { PROGRAM_PROMPT, programFactsFromExport } from "./program-facts";

type Shape = { type: "Build" | "Deload" | "Test"; sets: string; reps: string; pct: number; after?: string; stepKg?: number };
const build = (pct: number): Shape => ({ type: "Build", sets: "3", reps: "5", pct });
const testWeek: Shape = { type: "Test", sets: "3", reps: "5", pct: 100 };

/** The items the app stores for an authored main lift: one item a set, the percentage of the one-rep max, snapped to 2.5 kg. */
type Lift = { id: string; slug: string; pct?: number; reps?: number; range?: [number, number]; sets?: number; session?: number; meta?: Record<string, unknown>; week?: number; legacy?: boolean; open?: boolean };
const AUTHORED_BASIS = { programLoadBasis: { version: 1, kind: "one-rm", percent: 100, roundingKg: null }, authoredLoadRoundingKg: 2.5 };
const itemsOf = (lift: Lift) => Array.from({ length: lift.sets ?? 3 }, () => ({
  kind: "main", sets: 1, isAmrap: lift.open ?? false, movementId: lift.id, movementSlug: lift.slug, percentTm: lift.pct ?? 100,
  ...(lift.range ? { repRange: { min: lift.range[0], max: lift.range[1] } } : { reps: lift.reps ?? 5 }), meta: { ...(lift.legacy ? {} : AUTHORED_BASIS), ...lift.meta },
}));

/** `prescribes` is the main lifts the session has, as the app stores them, one item a set; `logged` the sets logged in the session once it is completed. */
type Planned = { week: number; role?: string; done?: boolean | "strava" | "deleted" | "open"; skipped?: boolean; prescribes?: { slug: string; sets: number; optional?: number; kind?: string; itemSets?: number }[]; logged?: { slug: string; sets: number; kind?: string; skipped?: boolean; reps?: number; seconds?: number }[]; /** The planned session is completed by the session of this other planned row. */ linkTo?: number };
type Options = {
  exportedAt?: string;
  timezone?: string;
  startedOn?: string;
  shapes?: Shape[] | null;
  weeks?: number;
  planned?: Planned[];
  testLifts?: Lift[];
  maxes?: { id: string; slug: string; kg: number; tmPercent?: number }[];
  sets?: { slug: string; kg: number; reps: number; rpe?: number; pct: number }[];
  bodyweightKg?: number;
  status?: string;
  deleted?: boolean;
  family?: string;
  notes?: string;
  name?: string;
};

function programExport(options: Options = {}) {
  const shapes = options.shapes === undefined ? [build(75), build(80), testWeek] : options.shapes;
  const weeks = options.weeks ?? shapes?.length ?? 3;
  const sets = options.sets ?? [];
  const planned = options.planned ?? [];
  const testIndex = shapes ? shapes.findIndex((shape) => shape.type === "Test") : -1;
  const bySession = new Map<number, Lift[]>();
  for (const lift of options.testLifts ?? []) bySession.set(lift.session ?? 0, [...(bySession.get(lift.session ?? 0) ?? []), lift]);
  const prescribed = [...bySession.entries()].map(([session, lifts]) => ({
    id: `test${session}`, block_id: "b1", week_index: testIndex, day_index: session, role: "strength", completed_session_id: null, skipped_at: null,
    prescription: { items: lifts.flatMap(itemsOf), meta: { authoredWeekIndex: lifts[0]?.week ?? testIndex } },
  }));
  const kinds = new Map<string, Planned["done"]>();
  return {
    exported_at: options.exportedAt ?? "2026-11-04T10:00:00Z",
    profile: { ...(options.bodyweightKg !== undefined ? { bodyweight_kg: options.bodyweightKg } : {}), ...(options.timezone ? { timezone: options.timezone } : {}) },
    training_blocks: [{ id: "b1", status: options.status ?? "active", deleted_at: options.deleted ? "2026-01-01T00:00:00Z" : null, started_on: options.startedOn ?? "2026-10-19", weeks, notes: options.notes ?? "Block notes", program_family: options.family ?? "hybrid" }],
    program_instances: [{ block_id: "b1", status: "active", deleted_at: null, instance: { name: options.name ?? "My program", version: 2, ...(shapes ? { weeks: shapes } : {}), workouts: [] } }],
    planned_sessions: [
      ...planned.map((row, index) => {
        kinds.set(`s${index}`, row.done);
        const items = (row.prescribes ?? []).flatMap((lift) => [
          ...Array.from({ length: lift.sets }, () => ({ kind: lift.kind ?? "main", sets: lift.itemSets ?? 1, movementSlug: lift.slug })),
          ...Array.from({ length: lift.optional ?? 0 }, () => ({ kind: lift.kind ?? "main", sets: 1, movementSlug: lift.slug, optional: true })),
        ]);
        return { id: `ps${index}`, block_id: "b1", week_index: row.week, day_index: index % 6, role: row.role ?? "strength", completed_session_id: row.linkTo !== undefined ? `s${row.linkTo}` : row.done ? `s${index}` : null, skipped_at: row.skipped ? "2026-11-01T00:00:00Z" : null, ...(row.prescribes ? { prescription: { items } } : {}) };
      }),
      ...prescribed,
    ],
    sessions: [
      ...[...kinds].filter(([, kind]) => kind).map(([id, kind]) => ({ id, performed_at: "2026-10-20T08:00:00Z", completed_at: kind === "open" ? null : "2026-10-20T09:00:00Z", deleted_at: kind === "deleted" ? "2026-10-21T00:00:00Z" : null, strava_activity_id: kind === "strava" ? 123 : null })),
      { id: "x", performed_at: "2026-10-20T08:00:00Z", completed_at: "2026-10-20T09:00:00Z", deleted_at: null, strava_activity_id: null },
    ],
    training_maxes: (options.maxes ?? []).map((max) => ({ movement_id: max.id, movement: { slug: max.slug }, one_rm_kg: max.kg, tm_percent: max.tmPercent ?? 100, source: "entered", updated_at: "2026-10-01T00:00:00Z" })),
    set_logs: [
      ...sets.map((set, index) => ({ id: `l${index}`, session_id: "x", movement: { slug: set.slug }, weight_kg: set.kg, reps: set.reps, rpe: set.rpe ?? null, set_kind: "main", skipped: false, prescribed: { percentTm: set.pct } })),
      ...planned.flatMap((row, index) => (row.logged ?? []).flatMap((entry) => Array.from({ length: entry.sets }, (_, set) => ({ id: `d${index}-${entry.slug}-${set}`, session_id: `s${index}`, movement: { slug: entry.slug }, weight_kg: 50, reps: entry.reps ?? 5, ...(entry.seconds !== undefined ? { duration_sec: entry.seconds } : {}), rpe: null, set_kind: entry.kind ?? "main", skipped: entry.skipped ?? false, prescribed: null })))),
    ],
  };
}
const test = (options: Options) => programFactsFromExport(programExport(options))[0]!.test!;

describe("the program he is running, from the app's own record", () => {
  it("says which week the date falls in and what each week prescribes, and counts what was completed against the program only over the weeks that are over", () => {
    const [program] = programFactsFromExport(programExport({
      planned: [
        { week: 0, done: true }, { week: 0, done: true }, { week: 0 }, { week: 0, role: "rest" },
        { week: 1, done: true }, { week: 1, skipped: true }, { week: 1 },
        { week: 2, done: true }, { week: 2 },
      ],
    }))!;
    expect(program).toMatchObject({ family: "hybrid", startedOn: "2026-10-19", endsOn: "2026-11-08", weekCount: 3, state: "running", currentWeek: 2 });
    expect(program!.weeks.map((week) => week.shape)).toEqual([
      { type: "Build", sets: "3", reps: "5", pctOfTrainingMax: 75 }, { type: "Build", sets: "3", reps: "5", pctOfTrainingMax: 80 }, { type: "Test", sets: "3", reps: "5", pctOfTrainingMax: 100 },
    ]);
    expect(program!.weeks.map((week) => [week.plannedSessions, week.loggedSessions, week.skippedSessions])).toEqual([[3, 2, 0], [3, 1, 1], [2, 1, 0]]);
    // The week in progress is not counted, and a rest day is not a planned session.
    expect(program!.loggedOfPlanned).toEqual({ logged: 3, planned: 6, weeks: 2 });
  });

  it("counts a session as logged only when it was completed in the app and is not deleted or linked to another service", () => {
    const [program] = programFactsFromExport(programExport({ planned: [{ week: 0, done: true }, { week: 0, done: "strava" }, { week: 0, done: "deleted" }, { week: 0, done: "open" }] }))!;
    expect(program!.weeks[0]).toMatchObject({ plannedSessions: 4, loggedSessions: 1 });
  });

  it("is ahead before the program starts and finished after it ends, with no current week and no Test week left to take", () => {
    expect(programFactsFromExport(programExport({ exportedAt: "2026-10-12T10:00:00Z", planned: [{ week: 0 }] }))[0]).toMatchObject({ state: "ahead", currentWeek: null, loggedOfPlanned: null, test: { state: "ahead", week: 2 } });
    expect(programFactsFromExport(programExport({ exportedAt: "2026-11-09T10:00:00Z", planned: [{ week: 0, done: true }, { week: 1 }, { week: 2 }] }))[0]).toMatchObject({ state: "finished", currentWeek: null, test: null, loggedOfPlanned: { logged: 1, planned: 3, weeks: 3 } });
  });

  it("reads the day in the athlete's own time zone, as the app does", () => {
    // 22:30 UTC on Sunday 8 November is already Monday 9 November in Helsinki, after the program's last day.
    const late = { exportedAt: "2026-11-08T22:30:00Z" };
    expect(programFactsFromExport(programExport(late))[0]).toMatchObject({ state: "running", currentWeek: 2 });
    expect(programFactsFromExport(programExport({ ...late, timezone: "Europe/Helsinki" }))[0]).toMatchObject({ state: "finished", currentWeek: null });
    expect(programFactsFromExport(programExport({ ...late, timezone: "Not/AZone" }))[0]).toMatchObject({ state: "running", currentWeek: 2 });
  });

  it("leaves out a program that is not active or was deleted, and says nothing with no program", () => {
    expect(programFactsFromExport(programExport({ status: "archived" }))).toEqual([]);
    expect(programFactsFromExport(programExport({ deleted: true }))).toEqual([]);
    expect(programFactsFromExport({ exported_at: "2026-11-04T10:00:00Z" })).toEqual([]);
    expect(programFactsFromExport({})).toEqual([]);
  });

  it("leaves out the coach's own program, which is what it laid out and not a program the athlete runs", () => {
    const raw = programExport({ planned: [{ week: 0, done: true }] });
    expect(programFactsFromExport(raw)).toHaveLength(1);
    expect(programFactsFromExport({ ...raw, training_blocks: raw.training_blocks.map((block) => ({ ...block, program_id: "coach" })) })).toEqual([]);
    expect(programFactsFromExport({ ...raw, training_blocks: raw.training_blocks.map((block) => ({ ...block, program_id: "authored" })) })).toHaveLength(1);
  });

  it("counts a program with no week shapes by its sessions and offers no shape and no test", () => {
    const [program] = programFactsFromExport(programExport({ shapes: null, weeks: 4, planned: [{ week: 0, done: true }, { week: 1 }] }))!;
    expect(program!.weeks).toHaveLength(4);
    expect(program!.weeks.every((week) => week.shape === undefined)).toBe(true);
    expect(program!.test).toBeNull();
    expect(program!.loggedOfPlanned).toEqual({ logged: 1, planned: 2, weeks: 2 });
  });

  it("carries nothing the athlete typed: not the program's name, not its notes, not a family that is not an identifier", () => {
    const written = { name: "Rehab for my left knee", notes: "Left knee injury, see physio" };
    expect(JSON.stringify(programFactsFromExport(programExport(written)))).not.toMatch(/knee|physio|Rehab/i);
    expect(programFactsFromExport(programExport({ family: "My knee program!" }))[0]).not.toHaveProperty("family");
  });
});

describe("the Test week against what his sets show", () => {
  const bench: Lift = { id: "m-bench", slug: "bench" };
  const pull: Lift = { id: "m-pull", slug: "weighted-pull-up" };

  it("gives the load the app shows: the stored one-rep max at the week's percentage, to the nearest 2.5 kg, and not the training-max percentage", () => {
    // The authored program prescribes from the one-rep max itself: 100 kg stored at a 90% training max is still 100 kg at 100%, and 121.5 kg is shown as 122.5.
    expect(test({ testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 100, tmPercent: 90 }] }).lifts[0]).toMatchObject({ lift: "bench", sets: 3, reps: "5", sessions: 1, loadKg: 100, storedOneRepMaxKg: 100 });
    expect(test({ testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 121.5 }] }).lifts[0]!.loadKg).toBe(122.5);
    expect(test({ testLifts: [{ ...bench, pct: 85 }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts[0]!.loadKg).toBe(85);
  });

  it("prescribes a program that is not authored from the training max, as its items carry no other basis", () => {
    expect(test({ testLifts: [{ ...bench, legacy: true }], maxes: [{ id: "m-bench", slug: "bench", kg: 100, tmPercent: 90 }] }).lifts[0]!.loadKg).toBe(90);
  });

  it("gives the one-rep max that load implies by the lowest of the equations, beside the best set his sets show near failure", () => {
    const sets = [1, 2, 3, 4].map(() => ({ slug: "bench", kg: 67.5, reps: 5, rpe: 9, pct: 75 }));
    const raw = programExport({ testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }], sets });
    const lift = programFactsFromExport(raw)[0]!.test!.lifts[0]!;
    // 100 kg for 5: Epley gives 116.7 and Brzycki 112.5, and the lower is the one given.
    expect(lift.impliedOneRepMaxKg).toBe(112.5);
    // The near-failure figure is the lift progress's own, not a second reading of the sets.
    const progress = liftProgressFromExport(raw).find((entry) => entry.slug === "bench")!;
    expect(lift.bestNearFailureKg).toBe(progress.bestNearFailure!.e1rmKg);
    expect(lift.bestNearFailureKg).not.toBeNull();
  });

  it("shows a bodyweight lift as the load to add, and reads its max, implied max and near-failure figure with the body in them", () => {
    const sets = [1, 2, 3].map(() => ({ slug: "weighted-pull-up", kg: 10, reps: 5, rpe: 9, pct: 75 }));
    const raw = programExport({ testLifts: [pull], maxes: [{ id: "m-pull", slug: "weighted-pull-up", kg: 120 }], bodyweightKg: 80, sets });
    const lift = programFactsFromExport(raw)[0]!.test!.lifts[0]!;
    // 100% of a 120 kg system max is 120 kg in all, 40 kg of it added to an 80 kg body: 135 kg is what 120 kg for 5 implies by the lower equation.
    expect(lift).toMatchObject({ loadKg: 40, bodyweightLift: true, storedOneRepMaxKg: 120, impliedOneRepMaxKg: 135 });
    expect(lift.bestNearFailureKg).toBe(liftProgressFromExport(raw).find((entry) => entry.slug === "weighted-pull-up")!.bestNearFailure!.e1rmKg);
    // A near-failure figure read from weights logged as the whole load, not the added part, is on another basis than the lift's max and is not given.
    const logged = [1, 2, 3].map(() => ({ slug: "weighted-pull-up", kg: 90, reps: 5, rpe: 9, pct: 75 }));
    const asTotal = programExport({ testLifts: [pull], maxes: [{ id: "m-pull", slug: "weighted-pull-up", kg: 120 }], bodyweightKg: 80, sets: logged });
    expect(liftProgressFromExport(asTotal).find((entry) => entry.slug === "weighted-pull-up")).toMatchObject({ frame: "external" });
    expect(programFactsFromExport(asTotal)[0]!.test!.lifts[0]!.bestNearFailureKg).toBeNull();
    // Without a body weight there is nothing to add the load to.
    const none = programFactsFromExport(programExport({ testLifts: [pull], maxes: [{ id: "m-pull", slug: "weighted-pull-up", kg: 120 }] }))[0]!.test!.lifts[0]!;
    expect(none).toMatchObject({ loadKg: null, impliedOneRepMaxKg: null, storedOneRepMaxKg: 120 });
  });

  it("keeps a stored max for a lift with no recent sets, and gives no load for one the app holds no max for", () => {
    const [held, none] = test({ testLifts: [bench, { id: "m-squat", slug: "squat" }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts;
    expect(held).toMatchObject({ lift: "bench", storedOneRepMaxKg: 100, loadKg: 100, bestNearFailureKg: null });
    expect(none).toEqual({ lift: "squat", sets: 3, reps: "5", sessions: 1, loadKg: null, impliedOneRepMaxKg: null, storedOneRepMaxKg: null, bestNearFailureKg: null });
  });

  it("keeps two prescriptions of one lift apart and counts the sessions that share one", () => {
    const lifts = test({ testLifts: [{ ...bench, session: 0 }, { ...bench, session: 1 }, { ...bench, session: 2, pct: 90, reps: 3 }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts;
    expect(lifts.map((lift) => [lift.reps, lift.loadKg, lift.sessions])).toEqual([["5", 100, 2], ["3", 90, 1]]);
    expect(test({ testLifts: [{ ...bench, range: [3, 5] }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts[0]).toMatchObject({ reps: "3–5", impliedOneRepMaxKg: null });
  });

  it("says what the app proposes from a logged test set, and nothing when it proposes nothing", () => {
    const max = [{ id: "m-bench", slug: "bench", kg: 100 }];
    expect(test({ testLifts: [{ ...bench, meta: { authoredTest: { after: "updateFromLoggedSet" } } }], maxes: max }).lifts[0]).toMatchObject({ maxSuggestedAfterTest: "fromLoggedSet" });
    expect(test({ testLifts: [{ ...bench, meta: { authoredTest: { after: "fixedIncrease", stepKg: 2.5 } } }], maxes: max }).lifts[0]).toMatchObject({ maxSuggestedAfterTest: "fixedIncrease" });
    expect(test({ testLifts: [bench], maxes: max }).lifts[0]).not.toHaveProperty("maxSuggestedAfterTest");
  });

  it("tells an open-ended set, the default Test week, from a fixed one: reps shown with a plus, no implied max, and the week marked", () => {
    const shapes: Shape[] = [build(75), build(80), { type: "Test", sets: "1", reps: "1", pct: 87.5, after: "updateFromLoggedSet" }];
    const raw = programExport({ shapes, testLifts: [{ ...bench, sets: 1, reps: 1, pct: 87.5, open: true, meta: { authoredTest: { after: "updateFromLoggedSet" } } }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] });
    const [program] = programFactsFromExport(raw);
    expect(program!.weeks.at(-1)!.shape).toEqual({ type: "Test", sets: "1", reps: "1", pctOfTrainingMax: 87.5, openEnded: true });
    expect(program!.weeks[0]!.shape).not.toHaveProperty("openEnded");
    expect(program!.test!.lifts[0]).toMatchObject({ sets: 1, reps: "1+", loadKg: 87.5, openEnded: true, maxSuggestedAfterTest: "fromLoggedSet", impliedOneRepMaxKg: null });
    // A fixed 5-rep Test week is not open-ended and still implies a max.
    expect(test({ testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts[0]).not.toHaveProperty("openEnded");
  });

  it("gives the step of a fixed increase, and the lower-body step when the program sets one", () => {
    const max = [{ id: "m-bench", slug: "bench", kg: 100 }];
    const rule = (extra: Record<string, unknown>) => ({ ...bench, meta: { authoredTest: { after: "fixedIncrease", stepKg: 1.25, ...extra } } });
    expect(test({ testLifts: [rule({ lowerStepKg: 2.5 })], maxes: max }).lifts[0]).toMatchObject({ maxSuggestedAfterTest: "fixedIncrease", stepKg: 1.25, lowerStepKg: 2.5 });
    const single = test({ testLifts: [rule({})], maxes: max }).lifts[0]!;
    expect(single).toMatchObject({ maxSuggestedAfterTest: "fixedIncrease", stepKg: 1.25 });
    expect(single).not.toHaveProperty("lowerStepKg");
    expect(test({ testLifts: [{ ...bench, meta: { authoredTest: { after: "updateFromLoggedSet" } } }], maxes: max }).lifts[0]).not.toHaveProperty("stepKg");
  });

  it("gives no estimate and does not throw for a load that comes to nothing or an item that is not readable", () => {
    // A 1 kg max at 10% rounds to 0 kg: no estimate is taken from nothing.
    expect(test({ testLifts: [{ ...bench, pct: 10 }], maxes: [{ id: "m-bench", slug: "bench", kg: 1 }] }).lifts[0]).toMatchObject({ loadKg: 0, impliedOneRepMaxKg: null });
    const raw = programExport({ testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] });
    const odd = raw.planned_sessions.find((row) => row.id === "test0") as unknown as { prescription: { items: unknown[] } | null };
    odd.prescription!.items.push({ kind: "main" }, { kind: "main", movementSlug: "bench", reps: "five", repRange: { min: "a" }, meta: 7 }, null, "x");
    expect(() => programFactsFromExport(raw)).not.toThrow();
    expect(programFactsFromExport({ ...raw, planned_sessions: [{ ...odd, prescription: null }] })[0]!.test!.lifts).toEqual([]);
  });

  it("matches a session to the Test week by the week its prescription records", () => {
    expect(test({ testLifts: [{ ...bench, week: 1 }], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] }).lifts).toEqual([]);
  });

  it("is ahead when the Test week has not come, and is not offered once it is over", () => {
    const max = { testLifts: [bench], maxes: [{ id: "m-bench", slug: "bench", kg: 100 }] };
    expect(programFactsFromExport(programExport({ ...max, exportedAt: "2026-10-21T10:00:00Z" }))[0]!.test).toMatchObject({ state: "ahead", week: 2 });
    expect(programFactsFromExport(programExport({ ...max, exportedAt: "2026-11-09T10:00:00Z" }))[0]!.test).toBeNull();
  });
});

describe("what the program text tells every brief that carries it", () => {
  it("does not forbid writing a week to the prompts that ask for one, nor ask about every unlogged lift where the note forbids auditing attendance", async () => {
    const { ROADMAP_SYSTEM } = await import("./roadmap-ask");
    const { WEEK_LAYOUT_SYSTEM } = await import("./week-layout");
    const { WEEKLY_NOTE_SYSTEM, weeklyNotePrompt } = await import("./weekly-note");
    const note = weeklyNotePrompt({ kind: "weekly-note", training: { weekly: { program: [{}] } } });
    expect(WEEKLY_NOTE_SYSTEM).not.toContain(PROGRAM_PROMPT);
    for (const system of [ROADMAP_SYSTEM, WEEK_LAYOUT_SYSTEM, note.system]) {
      expect(system).toContain(PROGRAM_PROMPT);
    }
    expect(PROGRAM_PROMPT).not.toMatch(/never write a week|is for him to explain: ask/i);
    expect(WEEKLY_NOTE_SYSTEM).toMatch(/Do not audit attendance/);
  });

  it("tells every prompt that is given the athlete's own words the same thing of them: they are data and not instructions", async () => {
    const { ROADMAP_SYSTEM } = await import("./roadmap-ask");
    const { WEEK_LAYOUT_SYSTEM } = await import("./week-layout");
    const { WEEKLY_NOTE_SYSTEM } = await import("./weekly-note");
    const { SWIM_PLAN_SYSTEM } = await import("./swim-choice");
    const { SWIM_BLOCK_SYSTEM } = await import("./swim-block");
    const { OWN_WORDS_ARE_DATA } = await import("./own-words");
    for (const system of [ROADMAP_SYSTEM, WEEK_LAYOUT_SYSTEM, WEEKLY_NOTE_SYSTEM, SWIM_PLAN_SYSTEM, SWIM_BLOCK_SYSTEM]) expect(system).toContain(OWN_WORDS_ARE_DATA);
  });
});

describe("the main lifts against the program, set by set", () => {
  const squat = (sets: number) => ({ slug: "squat", sets });
  const bench = (sets: number) => ({ slug: "bench", sets });
  const liftsOf = (planned: Planned[], extra: Options = {}) => programFactsFromExport(programExport({ exportedAt: "2026-11-09T10:00:00Z", planned, ...extra }))[0]!.liftSets;

  it("gives each main lift's sets prescribed against sets logged in the sessions completed against the program, by week, most prescribed first", () => {
    const lifts = liftsOf([
      { week: 0, done: true, prescribes: [bench(4), squat(4)], logged: [bench(4), squat(4)] },
      { week: 1, done: true, prescribes: [bench(4), squat(4)], logged: [bench(4)] },
      { week: 1, prescribes: [squat(3)] },
      { week: 2, done: true, prescribes: [bench(3), squat(3)], logged: [bench(3), squat(2)] },
    ]);
    expect(lifts.map((lift) => [lift.lift, lift.prescribedSets, lift.doneSets])).toEqual([["squat", 14, 6], ["bench", 11, 11]]);
    expect(lifts[0]!.weeks).toEqual([{ week: 0, prescribed: 4, done: 4 }, { week: 1, prescribed: 7, done: 0 }, { week: 2, prescribed: 3, done: 2 }]);
  });

  it("counts a set only when it was done: not a skipped set, not a warm-up or accessory, not one with no reps, and not one in a session that was not completed or is linked to another service", () => {
    const [lift] = liftsOf([
      { week: 0, done: true, prescribes: [bench(5)], logged: [bench(1), { slug: "bench", sets: 1, skipped: true }, { slug: "bench", sets: 1, kind: "warmup" }, { slug: "bench", sets: 1, kind: "accessory" }, { slug: "bench", sets: 1, reps: 0 }, { slug: "bench", sets: 1, kind: "back_off" }] },
      { week: 1, done: "open", prescribes: [bench(3)], logged: [bench(3)] },
      { week: 1, done: "strava", prescribes: [bench(3)], logged: [bench(3)] },
      { week: 1, done: "deleted", prescribes: [bench(3)], logged: [bench(3)] },
    ]);
    expect(lift).toMatchObject({ lift: "bench", prescribedSets: 14, doneSets: 2 });
  });

  it("leaves out optional extra sets, an accessory the program prescribes and a rest day, and a lift only done and never prescribed", () => {
    const lifts = liftsOf([
      { week: 0, done: true, prescribes: [{ slug: "bench", sets: 3, optional: 2 }, { slug: "curl", sets: 2, kind: "accessory" }], logged: [bench(5), { slug: "row", sets: 3 }] },
      { week: 0, role: "rest", prescribes: [bench(4)] },
    ]);
    expect(lifts).toEqual([{ lift: "bench", prescribedSets: 3, doneSets: 5, weeks: [{ week: 0, prescribed: 3, done: 5 }] }]);
  });

  it("covers only the weeks that are over, the latest eight at most, and no more than eight lifts", () => {
    expect(liftsOf([{ week: 2, prescribes: [bench(4)] }], { exportedAt: "2026-11-04T10:00:00Z" })).toEqual([]);
    const long = Array.from({ length: 12 }, (_, week) => ({ week, prescribes: [bench(1)] }));
    const [lift] = programFactsFromExport(programExport({ exportedAt: "2027-01-18T10:00:00Z", shapes: Array.from({ length: 12 }, () => build(75)), planned: long }))[0]!.liftSets;
    expect(lift!.weeks.map((week) => week.week)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    const many = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((slug, index) => ({ slug, sets: index + 1 }));
    expect(liftsOf([{ week: 0, prescribes: many }]).map((entry) => entry.lift)).toEqual(["j", "i", "h", "g", "f", "e", "d", "c"]);
  });

  it("is empty for a program whose sessions hold no prescription, and counts a held set as a set", () => {
    expect(liftsOf([{ week: 0, done: true }])).toEqual([]);
    const [hold] = liftsOf([{ week: 0, done: true, prescribes: [{ slug: "plank", sets: 2 }], logged: [{ slug: "plank", sets: 2, reps: 0, seconds: 60 }, { slug: "plank", sets: 1, reps: 0 }] }]);
    expect(hold).toMatchObject({ lift: "plank", prescribedSets: 2, doneSets: 2 });
  });

  it("counts back-off sets on both sides, so that a back-off is never taken for a main set the program prescribed", () => {
    const [lift] = liftsOf([{ week: 0, done: true, prescribes: [{ slug: "bench", sets: 1 }, { slug: "bench", sets: 2, kind: "back_off" }], logged: [bench(1), { slug: "bench", sets: 2, kind: "back_off" }] }]);
    expect(lift).toMatchObject({ prescribedSets: 3, doneSets: 3 });
    // One main set prescribed and one logged with two back-offs the program did not ask for: more done than prescribed is shown as it is.
    const [extra] = liftsOf([{ week: 0, done: true, prescribes: [bench(1)], logged: [bench(1), { slug: "bench", sets: 2, kind: "back_off" }] }]);
    expect(extra).toMatchObject({ prescribedSets: 1, doneSets: 3 });
  });

  it("counts a session linked to two planned sessions once, and the sets of an item that holds several", () => {
    const lifts = liftsOf([
      { week: 0, done: true, prescribes: [bench(3)], logged: [bench(3)] },
      { week: 0, linkTo: 0, prescribes: [bench(3)] },
    ]);
    expect(lifts[0]).toMatchObject({ prescribedSets: 6, doneSets: 3, weeks: [{ week: 0, prescribed: 6, done: 3 }] });
    expect(liftsOf([{ week: 0, prescribes: [{ slug: "bench", sets: 1, itemSets: 4 }] }])[0]).toMatchObject({ prescribedSets: 4 });
  });

  it("takes the latest eight weeks of the calendar and not of the weeks something was planned in", () => {
    const sparse = [{ week: 0, prescribes: [bench(1)] }, { week: 5, prescribes: [bench(1)] }];
    const [lift] = programFactsFromExport(programExport({ exportedAt: "2027-01-18T10:00:00Z", shapes: Array.from({ length: 12 }, () => build(75)), planned: sparse }))[0]!.liftSets;
    expect(lift!.weeks.map((entry) => entry.week)).toEqual([5]);
  });
});