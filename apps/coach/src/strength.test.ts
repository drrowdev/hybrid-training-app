import { describe, expect, it } from "vitest";
import { consult } from "./head-coach";
import { example, walkthrough } from "./sample";
import { decide, journal, planningState, recordResult, respond, sessionDate, type Evidence, type Journal } from "./training";

const athlete: Evidence = { ...example, maxes: [
  { exercise: "Back squat", kg: 142.5, loadable: true },
  { exercise: "Pull-up", kg: 110 },
] };
const phases = walkthrough().accepted!.phases;
const reply = (lifts: string[] | null, recoveryWeek = false, sport = "strength", carry = false) => ({
  message: "Proposed week",
  proposal: {
    ...(carry ? {} : { milestones: {
      "2027-04-18": { focus: "Run", rationale: "First race", buildUp: [phases[0]] },
      "2027-06-20": { focus: "Endurance", rationale: "Prepare for the ride", buildUp: [] },
    } }),
    progression: "Build", reassess: "Compare effort",
    ...(recoveryWeek === null ? {} : { recoveryWeek }),
    week: Object.fromEntries(walkthrough().available.map(d => [d, d === "Tue"
      ? [{ sport, minutes: 40, purpose: "Strength", steps: ["Warm up first"], lifts }] : []])),
  },
});

type Offered = { recoveryWeek?: unknown; week: { properties: { Tue: { items: { properties: Record<string, unknown> } } } } };
async function propose(state: Journal, action: "plan" | "adjust" | "next", output: ReturnType<typeof reply>, data = athlete) {
  const response = await consult({ athlete: data, state, action, question: "Plan" }, async () => output);
  return respond(data, state, "Plan", response, action);
}
const reload = (state: Journal) => journal.parse(JSON.parse(JSON.stringify(state)));
const squat = (state: Journal) => (state.pending ?? state.accepted)!.sessions[0]!.lifts![0]!;
const asPrescribed = (state: Journal) => state.accepted!.sessions[0]!.lifts!.flatMap(l =>
  Array.from({ length: l.setsMin }, () => ({ exercise: l.exercise, reps: l.repsMin, kg: l.kg })));
const train = (state: Journal, minutes = 40, sets = minutes ? asPrescribed(state) : []) =>
  recordResult(state, { session: state.accepted!.sessions[0]!, minutes, effort: null, feedback: "", sets });
const first = async (recovery = false) => reload(decide(await propose(
  { ...walkthrough(), accepted: null }, "plan", reply(["Back squat"], recovery)), true));
const following = async (state: Journal, recovery = false) =>
  reload(decide(await propose(state, "next", reply(["Back squat"], recovery, "strength", true)), true));

