import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { weekToRows } from "./coach-program";
import { fakeClient } from "./fake-client";
import { replyStore, type StoredSwimProposal } from "./reply-store";
import { seedCatalog } from "./seed-catalog";
import { COACH_SWIM_WRITER } from "./swim-block";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import { undoableSwimPlans, undoableWeeks, UNDOABLE_WEEKS } from "./undoable";
import type { WeekLayout } from "./week-layout";

const A = "user-a";
const B = "user-b";
const EVER = "1970-01-01T00:00:00Z";
const catalog = seedCatalog();
const layoutOf = (weekStart: string): WeekLayout => ({
  weekStart, reasons: [],
  days: { Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 }] }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] },
});

function setup() {
  const fake = fakeClient({ planned_sessions: [], swim_plans: [], swim_workouts: [] });
  const replies = replyStore(fake.client, fake.client, A);
  const accepted = async (weekStart: string, status: "approved" | "rejected" | "pending" = "approved") => {
    const { proposalId } = await replies.keepWeek({ layout: layoutOf(weekStart), basis: `r1:${weekStart}`, warnings: [], costUsd: 0 });
    if (status !== "pending") await replies.decide(proposalId, status);
    return proposalId;
  };
  /** The sessions a layout's acceptance wrote, as the plan holds them, with what the athlete has since done to them. */
  const written = (proposalId: string, weekStart: string, over: Record<string, unknown> = {}, user = A) => {
    for (const row of weekToRows(layoutOf(weekStart), { today: "2027-01-01", catalog, weekIndex: 0, proposalId }).rows) {
      fake.tables["planned_sessions"]!.push({ id: `${proposalId}-${row.day_index}`, user_id: user, week_index: 0, day_index: row.day_index, slot: row.slot, role: row.role, prescription: row.prescription, completed_session_id: null, skipped_at: null, planned_at: null, notes: null, ...over });
    }
  };
  const weeks = async (today: string, user = A) => [...(await undoableWeeks(fake.client, user, await replies.weekProposals(EVER, 50), today))];
  return { ...fake, replies, accepted, written, weeks };
}

describe("which accepted weeks the page offers to take back", () => {
  it("offers a week whose sessions are in the plan as they were written, and only while the week is not over", async () => {
    const { accepted, written, weeks } = setup();
    const id = await accepted("2027-01-18");
    written(id, "2027-01-18");
    expect(await weeks("2027-01-17")).toEqual([id]);
    expect(await weeks("2027-01-24")).toEqual([id]);
    expect(await weeks("2027-01-25")).toEqual([]);
  });

  it("does not offer a week that was never written, or whose sessions are gone from the plan", async () => {
    const { accepted, weeks } = setup();
    await accepted("2027-01-18");
    expect(await weeks("2027-01-17")).toEqual([]);
  });

  it("does not offer a week once everything it wrote is the athlete's: started, skipped, moved or written on", async () => {
    for (const touched of [{ completed_session_id: "s1" }, { skipped_at: "2027-01-19T00:00:00Z" }, { planned_at: "2027-01-19T00:00:00Z" }, { notes: "tired" }]) {
      const { accepted, written, weeks } = setup();
      written(await accepted("2027-01-18"), "2027-01-18", touched);
      expect(await weeks("2027-01-17"), JSON.stringify(touched)).toEqual([]);
    }
  });

  it("offers a week while any one session of it is untouched", async () => {
    const { accepted, written, weeks, tables } = setup();
    const id = await accepted("2027-01-18");
    written(id, "2027-01-18");
    tables["planned_sessions"]!.push({ ...tables["planned_sessions"]![0]!, id: "done", completed_session_id: "s1" });
    expect(await weeks("2027-01-17")).toEqual([id]);
  });

  it("does not offer a layout that is not accepted, one put back, or sessions another layout or another athlete wrote", async () => {
    const { accepted, written, weeks, replies } = setup();
    const open = await accepted("2027-01-18", "pending");
    written(open, "2027-01-18");
    expect(await weeks("2027-01-17")).toEqual([]);
    await replies.decide(open, "approved");
    const other = await accepted("2027-01-25");
    written(other, "2027-01-25", {}, B);
    expect(await weeks("2027-01-17")).toEqual([open]);
    await replies.keepUndone({ proposalId: open, statementId: null, sessionId: null });
    expect(await weeks("2027-01-17")).toEqual([]);
  });

  it("looks only at the newest few accepted weeks, and offers nothing when the plan cannot be read", async () => {
    const { accepted, written, weeks, failing } = setup();
    const ids: string[] = [];
    for (let at = 0; at < UNDOABLE_WEEKS + 1; at += 1) {
      const start = addDaysToYmd("2027-01-18", at * 7);
      const id = await accepted(start);
      written(id, start);
      ids.push(id);
    }
    expect((await weeks("2027-01-17")).sort()).toEqual(ids.slice(-UNDOABLE_WEEKS).sort());
    failing.add("planned_sessions");
    expect(await weeks("2027-01-17")).toEqual([]);
  });
});

