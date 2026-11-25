import { describe, expect, it } from "vitest";
import type { AzureConfig, Send } from "./provider";
import { memoryLedger } from "./provider";
import type { CoachPlan } from "./plan-eval";
import { fillRuns } from "./run-orchestrate";
import { runnerProfileFromExport } from "./run-profile";
import { seedCatalog } from "./seed-catalog";

const run = (day: string, minutes: number, km: number, avg: number, max: number) => ({
  garmin_activity_id: Number(day.replaceAll("-", "")), started_at: `${day}T06:02:00Z`, sport: "running", duration_s: minutes * 60, distance_m: km * 1000,
  summary: { averageHR: avg, maxHR: max },
});
const profile = runnerProfileFromExport({
  exported_at: "2027-01-17T18:00:00Z",
  garmin_activities: ["2026-12-29", "2026-12-31", "2027-01-05", "2027-01-07", "2027-01-12", "2027-01-14"].map((day) => run(day, 40, 6.5, 140, 185)),
});
const head: CoachPlan = {
  goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
  phases: [{ name: "Base", startDate: "2027-01-18", endDate: "2027-02-14", emphasis: [], weeklyHours: 6, rationale: "" }],
  detailedWeeks: [{ weekStart: "2027-01-18", days: { Tue: [{ modality: "run", title: "Run", minutes: 35, intensity: "easy" }] } }],
};
const reply = (label: string) => JSON.stringify({
  sessions: [{
    weekStart: "2027-01-18", day: "Tue", slot: 0, title: "Easy aerobic run", minutes: 35, intensity: "easy", why: "Base.",
    parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label, effort: "easy", seconds: 2100 }], notes: "Stop if the hip hurts." }],
  }],
  flags: [],
});
const config: AzureConfig = { baseUrl: "https://example.invalid/openai/v1", deployment: "d", apiKey: "k", price: { inputPerMTok: 1, outputPerMTok: 1 }, dailyCapUsd: 50, maxOutputTokens: 1000, timeoutMs: 1000 };
const input = {
  plan: head, profile, context: { today: "2027-01-17", context: { questions: [] } as never, memory: [], limitations: [] },
  consent: { granted: true, garmin: true }, catalog: seedCatalog(), triggers: [], weekStarts: ["2027-01-18"], config,
};

function replying(texts: string[]): { send: Send; bodies: string[] } {
  const bodies: string[] = [];
  const send: Send = async (request) => {
    bodies.push(request.body);
    const text = texts[Math.min(bodies.length - 1, texts.length - 1)]!;
    return { status: 200, headers: {}, text: JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 10 } }) };
  };
  return { send, bodies };
}

describe("fill the runs", () => {
  it("writes the head coach's slot from the specialist's reply with no further call when the checks pass", async () => {
    const { send, bodies } = replying([reply("Easy 6:20-7:00/km, HR under 148 bpm")]);
    const result = await fillRuns({ ...input, deps: { ledger: memoryLedger(), send } });
    expect(bodies).toHaveLength(1);
    expect(result.repaired).toBe(false);
    expect(result.findings.filter((finding) => finding.level === "fail")).toEqual([]);
    expect(result.plan.detailedWeeks[0]!.days.Tue![0]).toMatchObject({ title: "Easy aerobic run", parts: [{ slug: "run-easy-z2" }] });
  });

  it("sends a failing reply back once with its failures and keeps the correction", async () => {
    const { send, bodies } = replying([reply("Easy, HR under 175 bpm"), reply("Easy 6:20-7:00/km, HR under 148 bpm")]);
    const result = await fillRuns({ ...input, deps: { ledger: memoryLedger(), send } });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain("run_hr_easy");
    expect(bodies[0]).not.toContain("repair");
    expect(result.repaired).toBe(true);
    expect(result.findings.filter((finding) => finding.level === "fail")).toEqual([]);
  });

  it("keeps the first reply when the correction is no better, and leaves the plan alone when nothing can be read", async () => {
    const stays = await fillRuns({ ...input, deps: { ledger: memoryLedger(), send: replying([reply("Easy, HR under 175 bpm")]).send } });
    expect(stays.repaired).toBe(false);
    expect(stays.findings.some((finding) => finding.code === "run_hr_easy")).toBe(true);
    const unreadable = await fillRuns({ ...input, deps: { ledger: memoryLedger(), send: replying(["not json"]).send } });
    expect(unreadable.errors).toEqual(["The reply is not JSON."]);
    expect(unreadable.plan).toBe(head);
  });
});