describe("main lift loading", () => {
  it("turns a named lift into sets, reps and weight from the saved max, lighter in a recovery week", async () => {
    expect(squat(await first())).toEqual({
      exercise: "Back squat", setsMin: 3, setsMax: 5, repsMin: 5, repsMax: 5, percent: 75, kg: 107.5, maxKg: 142.5,
    });
    expect(squat(await first(true))).toMatchObject({ setsMin: 3, setsMax: 3, percent: 65, kg: 92.5 });
  });

  it("offers only lifts with a usable max and leaves other work to effort", async () => {
    const offered = async (data: Evidence) => {
      let schema = "";
      await consult({ athlete: data, state: walkthrough(), action: "adjust", question: "Plan" }, async (_, __, s) => {
        schema = JSON.stringify(s);
        return reply(null, false);
      }).catch(() => {});
      return schema;
    };
    expect(await offered(athlete)).toContain("Back squat");
    expect(await offered(athlete)).not.toContain("Pull-up");
    expect(await offered({ ...athlete, maxes: [{ exercise: "Pull-up", kg: 110 }] })).not.toContain("recoveryWeek");
    await expect(propose({ ...walkthrough(), accepted: null }, "plan", reply(["Pull-up"]))).rejects.toThrow();
    const state = decide(await propose({ ...walkthrough(), accepted: null }, "plan", reply(null)), true);
    expect(state.accepted!.sessions[0]!.lifts).toBeUndefined();
    expect(state.accepted!.loading).toBeUndefined();
  });

  it("uses the saved max of the named lift only", async () => {
    const held = { ...athlete, maxes: [{ exercise: "Trap bar deadlift", kg: 181, loadable: true as const }] };
    const state = await propose({ ...walkthrough(), accepted: null }, "plan", reply(["Trap bar deadlift"], false, "hyrox"), held);
    expect(squat(state)).toMatchObject({ exercise: "Trap bar deadlift", percent: 75, kg: 135, maxKg: 181 });
    await expect(propose({ ...walkthrough(), accepted: null }, "plan", reply(["Trap bar deadlift"], false, "run"), held))
      .rejects.toThrow("Name lifts only for strength or HYROX");
  });

  it("does not load a name that two saved maxes share", async () => {
    const shared = { ...athlete, maxes: [...athlete.maxes, { exercise: "Back squat", kg: 100 }] };
    await expect(propose({ ...walkthrough(), accepted: null }, "plan", reply(["Back squat"]), shared)).rejects.toThrow();
  });

  it("moves to the next wave week only after the lifts were trained, and keeps it through adjustments", async () => {
    const week = await first();
    expect(squat(await propose(week, "adjust", reply(["Back squat"]))).percent).toBe(75);
    expect(squat(await following(week)).percent).toBe(75);
    expect(squat(await following(train(week, 0))).percent).toBe(75);
    const second = await following(reload(train(week)));
    expect(squat(second)).toMatchObject({ percent: 80, kg: 115 });
    expect(planningState(second, "next").week).not.toBe(second.week);
  });

  it("needs the logged sets of the lift, not a session on that day or a link to it", async () => {
    const week = await first();
    const planned = week.accepted!.sessions[0]!;
    const date = sessionDate(week.week, planned.day);
    const set = { exercise: "Back squat", reps: 5, kg: 107.5 };
    const linked = { ...week, links: [{ sessionId: planned.id!, refs: ["watch"] }] };
    const percent = async (...records: (typeof set | { exercise: string; reps: number })[][]) => {
      const data = { ...athlete, live: true as const, asOf: sessionDate(week.week, "Sun"), history: [...athlete.history,
        ...records.map(sets => ({ date, sport: "strength", minutes: 40, refs: ["watch"], sets }))] };
      return squat(await propose(linked, "next", reply(["Back squat"], false, "strength", true), data)).percent;
    };
    expect(await percent([])).toBe(75);
    expect(await percent([set, set, { ...set, kg: 60 }])).toBe(75);
    expect(await percent([set, set, { ...set, reps: 2 }])).toBe(75);
    expect(await percent([set, set, { exercise: "Back squat", reps: 5 }])).toBe(75);
    expect(await percent(Array(3).fill({ ...set, exercise: "Front squat" }))).toBe(75);
    expect(await percent([set, set], [set, set])).toBe(75);
    expect(await percent([set, set, set])).toBe(80);
  });

  it("holds the week when only one of two prescribed lifts was logged", async () => {
    const data = { ...athlete, maxes: [...athlete.maxes, { exercise: "Bench press", kg: 92, loadable: true as const }] };
    const week = reload(decide(await propose(
      { ...walkthrough(), accepted: null }, "plan", reply(["Back squat", "Bench press"]), data), true));
    const percent = async (sets: ReturnType<typeof asPrescribed>) => squat(await propose(
      train(week, 40, sets), "next", reply(["Back squat"], false, "strength", true), data)).percent;
    expect(await percent(asPrescribed(week).filter(s => s.exercise === "Back squat"))).toBe(75);
    expect(await percent(asPrescribed(week))).toBe(80);
  });

  it("does not spend a wave week on a recovery week, and restarts the wave instead of testing a max", async () => {
    let state = await following(train(await first()));
    state = await following(train(state), true);
    expect(squat(state).percent).toBe(65);
    const percents: number[] = [];
    for (let i = 0; i < 6; i++) {
      state = await following(train(state));
      percents.push(squat(state).percent);
    }
    expect(percents).toEqual([85, 75, 80, 80, 75, 80]);
  });
});
