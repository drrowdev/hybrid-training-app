import { describe, expect, it, vi } from "vitest";
import { fakeClient } from "./fake-client";
import { weekWriter } from "./week-writer";
import { coachStore } from "./coach-store";
import { replyStore } from "./reply-store";
import { applyRequest } from "./reply-request";
import { intake, roadmap } from "./reply-fixtures";
import { headOf } from "./accepted-roadmap";
import { weekBasisOf } from "./week-layout";
import { matchWatch, plannedCardioOf, type PlannedRow } from "./watch-match";
import { weekToRows, type RecordedSession } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";
import { daysPerWeekOf, notAddedOf, planWeekRemoval, planWeekWrite, writtenBy, type StoredWeekRow, type WriteBlock } from "./week-write";

const catalog = seedCatalog();
const lift: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 }];
const other: CoachPart[] = [{ kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" }];
const made = (title: string, parts?: CoachPart[], extra: Partial<LayoutSession> = {}): LayoutSession => ({ modality: parts ? "strength" : "run", title, minutes: 45, intensity: "moderate", ...(parts ? { parts } : { steps: ["40 min easy"] }), ...extra });
const week = (days: Partial<WeekLayout["days"]>, weekStart = "2027-01-18"): WeekLayout => ({
  weekStart, reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [], ...days },
});
const FIRST = "2027-01-18";
const block = (over: Partial<WriteBlock> = {}): WriteBlock => ({ id: "block-1", startedOn: FIRST, weeks: 1, ...over });

/** What the database holds of a week already written: the rows the layout makes, with the columns the athlete's own use of them sets. */
const stored = (layout: WeekLayout, weekIndex: number, today: string, over: (title: string) => Partial<StoredWeekRow> = () => ({})): StoredWeekRow[] =>
  weekToRows(layout, { today, catalog, weekIndex }).rows.map((row, index) => ({
    id: `row-${weekIndex}-${index}`, week_index: row.week_index, day_index: row.day_index, slot: row.slot, role: row.role, prescription: row.prescription,
    completed_session_id: null, skipped_at: null, planned_at: null, notes: null, ...over(row.title),
  }));

const decide = (input: Partial<Parameters<typeof planWeekWrite>[0]> & { layout: WeekLayout }) =>
  planWeekWrite({ block: null, existing: [], today: "2027-01-17", catalog, ...input });
const planOf = (decision: ReturnType<typeof planWeekWrite>) => {
  if (decision.status !== "plan") throw new Error(`not a plan: ${decision.status}`);
  return decision.plan;
};

it.each(["watch", "app", "paired"])("DC-K4: confirm a second run after logging today's run since the draft (%s)", async (source) => {
  const user = "owner";
  const { client } = fakeClient();
  const store = coachStore(client, user);
  const replies = replyStore(client, client, user);
  // Both logged runs and the deliberately additional 30-minute run fit exactly.
  await store.saveState({ shared: true, intake: { ...intake, availability: { maxWeeklyMinutes: 80, provenance: "reported" } }, roadmap });
  const layout = week({ Mon: [{ title: "Easy run", modality: "run", intensity: "easy", minutes: 30,
    parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 1800 }] }] }] });
  const { proposalId } = await replies.keepWeek({ layout, basis: weekBasisOf(headOf(roadmap.roadmap)), detail: true, warnings: [], costUsd: 0 });
  const own = fakeClient({
    engine_override_events: [], limitations: [], training_blocks: [],
    movements: [{ user_id: null, id: "run", slug: "run-easy-z2", display_name: "Run", pattern: "cardio", metadata: { modality: "run" } }],
  }).client;
  const at = "2027-01-17T23:05:00Z"; // Monday in Helsinki.
  const raw = { exported_at: `${FIRST}T16:00:00Z`, profile: { timezone: "Europe/Helsinki" },
    sessions: source === "watch" ? [] : [{ id: "logged", performed_at: at, completed_at: `${FIRST}T00:00:00Z`, duration_min: 35 }],
    cardio_logs: [{ session_id: "logged", modality: "run", duration_sec: 2100 }],
    garmin_activities: source === "app" ? [] : [{ garmin_activity_id: 51, sport: "running", started_at: at, duration_s: 2100 }] };
  const revision = "a".repeat(32);
  const entries = source === "watch" ? [] : [{ date: FIRST, id: "logged", programId: null, source: "session", title: "Workout", state: "completed" }];
  const commit = vi.fn();
  Object.assign(own, { rpc: async (name: string, args: unknown) => {
    if (name === "independent_programs_ready") return { data: true, error: null };
    if (name === "training_schedule_snapshot") return { data: { revision, entries }, error: null };
    if (name !== "independent_program_schedule_commit") throw new Error(name);
    commit(args);
    return { data: {}, error: null };
  } });
  const writer = weekWriter(own, user);
  const deps = { store, replies, today: FIRST, weeks: { ...writer, write: (args: Parameters<typeof writer.write>[0]) =>
    writer.write({ ...args, now: new Date(raw.exported_at) }) }, readExport: async () => ({ ok: true as const, payload: raw }) };
  const apply = (token?: unknown) => applyRequest(deps, { proposalId, ...(token !== undefined && { confirm: { acceptOverlap: true, revision: token } }) });
  const first = await apply();
  expect(first.body).toMatchObject({ kind: "review", overlaps: [{ date: FIRST, title: expect.stringContaining("35") }] });
  expect((await replies.weekProposal(proposalId))?.status).toBe("pending");
  expect(commit).not.toHaveBeenCalled();
  // A new watch activity does not change the database's schedule revision.
  raw.garmin_activities.push({ garmin_activity_id: 52, sport: "running", started_at: `${FIRST}T13:00:00Z`, duration_s: 900 });
  const changed = await apply(first.body.revision);
  expect(changed.body.kind).toBe("review");
  expect(changed.body.overlaps).toHaveLength(2);
  expect(changed.body.revision).not.toBe(first.body.revision);
  expect(commit).not.toHaveBeenCalled();
  raw.garmin_activities.reverse();
  expect((await apply(changed.body.revision)).body.kind).toBe("applied");
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith(expect.objectContaining({ p_expected_revision: revision }));
  const inserted: PlannedRow = commit.mock.calls[0]![0].p_args.p_planned_sessions[0];
  const planned = plannedCardioOf({ ...inserted, id: "added", planned_at: null }, { startedOn: FIRST }, raw.profile.timezone)!;
  const match = () => matchWatch({ planned: [planned], raw, linked: new Set(), rejected: new Set() });
  expect(match()).toEqual([]);
  raw.exported_at = `${FIRST}T20:00:00Z`;
  // The second run can be the same length as the first, even across devices.
  raw.garmin_activities.push({ garmin_activity_id: 53, sport: "running", started_at: `${FIRST}T18:00:00Z`, duration_s: 2100 });
  expect(match()).toMatchObject([{ by: { source: "activity", activityId: 53 } }]);
});

