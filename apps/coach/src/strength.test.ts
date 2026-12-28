import { describe, expect, it } from "vitest";
import { consult, context } from "./head-coach";
import { previousSets } from "./recall";
import { example, sampleOutlook, walkthrough } from "./sample";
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
      "2027-04-18": { focus: "Run", rationale: "First race", outlook: sampleOutlook, buildUp: [phases[0]] },
      "2027-06-20": { focus: "Endurance", rationale: "Prepare for the ride", outlook: sampleOutlook, buildUp: [] },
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
// The stored journal gives every session an id; links are made to those.
const identified = (state: Journal) => {
  state.accepted!.sessions.forEach(item => { item.id ??= crypto.randomUUID(); });
  return state;
};
const first = async (recovery = false) => identified(reload(decide(await propose(
  { ...walkthrough(), accepted: null }, "plan", reply(["Back squat"], recovery)), true)));
const following = async (state: Journal, recovery = false) =>
  reload(decide(await propose(state, "next", reply(["Back squat"], recovery, "strength", true)), true));

describe("main lift loading", () => {
  it("keeps two exposures of the named lift across sports even when more recent workouts contain other lifts", () => {
    const training = (kg: number): Evidence => ({ ...athlete, history: [
      { date: "2027-01-03", sport: "strength", minutes: 40, sets: [{ exercise: "Back squat", reps: 5, kg: 90 }] },
      { date: "2027-01-07", sport: "hyrox", minutes: 50, sets: [{ exercise: "Back squat", reps: 5, kg, rpe: 8 }] },
      ...Array.from({ length: 18 }, (_, i) => ({
        date: `2027-01-${10 + i}`, sport: i % 2 ? "strength" : "hyrox", minutes: 30,
        sets: [{ exercise: "Front squat", reps: 5, kg: 60 }],
      })),
    ] });
    const brief = (kg: number) => context(training(kg), walkthrough(), "Plan next week");
    const up = brief(100), down = brief(80);
    expect(up.recent).toEqual(down.recent);
    for (const data of [up, down]) {
      const sets = data.last.flatMap(s => s.sets?.filter(set => set.exercise === "Back squat") ?? []);
      expect(sets.map(s => s.kg)).toEqual([90, data === up ? 100 : 80]);
    }
  });

  it("shows only the previous day's measured sets for the exact lift, never today's or a future result", () => {
    const sets = [{ exercise: "Back squat", reps: 4, kg: 95, rpe: 7 }, { exercise: "Back squat", reps: 3 }];
    const read: Evidence = { ...athlete, history: [
      { date: "2027-02-06", sport: "strength", minutes: 40, sets: [...sets, { exercise: "Front squat", kg: 55 }] },
      { date: "2027-02-07", sport: "strength", minutes: 30, sets: [{ exercise: "Back squat", reps: 5, kg: 100 }] },
      { date: "2027-02-08", sport: "strength", minutes: 10, sets: [{ exercise: "Back squat", reps: 2, kg: 120 }] },
    ] };
    expect(previousSets(read, "2027-02-07", "Back squat")).toEqual({ date: "2027-02-06", sets });
    expect(previousSets(read, "2027-02-09", "Back squat")?.date).toBe("2027-02-07");
    expect(previousSets(read, "2027-02-06", "Back squat")).toBeUndefined();
    expect(previousSets({ ...read, maxes: [...read.maxes, ...read.maxes] }, "2027-02-09", "Back squat")).toBeUndefined();
  });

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

  it("DC-K4: after a gap, offers the previous, earned and lighter doses without silently advancing", async () => {
    const trained = await first();
    const session = trained.accepted!.sessions[0]!;
    trained.links = [{ sessionId: session.id!, refs: ["record"] }];
    const output = reply(["Back squat"], false, "strength", true);
    const later = { ...athlete, live: true as const, asOf: "2027-03-01", history: [{
      date: sessionDate(trained.week, session.day), sport: "strength", minutes: 40, refs: ["record"], sets: asPrescribed(trained),
    }] };
    const input = { athlete: later, state: trained, action: "next" as const, question: "Resume" };
    await expect(consult(input, async () => output)).rejects.toThrow();
    const { recoveryWeek: _, ...base } = output.proposal;
    for (const [returnToLifting, target] of [["repeat", 107.5], ["continue", 115], ["lighter", 92.5]] as const) {
      const answer = await consult(input, async (_, raw) => {
        const brief = JSON.parse(raw);
        expect(brief.strengthChoices).toMatchObject({
          lastPlannedWeek: trained.week,
          repeat: [{ exercise: "Back squat", kg: 107.5 }],
          continue: [{ exercise: "Back squat", kg: 115 }],
          lighter: [{ exercise: "Back squat", kg: 92.5 }],
        });
        return { message: "Review after the break", proposal: { ...base, returnToLifting } };
      });
      const draft = reload(respond(later, trained, input.question, answer, "next"));
      expect(squat(draft).kg).toBe(target);
      expect(draft.accepted).toEqual(trained.accepted);
      expect(squat(decide(draft, true, later)).kg).toBe(target);
    }
    const continuous = { ...later, asOf: "2027-02-15" };
    const next = await consult({ ...input, athlete: continuous }, async () => output);
    expect(next.proposal?.sessions[0]?.lifts?.[0]?.kg).toBe(115);
  });

  it("needs each prescribed session's own sets before the wave moves on", async () => {
    const output = reply(["Back squat"]);
    const properties: Record<string, unknown[]> = output.proposal.week;
    properties.Thu = [{ ...(properties.Tue![0] as object), purpose: "Second squat day" }];
    const week = identified(reload(decide(await propose({ ...walkthrough(), accepted: null }, "plan", output), true)));
    const [tue, thu] = week.accepted!.sessions;
    const sets = asPrescribed(week);
    const next = async (state: Journal, data = athlete) =>
      squat(await propose(state, "next", reply(["Back squat"], false, "strength", true), data)).percent;
    const log = (state: Journal, item: typeof tue) =>
      recordResult(state, { session: item!, minutes: 40, effort: null, feedback: "", sets });
    expect(await next(log(week, tue))).toBe(75);
    expect(await next(log(log(week, tue), thu))).toBe(80);

    const watch = (day: "Tue" | "Thu", ref: string) =>
      ({ date: sessionDate(week.week, day), sport: "strength", minutes: 40, refs: [ref], sets });
    const live = (...records: ReturnType<typeof watch>[]) => ({ ...athlete, live: true as const,
      asOf: sessionDate(week.week, "Sun"), history: [...athlete.history, ...records] });
    const link = (state: Journal, item: typeof tue, ref: string) =>
      ({ ...state, links: [...state.links, { sessionId: item!.id!, refs: [ref] }] });
    const both = live(watch("Tue", "a"), watch("Thu", "b"));
    expect(await next(week, both)).toBe(75);
    expect(await next(link(week, tue, "a"), both)).toBe(75);
    expect(await next(link(link(week, tue, "a"), thu, "b"), both)).toBe(80);
    expect(await next(link(log(week, tue), tue, "a"), live(watch("Tue", "a")))).toBe(75);
    expect(await next(link(log(week, tue), thu, "a"), live(watch("Tue", "a")))).toBe(75);
    expect(await next(link(log(week, tue), thu, "b"), live(watch("Thu", "b")))).toBe(80);
  });

  it("does not load a max so small that a lighter week rounds to nothing", async () => {
    const tiny = { ...athlete, maxes: [{ exercise: "Back squat", kg: 1.5, loadable: true as const }] };
    await expect(propose({ ...walkthrough(), accepted: null }, "plan", reply(["Back squat"]), tiny)).rejects.toThrow();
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
