import { describe, expect, it, vi } from "vitest";
import { planTheWeek } from "@/components/coach/coach-view";
import { parseSwimCourseFile } from "@/lib/swim/course-file";
import { planPrivateSwimCourse } from "@/lib/swim/course-planning";
import { parseSetupForm } from "@/lib/swim/forms";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { weekToRows, type CoachProgramRow } from "./coach-program";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { ownerDeps } from "./owner-fixtures";
import { coachPageOf } from "./page-model";
import type { CoachResult } from "./provider";
import { basisOf } from "./reply";
import { intake, raw, roadmapFor } from "./reply-fixtures";
import { applyRequest } from "./reply-request";
import { replyStore } from "./reply-store";
import { runScheduledNote } from "./scheduled-note";
import { runScheduledWeek } from "./scheduled-week";
import { seedCatalog } from "./seed-catalog";
import { SWIM_BLOCK_SYSTEM } from "./swim-block";
import { SWIM_PLAN_SYSTEM } from "./swim-choice";
import { swimPlanRows } from "./swim-plan-fixtures";
import { swimPlanRequest } from "./swim-plan-request";
import { COACH_WEEKS, jsonbReordered, SWIM_WORDS } from "./swim-proposal-fixtures";
import { courseSwimActions, swimPreviewer, swimWriter } from "./swim-writer";
import { layoutFits, WEEK_LAYOUT_SYSTEM } from "./week-layout";
import { weekLayoutRequest, type WeekRequestDeps } from "./week-layout-request";
import { WEEKLY_NOTE_SYSTEM, weeklyNotePrompt } from "./weekly-note";
import { notAddedOf, type WeekWriter } from "./week-write";

const USER = "user-a";
const LAST_WEEK = "2027-01-18";
const BOUNDARY = "2027-01-25";
const EARLIEST = "1970-01-01T00:00:00Z";
const ENV = { COACH_AZURE_BASE_URL: "https://rehearsal.invalid", COACH_AZURE_API_KEY: "synthetic", COACH_WRITE_WEEKS: "1" };
const strokes = "I swim freestyle and backstroke.";
const equipment = "I have fins and a pull buoy.";
const level = "I'm a regular swimmer.";
const words = { ...intake, goals: { ...intake["goals"] as Record<string, unknown>, constraints: [SWIM_WORDS, strokes, equipment, level].map((text) => ({ text, provenance: "reported" })) } };

const endurance = (modality: "swim" | "run") => ({ modality, title: `Fixture ${modality}`, minutes: 40, intensity: "easy", ...(modality === "run"
  ? { parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 2400 }] }] }
  : { steps: ["10 min easy", "30 min steady"] }) });
const strength = {
  modality: "strength", title: "Fixture strength", minutes: 30, intensity: "moderate",
  parts: ["bench-press-flat", "pull-up-overhand", "lateral-raise-db"].map((slug, index) => ({ kind: "movement", slug, role: index === 0 ? "main" : "accessory", sets: 4, reps: "8", load: "RIR 2", restSeconds: 120 })),
};
const layoutDays = { Mon: [strength], Tue: [endurance("swim")], Wed: [endurance("run")], Thu: [], Fri: [endurance("swim")], Sat: [], Sun: [] };
const repliesBySystem = new Map<string, unknown>([
  [WEEKLY_NOTE_SYSTEM, { summary: "Review the last week and keep the path ahead.", questions: [], suggestion: null, change: null }],
  [WEEK_LAYOUT_SYSTEM, { days: layoutDays, reasons: [] }],
  [SWIM_PLAN_SYSTEM, {
    weekdays: [2, 5], sessionMinutes: 45, weeks: 3, goal: "technique",
    facts: { comfortableMetres: { value: 400, from: SWIM_WORDS }, strokes: { value: ["freestyle", "backstroke"], from: strokes }, equipment: { value: ["fins", "pull_buoy"], from: equipment }, experience: { value: "regular", from: level } },
  }],
  [SWIM_BLOCK_SYSTEM, { weeks: COACH_WEEKS.map((workouts) => ({ workouts })), reasons: ["Use shorter repeats before building the main sets."] }],
]);

