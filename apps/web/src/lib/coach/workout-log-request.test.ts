import { afterEach, describe, expect, it, vi } from "vitest";
import { CoachProviderError, type CoachResult } from "./provider";
import { raw } from "./reply-fixtures";
import type { Ask } from "./week-run";
import { readWorkoutLog } from "./workout-log-request";
import { WORKOUT_LOG_SYSTEM } from "./workout-log";

const TODAY = "2027-01-17";
const answer = (text: string, costUsd = 0.03): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const workout = (over: Record<string, unknown> = {}) => JSON.stringify({
  date: TODAY, time: null, title: "Chest", exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 3, reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }], cardio: [], notes: null, ...over,
});
const asking = (text: string, costUsd = 0.03) => vi.fn<Ask>(async () => answer(text, costUsd));

afterEach(() => vi.restoreAllMocks());

describe("reading a workout the athlete told", () => {
  it("asks once, with their words, the catalog and the movements they logged lately, and sends nothing from the watch or the health record", async () => {
    const ask = asking(workout());
    const read = await readWorkoutLog({ raw, said: "bench 3x5 at 80", ask });
    expect(ask).toHaveBeenCalledTimes(1);
    const call = ask.mock.calls[0]![0];
    expect(call.system).toBe(WORKOUT_LOG_SYSTEM);
    const sent = JSON.parse(call.prepared.body) as { catalog: string[]; brief: { kind: string; training: Record<string, unknown> }; garmin: unknown; biometrics: unknown; memory: unknown[]; limitations: { shared: boolean } };
    expect(sent.brief).toMatchObject({ kind: "workout-log", training: { said: "bench 3x5 at 80", today: TODAY } });
    expect(sent.brief.training["recent"]).toEqual(expect.arrayContaining(["bench-press-flat"]));
    expect(sent.catalog.some((line) => line.startsWith("bench-press-flat|"))).toBe(true);
    expect(sent).toMatchObject({ garmin: null, biometrics: null, memory: [], limitations: { shared: false } });
    expect(call.prepared.manifest.tiers).toEqual(["training"]);
    expect(call.prepared.body).not.toMatch(/sleep|hrv|resting/i);
    expect(read).toMatchObject({ status: "read", costUsd: 0.03, checked: { ok: true, log: { date: TODAY, exercises: [{ slug: "bench-press-flat" }] } } });
  });

  it("is worked out against the athlete's record: a load the record does not back comes back as a warning", async () => {
    const read = await readWorkoutLog({ raw, said: "bench 3x5 at 800", ask: asking(workout({ exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 3, reps: 5, kg: 800, seconds: null, metres: null, rpe: null }] }] })) });
    expect(read).toMatchObject({ status: "read", checked: { ok: true, warnings: [expect.stringContaining("800 kg is more than double the heaviest you've logged in the last 10 weeks")] } });
  });

  it("reports what it cost on every path, and says why when it failed", async () => {
    expect(await readWorkoutLog({ raw, said: "x", ask: vi.fn<Ask>(async () => { throw new CoachProviderError("timeout", "slow"); }) })).toEqual({ status: "failed", code: "timeout", costUsd: 0 });
    expect(await readWorkoutLog({ raw, said: "x", ask: vi.fn<Ask>(async () => { throw new Error("boom"); }) })).toEqual({ status: "failed", code: "error", costUsd: 0 });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await readWorkoutLog({ raw, said: "x", ask: asking("no json", 0.04) })).toEqual({ status: "failed", code: "not_read", costUsd: 0.04 });
    expect(await readWorkoutLog({ raw, said: "x", ask: asking(workout({ date: "2027-02-01" }), 0.05) })).toMatchObject({ status: "read", costUsd: 0.05, checked: { ok: false, kind: "refused" } });
    expect(await readWorkoutLog({ raw, said: "x", ask: asking(workout({ exercises: [{ name: "zercher", slug: null, sets: [{ count: 1, reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }] }), 0.06) })).toMatchObject({ status: "read", costUsd: 0.06, checked: { ok: false, kind: "unmatched" } });
  });

  it("says in the log, with counts and codes and none of their words, why no workout came of it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const said = "Zercher squats 5x5 at 90 for Marit";
    await readWorkoutLog({ raw, said, ask: asking(workout({ title: "Marit's legs", date: "2027-02-01", exercises: [{ name: "Zercher squats", slug: null, sets: [{ count: 5, reps: 5, kg: 90, seconds: null, metres: null, rpe: null }] }] })) });
    await readWorkoutLog({ raw, said, ask: asking(workout({ exercises: [{ name: "Zercher squats", slug: null, sets: [{ count: 5, reps: 5, kg: 90, seconds: null, metres: null, rpe: null }] }] })) });
    await readWorkoutLog({ raw, said, ask: asking(`{"date": "${TODAY}", "title": "Zercher squats", "exercises": "x", "cardio": []}`) });
    const lines = error.mock.calls.map((call) => String(call[0]));
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => JSON.parse(line).event)).toEqual(["coach_log_refused", "coach_log_refused", "coach_log_refused"]);
    expect(lines.map((line) => JSON.parse(line).kind)).toEqual(["refused", "unmatched", "not_read"]);
    expect(lines.join("")).not.toMatch(/Zercher|Marit|squat/i);
  });

  it("checks each workout told in the message against the day and the catalog on its own, and says in the log which one was refused and none of their words", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const swim = { name: "swim", slug: null, modality: "swim", minutes: 42, km: 1.2 };
    const run = { name: "run", slug: "run-easy-z2", modality: null, minutes: 63, km: 9.37 };
    const told = (also: unknown[]) => JSON.stringify({ date: TODAY, time: null, title: "Swim", exercises: [], cardio: [swim], notes: null, also });
    const both = await readWorkoutLog({ raw, said: "swam and ran", ask: asking(told([{ date: TODAY, time: "17:00", title: "Run", exercises: [], cardio: [run], notes: null }]), 0.05) });
    expect(both).toMatchObject({ status: "read", costUsd: 0.05, checked: { ok: true, log: { title: "Swim", cardio: [{ modality: "swim" }] } }, also: [{ ok: true, log: { title: "Run", time: "17:00", cardio: [{ slug: "run-easy-z2" }] } }] });
    expect(error).not.toHaveBeenCalled();
    const one = await readWorkoutLog({ raw, said: "swam", ask: asking(told([])) });
    expect(one).not.toHaveProperty("also");
    const partly = await readWorkoutLog({ raw, said: "swam and ran", ask: asking(told([{ date: "2027-03-01", time: null, title: "Run", exercises: [], cardio: [run], notes: null }])) });
    expect(partly).toMatchObject({ status: "read", checked: { ok: true }, also: [{ ok: false, kind: "refused" }] });
    const [line] = error.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
    expect(line).toMatchObject({ event: "coach_log_refused", kind: "refused", workout: 1, exercises: 0, cardio: 1 });
    expect(JSON.stringify(line)).not.toMatch(/swam|swim|run/i);
  });

  it("asks the question once and makes no workout while it is open, whatever else it read", async () => {
    const told = JSON.stringify({ date: TODAY, time: null, title: "Ride", exercises: [], cardio: [{ name: "ride", slug: "bike-outdoor-easy", modality: null, minutes: 50, km: null }], notes: null, also: [], ask: ["Were the ride and the run one session or two?"] });
    expect(await readWorkoutLog({ raw, said: "rode then ran", ask: asking(told, 0.04) })).toEqual({ status: "asking", ask: ["Were the ride and the run one session or two?"], costUsd: 0.04 });
    expect(await readWorkoutLog({ raw, said: "two", ask: asking(told, 0.04), earlier: [{ on: TODAY, said: "rode then ran", asked: ["Were the ride and the run one session or two?"] }] })).toMatchObject({ status: "read", checked: { ok: true } });
  });

  it("asks nothing when the export holds no day to work from", async () => {
    const ask = asking(workout());
    expect(await readWorkoutLog({ raw: { ...raw, exported_at: undefined }, said: "x", ask })).toEqual({ status: "failed", code: "no_date", costUsd: 0 });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("a workout the reader needs to know more of", () => {
  const bare = (over: Record<string, unknown> = {}) => workout({ exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 1, reps: 5, kg: null, seconds: null, metres: null, rpe: null }] }], ask: ["What weight did you use for the bench?"], ...over });
  const said = "bench 1x5";
  const COACH_ASKED = ["Which sets, reps and weights?"];

  it("is a question for the athlete and no workout, with what the reading cost", async () => {
    const ask = asking(bare(), 0.04);
    expect(await readWorkoutLog({ raw, said, ask })).toEqual({ status: "asking", ask: ["What weight did you use for the bench?"], costUsd: 0.04 });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("is a workout and not a question, for the same reading, when the coach asked about the last words already", async () => {
    const reading = bare();
    expect(await readWorkoutLog({ raw, said, ask: asking(reading), earlier: [{ on: TODAY, said: "bench", asked: [] }] })).toMatchObject({ status: "asking" });
    const read = await readWorkoutLog({ raw, said, ask: asking(reading, 0.05), earlier: [{ on: TODAY, said: "bench", asked: COACH_ASKED }] });
    expect(read).toMatchObject({ status: "read", costUsd: 0.05, checked: { ok: true, log: { exercises: [{ slug: "bench-press-flat" }] } } });
  });

  it("asks again only when what the coach asked is not about the last words: a question put before something else they said is no question about these", async () => {
    const earlier = [{ on: TODAY, said: "bench", asked: COACH_ASKED }, { on: TODAY, said: "my knee hurts", asked: [] }];
    expect(await readWorkoutLog({ raw, said, ask: asking(bare()), earlier })).toMatchObject({ status: "asking" });
    expect(await readWorkoutLog({ raw, said, ask: asking(bare()), earlier: [...earlier].reverse() })).toMatchObject({ status: "read" });
  });

  it("is a workout as it always was when it asks nothing, whether or not there are earlier words", async () => {
    for (const earlier of [undefined, [], [{ on: TODAY, said: "bench", asked: COACH_ASKED }]]) {
      expect(await readWorkoutLog({ raw, said, ask: asking(workout({ ask: [] })), ...(earlier ? { earlier } : {}) }), JSON.stringify(earlier)).toMatchObject({ status: "read", checked: { ok: true } });
    }
  });

  it("is not read when the questions are not of the shape, and the reading is still counted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const ask of [["a", "b", "c", "d"], ["x".repeat(161)], "What weight?", [""]]) {
      expect(await readWorkoutLog({ raw, said, ask: asking(bare({ ask }), 0.03) }), JSON.stringify(ask)).toEqual({ status: "failed", code: "not_read", costUsd: 0.03 });
    }
  });

  it("is told what they said before and what the coach asked after it, and nothing else of the conversation", async () => {
    const ask = asking(workout());
    await readWorkoutLog({ raw, said: "100, 80", ask, earlier: [{ on: "2027-01-16", said: "squat, bench", asked: COACH_ASKED }] });
    const sent = JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: Record<string, unknown> } };
    expect(sent.brief.training["earlier"]).toEqual([{ on: "2027-01-16", said: "squat, bench", coachAsked: COACH_ASKED }]);
    const plain = asking(workout());
    await readWorkoutLog({ raw, said: "100, 80", ask: plain });
    expect(JSON.parse(plain.mock.calls[0]![0].prepared.body).brief.training).not.toHaveProperty("earlier");
  });
});
