import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrainingCommitment } from "@hta/domain";
import { applyCoachPlan, previewCoachPlan } from "./apply-actions";
import type { CoachPlan, PlanSession } from "./plan-eval";
import type { CoachPart } from "./session-parts";
import type { ScheduleSnapshot } from "@/lib/schedule/storage";

const mock = vi.hoisted(() => ({ client: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mock.client,
  getAuthUser: async () => ({ data: { user: { id: "10000000-0000-4000-8000-000000000001" } } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));
vi.mock("./planner-gate", () => ({ headSelected: async () => false, legacyWork: (_id: string, run: () => Promise<void>) => run() }));
vi.mock("server-only", () => ({}));

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const blockId = id(2);
const revision = "a".repeat(32);
const movement = (n: number, slug: string, display_name: string, pattern: string, extra: Record<string, unknown> = {}) => ({
  id: id(n), slug, display_name, primary_region: "knee", secondary_regions: [], primary_muscles: ["quads"], secondary_muscles: [],
  is_compound: true, body_weight_loaded: false, bulletproof_roles: [], functional_roles: [], is_supported: true,
  eccentric_load_score: null, stim_to_fatigue_score: null, high_strain_tendon: false, experience_min: 0, experience_max: 4,
  pattern, equipment: null, metadata: null, ...extra,
});
const movements = [
  movement(10, "bench-press-flat", "Bench Press", "press", { primary_region: "shoulder_scapular", primary_muscles: ["chest"] }),
  movement(11, "leg-press-45", "Leg Press", "squat"),
  movement(12, "run-easy-z2", "Easy Run", "cardio", { primary_region: "foot_ankle_calf", metadata: { modality: "running" } }),
];
const lift: CoachPart[] = [
  { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%" },
  { kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" },
];
const run: CoachPart[] = [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Run", effort: "easy", seconds: 2400 }] }];
const session = (modality: PlanSession["modality"], title: string, parts?: CoachPart[]): PlanSession =>
  ({ modality, title, minutes: 45, intensity: "easy", ...(parts ? { parts } : {}) });
const planOf = (days: CoachPlan["detailedWeeks"][number]["days"]): CoachPlan => ({
  goalAssessment: "Keep the base.", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
  detailedWeeks: [{ weekStart: "2027-01-18", days }, { weekStart: "2027-01-25", days }],
});
const plan = planOf({ Mon: [session("strength", "Full body", lift)], Tue: [session("swim", "Easy swim")], Wed: [session("run", "Easy run", run), session("strength", "Evening lift", lift)] });
const review = { revision, requestId: id(90), acceptOverlap: false };

let snapshot: ScheduleSnapshot;
let active: object[];
let limitations: object[];
let maxes: object[];
let requests: { endpoint: string; method: string; body: Record<string, unknown> | null; query: URLSearchParams }[];
let replay: object | null;
const commits = () => requests.filter((request) => request.endpoint === "independent_program_schedule_commit");

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-17T12:00:00Z"));
  snapshot = { revision, entries: [] };
  active = []; limitations = []; requests = []; replay = null; maxes = [{ movement_id: id(10), one_rm_kg: 100 }];
  mock.revalidate.mockReset();
  mock.client.mockResolvedValue(createClient("https://synthetic.invalid", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (target, init) => {
      const url = new URL(target instanceof Request ? target.url : String(target));
      const endpoint = url.pathname.split("/").at(-1)!;
      const method = init?.method ?? "GET";
      requests.push({ endpoint, method, query: url.searchParams, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (endpoint === "independent_programs_ready") return Response.json(true);
      if (endpoint === "training_schedule_snapshot") return Response.json(snapshot);
      if (endpoint === "independent_program_schedule_commit") return Response.json({ block_id: blockId });
      if (endpoint === "movements") {
        const wanted = /\((.*)\)/.exec(url.searchParams.get("slug") ?? "")?.[1]?.split(",").map((slug) => slug.replaceAll('"', "")) ?? [];
        return Response.json(movements.filter((row) => wanted.includes(row.slug)));
      }
      if (endpoint === "limitations") return Response.json(limitations);
      if (endpoint === "profiles") return Response.json({ timezone: "UTC", bodyweight_kg: 80 });
      if (endpoint === "training_maxes") return Response.json(maxes);
      if (endpoint === "training_blocks") return Response.json(active);
      if (endpoint === "engine_override_events") return Response.json(replay);
      throw new Error(`Unexpected synthetic request: ${endpoint}`);
    } },
  }));
});

describe("applying a coach plan", () => {
  it("previews the workouts, leaving the swim to its own module, and changes nothing", async () => {
    const result = await previewCoachPlan(plan);
    if (!result.ok) throw new Error(result.error);
    expect(result.preview).toMatchObject({ weeks: 2, startedOn: "2027-01-18", issues: [], replaces: null, replacesBlockId: null });
    expect(result.preview.dates.map((row) => [row.date, row.slot])).toEqual([
      ["2027-01-18", "single"], ["2027-01-20", "am"], ["2027-01-20", "pm"],
      ["2027-01-25", "single"], ["2027-01-27", "am"], ["2027-01-27", "pm"],
    ]);
    expect(result.preview.skipped.map((entry) => entry.reason)).toEqual(["swim", "swim"]);
    expect(requests.every((request) => request.method === "GET" || ["independent_programs_ready", "training_schedule_snapshot"].includes(request.endpoint))).toBe(true);
  });

  it("shows each workout's exercises with sets, reps, weight and rest, and names an exercise it has no 1RM for", async () => {
    const result = await previewCoachPlan(plan);
    if (!result.ok) throw new Error(result.error);
    expect(result.preview.dates[0]!.lines.map((line) => [line.name, line.detail])).toEqual([
      ["Bench Press", "3 × 5 · 75 kg · 75% · rest 3:00"],
      ["Leg Press", "3 × 8–10 · RIR 2 · rest 1:30"],
    ]);
    expect(result.preview.needsMax).toEqual([]);
    maxes = [];
    const without = await previewCoachPlan(plan);
    if (!without.ok) throw new Error(without.error);
    expect(without.preview.dates[0]!.lines[0]).toMatchObject({ detail: "3 × 5 · 75% · no saved 1RM · rest 3:00", needsMax: true });
    expect(without.preview.needsMax).toEqual(["Bench Press"]);
  });

  it("reports a plan the app cannot build, and a movement the athlete's limitations block", async () => {
    const unknown = await previewCoachPlan(planOf({ Mon: [session("strength", "Made up", [{ kind: "movement", slug: "made-up-lift", sets: 3, reps: "5" }])] }));
    if (!unknown.ok) throw new Error(unknown.error);
    expect(unknown.preview.issues.map((issue) => issue.code)).toContain("unknown_slug");
    limitations = [{ region: null, kind: null, resolved_at: null, affected_muscles: [], affected_movement_ids: [id(11)], allowed_movement_ids: [] }];
    const blocked = await previewCoachPlan(plan);
    if (!blocked.ok) throw new Error(blocked.error);
    expect(blocked.preview.issues).toEqual([{ where: "plan", code: "limitation", detail: "Leg Press does not fit your limitations." }]);
    expect(await previewCoachPlan({ nonsense: true })).toEqual({ ok: false, error: "This is not a plan the coach wrote." });
  });

  it("asks which program to replace, and where the plan overlaps another program", async () => {
    active = [{ id: id(3), notes: "My hybrid", started_on: "2027-01-04", program_id: "authored", program_kind: "hybrid" }];
    const entry: TrainingCommitment = { id: "swim", source: "swim", programId: id(70), date: "2027-01-18", title: "Swim", state: "scheduled" };
    snapshot.entries = [entry];
    const result = await previewCoachPlan(plan);
    if (!result.ok) throw new Error(result.error);
    expect(result.preview).toMatchObject({ replaces: "My hybrid", replacesBlockId: id(3) });
    expect(result.preview.overlaps).toEqual([entry]);
    expect(await applyCoachPlan(plan, result.preview.id, review)).toMatchObject({ ok: false, error: "Accept the overlapping workouts before applying." });
    expect(await applyCoachPlan(plan, result.preview.id, { ...review, acceptOverlap: true })).toMatchObject({ ok: false, error: "Confirm which program to replace." });
    expect(commits()).toHaveLength(0);
  });

  it("creates one coach-owned hybrid program with each session as its own workout", async () => {
    const result = await previewCoachPlan(plan);
    if (!result.ok) throw new Error(result.error);
    expect(await applyCoachPlan(plan, result.preview.id, review)).toEqual({ ok: true, blockId });
    expect(commits()).toHaveLength(1);
    const body = commits()[0]!.body as { p_operation: string; p_args: Record<string, unknown> };
    expect(body.p_operation).toBe("primary-create");
    expect(body.p_args["p_block"]).toMatchObject({
      program_kind: "hybrid", program_id: "coach", program_family: "coach", started_on: "2027-01-18", weeks: 2,
      days_per_week: 2, allows_two_a_days: true, day_index_overrides: { days: [0, 2], twoADay: true },
    });
    const rows = body.p_args["p_planned_sessions"] as { week_index: number; day_index: number; slot: string; title: string; prescription: { programRef: string } }[];
    expect(rows.map((row) => [row.week_index, row.day_index, row.slot, row.prescription.programRef])).toEqual([
      [0, 0, "single", "coach:2027-01-18:Mon:single"], [0, 2, "am", "coach:2027-01-18:Wed:am"], [0, 2, "pm", "coach:2027-01-18:Wed:pm"],
      [1, 0, "single", "coach:2027-01-25:Mon:single"], [1, 2, "am", "coach:2027-01-25:Wed:am"], [1, 2, "pm", "coach:2027-01-25:Wed:pm"],
    ]);
    expect(rows.every((row) => !("ref" in row) && !("date" in row))).toBe(true);
    expect(body.p_args["p_program_instance"]).toMatchObject({ program_id: "coach", instance: { version: 1, goalAssessment: "Keep the base." } });
    expect(mock.revalidate).toHaveBeenCalledWith("/app/plan");
  });

  it("refuses to apply a plan with issues, a stale preview, or one that changed after the review", async () => {
    const broken = planOf({ Mon: [session("strength", "No exercises")] });
    const preview = await previewCoachPlan(broken);
    if (!preview.ok) throw new Error(preview.error);
    expect(await applyCoachPlan(broken, preview.preview.id, review)).toMatchObject({ ok: false, error: "This plan has sessions the app cannot build yet." });
    const good = await previewCoachPlan(plan);
    if (!good.ok) throw new Error(good.error);
    expect(await applyCoachPlan(plan, "f".repeat(64), review)).toMatchObject({ ok: false, error: "Your plan or schedule changed. Review it again." });
    expect(await applyCoachPlan(plan, good.preview.id, { ...review, revision: "b".repeat(32) })).toMatchObject({ ok: false });
    expect(commits()).toHaveLength(0);
  });

  it("answers a repeated request from its receipt, and refuses it for a different plan", async () => {
    const { scheduleInputHash } = await import("@/lib/schedule/storage");
    replay = { context: { kind: "training-schedule-v1", operation: "primary-create", inputHash: scheduleInputHash({ plan }), result: { block_id: blockId } } };
    expect(await applyCoachPlan(plan, "unused", review)).toEqual({ ok: true, blockId });
    expect(commits()).toHaveLength(0);
    expect(await applyCoachPlan(planOf({ Mon: [session("run", "Other", run)] }), "unused", review)).toMatchObject({ ok: false, error: "This request was already used for a different change." });
  });
});