it("preflights replacement and a linked swim overlap before either write, and rechecks unrelated changes", async () => {
  const user = "owner";
  const id = "387f7ad7-1e90-4aa0-8113-029354154bee";
  const { client } = fakeClient({
    engine_override_events: [], limitations: [],
    training_blocks: [{ user_id: user, status: "active", id, program_kind: "hybrid", notes: "Current", started_on: FIRST, weeks: 4, program_id: "other" }],
    movements: [{ user_id: null, id: "press", slug: "leg-press-45", display_name: "Press", pattern: "squat", metadata: null }],
  });
  const snapshot = { revision: "a".repeat(32), entries: [] as import("@hta/domain").TrainingCommitment[] };
  const commit = vi.fn();
  Object.assign(client, { rpc: async (name: string, args: unknown) => {
    if (name === "independent_programs_ready") return { data: true, error: null };
    if (name === "training_schedule_snapshot") return { data: snapshot, error: null };
    if (name !== "independent_program_schedule_commit") throw new Error(name);
    commit(args);
    return { data: {}, error: null };
  } });
  const writer = weekWriter(client, user);
  const args = { proposalId: "week", today: FIRST, layout: week({ Mon: [made("Press", other), { modality: "swim", title: "Pool", minutes: 30, intensity: "easy", held: true, setBy: "swim_plan" }] }) };
  expect(await writer.preflight!(args)).toMatchObject({ status: "review", replacesBlockId: id, overlaps: [{ date: FIRST, title: "Pool" }] });
  const confirm = { replaceBlockId: id, acceptOverlap: true, revision: snapshot.revision };
  const ready = await writer.preflight!({ ...args, confirm });
  if (ready.status !== "ready") throw new Error(ready.status);
  expect(commit).not.toHaveBeenCalled();
  snapshot.revision = "b".repeat(32);
  snapshot.entries.push({ date: FIRST, title: "Pool", id: "swim", source: "swim", state: "scheduled", programId: "pool" },
    { date: FIRST, title: "Extra", id: "run", source: "session", state: "scheduled", programId: null });
  const confirmed = { ...args, confirm, reviewed: ready.reviewed };
  expect(await writer.write(confirmed)).toMatchObject({ status: "review" });
  expect(commit).not.toHaveBeenCalled();
  snapshot.entries.pop();
  expect(await writer.write(confirmed)).toMatchObject({ status: "written", added: [{ date: FIRST, title: "Press" }] });
  expect(commit).toHaveBeenCalledWith(expect.objectContaining({ p_expected_revision: snapshot.revision, p_accept_overlap: true }));
});