describe("which accepted swimming plans the page offers to take back", () => {
  async function accepted(setupOf: ReturnType<typeof setup>) {
    const plan = await storedSwimPlan();
    const { proposalId } = await setupOf.replies.keepSwim({ basis: "r1:swim", plan, costUsd: 0 });
    await setupOf.replies.decide(proposalId, "approved");
    const active = (over: Record<string, unknown> = {}) => setupOf.tables["swim_plans"]!.push({
      id: "plan-1", user_id: A, status: "active", revision: 4,
      definition: { generatorVersion: plan.generator, schedule: { startDate: plan.start, weeks: plan.weeks, weekdays: [...plan.weekdays].reverse() } }, ...over,
    });
    const offered = async (user = A) => [...(await undoableSwimPlans(setupOf.client, user, (await setupOf.replies.swimProposals(EVER, 50)) as StoredSwimProposal[]))];
    return { proposalId, active, offered };
  }

  it("offers a plan that is active with none of its swims started, whatever order its weekdays are kept in, and a swim of another plan does not count", async () => {
    const context = setup();
    const { proposalId, active, offered } = await accepted(context);
    active();
    context.tables["swim_workouts"]!.push({ id: "w1", user_id: A, plan_id: "plan-1", status: "scheduled" }, { id: "w9", user_id: A, plan_id: "plan-9", status: "completed" });
    expect(await offered()).toEqual([proposalId]);
  });

  it("does not offer a plan once a swim of it has been recorded or skipped, or when it is paused, finished, archived or not there", async () => {
    const started = setup();
    const first = await accepted(started);
    first.active();
    started.tables["swim_workouts"]!.push({ id: "w1", user_id: A, plan_id: "plan-1", status: "scheduled" }, { id: "w2", user_id: A, plan_id: "plan-1", status: "completed" });
    expect(await first.offered()).toEqual([]);
    for (const status of ["paused", "finished", "archived"]) {
      const context = setup();
      const plan = await accepted(context);
      plan.active({ status });
      expect(await plan.offered(), status).toEqual([]);
    }
    const none = await accepted(setup());
    expect(await none.offered()).toEqual([]);
  });

  it("does not offer a plan of another athlete's, or one that is not the plan written, and offers nothing when the plans cannot be read", async () => {
    const other = setup();
    const theirs = await accepted(other);
    theirs.active({ user_id: B });
    expect(await theirs.offered()).toEqual([]);
    const changed = setup();
    const mine = await accepted(changed);
    mine.active({ definition: { generatorVersion: COACH_SWIM_WRITER, schedule: { startDate: "2027-02-01", weeks: 3, weekdays: [2, 5] } } });
    expect(await mine.offered()).toEqual([]);
    // The same days and weeks written by another writer are not the plan the coach wrote.
    const other_ = setup();
    const elsewhere = await accepted(other_);
    elsewhere.active({ definition: { generatorVersion: "swim-gen-1", schedule: { startDate: "2027-01-18", weeks: 3, weekdays: [2, 5] } } });
    expect(await elsewhere.offered()).toEqual([]);
    const down = setup();
    const broken = await accepted(down);
    broken.active();
    down.failing.add("swim_plans");
    expect(await broken.offered()).toEqual([]);
  });

  it("does not offer a plan that was not accepted, or when the swims of the plan cannot be read", async () => {
    const open = setup();
    const plan = await storedSwimPlan();
    const { proposalId } = await open.replies.keepSwim({ basis: "r1:swim", plan, costUsd: 0 });
    open.tables["swim_plans"]!.push({
      id: "plan-1", user_id: A, status: "active", revision: 4,
      definition: { generatorVersion: plan.generator, schedule: { startDate: plan.start, weeks: plan.weeks, weekdays: [...plan.weekdays] } },
    });
    const read = async () => [...(await undoableSwimPlans(open.client, A, (await open.replies.swimProposals(EVER, 50)) as StoredSwimProposal[]))];
    expect(await read()).toEqual([]);
    await open.replies.decide(proposalId, "approved");
    expect(await read()).toEqual([proposalId]);
    open.failing.add("swim_workouts");
    expect(await read()).toEqual([]);
  });

  it("reads nothing of the plans for an athlete with no accepted swimming plan", async () => {
    const context = setup();
    context.failing.add("swim_plans");
    expect(await undoableSwimPlans(context.client, A, [] as StoredSwimProposal[])).toEqual(new Set());
  });
});
