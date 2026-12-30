import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { example, sampleOutlook } from "../../../../coach/src/sample";
import { replayHeadCoach } from "../../../scripts/head-coach-replay";

const folder = () => mkdtempSync(join(tmpdir(), "head-coach-"));
const lift = { sport: "strength", minutes: 30, purpose: "Maintain", stepMinutes: null,
  steps: [{ exercise: "Front squat", restSeconds: 120, cue: "steady_speed", choice: "continue" }] };
const run = { sport: "run", minutes: 35, purpose: "Aerobic", steps: ["Easy running"], stepMinutes: [35] };
const ride = { ...run, sport: "bike", steps: ["Easy riding"] };
const milestones = example.goals.flatMap(goal => goal.date ? [{
  through: goal.date, focus: goal.title, rationale: "Build gradually.",
  outlook: { ...sampleOutlook, paused: [], restReason: null, bridge: null },
}] : []);
const first = { message: { why: "The last longer effort was hard.", tradeoff: "Keep the effort comfortable rather than extending it.",
  basedOn: [{ date: "2027-02-06", sport: "bike" }] }, followUp: null, proposal: {
  progression: "Build", reassess: "Compare effort on the same route.", milestones, paused: [], restReason: null,
  intent: ["run", "strength", "bike"], week: { Mon: [run], Tue: [lift], Thu: [], Sat: [ride] },
} };

function request(dir: string, key: string) {
  const wire = JSON.parse(readFileSync(join(dir, `${key}.request.json`), "utf8"));
  return JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
}

it("branches from identical work without counting optional sets, guessing distance or losing the booked swim", async () => {
  const dir = folder();
  try {
    const initial = await replayHeadCoach(dir, "steady");
    expect(initial.turns).toEqual([]);
    writeFileSync(join(dir, `${initial.next}.reply.json`), JSON.stringify(first));
    const steady = await replayHeadCoach(dir, "steady");
    const hard = await replayHeadCoach(dir, "hard");
    const partial = await replayHeadCoach(dir, "partial");
    expect(hard.turns).toEqual(steady.turns);
    expect(partial.turns).toEqual(steady.turns);
    expect(steady.turns).toMatchObject([{ attempts: 1, plannedMinutes: 100, longestRun: 35 }]);
    const brief = request(dir, steady.next!);
    expect(brief.previousWeek.sessions[0]).not.toHaveProperty("metres");
    expect(brief.previousWeek.sessions[0].effort).toBe(4);
    expect(brief.previousWeek.sessions[1].sets).toMatchObject([{ reps: 5, n: 3 }]);
    expect(brief.fixedBookings).toMatchObject([{ minutes: 35 }]);
    expect(request(dir, hard.next!).previousWeek.sessions[0].effort).toBe(8);
    const short = request(dir, partial.next!);
    expect(short.previousWeek.sessions[1].sets).toMatchObject([{ reps: 5, n: 2 }, { reps: 4 }]);
    expect(short.strengthChoices.continue[0].kg).toBeLessThan(brief.strengthChoices.continue[0].kg);
    const followUp = { date: "2027-02-08", sport: "run", text: "What effort did you intend?" };
    writeFileSync(join(dir, `${partial.next}.reply.json`), JSON.stringify({
      message: first.message, followUp, seasonReview: { comparison: "Effort needs checking.", path: "Hold.", decision: "uncertain" },
      proposal: { ...first.proposal, milestones: null, revision: null, intent: ["bike"], week: { Mon: [], Thu: [], Sat: [ride] } },
    }));
    const continued = await replayHeadCoach(dir, "partial");
    expect(continued.turns[1]).toMatchObject({ kind: "proposal", bookedMinutes: 35, plannedMinutes: 70, question: followUp.text });
    expect(request(dir, continued.next!).openQuestion.performance).toMatchObject({ date: followUp.date, sport: followUp.sport });
    writeFileSync(join(dir, `${hard.next}.reply.json`), JSON.stringify({ proposal: null,
      message: "Check the unexpected change.", followUp: "What changed on the run?",
      seasonReview: { comparison: "High effort.", path: "Check conditions.", decision: "uncertain" } }));
    const asked = await replayHeadCoach(dir, "hard");
    expect(asked.next).toBeNull();
    expect(asked.turns[1]).toMatchObject({ kind: "question", workouts: [], question: expect.any(String),
      bookedMinutes: 35, plannedMinutes: null, longestRun: null });
    expect((await replayHeadCoach(dir, "steady")).next).toBe(steady.next);
    writeFileSync(join(dir, `${steady.next}.reply.json`), JSON.stringify({
      message: first.message, followUp: null, seasonReview: { comparison: "No clear trend.", path: "Hold.", decision: "retain" },
      proposal: { ...first.proposal, milestones: null, revision: null, intent: [], week: { Mon: [], Thu: [], Sat: [] } },
    }));
    expect((await replayHeadCoach(dir, "steady", 2)).turns[1]).toMatchObject({
      kind: "proposal", workouts: [], bookedMinutes: 35, plannedMinutes: 35, longestRun: 0,
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("retains the first failed attempt, replays the correction and refuses stale request files", async () => {
  const dir = folder();
  try {
    const { next } = await replayHeadCoach(dir, "steady", 1);
    writeFileSync(join(dir, `${next}.reply.json`), "{");
    const repair = await replayHeadCoach(dir, "steady", 1);
    expect(repair.turns).toHaveLength(0);
    expect(repair.next).not.toBe(next);
    writeFileSync(join(dir, `${repair.next}.reply.json`), JSON.stringify(first));
    const result = await replayHeadCoach(dir, "steady", 1);
    expect(result.turns).toMatchObject([{ attempts: 2, plannedMinutes: 100 }]);
    expect(result.next).toBeNull();
    writeFileSync(join(dir, `${next}.request.json`), "{}");
    await expect(replayHeadCoach(dir, "steady", 1)).rejects.toThrow("Replay request changed");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
