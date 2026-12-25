import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { compareRuns, deliveryTrace, runLongitudinal } from "../../../scripts/coach-longitudinal";
import { probes, reports } from "../../../scripts/coach-longitudinal-cases";
import { observedReply, simulatedPool, simulatedWork } from "../../../scripts/coach-simulated-work";
import { weekToRows } from "./coach-program";
import { sharedSeedCatalog } from "./seed-catalog";
import type { LayoutSession } from "./week-layout";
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

it("logs the actual ordered calendar sets and changes effort when the next prescription changes", () => {
  const simulate = (kg: number, fraction: number) => {
    const observe = simulatedWork({ "bench-press-flat": 75 });
    const press = (weight: number, date: string, portion: number) => {
      const session: LayoutSession = { modality: "strength", title: "Press", minutes: 25, intensity: "moderate",
        parts: [4, 4, 5].map((reps) => ({ kind: "movement", role: "main", slug: "bench-press-flat", sets: 1, reps, load: `${weight} kg` })) };
      const calendar = weekToRows({ weekStart: date, reasons: [], days: { Mon: [session], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } },
        { today: date, catalog: sharedSeedCatalog(), weekIndex: 0 });
      return observe(date, session, calendar.rows[0]!.prescription, { fraction: portion });
    };
    const before = press(75, "2027-01-18", 1);
    const after = press(kg, "2027-01-25", fraction);
    if (kg === 75 && fraction === 1) expect(after.sets).toEqual(before.sets);
    return after;
  };
  const normal = simulate(75, 1);
  expect(normal.sets.map((s) => [s.weight_kg, s.reps])).toEqual([[75, 4], [75, 4], [75, 5]]);
  expect(simulate(65, 1).rpe!).toBeLessThan(simulate(85, 1).rpe!);
  expect(simulate(80, 0.5).sets.map((s) => s.reps)).toEqual([4, 4]);
  expect(simulate(80, 0)).toMatchObject({ sets: [], minutes: 0, rpe: null });
});

it("does not equate tonnage with set effort or partially completed hard work with easy training", () => {
  const observe = simulatedWork({ press: 80 });
  const session: LayoutSession = { title: "Press", modality: "strength", minutes: 2, intensity: "moderate" };
  const press = (targetWeightKg: number, reps: number) => observe("2027-01-18", session, {
    items: [{ movementId: "press", movementSlug: "press", kind: "main", reps, targetWeightKg, meta: { restSeconds: 180 } }],
  }, { fraction: 1 });
  expect(press(100, 3).rpe!).toBeGreaterThan(press(80, 5).rpe!);
  expect(press(60, 8).rpe!).toBeLessThan(press(80, 5).rpe!);
  expect(press(80, 5).minutes).toBeGreaterThan(session.minutes);
  expect(observe("2027-01-19", { modality: "bike", title: "Intervals", intensity: "hard", minutes: 60 }, undefined,
    { fraction: 0.95 })).toMatchObject({ minutes: 57, hard: true, rpe: 8 });
});

it("holds out a swim with long rests and a run after skipped rather than completed leg work", () => {
  expect(simulatedPool(1000, 130, 300)).toEqual({ moving: 1300, elapsed: 1600 });
  expect(simulatedPool(1000, 130, 60).moving).toBe(1300);
  const swim: LayoutSession = { modality: "swim", title: "Pool", intensity: "easy", minutes: 30, held: true };
  const pool = simulatedWork();
  expect(pool("2027-01-19", swim, undefined, { fraction: 1, pool: simulatedPool(1500, 140, 300) }).minutes).toBe(40);
  expect(pool("2027-01-19", swim, undefined, { fraction: 0.5, pool: simulatedPool(750, 140, 90) }).minutes).toBe(19);
  const nextRun = (fraction: number) => {
    const observe = simulatedWork();
    const day = "2027-01-18";
    const session: LayoutSession = { modality: "strength", title: "Squat", intensity: "moderate", minutes: 20,
      parts: [{ kind: "movement", role: "main", slug: "back-squat-high-bar", sets: 3, reps: 5, load: "60 kg" }] };
    const rows = weekToRows({ weekStart: day, reasons: [], days: { Mon: [session], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } },
      { today: day, catalog: sharedSeedCatalog(), weekIndex: 0 }).rows;
    observe(day, session, rows[0]!.prescription, { fraction });
    return observe("2027-01-19", { modality: "run", title: "Easy", minutes: 30, intensity: "easy" }, undefined, { fraction: 1, sensitiveLegs: true });
  };
  expect(nextRun(0).carry).toBe(false);
  expect(nextRun(0.95).carry).toBe(true);
  expect(nextRun(1).rpe!).toBeGreaterThan(nextRun(0).rpe!);
});

it("answers only after the question using work actually performed, without inventing an RIR load", async () => {
  const bodies: string[] = [];
  const base = mock(bodies);
  const result = await runLongitudinal({ label: "feedback", weeks: 2,
    respond: (question, observed) => question === "How did the lifting sets feel?"
      ? observedReply(observed.filter((row) => row.modality === "strength")) : null,
    ask: async (config, call, deps) => {
      const reply = await base(config, call, deps);
      return call.day === "2027-01-24" && call.system !== WEEK_LAYOUT_SYSTEM
        ? { ...reply, text: JSON.stringify({ ...JSON.parse(reply.text), questions: ["How did the lifting sets feel?", "Is the pool open?"] }) } : reply;
    } });
  const first = result.weeks[0]!;
  expect(first.observations[0]?.sets[0]?.weight_kg).toBeNull();
  const answer = first.answers[0]!.text.split("\n")[0]!;
  expect(first.answers).toHaveLength(1);
  expect(bodies[1]).not.toContain(answer);
  expect(bodies[2]).toContain(answer);
  expect(result.weeks[1]?.answers).toEqual([]);
});

it("feeds only elapsed evidence through generation, acceptance, calendar and review for 26 weeks", { timeout: 60000 }, async () => {
  const bodies: string[] = [];
  const baseline = await runLongitudinal({ label: "baseline", ask: mock(bodies) });
  expect(baseline.calls).toBe(52);
  expect(bodies.flatMap((body) => JSON.parse(body).brief.training.weekly?.racePreparation ?? []).map(({ stage }) => stage)).toEqual(["prepare", "race week"]);
  expect(baseline.weeks.map((w) => w.completedMinutes)).toEqual([
    150, 150, 150, 150, 150, 240, 240, 240, 240, 150, 0, 76, 122, 210, 210, 210, 210, 150, 150, 150, 150, 150, 150, 150, 150, 150,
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