/** Exercise request and acceptance logic with fixed model replies. The database, calendar commit, and Next auth/cache are not part of this pilot. */
async function rehearsal(input: { askAboutSwimming?: boolean; swimAvailable?: boolean } = {}) {
  const old = swimPlanRows({ start: "2027-01-04", weeks: 3 });
  const oldPlan = old.swim_plans[0]!;
  const { client, tables } = fakeClient({ swim_plans: [...old.swim_plans], swim_workouts: [...old.swim_workouts] });
  const store = coachStore(client, USER);
  const replies = replyStore(client, client, USER);
  await store.saveState({ intake: words, roadmap: roadmapFor(words), shared: true });

  let today = "2027-01-17";
  const advance = (day: string) => { expect(day > today).toBe(true); today = day; };
  const watch = raw["garmin_activities"] as Record<string, unknown>[];
  const swum = old.swim_workouts.filter((workout) => workout.scheduled_date >= LAST_WEEK).map((workout, index) => ({
    garmin_activity_id: 7001 + index, started_at: `${workout.scheduled_date}T08:00:00Z`, sport: "lap_swimming",
    duration_s: 2400, distance_m: workout.definition.issued.totalLengths * 25, summary: { poolLength: 2500, movingDuration: 1900 },
  }));
  const readExport = async () => ({ ok: true as const, payload: {
    ...raw, exported_at: `${today}T18:00:00Z`, swim_plans: tables["swim_plans"], swim_workouts: tables["swim_workouts"],
    garmin_activities: [...watch, ...swum.filter((activity) => activity.started_at.slice(0, 10) <= today)],
  } });
  const ask = vi.fn<NonNullable<WeekRequestDeps["ask"]>>(async (_config, call) => {
    const brief = call.prepared.payload.brief;
    const key = brief?.kind === "weekly-note" && call.system === weeklyNotePrompt(brief).system ? WEEKLY_NOTE_SYSTEM : call.system;
    if (!repliesBySystem.has(key)) throw new Error("Unscripted request in the synthetic rehearsal");
    const response = call.system === SWIM_PLAN_SYSTEM && input.askAboutSwimming ? { ask: ["Which days can you get to the pool?"] }
      : call.system === WEEK_LAYOUT_SYSTEM && today === addDaysToYmd(BOUNDARY, 1)
        ? { days: { ...layoutDays, Mon: [], Thu: [strength] }, reasons: [] }
        : repliesBySystem.get(key);
    return { text: JSON.stringify(response), inputTokens: 0, outputTokens: 0, costUsd: 0, requestId: null, manifest: call.prepared.manifest } satisfies CoachResult;
  });
  const deps = { store, replies, readExport, env: ENV, ask };
  const owner = ownerDeps();
  const schedule = { ...deps, userId: USER, session: owner.deps };
  const previewCourse = (form: FormData) => {
    const source = parseSwimCourseFile(String(form.get("courseFile")));
    form.set("weeks", String(source.weeks.length));
    return planPrivateSwimCourse({ source, ...parseSetupForm(form, "course"), poolChoices: [] });
  };
  const importCourse = vi.fn(async (form: FormData) => {
    expect(form.get("replacePlanId")).toBe(oldPlan.id);
    expect(form.get("acceptReplacement")).toBe("on");
    const planned = previewCourse(form);
    const prior = tables["swim_plans"]!.find((plan) => plan["id"] === oldPlan.id)!;
    prior["status"] = "finished";
    const id = "synthetic-replacement";
    const { startDate, weeks } = planned.definition.schedule;
    tables["swim_plans"]!.push({ id, user_id: USER, status: "active", definition: planned.definition, started_on: startDate, ends_on: addDaysToYmd(startDate, weeks * 7 - 1) });
    tables["swim_workouts"]!.push(...planned.workouts.map((workout) => ({ ...workout, plan_id: id })));
    return { ok: true, planId: id };
  });
  const actions = courseSwimActions({
    preview: async (form) => ({ ok: true, preview: { id: "synthetic-preview", plan: previewCourse(form).preview } }),
    import: importCourse,
  });
  const swim = () => swimPlanRequest({ ...deps, previewSwim: swimPreviewer(actions) });
  const programRows: CoachProgramRow[] = [];
  const write = vi.fn<WeekWriter["write"]>(async ({ layout, proposalId, today: on }) => {
    const { rows, skipped } = weekToRows(layout, { today: on, proposalId, weekIndex: layout.weekStart === LAST_WEEK ? 0 : 1, catalog: seedCatalog() });
    programRows.push(...rows);
    return { status: "written", added: rows.map(({ date, title }) => ({ date, title })), notAdded: notAddedOf(skipped) };
  });
  const accept = (proposalId: string) => applyRequest({ ...deps, today, weeks: { write, preflight: async () => ({ status: "ready" }) }, swims: swimWriter(client, USER, actions, () => today) }, { proposalId });
  const keptWeek = async (date: string) => {
    const own = (await replies.weekProposals(EARLIEST, 50)).filter((entry) => entry.weekStart === date);
    expect(own).toHaveLength(1);
    return own[0]!;
  };
  const scheduleWeek = (env = ENV) => runScheduledWeek({
    ...schedule, env,
    keeping: async () => ({ replies, swim: { previewSwim: swimPreviewer(actions), swimAvailable: async () => input.swimAvailable !== false } }),
  });
  const page = async () => {
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    return coachPageOf({
      state, today, now: new Date(`${today}T18:00:00Z`), notes: await store.notes(10), latest: null, seen: null, dismissed: null,
      spentUsd: 0, capUsd: 5, labels: { day: (date) => date, weekday: (date) => date },
      basis: basisOf(head.id, state.intake), weekFits: (layout) => layoutFits(layout, head, state.intake, today, seedCatalog()),
      swimWritable: true, swimPlanAvailable: true,
      swimPlanActive: tables["swim_plans"]!.some((plan) => plan["status"] === "active" && String(plan["ends_on"]) >= today),
      conversation: {
        replies: [], nothings: [], proposals: [],
        weekProposals: await replies.weekProposals(EARLIEST, 50), swimProposals: await replies.swimProposals(EARLIEST, 50),
      },
    });
  };

  return {
    advance, ask, page, replies, tables, oldPlan, accept, keptWeek, scheduleWeek, importCourse, programRows, write,
    manual: async () => {
      const { canPlan, canPlanSwim, resumes } = await page();
      expect(canPlan).toBe(true);
      return planTheWeek({
        swimFirst: canPlanSwim, resumes,
        post: (url) => url === "/api/coach/swim" ? swim() : weekLayoutRequest({ ...deps, again: true }),
      });
    },
    finishBlock: async () => {
      expect(await scheduleWeek()).toEqual({ ok: true, status: "made" });
      const last = await keptWeek(LAST_WEEK);
      expect(last.swimProposalId).toBeUndefined();
      expect(Object.values(last.layout.days).flat().filter((session) => session.setBy === "swim_plan")).toHaveLength(2);
      expect((await accept(last.id)).body.kind).toBe("applied");
      expect(importCourse).not.toHaveBeenCalled();
      advance(oldPlan.ends_on);
      const note = await runScheduledNote({ ...schedule, now: new Date(`${today}T18:00:00Z`), proposing: async () => ({ replies, day: (date) => date }) });
      expect(note).toEqual({ ok: true, status: "written" });
      expect(headOf((await store.state())!.roadmap!.roadmap).facts.start).toBe(BOUNDARY);
    },
  };
}

