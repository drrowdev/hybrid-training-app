import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { compareRuns, deliveryTrace, runLongitudinal } from "../../../scripts/coach-longitudinal";
import { probes, reports } from "../../../scripts/coach-longitudinal-cases";
import type { askCoach } from "./provider";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import { WEEK_LAYOUT_SYSTEM } from "./week-layout";
import { syntheticRaceReply } from "./synthetic-athlete";

const run = (minutes: number) => ({
  modality: "run", minutes, title: "Easy run", intensity: "easy",
  parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] }],
});
const lift = {
  modality: "strength", minutes: 30, title: "Upper", intensity: "moderate",
  parts: ["bench-press-flat", "pull-up-overhand", "face-pull"].map((slug, i) => ({
    kind: "movement", slug, role: i ? "accessory" : "main", sets: 4, reps: "5", load: "RIR 2", restSeconds: 120,
  })),
};
const mock = (bodies: string[], minutes = 45): typeof askCoach => async (_, call) => {
  bodies.push(call.prepared.body);
  const reply = call.system === WEEK_LAYOUT_SYSTEM
    ? { days: { Mon: [lift], Tue: [], Wed: [run(minutes)], Thu: [lift], Fri: [run(minutes)], Sat: [], Sun: [] }, reasons: ["Repeat."],
        ...(JSON.parse(call.prepared.body).brief.training.week.practice?.revisit ?
          { departures: [{ guideline: "event-practice", why: "Repeat easy runs for comparison. Review pace at the end of the week." }] } : {}) }
    : { summary: "Review.", suggestion: null, questions: [], change: null };
  const text = JSON.stringify({ ...reply, ...syntheticRaceReply(call.prepared.body) });
  return { text, manifest: call.prepared.manifest, costUsd: 0, requestId: null, inputTokens: 1, outputTokens: 1 };
};

it("feeds only elapsed evidence through generation, acceptance, calendar and review for 26 weeks", { timeout: 60000 }, async () => {
  const bodies: string[] = [];
  const baseline = await runLongitudinal({ label: "baseline", ask: mock(bodies) });
  expect(baseline.calls).toBe(52);
  expect(bodies.flatMap((body) => JSON.parse(body).brief.training.weekly?.racePreparation ?? []).map(({ stage }) => stage)).toEqual(["prepare", "race week"]);
  expect(baseline.weeks.map((w) => w.completedMinutes)).toEqual([
    150, 150, 150, 150, 150, 240, 240, 240, 240, 150, 0, 76, 120, 210, 210, 210, 210, 150, 150, 150, 150, 150, 150, 150, 150, 150,
  ]);
  expect(bodies[1]).toContain('"fromLayout":true');
  expect(bodies[1]).toContain("bench-press-flat");
  expect(bodies[9]).toContain('"reading":"falling"');
  for (const [week, text] of Object.entries(reports)) {
    const index = 2 * Number(week) - 1;
    expect(bodies.slice(0, index).some((body) => body.includes(text!))).toBe(false);
    expect(bodies[index]).toContain(text);
  }
  expect(bodies.slice(0, 37).some((body) => body.includes("half marathon"))).toBe(false);
  expect(bodies[38]).toContain("half marathon");
  expect(probes.some(([, , criterion]) => bodies.some((body) => body.includes(criterion)))).toBe(false);
  const repeat = await runLongitudinal({ label: "repeat", ask: mock([], 40) });
  const paired = compareRuns(baseline, repeat);
  expect(paired.baseline.courseBuild.peak).toMatchObject({ scheduledRun: 90, longestRun: 45 });
  expect(paired.repeat.courseBuild.peak).toMatchObject({ scheduledRun: 80, longestRun: 40 });
  const trace = deliveryTrace(baseline);
  expect(trace[9]?.bench).toMatchObject([{ sets: 4, reps: "5", load: "RIR 2" }, { sets: 4, reps: "5", load: "RIR 2" }]);
  expect(trace[9]?.runs?.[0]?.parts).toMatchObject([{ kind: "cardio", intervals: [{ seconds: 2700 }] }]);
  const missing = structuredClone(baseline);
  missing.weeks[paired.baseline.courseBuild.weeks[0]! - 1]!.scheduled.pop();
  expect(compareRuns(missing, repeat).baseline.courseBuild.peak).toBeNull();
  expect(paired.baseline.mechanics).toMatchObject({ reviewed: 26, scheduled: 26, applied: 26 });
  expect(paired.paired.filter((d) => d.heldOut).map((d) => d.deltaMinutes)).toEqual([-10, -10, -10]);
});

it("follows a cycling background through the July race into a second event without leaking later goals", { timeout: 90000 }, async () => {
  const bodies: string[] = [];
  const season = await runLongitudinal({ label: "two-events", profile: "cyclist", ask: mock(bodies) });
  expect(season.weeks).toHaveLength(38);
  expect(season.weeks[25]?.next?.weekStart).toBe("2027-07-19");
  expect(season.weeks[37]?.review.kind).toBe("written");
  expect(bodies[0]).toContain("Autumn ride");
  expect(bodies.slice(0, 53).some((body) => body.includes("six hours weekly again"))).toBe(false);
  expect(bodies[53]).toContain("six hours weekly again");
  expect(() => compareRuns(season, { ...season, label: "other", profile: "runner" })).toThrow(/profile/);
});

it("applies a valid season proposal before the next layout and stops at an unreadable review", async () => {
  const base = mock([]);
  const ask: typeof askCoach = async (config, call, deps) => {
    const result = await base(config, call, deps);
    if (call.system === WEEK_LAYOUT_SYSTEM) return result;
    if (call.system === ROADMAP_SYSTEM) {
      const first = JSON.parse(call.prepared.body).brief.training.roadmap.revising.current[0];
      const targets = { ...first.targets, run: Math.round(first.targets.run / 2) };
      return { ...result, text: JSON.stringify({ id: "change", phases: [{ ...first, id: "ease", targets }], tradeoffs: ["Less running."] }) };
    }
    return { ...result, text: call.day === "2027-01-24" ? JSON.stringify({ summary: "Review.", questions: [], suggestion: null, change: "Reduce the first phase." }) : "{}" };
  };
  const run = await runLongitudinal({ ask, weeks: 3, label: "change" });
  expect(run.weeks[0]?.revision).toMatchObject({ kind: "applied" });
  expect(run.weeks[1]?.target).toEqual(run.weeks[0]?.next);
  expect(run.weeks[1]?.review).toMatchObject({ kind: "failed", code: "not_read" });
  expect(run.weeks).toHaveLength(2);
});

it("resumes without re-asking completed calls and stops on injected failure or label mismatch", async () => {
  const dir = mkdtempSync(join(tmpdir(), "synthetic-coach-"));
  try {
    const options = { checkpoint: join(dir, "tape.json"), label: "one", weeks: 6 };
    const bodies: string[] = [];
    const ask = mock(bodies);
    await expect(runLongitudinal({ ...options, ask: async (...args) => {
      if (bodies.length === 11) throw new Error("Stop");
      return ask(...args);
    } })).rejects.toThrow("Stop");
    const resumed = await runLongitudinal({ ...options, ask });
    expect(resumed.calls).toBe(12);
    expect(bodies).toHaveLength(12);
    await expect(runLongitudinal({ ...options, label: "other", ask })).rejects.toThrow("Checkpoint mismatch");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