describe("what accepting a week does to the coach's program", () => {
  it("starts the program with the first week accepted, on that week's Monday", () => {
    const plan = planOf(decide({ layout: week({ Mon: [made("Full body", lift)], Wed: [made("Run", undefined)], Thu: [made("Lift", other), made("Second", lift)] }) }));
    expect(plan).toMatchObject({ mode: "create", startedOn: FIRST, weekIndex: 0, weeks: 1, kept: 0, trainingDays: [0, 3], twoADay: true });
    expect(plan.insertions.map((row) => [row.title, row.week_index, row.slot])).toEqual([["Full body", 0, "single"], ["Lift", 0, "am"], ["Second", 0, "pm"]]);
    expect(plan.deletions).toEqual([]);
    expect(plan.skipped.map((entry) => [entry.title, entry.reason])).toEqual([["Run", "no_parts"]]);
  });

  it("adds a later week to the program in its own week, counted from the Monday the program starts, and extends the program to hold it", () => {
    const plan = planOf(decide({ layout: week({ Tue: [made("Lift", lift)] }, "2027-02-01"), block: block(), existing: stored(week({ Mon: [made("Full body", lift)] }), 0, "2027-01-17"), today: "2027-01-25" }));
    expect(plan).toMatchObject({ mode: "update", weekIndex: 2, weeks: 3, kept: 0, trainingDays: [0, 1], twoADay: false });
    expect(plan.insertions.map((row) => [row.week_index, row.day_index, row.ref])).toEqual([[2, 1, "coach:2027-02-01:Tue:single"]]);
    expect(plan.deletions).toEqual([]);
  });

  it("does not shorten a program that is longer than the week it adds to", () => {
    expect(planOf(decide({ layout: week({ Tue: [made("Lift", lift)] }, "2027-01-25"), block: block({ weeks: 6 }), today: "2027-01-25" })).weeks).toBe(6);
  });

  it("does not write a week from before the program began, which has no week of its own in it", () => {
    expect(decide({ layout: week({ Mon: [made("Full body", lift)] }, "2027-01-11"), block: block() })).toEqual({ status: "before_start", skipped: [] });
  });

  it("writes nothing, and starts no program, for a week with nothing the app can run", () => {
    expect(decide({ layout: week({ Mon: [made("Run", undefined)], Tue: [made("Ride", undefined, { modality: "bike" })] }) })).toMatchObject({ status: "nothing" });
  });

  describe("accepting a week again", () => {
    const before = week({ Mon: [made("Full body", lift)], Wed: [made("Upper", lift)], Fri: [made("Lower", other)] });
    const again = week({ Mon: [made("Full body", lift)], Wed: [made("Upper, changed", other)], Sat: [made("Added", lift)] });

    it("replaces the sessions the athlete has not touched and keeps the ones they have, once, from today on (DC-K4: the athlete's own change is not overruled)", () => {
      const rows = stored(before, 0, "2027-01-17", (title) => (title === "Upper" ? { completed_session_id: "session-1" } : {}));
      const plan = planOf(decide({ layout: again, block: block(), existing: rows, today: "2027-01-18" }));
      // Monday is today and untouched, so it follows the layout; Wednesday was started and stays; Friday is not in the layout any more.
      expect(plan.deletions.map((row) => row.id)).toEqual(["row-0-0", "row-0-2"]);
      expect(plan.insertions.map((row) => row.title)).toEqual(["Full body", "Added"]);
      expect(notAddedOf(plan.skipped)).toEqual([{ modality: "strength", count: 1 }]);
      expect(plan.kept).toBe(1);
      // The training days are those the program has once the week is in it: Friday's session is gone with its row.
      expect(plan.trainingDays).toEqual([0, 2, 5]);
    });

    it("keeps each way the athlete has made a session their own: skipped, moved to a time, written on, or changed", () => {
      const own: ((title: string) => Partial<StoredWeekRow>)[] = [
        () => ({ skipped_at: "2027-01-18T07:00:00Z" }), () => ({ planned_at: "2027-01-19T07:00:00Z" }), () => ({ notes: "Felt heavy" }),
        () => ({ prescription: { ...stored(before, 0, "2027-01-17")[0]!.prescription, userEdited: true } }),
      ];
      for (const mark of own) {
        const plan = planOf(decide({ layout: again, block: block(), existing: stored(before, 0, "2027-01-17", (title) => (title === "Full body" ? mark(title) : {})), today: "2027-01-17" }));
        expect(plan.deletions.map((row) => row.id)).not.toContain("row-0-0");
        expect(plan.insertions.map((row) => row.title)).not.toContain("Full body");
      }
      // Varying one input: the same session, untouched, follows the layout.
      const untouched = planOf(decide({ layout: again, block: block(), existing: stored(before, 0, "2027-01-17"), today: "2027-01-17" }));
      expect(untouched.deletions.map((row) => row.id)).toContain("row-0-0");
    });

    it("does not touch a day that has gone, or a week other than this one", () => {
      const rows = [...stored(before, 0, "2027-01-17"), ...stored(week({ Tue: [made("Next week", lift)] }, "2027-01-25"), 1, "2027-01-17")];
      const plan = planOf(decide({ layout: again, block: block({ weeks: 2 }), existing: rows, today: "2027-01-20" }));
      // Monday has gone and stays; Wednesday is today and Friday is ahead, and both follow the layout.
      expect(plan.deletions.map((row) => row.id)).toEqual(["row-0-1", "row-0-2"]);
      expect(plan.deletions.every((row) => row.week_index === 0)).toBe(true);
      expect(plan.insertions.map((row) => row.title)).toEqual(["Upper, changed", "Added"]);
      expect(plan.kept).toBe(1);
    });

    it("writes nothing when everything it would write is already there and is the athlete's", () => {
      expect(decide({ layout: before, block: block(), existing: stored(before, 0, "2027-01-17"), today: "2027-01-17" })).toMatchObject({ status: "plan" });
      const marked = stored(before, 0, "2027-01-17", () => ({ planned_at: "2027-01-19T07:00:00Z" }));
      expect(decide({ layout: before, block: block(), existing: marked, today: "2027-01-17" })).toMatchObject({ status: "nothing" });
    });
  });
});