describe("synthetic Coach rehearsal at the end of an accepted swim block", () => {
  it("uses the old block through its last week and accepts a manually requested successor without duplicate writes", async () => {
    const run = await rehearsal();
    await run.finishBlock();
    run.advance(BOUNDARY);
    await run.manual();
    const next = await run.keptWeek(BOUNDARY);
    expect(next.swimProposalId).toBeDefined();
    const swimId = next.swimProposalId!;
    const swim = await run.replies.swimProposal(swimId);
    expect(swim).toMatchObject({ status: "pending", plan: { start: BOUNDARY, replaces: { endedOn: run.oldPlan.ends_on } } });
    expect(Object.values(next.layout.days).flat().filter((session) => session.setBy === "swim_plan")).toHaveLength(2);
    expect(run.tables["swim_plans"]).toHaveLength(1);
    const row = run.tables["coach_proposals"]!.find((entry) => entry["id"] === swimId)!;
    row["items"] = jsonbReordered(row["items"]);

    expect((await run.accept(next.id)).body.kind).toBe("applied");
    expect(await run.replies.swimProposal(swimId)).toMatchObject({ status: "approved" });
    expect(await run.keptWeek(BOUNDARY)).toMatchObject({ status: "approved" });
    expect(run.tables["swim_plans"]!.map((plan) => plan["status"])).toEqual(["finished", "active"]);
    expect(run.tables["swim_workouts"]!.filter((workout) => workout["plan_id"] === "synthetic-replacement")).toHaveLength(6);
    expect(run.programRows.map((entry) => [entry.date, entry.title])).toEqual([[LAST_WEEK, strength.title], [addDaysToYmd(LAST_WEEK, 2), "Fixture run"], [BOUNDARY, strength.title], [addDaysToYmd(BOUNDARY, 2), "Fixture run"]]);
    expect((await run.accept(next.id)).body).toMatchObject({ kind: "decided", status: "approved" });
    expect(run.importCourse).toHaveBeenCalledTimes(1);
    expect(run.write).toHaveBeenCalledTimes(2);
  });

  it("links a successor before Sunday drafts the new week without ending the old plan early (DC-SW7)", async () => {
    const run = await rehearsal();
    await run.finishBlock();
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "made" });
    const scheduled = await run.keptWeek(BOUNDARY);
    const swimId = scheduled.swimProposalId!;
    expect(await run.replies.swimProposal(swimId)).toMatchObject({ status: "pending", plan: { start: BOUNDARY, replaces: { endedOn: run.oldPlan.ends_on } } });
    expect(Object.values(scheduled.layout.days).flat().filter((session) => session.setBy === "swim_plan")).toHaveLength(2);
    expect((await run.accept(scheduled.id)).body.kind).toBe("blocked");
    expect(run.importCourse).not.toHaveBeenCalled();
    expect(run.tables["swim_plans"]!.map((plan) => plan["status"])).toEqual(["active"]);
    expect(await run.replies.weekProposal(scheduled.id)).toMatchObject({ status: "pending" });
    expect(run.write).toHaveBeenCalledTimes(1); // The prior week only.
    const calls = run.ask.mock.calls.length;
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "already" });
    expect(run.ask).toHaveBeenCalledTimes(calls);

    run.advance(BOUNDARY);
    expect((await run.accept(scheduled.id)).body.kind).toBe("applied");
    expect(await run.replies.swimProposal(swimId)).toMatchObject({ status: "approved" });
    expect(run.tables["swim_plans"]!.map((plan) => plan["status"])).toEqual(["finished", "active"]);
    expect(run.tables["swim_workouts"]!.filter((workout) => workout["plan_id"] === "synthetic-replacement")).toHaveLength(6);
    expect(run.programRows.filter((row) => row.date >= BOUNDARY)).toEqual([expect.objectContaining({ date: BOUNDARY, title: strength.title }), expect.objectContaining({ date: addDaysToYmd(BOUNDARY, 2), title: "Fixture run" })]);
    expect((await run.accept(scheduled.id)).body.kind).toBe("decided");
    expect(run.importCourse).toHaveBeenCalledTimes(1);
    expect(run.write).toHaveBeenCalledTimes(2);
  });

  it("keeps the swim questions instead of opening a draft that blocks answering and replanning", async () => {
    const run = await rehearsal({ askAboutSwimming: true });
    await run.finishBlock();
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "swim_questions" });
    expect((await run.replies.weekProposals(EARLIEST, 50)).map((row) => row.weekStart)).toEqual([LAST_WEEK]);
    expect(await run.replies.swimProposals(EARLIEST, 50)).toMatchObject([{ status: "pending", plan: null }]);
    const calls = run.ask.mock.calls.length;
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "swim_questions" });
    expect(run.ask).toHaveBeenCalledTimes(calls);
    run.advance(BOUNDARY);
    expect(await run.page()).toMatchObject({ canPlan: true });
  });

  it("can replan the current week after the draft swim plan's start date passes", async () => {
    const run = await rehearsal();
    await run.finishBlock();
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "made" });
    const original = await run.keptWeek(BOUNDARY);
    run.advance(addDaysToYmd(BOUNDARY, 1));
    const page = await run.page();
    expect(page).toMatchObject({ canPlan: true, canPlanSwim: true });
    expect(page.thread.some((item) => item.kind === "week" && item.id === original.id)).toBe(false);
    expect(await run.manual()).toMatchObject({ refresh: true });
    const replacement = (await run.replies.weekProposals(EARLIEST, 50)).find((entry) => entry.weekStart === BOUNDARY && entry.status === "pending");
    expect(replacement?.id).not.toBe(original.id);
    expect(replacement).toBeDefined();
    expect(replacement?.swimProposalId).toBeUndefined();
    expect(Object.values(replacement!.layout.days).flat().every((session) => session.modality !== "swim")).toBe(true);
    expect(run.importCourse).not.toHaveBeenCalled();
  });

  it("keeps the other workouts when the swim module is unavailable without inventing calendar swims", async () => {
    const run = await rehearsal({ swimAvailable: false });
    await run.finishBlock();
    expect(await run.scheduleWeek()).toEqual({ ok: true, status: "made" });
    const week = await run.keptWeek(BOUNDARY);
    expect(week.swimProposalId).toBeUndefined();
    expect(Object.values(week.layout.days).flat().map((session) => session.modality)).toEqual(["strength", "run"]);
    expect(week.warnings).not.toHaveLength(0);
    run.advance(BOUNDARY);
    expect((await run.accept(week.id)).body.kind).toBe("applied");
    expect(run.importCourse).not.toHaveBeenCalled();
  });

  it("lets a draft made before the fix be replaced rather than accepted with missing swims", async () => {
    const run = await rehearsal();
    await run.finishBlock();
    expect(await run.scheduleWeek({ ...ENV, COACH_WRITE_WEEKS: "0" })).toEqual({ ok: true, status: "made" });
    const unlinked = await run.keptWeek(BOUNDARY);
    run.advance(BOUNDARY);
    expect(await run.page()).toMatchObject({ canPlan: true, canPlanSwim: true });
    expect((await run.accept(unlinked.id)).body.kind).toBe("stale");
    await run.manual();
    const replanned = (await run.replies.weekProposals(EARLIEST, 50)).find((entry) => entry.weekStart === BOUNDARY && entry.status === "pending");
    expect(replanned?.swimProposalId).toBeDefined();
  });
});