describe("recording the days gone by when a week is accepted part-way through", () => {
  const cardioSlug = (kind: "run" | "bike" | "row") => catalog.find((entry) => entry.modality === kind)?.slug;
  const done: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", sets: 3, reps: 5, load: "90 kg" }];
  const monday: RecordedSession = { kind: "strength", date: "2027-01-18", modality: "strength", minutes: 60, title: "Upper", parts: done, sessionId: "session-1" };
  const tuesday: RecordedSession = { kind: "cardio", date: "2027-01-19", modality: "run", minutes: 43, title: "Running" };
  const layout = week({ Thu: [made("Lift", lift)] });
  const TODAY = "2027-01-20";

  it("writes what was done on the days that have gone beside what is ahead, and links the strength session that was done to its row", () => {
    const plan = planOf(decide({ layout, today: TODAY, recorded: [monday, tuesday], cardioSlug }));
    expect(plan.insertions.map((row) => [row.date, row.title])).toEqual([["2027-01-21", "Lift"], ["2027-01-18", "Upper"], ["2027-01-19", "Running"]]);
    expect(plan.insertions.filter((row) => row.linkSessionId !== undefined).map((row) => [row.title, row.linkSessionId])).toEqual([["Upper", "session-1"]]);
    expect(plan.deletions).toEqual([]);
    expect(plan.trainingDays).toEqual([0, 1, 3]);
  });

  it("writes a week with nothing ahead that the app can run when there is something done to record, and writes nothing when there is not", () => {
    const empty = week({});
    expect(planOf(decide({ layout: empty, today: TODAY, recorded: [tuesday], cardioSlug })).insertions.map((row) => row.title)).toEqual(["Running"]);
    expect(decide({ layout: empty, today: TODAY, recorded: [tuesday] })).toMatchObject({ status: "nothing" });
    expect(decide({ layout: empty, today: TODAY, cardioSlug })).toMatchObject({ status: "nothing" });
  });

  it("records a day once: accepting the week again adds the day that was not recorded and leaves the one that was, and never removes a recorded row", () => {
    const first = planOf(decide({ layout, today: TODAY, recorded: [monday], cardioSlug }));
    const rows: StoredWeekRow[] = first.insertions.map((row, index) => ({
      id: `row-${index}`, week_index: row.week_index, day_index: row.day_index, slot: row.slot, role: row.role, prescription: row.prescription,
      completed_session_id: row.linkSessionId ?? null, skipped_at: null, planned_at: null, notes: null,
    }));
    const again = planOf(decide({ layout, block: block(), existing: rows, today: TODAY, recorded: [monday, tuesday], cardioSlug }));
    expect(again.insertions.map((row) => [row.date, row.title])).toEqual([["2027-01-21", "Lift"], ["2027-01-19", "Running"]]);
    expect(again.deletions.map((row) => row.id)).toEqual(["row-0"]);
    expect(again.deletions.every((row) => row.day_index === 3)).toBe(true);
  });

  it("does not record a session on a day that already has one in the program (DC-K4: what the athlete or an earlier week put there stays)", () => {
    const planned = stored(week({ Mon: [made("Planned lift", lift)] }), 0, "2027-01-17");
    const plan = planOf(decide({ layout, block: block(), existing: planned, today: TODAY, recorded: [monday, tuesday], cardioSlug }));
    expect(plan.insertions.map((row) => row.title)).toEqual(["Lift", "Running"]);
    expect(plan.deletions).toEqual([]);
  });

  it("writes today's session once, as a session to come, and not again as a day gone by", () => {
    const plan = planOf(decide({ layout: week({ Wed: [made("Lift", lift)], Thu: [made("Upper", other)] }), today: "2027-01-20", recorded: [monday], cardioSlug }));
    expect(plan.insertions.map((row) => [row.date, row.title])).toEqual([["2027-01-20", "Lift"], ["2027-01-21", "Upper"], ["2027-01-18", "Upper"]]);
  });

  it("holds a place for a run another app sets on a day ahead, and only when a movement is given for it", () => {
    const set = week({ Fri: [made("Runna run", undefined, { held: true })] });
    const first = planOf(decide({ layout: set, today: TODAY, cardioSlug }));
    expect(first.insertions.map((row) => [row.date, row.title, row.role])).toEqual([["2027-01-22", "Runna run", "cardio"]]);
    expect(first.skipped).toEqual([]);
    expect(decide({ layout: set, today: TODAY })).toMatchObject({ status: "nothing" });
  });
});

describe("what of a week is not in the plan", () => {
  it("says nothing of training days a week for a single day, which the database does not take", () => {
    expect(daysPerWeekOf([3])).toBeNull();
    expect(daysPerWeekOf([])).toBeNull();
    expect(daysPerWeekOf([1, 3])).toBe(2);
    expect(daysPerWeekOf([0, 1, 2, 3, 4, 5, 6])).toBe(7);
  });

  it("counts the sessions left out by kind, and not the days that had gone, which were never on offer", () => {
    const { skipped } = weekToRows(week({
      Mon: [made("Run", undefined)], Tue: [made("Run two", undefined), made("Swim", undefined, { modality: "swim" })], Wed: [made("Ride", undefined, { modality: "bike" }), made("Runna", undefined, { held: true })], Thu: [made("Lift", lift)],
    }), { today: "2027-01-19", catalog, weekIndex: 0 });
    expect(notAddedOf(skipped)).toEqual([{ modality: "bike", count: 1 }, { modality: "run", count: 2 }, { modality: "swim", count: 1 }]);
  });
});

describe("what taking an accepted week back out of the plan does (DC-K4: what the athlete has touched stays)", () => {
  const layout = week({ Mon: [made("Full body", lift)], Wed: [made("Upper", lift)], Fri: [made("Lower", other)] });
  const by = (proposalId: string, weekIndex = 0, over: (title: string) => Partial<StoredWeekRow> = () => ({})): StoredWeekRow[] =>
    weekToRows(layout, { today: "2027-01-17", catalog, weekIndex, proposalId }).rows.map((row, index) => ({
      id: `${proposalId}-${weekIndex}-${index}`, week_index: row.week_index, day_index: row.day_index, slot: row.slot, role: row.role, prescription: row.prescription,
      completed_session_id: null, skipped_at: null, planned_at: null, notes: null, ...over(row.title),
    }));
  const planOf = (decision: ReturnType<typeof planWeekRemoval>) => {
    if (decision.status !== "plan") throw new Error(`not a plan: ${decision.status}`);
    return decision.plan;
  };

  it("reads which accepted layout wrote a session, and nothing of one that carries no layout or comes from another program", () => {
    expect(writtenBy(by("p1")[0]!.prescription)).toBe("p1");
    expect(writtenBy(stored(layout, 0, "2027-01-17")[0]!.prescription)).toBeNull();
    for (const meta of [undefined, {}, { coachSession: null }, { coachSession: "p1" }, { coachSession: { proposalId: 7 } }]) {
      expect(writtenBy({ items: [], ...(meta ? { meta } : {}) } as never), JSON.stringify(meta)).toBeNull();
    }
  });

  it("takes out every session that acceptance wrote and that is still as it was written, and leaves the program with the days of what is left", () => {
    const own = by("p1");
    const plan = planOf(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing: own }));
    expect(plan.deletions.map((row) => row.id)).toEqual(own.map((row) => row.id));
    expect(plan).toMatchObject({ kept: 0, trainingDays: [], twoADay: false });
  });

  it("leaves what the athlete has started, moved, skipped, written on or changed, and says how much that is", () => {
    const touchedBy: Record<string, Partial<StoredWeekRow>> = { Full: { completed_session_id: "s1" }, Upper: { skipped_at: "2027-01-20T00:00:00Z" }, Lower: { notes: "  knee  " } };
    for (const [title, over] of Object.entries(touchedBy)) {
      const existing = by("p1", 0, (row) => (row.startsWith(title) ? over : {}));
      const plan = planOf(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing }));
      expect(plan.kept).toBe(1);
      expect(plan.deletions).toHaveLength(2);
      expect(plan.trainingDays).toHaveLength(1);
    }
    const moved = by("p1", 0, (title) => (title === "Upper" ? { planned_at: "2027-01-21T00:00:00Z" } : {}));
    expect(planOf(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing: moved })).kept).toBe(1);
  });

  it("does not take the week back when all that is left of it is the athlete's, and says nothing was written when none of its sessions is there", () => {
    const all = by("p1", 0, () => ({ completed_session_id: "s1" }));
    expect(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing: all })).toEqual({ status: "touched" });
    expect(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing: [] })).toEqual({ status: "nothing" });
  });

  it("takes out only what that layout wrote, in its own week: another layout of the week, the athlete's own sessions and another week stay", () => {
    const own = by("p1");
    const earlier = by("p0").map((row) => ({ ...row, slot: "pm", day_index: row.day_index + 1 }));
    const theirs = stored(week({ Sat: [made("Own lift", other)] }), 0, "2027-01-17");
    const later = by("p1", 1);
    const plan = planOf(planWeekRemoval({ proposalId: "p1", weekIndex: 0, existing: [...own, ...earlier, ...theirs, ...later] }));
    expect(plan.deletions.map((row) => row.id)).toEqual(own.map((row) => row.id));
    expect(plan.trainingDays).toEqual([...new Set([...earlier, ...theirs, ...later].map((row) => row.day_index))].sort((a, b) => a - b));
    expect(plan.twoADay).toBe(true);
    expect(planWeekRemoval({ proposalId: "p1", weekIndex: 1, existing: [...own, ...later] })).toMatchObject({ status: "plan", plan: { deletions: later } });
    expect(planWeekRemoval({ proposalId: "p2", weekIndex: 0, existing: [...own, ...later] })).toEqual({ status: "nothing" });
  });
});
