import { describe, expect, it } from "vitest";
import { consult, context } from "./head-coach";
import { previousSets } from "./recall";
import { recordedFigures } from "./proposal-evidence";
import { workoutInstructions, workoutSteps } from "./record";
import { example, sampleOutlook, walkthrough } from "./sample";
import { positions, prescribeLifts } from "./strength";
import { confirmLift, decide, journal, planningState, proposalIsCurrent, recordResult, remainingConflict, reply as browserReply, reportSkip, respond, reviewReady, sessionDate, start, type Evidence, type Journal, type Session } from "./training";
import { browserSnapshot } from "./live";

const athlete: Evidence = { ...example, maxes: [
  { exercise: "Back squat", kg: 142.5, loadable: true },
  { exercise: "Pull-up", kg: 110 },
] };
const phases = walkthrough().accepted!.phases;
const liftStep = (exercise: string, cue: string | number = "steady_speed", choice = "continue") => ({ exercise, cue, restSeconds: 120, choice });
const estimate = { ...sampleOutlook, paused: [], restReason: null };
const reply = (lifts: string[] | null, recoveryWeek = false, sport = "strength", carry = false) => ({
  ...(carry && { seasonReview: { decision: "retain", comparison: "No trend established.", path: "Check the next full set." } }),
  message: { basedOn: [], why: "No comparable work is available.", tradeoff: "Keep the effort submaximal and watch movement speed." },
  proposal: {
    ...(carry ? { revision: null, milestones: null } : { milestones: [
      { ...phases[0], outlook: estimate },
      { through: "2027-04-18", focus: "Run", rationale: "First race", outlook: estimate },
      { through: "2027-06-20", focus: "Endurance", rationale: "Prepare for the ride", outlook: estimate },
    ] }),
    intent: [sport], paused: [], restReason: null,
    progression: "Build", reassess: "Compare effort",
    week: Object.fromEntries(walkthrough().available.map(d => [d, d === "Tue"
      ? [{ sport, minutes: 40, purpose: "Strength", stepMinutes: null, steps: ["Warm up first", ...(lifts ?? []).map(name =>
        liftStep(name, "steady_speed", recoveryWeek ? "lighter" : "continue"))] }] : []])),
  },
});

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
  it.each([false, true])("DC-K4: revalidates each lift after sorting a mixed week (reversed: %s)", reversed => {
    const data: Evidence = { ...example, live: true, maxes: [
      { exercise: "Front squat", kg: 100, loadable: true }, { exercise: "Bench press", kg: 75, loadable: true },
    ] };
    const loading = positions(data.maxes.map(({ exercise }, i) => ({ exercise, week: 1, recovery: i === 0 })))!;
    const sessions: Session[] = data.maxes.map(({ exercise }, i) => ({
      day: i === 0 ? "Mon" : "Thu", sport: "strength", title: exercise, minutes: 35, purpose: "Practise",
      steps: ["Warm up", "Working sets"], lifts: prescribeLifts(data.maxes, [exercise], loading),
    }));
    const proposal = { ...walkthrough().accepted!, loading, sessions: reversed ? sessions.toReversed() : sessions };
    const state = reload(respond(data, start(data), "Plan", { message: "One lighter session", proposal }));
    expect(proposalIsCurrent(state, data)).toBe(true);
    expect(decide(state, true, data).accepted?.sessions).toEqual(sessions);

    const fallback = reload(state);
    const saved = fallback.pending!.loading!;
    saved.byLift = saved.byLift!.filter(row => row.recovery !== saved.recovery);
    expect(decide(fallback, true, data).accepted).toEqual(fallback.pending);
    saved.recovery = !saved.recovery;
    expect(proposalIsCurrent(fallback, data)).toBe(false);

    // All recovery weeks prescribe the same dose; checking only the kg would lose the earned position.
    const changed = reload(state);
    changed.pending!.loading!.byLift!.find(row => row.recovery)!.week++;
    expect(() => decide(changed, true, data)).toThrow();
    const dose = reload(state);
    dose.pending!.sessions[1]!.lifts![0]!.kg++;
    expect(() => decide(dose, true, data)).toThrow();
  });

  it("asks for a correction rather than inventing a set rule, even with no comparable work", async () => {
    const state = { ...walkthrough(), accepted: null };
    const input = { athlete, state, action: "plan" as const, question: "Plan", mode: "manual" as const };
    const missing = reply(null);
    missing.proposal.week.Tue![0]!.steps.push(liftStep("Back squat", "if you want to"));
    const answer = await consult(input, async (_, raw, schema) => {
      const data = JSON.parse(raw);
      if (!data.problem) return { ...missing, followUp: null };
      expect(schema.required).toEqual(["step"]);
      expect(raw).not.toContain("if you want to");
      return { step: liftStep("Back squat") };
    }, "one-shot");
    const plan = browserReply.parse(answer).proposal!;
    const lift = plan.sessions[0]!.lifts![0]!;
    const step = plan.sessions[0]!.steps[1]!;
    expect(step).toContain("last rep");
    expect(step).toContain(`${lift.setsMin} sets`);
    expect(step).toContain(`${lift.setsMax} total`);
    await expect(propose(state, "plan", missing)).rejects.toThrow();
    const fixed = (await first(true)).accepted!.sessions[0]!.steps[1]!;
    expect(fixed).toContain("Back squat");
    expect(fixed).not.toMatch(/add|total/i);
  });

  it("keeps the model's selection test with the lift as comparable evidence changes, not in the load", async () => {
    const choose = async (rpe?: number) => {
      const history = [...athlete.history];
      if (rpe) history.push({ date: athlete.asOf, sport: "strength", minutes: 30,
        sets: Array(3).fill({ exercise: "Back squat", kg: 107.5, reps: 5, rpe }) });
      const answer = await consult({ athlete: { ...athlete, history }, state: { ...walkthrough(), accepted: null }, action: "plan", question: "Plan" },
        async (_, raw) => {
          const brief = JSON.parse(raw) as { last: Evidence["history"] };
          const prior = brief.last.flatMap(s => s.sets ?? []).find(set => set.exercise === "Back squat");
          const output = reply(null);
          output.proposal.week.Tue![0]!.steps.push(liftStep("Back squat", prior?.rpe ?? "consistent_range"));
          return output;
        });
      return answer.proposal!.sessions[0]!;
    };
    const known = await choose(8), unknown = await choose();
    expect(known.lifts).toEqual(unknown.lifts);
    expect(known.steps[1]).toContain("RPE 8");
    expect(unknown.steps[1]).toContain("range of motion");
    expect(unknown.steps[1]).not.toContain("RPE");
  });

  it("rejects competing instructions and model-supplied doses instead of picking one", async () => {
    const state = { ...walkthrough(), accepted: null };
    const step = liftStep("Back squat");
    for (const steps of [[step, step], [{ ...step, kg: 125 }], [{ ...step, addSetIf: " " }],
      [liftStep("Back squat", "Work at 90 kg")], [liftStep("Back squat", 12)], ["BACK-SQUAT: 4 × 8 @ 90kg"]]) {
      const output = reply(null);
      output.proposal.week.Tue![0]!.steps.push(...steps);
      await expect(propose(state, "plan", output)).rejects.toThrow();
    }
  });

  it("held out: repairs a named movement without moving its time slot, changing the lift or losing accessory work", async () => {
    const data: Evidence = { ...example, maxes: [
      { exercise: "Développé couché", kg: 120, loadable: true }, { exercise: "High pull", kg: 90, loadable: true },
    ] };
    const request = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const output = reply(null);
    const workout = output.proposal.week.Tue![0]!;
    const extra = "Row 3 × 8, stop well before failure";
    workout.steps.push("4 × 6 DÉVELOPPÉ-COUCHÉ @ 77 kg", extra);
    Object.assign(workout, { stepMinutes: [5, 25, 10] });
    const repair = (exercise: string) => consult(request, async (_, raw, schema) => {
      if (!JSON.parse(raw).problem) return output;
      expect(schema.required).toEqual(["step"]);
      expect(JSON.stringify(schema)).not.toContain("High pull");
      expect(raw).not.toMatch(/77 kg|Row 3/);
      return { step: liftStep(exercise) };
    });
    await expect(repair("High pull")).rejects.toMatchObject({ code: "repair_shape" });
    const session = (await repair("Développé couché")).proposal!.sessions[0]!;
    expect(session.lifts).toMatchObject([{ exercise: "Développé couché", kg: 90 }]);
    expect(session.steps).toEqual(["Warm up first", expect.stringContaining("Développé couché"), extra]);
    expect(session.stepMinutes).toEqual([5, 25, 10]);
    expect(workoutInstructions(request.state.week, session)).not.toContain("77 kg");
  });

  it("validates references internally without displaying historical loads alongside the proposed dose", async () => {
    const exercise = "Floor press";
    const reference = { date: "2027-01-22", sport: "strength" };
    const past = { ...reference, minutes: 32, sets: [{ exercise, reps: 5, kg: 50 }] };
    const data: Evidence = { ...example, maxes: [{ exercise, kg: 100, loadable: true }], history: [past] };
    const request = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan", mode: "manual" as const };
    const message = { basedOn: [reference], why: "Your last strength workout was lighter and has no effort rating.",
      tradeoff: "Use movement speed rather than assuming there is room for more." };
    const work = { ...reply([exercise]), message, followUp: null };
    const result = await consult(request, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return work;
    });
    expect(result.message).toContain(`${message.tradeoff} ${message.why}`);
    expect(result.message).not.toMatch(/Logged:|50 kg/);
    expect(result.proposal?.sessions[0]?.lifts?.[0]?.kg).toBe(75);
    const ambiguous = { ...data, history: [past, { ...past, minutes: 48 }] };
    await expect(consult({ ...request, athlete: ambiguous }, async () => work)).rejects.toThrow();
    for (const claim of ["The press load is 60 kilograms.", "I scheduled two swims and three bike rides.",
      "Do not add any sets beyond the minimum.", "Skip the extra floor press volume.", "The lighter set had no effort rating."]) {
      for (const invalid of [claim, { ...message, tradeoff: claim }, { ...message, why: claim }]) {
        const corrected = await consult(request, async (_, raw, schema) => {
          if (!JSON.parse(raw).problem) return { ...work, message: invalid };
          expect(schema.required).toEqual(["message"]);
          expect(raw).not.toContain(claim);
          return { message };
        });
        expect(corrected).toEqual(result);
      }
    }
  });

  it("a reference to unrelated lifting cannot authorize set directions in either clause", async () => {
    const reference = { sport: "strength", date: "2027-02-02" };
    const request = { athlete, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan", mode: "manual" as const };
    const work = reply(["Back squat"]);
    const directive = "Do not add any sets beyond the minimum.";
    for (const field of ["why", "tradeoff"]) {
      let attempts = 0;
      const result = await consult(request, async (_, raw, schema) => {
        attempts++;
        if (!JSON.parse(raw).problem) return { ...work, followUp: null,
          message: { ...work.message, basedOn: [reference], [field]: directive } };
        expect(schema.required).toEqual(["message"]);
        expect(raw).not.toContain(directive);
        return { message: { ...work.message, basedOn: [reference], why: "Your last strength workout covered a different movement." } };
      });
      expect(attempts).toBe(2);
      expect(result.message).not.toContain(directive);
      expect(result.proposal?.sessions[0]?.lifts).toMatchObject([{ exercise: "Back squat", setsMin: 3, setsMax: 5 }]);
    }
  });

  it("DC-K4: rejects competing lift directions while preserving sport-specific coaching and the optional sets", async () => {
    const data: Evidence = { ...example, maxes: [{ exercise: "Front squat", kg: 80, loadable: true }] };
    const request = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan", mode: "manual" as const };
    const message = { basedOn: [{ date: "2027-02-04", sport: "run" }], why: "Your last run felt harder.",
      tradeoff: "Keep the strength work while easing the run." };
    const progression = "Keep easy running comfortable while pressing consistently.";
    const draft = reply(["Front squat"]);
    const easy = { sport: "run", minutes: 25, purpose: "Aerobic", steps: ["Conversational"], stepMinutes: null };
    const work = { message, followUp: null, proposal: { ...draft.proposal, progression, intent: ["run", "strength"],
      week: { ...draft.proposal.week, Mon: [easy] } } };
    const first = await consult(request, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return work;
    });
    expect(first.message).toContain(`${message.tradeoff} ${message.why}`);
    expect(first.proposal?.block).toBe(progression);
    expect(first.proposal?.sessions[1]?.lifts).toMatchObject([{ exercise: "Front squat", setsMin: 3, setsMax: 5, kg: 60 }]);
    expect(first.proposal?.sessions[1]?.steps[1]).toContain("up to 5 total");
    const bad = "Skip extra squat volume.";
    for (const [field, invalid] of [
      ["message", { ...work, message: { ...message, tradeoff: bad } }],
      ["message", { ...work, message: { ...message, tradeoff: "Do not add any sets beyond the minimum." } }],
      ["message", { ...work, message: { ...message, why: "Take every set to the upper limit." } }],
      ["message", { ...work, message: { ...message, why: "No optional front squats today." } }],
      ["progression", { ...work, proposal: { ...work.proposal, progression: bad } }],
      ["progression", { ...work, proposal: { ...work.proposal, progression: "Extend the reps as far as possible." } }],
    ] as const) {
      const corrected = await consult(request, async (_, raw, schema) => {
        if (!JSON.parse(raw).problem) return invalid;
        expect(schema.required).toEqual([field]);
        expect(raw).not.toContain(bad);
        return field === "message" ? { message } : { progression };
      });
      expect(corrected).toEqual(first);
    }
  });

  it("DC-K4: a workout can practise its selected technique without creating a second lift decision", async () => {
    const exercise = "Floor press";
    const data: Evidence = { ...example, maxes: [{ exercise, kg: 100, loadable: true }] };
    const input = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const work = reply([exercise]);
    const workout = work.proposal.week.Tue![0]!;
    const purpose = { cue: "steady_speed" };
    Object.assign(workout, { purpose, stepMinutes: [5, 35] });
    const first = await consult(input, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return work;
    });
    expect(first.proposal?.sessions[0]).toMatchObject({ stepMinutes: [5, 35],
      lifts: [{ exercise, setsMin: 3, setsMax: 5, kg: 75 }] });
    for (const conflict of ["Practice smooth reps and leave plenty in reserve.", "Floor press: seven sets today.",
      "Practice seven smooth reps.", "Practice smooth reps and add another set.", "Use 85%.", "Do 4 × 8.",
      "Take every set to the upper limit."]) {
      workout.purpose = conflict;
      const result = await consult(input, async (_, raw, schema) => {
        const brief = JSON.parse(raw);
        if (!brief.problem) return work;
        expect(schema.required).toEqual(["purpose"]);
        expect(schema.properties).toMatchObject({ purpose: { anyOf: [
          { type: "string" }, { properties: { cue: { enum: ["steady_speed"] } }, additionalProperties: false },
        ] } });
        expect(brief.repairContext).toMatchObject({ day: "Tue", sport: "strength", minutes: 40 });
        expect(raw).not.toContain(conflict);
        return { purpose };
      });
      expect(result).toEqual(first);
    }
    await expect(consult(input, async (_, raw) => JSON.parse(raw).problem ? { purpose: { cue: "even_sides" } } : work))
      .rejects.toMatchObject({ code: "repair_shape" });
  });

  it("DC-K4 held out: a timed HYROX technique goal is local to its selected check, never a weekly instruction", async () => {
    const input = { athlete, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const work = reply(null, false, "hyrox");
    const workout = work.proposal.week.Tue![0]!;
    const purpose = { cue: "stable_technique" };
    workout.steps.push(liftStep("Back squat", "stable_technique"), "Carry at a relaxed pace.");
    Object.assign(workout, { purpose, stepMinutes: [5, 20, 15] });
    const first = await consult(input, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return work;
    });
    expect(browserReply.parse(first).proposal?.sessions[0]?.purpose).not.toBe(purpose.cue);
    for (const progression of ["Practise stable repetitions.", "Build to 95%.", "Use 5 x 5."]) {
      const result = await consult(input, async (_, raw, schema) => {
        if (!JSON.parse(raw).problem) return { ...work, proposal: { ...work.proposal, progression } };
        expect(schema.required).toEqual(["progression"]);
        return { progression: work.proposal.progression };
      });
      expect(result).toEqual(first);
    }
    workout.steps[1] = liftStep("Back squat", 7);
    const aim = "Leave plenty in reserve.";
    const corrected = await consult(input, async (_, raw, schema) => {
      if (!JSON.parse(raw).problem) return work;
      expect(schema.properties).toMatchObject({ purpose: { type: "string" } });
      return { purpose: aim };
    });
    expect(corrected.proposal?.sessions[0]).toMatchObject({ purpose: aim, stepMinutes: [5, 20, 15] });
    expect(corrected.proposal?.sessions[0]?.steps[1]).toContain("RPE 7");
    await expect(consult(input, async (_, raw) => JSON.parse(raw).problem ? { purpose: "Add two sets." } : work))
      .rejects.toMatchObject({ code: "lift_dose", path: ["proposal", "week", "Tue", 0, "purpose"] });
  });

  it("DC-K4: moving a conflicting main-lift dose to another weekly field cannot change the prescription", async () => {
    const data: Evidence = { ...example, maxes: [{ exercise: "Back squat", kg: 100, loadable: true }] };
    const input = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const work = reply(["Back squat"]);
    const workout = work.proposal.week.Tue![0]!;
    workout.steps.push("Row 2 × 10 at RPE 6.");
    const cue = "Compare back squat rep speed and final set effort before advancing.";
    const pause = "The pool is closed.";
    const valid = { ...work, proposal: { ...work.proposal, reassess: cue, paused: [{ sport: "swim", reason: pause }] } };
    const first = await consult(input, async (_, raw) => {
      expect(JSON.parse(raw).problem).toBeUndefined();
      return valid;
    });
    expect(first.proposal?.sessions[0]?.lifts).toMatchObject([{ exercise: "Back squat", setsMin: 3, setsMax: 5, kg: 75 }]);
    const conflict = "Do seven sets of back squat.";
    for (const [field, text, replace] of [
      ["reassess", conflict, cue], ["reason", "Back squat at 90 kg.", pause],
      ["reason", conflict, pause], ["purpose", conflict, workout.purpose],
      ["purpose", "Complete seven sets.", workout.purpose],
      ["step", conflict, workout.steps[2]], ["step", "Row at RPE 6. Back squat: 90 kg.", workout.steps[2]],
    ] as const) {
      const changed = structuredClone(valid);
      const target = changed.proposal.week.Tue![0]!;
      if (field === "step") target.steps[2] = text;
      if (field === "purpose") target.purpose = text;
      if (field === "reason") changed.proposal.paused[0]!.reason = text;
      if (field === "reassess") changed.proposal.reassess = text;
      const result = await consult(input, async (_, raw, schema) => {
        if (!JSON.parse(raw).problem) return changed;
        expect(schema.required).toEqual([field]);
        if (field === "step") expect(schema.properties).toMatchObject({ step: { type: "string" } });
        expect(raw).not.toContain(text);
        return { [field]: replace };
      });
      expect(result).toEqual(first);
    }
  });

  it("DC-K4: an explicit lift and numeric dose require the named lift, not a replacement cue", async () => {
    const exercise = "Floor press";
    const data: Evidence = { ...example, maxes: [{ exercise, kg: 100, loadable: true }] };
    const input = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const work = reply(null);
    work.proposal.week.Tue![0]!.steps = ["Floor press: 4 x 4 at 80 kg."];
    const repair = (step: unknown) => consult(input, async (_, raw) => JSON.parse(raw).problem ? { step } : work);
    await expect(repair("Keep the effort steady.")).rejects.toMatchObject({ code: "repair_shape" });
    const result = await repair(liftStep(exercise));
    expect(result.proposal?.sessions[0]?.lifts).toMatchObject([{ exercise, kg: 75, setsMin: 3, setsMax: 5 }]);
  });

  it("DC-K4: a text correction cannot load a new, ambiguous or already selected movement", async () => {
    const input = { athlete, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    for (const [text, selected] of [
      ["Carry 20 kg.", false], ["5 min warm-up before back squat at 90 kg.", false],
      ["Back squat variation: 3 × 5 at 90 kg.", false], ["Back squat: 3 × 5 at 90 kg.", true],
    ] as const) {
      const work = reply(selected ? ["Back squat"] : null);
      work.proposal.week.Tue![0]!.steps.push(text);
      let attempts = 0;
      await expect(consult(input, async (_, raw) => {
        attempts++;
        if (!JSON.parse(raw).problem) return work;
        expect(raw).not.toContain(text);
        return { step: liftStep("Back squat") };
      })).rejects.toMatchObject({ code: "repair_shape" });
      expect(attempts).toBe(2);
    }
  });

  it("DC-K4 held out: a different workout cannot add a second prescription to a main lift", async () => {
    const exercise = "Incline press";
    const data: Evidence = { ...example, maxes: [{ exercise, kg: 80, loadable: true }] };
    const state = { ...walkthrough(), accepted: null };
    const work = reply([exercise]);
    work.proposal.intent.unshift("run");
    const run = { sport: "run", minutes: 20, purpose: "Easy", steps: ["Conversational"], stepMinutes: null };
    work.proposal.week.Mon = [run];
    const bad = "Finish with six sets of incline presses.";
    const repair = (step: unknown) => consult({ athlete: data, state, action: "plan", question: "Plan" }, async (_, raw, schema) => {
      if (!JSON.parse(raw).problem) return work;
      expect(schema.required).toEqual(["step"]);
      return { step };
    });
    run.steps[0] = bad;
    await expect(repair(liftStep(exercise))).rejects.toMatchObject({ code: "repair_shape" });
    const result = await repair("Stay conversational.");
    expect(result.proposal?.sessions[0]?.steps).toEqual(["Stay conversational."]);
    expect(result.proposal?.sessions[1]?.lifts).toMatchObject([{ exercise, kg: 60 }]);
  });

  it("DC-K4: a longer accessory name does not select a saved lift or conceal a separate instruction", async () => {
    const data: Evidence = { ...example, maxes: [{ exercise: "Row", kg: 70, loadable: true }],
      history: [...example.history, { date: "2027-02-05", sport: "strength", minutes: 30,
        sets: [{ exercise: "Chest-supported row", reps: 8, kg: 15 }] }] };
    const state = { ...walkthrough(), accepted: null };
    const work = reply(null);
    const accessory = "Chest-supported row: two easy sets of eight.";
    work.proposal.week.Tue![0]!.steps.push(accessory, "2 × 8 chest-supported rows at RPE 6.");
    const initial = await propose(state, "plan", work, data);
    expect(initial.pending?.sessions[0]?.lifts).toBeUndefined();
    work.proposal.week.Tue![0]!.steps[1] = `${accessory} Add seven sets of rows.`;
    const result = await consult({ athlete: data, state, action: "plan", question: "Plan" }, async (_, raw, schema) => {
      if (!JSON.parse(raw).problem) return work;
      expect(schema).toMatchObject({ properties: { step: { type: "string" } } });
      return { step: accessory };
    });
    expect(result.proposal).toEqual(initial.pending);
  });

  it("held out: reserves a differently named main movement for the workout without matching unrelated words", async () => {
    const exercise = "Romanian deadlift";
    const data: Evidence = { ...example, maxes: [{ exercise, kg: 135, loadable: true }] };
    const work = reply([exercise]);
    work.message.why = "A consistent routine will strengthen the aerobic base.";
    const state = { ...walkthrough(), accepted: null };
    expect((await propose(state, "plan", work, data)).pending?.sessions[0]?.lifts?.[0]?.exercise).toBe(exercise);
    work.message.tradeoff = "Drop the remaining deadlifts.";
    await expect(propose(state, "plan", work, data)).rejects.toMatchObject({ code: "repair_shape" });
  });

  it("does not need a matching exercise label to reject absolute loads; effort-based accessory work still fits", async () => {
    const state = { ...walkthrough(), accepted: null };
    const data: Evidence = { ...example, maxes: [{ exercise: "Floor press", kg: 100, loadable: true }] };
    for (const instruction of ["Press from the floor: three sets of five at 50kg.", "Pause press at 115 lbs", "Use sixty kilograms"]) {
      const output = reply(null);
      output.proposal.week.Tue![0]!.steps.push(instruction);
      await expect(propose(state, "plan", output, data)).rejects.toMatchObject({ code: "repair_shape" });
    }
    const valid = reply(["Floor press"]);
    const accessory = "Row 2 × 10 at RPE 6.";
    valid.proposal.week.Tue![0]!.steps.push(accessory);
    expect((await propose(state, "plan", valid, data)).pending?.sessions[0]?.steps).toContain(accessory);
  });

  it("held out: keeps distinct cues in a timed HYROX workout through approval, transfer and next review", async () => {
    const data: Evidence = { ...example, maxes: [
      { exercise: "Floor press", kg: 84, loadable: true }, { exercise: "Sumo deadlift", kg: 155, loadable: true },
    ] };
    const output = reply(null, false, "hyrox");
    const workout = output.proposal.week.Tue![0]!;
    workout.steps.push(liftStep("Sumo deadlift", "stable_technique"),
      "Carry at an easy walk", liftStep("Floor press", "even_sides"));
    Object.assign(workout, { stepMinutes: [5, 15, 10, 10] });
    const state = reload(decide(await propose({ ...walkthrough(), accepted: null }, "plan", output, data), true));
    const item = state.accepted!.sessions[0]!;
    expect(item.lifts).toMatchObject([{ exercise: "Sumo deadlift", kg: 117.5 }, { exercise: "Floor press", kg: 62.5 }]);
    expect(workoutSteps(item)).toEqual([
      { range: "0:00–5:00", step: "Warm up first" },
      { range: "5:00–20:00", step: expect.stringMatching(/Sumo deadlift.*position/) },
      { range: "20:00–30:00", step: "Carry at an easy walk" },
      { range: "30:00–40:00", step: expect.stringMatching(/Floor press.*both sides/) },
    ]);
    const copy = workoutInstructions(sessionDate(state.week, item.day), item);
    for (const step of item.steps) expect(copy).toContain(step);
    expect(context(data, planningState(state, "next")).previousWeek?.sessions[0]?.steps).toEqual(item.steps);
  });

  it("reads legacy lift prescriptions without retrofitting a rule on discussion", async () => {
    const state = await first();
    state.accepted!.sessions[0]!.steps = ["Warm up first", "Squat"];
    const legacy = reload(state);
    const answer = await consult({ athlete, state: legacy, action: "discuss", question: "How many?" }, async (_, raw, schema) => {
      expect(JSON.parse(raw).accepted.sessions[0].steps).toEqual(["Warm up first", "Squat"]);
      expect(JSON.stringify(schema)).not.toContain("restSeconds");
      return { message: "Discuss the range" };
    });
    expect(answer.proposal).toBeNull();
    expect(legacy).toEqual(state);
  });

  it("cites lifting by its sets and counts, never by how long it took", () => {
    const row = { date: "2027-02-04", sport: "strength", minutes: 95 };
    const phrase = (more: object) => recordedFigures([{ ...row, ...more }]).work0?.phrase;
    expect(phrase({ sets: [{ exercise: "Back squat" }, { exercise: "Back squat" }] })).toMatch(/\(2 logged sets\)$/);
    expect(phrase({ watchStrength: { activeSets: 1, totalSets: 4 } })).toMatch(/\(1 set counted by your watch\)$/);
    expect(phrase({ effort: 7 })).toMatch(/\(effort 7\/10\)$/);
    expect(phrase({})).toBeUndefined();
    expect(recordedFigures([{ ...row, sport: "run" }]).work0?.phrase).toContain("95 min");
  });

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
    expect(up.recent.map(w => w.sessions)).toEqual(down.recent.map(w => w.sessions));
    expect([up, down].map(data => data.recent.find(w => w.week === "2027-01-04")?.strength?.logged?.["Back squat"]))
      .toEqual([[1, 5, 100], [1, 5, 80]]);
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
      await consult({ athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan", question: "Plan" }, async (_, __, s) => {
        schema = JSON.stringify(s);
        return reply(null, false);
      }).catch(() => {});
      return schema;
    };
    expect(await offered(athlete)).toContain("Back squat");
    expect(await offered(athlete)).not.toContain("Pull-up");
    expect(await offered({ ...athlete, maxes: [{ exercise: "Pull-up", kg: 110 }] })).not.toContain("restSeconds");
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
    const edit = reply(["Back squat"], false, "strength", true);
    Object.assign(edit.proposal, { changes: { refs: ["S1"], reason: "Adjust the rest." } });
    expect(squat(await propose(week, "adjust", edit)).percent).toBe(75);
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
    // Accessory sets of the same lift are not it, and main sets marked skipped were not done.
    expect(await percent(Array(3).fill({ ...set, accessory: true }))).toBe(75);
    const skippedMain = [{ exercise: "Back squat", sets: 1 }];
    const marked = (count: number) => context({ ...athlete, live: true as const, asOf: sessionDate(week.week, "Sun"), history: [...athlete.history,
      { date, sport: "strength", minutes: 40, refs: ["watch"], skippedMain, sets: Array(count).fill(set) }] },
    planningState(linked, "next")).strengthChoices!.comparisons[0]!.basis;
    expect(marked(2)).toBe("missed");
    expect(marked(3)).toBe("completed");
  });

  it("drops a pending repeat that only lacked a confirmation once the lift is confirmed", async () => {
    const approved = await first();
    const id = approved.accepted!.sessions[0]!.id!;
    const data = { ...athlete, live: true as const, asOf: sessionDate(approved.week, "Sun") };
    const bare = train(approved, 40, [{ exercise: "Back squat", reps: 5 } as ReturnType<typeof asPrescribed>[number]]);
    const pending = reload(await propose(bare, "next", reply(["Back squat"], false, "strength", true), data));
    expect(proposalIsCurrent(pending, data)).toBe(true);
    expect(proposalIsCurrent(confirmLift(data, pending, id, "Back squat", false), data)).toBe(true);
    expect(proposalIsCurrent(confirmLift(data, pending, id, "Back squat", true), data)).toBe(false);
    // Open tabs strictly parse drafts, so the server's own note of what was pending stays behind.
    expect(pending.draft?.held).toEqual(["Back squat"]);
    const shown = browserSnapshot({ scope: "a".repeat(64), revision: "b".repeat(64), version: null, state: pending,
      athlete: data, sync: false, reviewing: false, canConsult: true }, true, true, true, true, true);
    expect(shown.state.draft).toBeDefined();
    expect(shown.state.draft).not.toHaveProperty("held");
  });

  it("DC-K4: says before Start that a remaining workout's saved max changed, and offers a review", async () => {
    const approved = await first();
    const data = { ...athlete, live: true as const, asOf: approved.week };
    expect(remainingConflict(data, approved, approved.accepted!)).toBeNull();
    const raised = { ...data, maxes: data.maxes.map(m => ({ ...m, kg: m.kg + 10 })) };
    expect(remainingConflict(raised, approved, approved.accepted!)).toMatch(/saved max for Back squat has changed/);
    expect(reviewReady(approved, raised)).toBe(true);
    // Work already past keeps its weights without a notice.
    expect(remainingConflict({ ...raised, asOf: sessionDate(approved.week, "Sun") }, approved, approved.accepted!)).toBeNull();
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
    await expect(consult(input, async () => ({ ...output, proposal: { ...output.proposal, recoveryWeek: false } }))).rejects.toThrow();
    for (const [returnToLifting, target] of [["repeat", 107.5], ["continue", 115], ["lighter", 92.5]] as const) {
      const base = reply(null, false, "strength", true).proposal;
      base.week.Tue![0]!.steps.push(liftStep("Back squat", "steady_speed", returnToLifting));
      const answer = await consult(input, async (_, raw) => {
        const brief = JSON.parse(raw);
        expect(brief.strengthChoices).toMatchObject({
          comparisons: [{ lastPlannedWeek: trained.week }],
          repeat: [{ exercise: "Back squat", kg: 107.5 }],
          continue: [{ exercise: "Back squat", kg: 115 }],
          lighter: [{ exercise: "Back squat", kg: 92.5 }],
        });
        return { ...output, proposal: base };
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
    output.proposal.intent.push("strength");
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

  it("advances only the lift whose own work was confirmed", async () => {
    const data = { ...athlete, maxes: [...athlete.maxes, { exercise: "Bench press", kg: 92, loadable: true as const }] };
    const week = reload(decide(await propose(
      { ...walkthrough(), accepted: null }, "plan", reply(["Back squat", "Bench press"]), data), true));
    const following = async (sets: ReturnType<typeof asPrescribed>) => reload(decide(await propose(
      train(week, 40, sets), "next", reply(["Back squat", "Bench press"], false, "strength", true), data), true));
    const partial = await following(asPrescribed(week).filter(s => s.exercise === "Back squat"));
    expect(partial.accepted?.sessions[0]?.lifts?.map(l => l.percent)).toEqual([80, 75]);
    const next = await propose(train(partial), "next", reply(["Back squat", "Bench press"], false, "strength", true), data);
    expect(next.pending?.sessions[0]?.lifts?.map(l => l.percent)).toEqual([85, 80]);
    expect((await following(asPrescribed(week))).accepted?.sessions[0]?.lifts?.map(l => l.percent)).toEqual([80, 80]);
  });

  it("DC-K4: separates recorded work, missed work and an unknown the athlete may settle", async () => {
    const approved = await first();
    const id = approved.accepted!.sessions[0]!.id!;
    const data = { ...athlete, live: true as const, asOf: sessionDate(approved.week, "Sun") };
    const read = (state: Journal) => {
      const { week, basis } = context(data, planningState(state, "next")).strengthChoices!.comparisons[0]!;
      return { week, basis };
    };
    const bare = train(approved, 40, [{ exercise: "Back squat", reps: 5 } as ReturnType<typeof asPrescribed>[number]]);
    expect(read(bare)).toEqual({ week: 1, basis: "not_confirmed" });
    const confirmed = confirmLift(data, bare, id, "Back squat", true);
    expect(read(confirmed)).toEqual({ week: 2, basis: "athlete_stated" });
    expect(confirmed.results).toEqual(bare.results);
    expect(read(reload(confirmLift(data, confirmed, id, "Back squat", false)))).toEqual({ week: 1, basis: "missed" });
    expect(read(confirmLift(data, confirmed, id, "Back squat", null))).toEqual({ week: 1, basis: "not_confirmed" });
    // No log at all: the answer alone is enough, and a reported skip counts against it.
    expect(read(confirmLift(data, approved, id, "Back squat", true))).toEqual({ week: 2, basis: "athlete_stated" });
    const skipped = reportSkip(data, confirmLift(data, approved, id, "Back squat", true), id, "Away");
    expect(read(skipped)).toEqual({ week: 1, basis: "missed" });
    expect(() => confirmLift(data, skipped, id, "Back squat", true)).toThrow("can no longer be confirmed");
    // One complete set of several isn't a miss: the other rows may just be unlogged.
    const set = asPrescribed(approved)[0]!;
    const partial = train(approved, 40, [{ ...set, kg: set.kg - 20 }, set]);
    expect(read(partial)).toEqual({ week: 1, basis: "not_confirmed" });
    expect(read(confirmLift(data, partial, id, "Back squat", true))).toEqual({ week: 2, basis: "athlete_stated" });
    // Held out: fewer reps, a dropped weight and only lighter sets contradict, so there is nothing to confirm.
    const contrary = [[set, { ...set, reps: set.reps - 1 }], [set, { ...set, kg: set.kg - 5 }], [{ ...set, kg: set.kg - 5 }]]
      .map(sets => train(approved, 40, sets));
    for (const state of contrary) expect(read(state)).toEqual({ week: 1, basis: "missed" });
    expect(read(train(approved))).toEqual({ week: 2, basis: "completed" });
    for (const state of [...contrary, train(approved)])
      expect(() => confirmLift(data, state, id, "Back squat", true)).toThrow("can no longer be confirmed");
    expect(() => confirmLift(data, approved, id, "Bench press", true)).toThrow();
    expect(() => confirmLift({ ...data, asOf: sessionDate(approved.week, "Mon") }, approved, id, "Back squat", true)).toThrow();
  });

  it("DC-K4: selects different steps by lift and compares only matching reps and set effort", async () => {
    const data: Evidence = { ...athlete, maxes: [...athlete.maxes, { exercise: "Bench press", kg: 100, loadable: true }],
      history: [
        { date: "2027-01-12", sport: "strength", minutes: 30, effort: 8, sets: [{ exercise: "Back squat", reps: 5, kg: 95, rpe: 7 }] },
        { date: "2027-01-23", sport: "strength", minutes: 45, effort: 7, sets: [{ exercise: "Back squat", reps: 3, kg: 120, rpe: 7 }] },
        { date: "2027-02-01", sport: "strength", minutes: 40, effort: 7, sets: [{ exercise: "Back squat", reps: 5, kg: 105, rpe: 8 }] },
        { date: "2027-02-03", sport: "strength", minutes: 35, effort: 9, sets: [{ exercise: "Back squat", reps: 5, kg: 110, rpe: 7 }] },
      ] };
    const names = ["Back squat", "Bench press"];
    const state = { ...walkthrough(), accepted: null };
    expect(context(data, state).strengthChoices?.comparisons[0]).toMatchObject({
      latest: { kg: 110, rpe: 7 }, previous: { kg: 95 }, changeKgAtSameRepsAndEffort: 15, plannedMinusLoggedKgAtSameReps: -2.5,
    });
    const unrated = structuredClone(data);
    delete unrated.history.at(-1)!.sets![0]!.rpe;
    expect(context(unrated, state).strengthChoices?.comparisons[0]).not.toHaveProperty("previous");
    const initial = decide(await propose(state, "plan", reply(names), data), true);
    const comparison = context(data, initial).strengthChoices!.comparisons;
    expect(comparison[0]).toMatchObject({ previousStep: 1, previous: { date: "2027-01-12", kg: 95, rpe: 7 } });
    expect(comparison[1]).toMatchObject({ previousStep: 1 });
    expect(comparison[1]).not.toHaveProperty("previous");
    const output = reply(null, false, "strength", true);
    output.proposal.week.Tue![0]!.steps.push(liftStep(names[0]!), liftStep(names[1]!, "even_sides", "lighter"));
    const draft = await propose(train(initial), "next", output, data);
    expect(draft.pending?.sessions[0]?.lifts?.map(l => l.kg)).toEqual([115, 65]);
    expect(draft.draft?.reason).toMatch(/Back squat: 115 kg.*\n.*Bench press: 65 kg/);
    const mixed = reload(decide(draft, true));
    const after = await propose(train(mixed), "next", reply(names, false, "strength", true), data);
    expect(after.pending?.sessions[0]?.lifts?.map(l => l.percent)).toEqual([85, 80]);
  });

  it("DC-K4: mandatory rests must leave time to lift; a work duration guess only advises", async () => {
    const request = { athlete, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const work = reply(null);
    const workout = work.proposal.week.Tue![0]!;
    workout.steps.push({ ...liftStep("Back squat"), restSeconds: 180 });
    for (const minutes of [5, 6]) {
      workout.minutes = minutes;
      let calls = 0;
      const result = await consult(request, async (_, raw, schema) => {
        if (!calls++) return work;
        expect(JSON.parse(raw).repairContext.minutes).toBe(minutes);
        expect(schema.required).toEqual(["restSeconds"]);
        return { restSeconds: 90 };
      });
      expect(calls).toBe(2);
      expect(result.proposal!.sessions[0]?.steps[1]).toContain("90 s");
    }
    workout.minutes = 7;
    const warning = await consult(request, async () => work);
    expect(warning.proposal?.sessions[0]?.minutes).toBe(7);
    expect(warning.message).toMatch(/at least 6 min.*40 s.*about 8 min.*before warm-up/);
    workout.minutes = 40;
    Object.assign(workout, { stepMinutes: [35, 5] });
    await expect(consult(request, async () => work)).rejects.toThrow();
  });

  it("DC-K4: warns when a lift's own step is too short even though the session total is long enough", async () => {
    const data: Evidence = { ...athlete, maxes: [...athlete.maxes, { exercise: "Bench press", kg: 100, loadable: true }] };
    const request = { athlete: data, state: { ...walkthrough(), accepted: null }, action: "plan" as const, question: "Plan" };
    const read = async (stepMinutes: number[]) => {
      const work = reply(null);
      const workout = work.proposal.week.Tue![0]!;
      workout.steps = ["Warm up · 10 min", liftStep("Back squat"), liftStep("Bench press"), "Accessories as you like"];
      workout.minutes = 60;
      Object.assign(workout, { stepMinutes });
      return consult(request, async () => work);
    };
    const short = await read([10, 5, 5, 40]);
    expect(short.proposal?.sessions[0]?.minutes).toBe(60);
    expect(short.message).toMatch(/at least \d+ min.*Back squat may need about \d+ min and has 5; Bench press/);
    expect((await read([10, 12, 12, 26])).message).not.toMatch(/may need/);
  });

  it("keeps lighter triples and their own effort comparison when the working step calls for fives", async () => {
    const exercise = "Back squat";
    const data: Evidence = { ...athlete, history: [
      { date: "2027-01-14", sport: "strength", minutes: 30, sets: [{ exercise, reps: 3, kg: 85, rpe: 7 }] },
      { date: "2027-01-20", sport: "strength", minutes: 35, sets: [{ exercise, reps: 5, kg: 100, rpe: 7 }] },
      { date: "2027-01-26", sport: "strength", minutes: 35, sets: [{ exercise, reps: 3, kg: 90, rpe: 8 }] },
    ] };
    const lighter = await first(true);
    const recorded = (state: Journal, rpe?: number) => recordResult(state, {
      session: state.accepted!.sessions[0]!, minutes: 30, effort: 9, feedback: "",
      sets: asPrescribed(state).map(set => ({ ...set, rpe })),
    });
    const read = (state: Journal) => context(data, planningState(state, "next")).strengthChoices!.comparisons[0]!;
    const observed = read(recorded(lighter, 7));
    expect(observed).toMatchObject({
      consecutiveLighter: 1, previousKind: "lighter", previousStep: 1,
      latest: { reps: 5, kg: 100 }, plannedMinusLoggedKgAtSameReps: 7.5,
      lastExposure: { workoutEffort: 9, comparison: {
        latest: { kg: 92.5, reps: 3, rpe: 7 }, previous: { kg: 85, reps: 3, rpe: 7 }, changeKgAtSameRepsAndEffort: 7.5,
      } },
    });
    expect(observed).not.toHaveProperty("previous");
    expect(observed.lastExposure?.comparison).not.toHaveProperty("plannedMinusLoggedKgAtSameReps");
    expect(read(recorded(lighter, 8)).lastExposure?.comparison?.changeKgAtSameRepsAndEffort).toBe(2.5);
    const unrated = read(recorded(lighter)).lastExposure?.comparison;
    expect(unrated).not.toHaveProperty("previous");
    expect(unrated).not.toHaveProperty("changeKgAtSameRepsAndEffort");
    // DC-K4: the load change is still readable, with the effort marked unknown rather than equal.
    expect(unrated).toMatchObject({ previousAtSameReps: { kg: 90 }, changeKgAtSameReps: 2.5, effortComparison: "unknown" });
    const again = await following(recorded(lighter, 7), true);
    expect(again.decisions.at(-1)?.reason).toContain("2 consecutive prescriptions");
    const repeated = read(recorded(again, 7));
    expect(repeated).toMatchObject({ consecutiveLighter: 2, week: 1, lastExposure: { comparison: { changeKgAtSameRepsAndEffort: 0 } } });
    const regular = await following(recorded(again, 7));
    expect(read(train(regular))).toMatchObject({ previousKind: "working", consecutiveLighter: 0, week: 2 });
  });

  it("held out: a week without one lift neither adds a lighter prescription nor clears it", async () => {
    const data = { ...athlete, maxes: [...athlete.maxes, { exercise: "Floor press", kg: 80, loadable: true as const }] };
    const active = await first(true);
    const other = decide(await propose(train(active), "next", reply(["Floor press"], false, "strength", true), data), true);
    const brief = context(data, planningState(train(other), "next"));
    expect(brief.strengthChoices?.comparisons).toMatchObject([
      { exercise: "Back squat", consecutiveLighter: 1, previousKind: "lighter", lastPlannedWeek: active.week },
      { exercise: "Floor press", consecutiveLighter: 0, previousKind: "working", lastPlannedWeek: other.week },
    ]);
  });

  it("gives a message-only correction locked lift choices by index and time, never the rejected text", async () => {
    const data: Evidence = { ...athlete, maxes: [...athlete.maxes, { exercise: "Floor press", kg: 80, loadable: true }] };
    const initial = decide(await propose({ ...walkthrough(), accepted: null }, "plan", reply(["Back squat", "Floor press"]), data), true);
    const state = train(initial);
    const output = reply(null, false, "strength", true);
    const workout = output.proposal.week.Tue![0]!;
    workout.purpose = "Private draft text";
    workout.steps.push(liftStep("Floor press", "even_sides", "lighter"), liftStep("Back squat", "steady_speed", "repeat"));
    const result = await consult({ athlete: data, state, action: "next", question: "Plan" }, async (prompt, raw, schema) => {
      const brief = JSON.parse(raw);
      if (!brief.problem) return { ...output, message: { ...output.message, why: "Invalid 123 kg claim." } };
      expect(schema.required).toEqual(["message"]);
      expect(brief.repairContext.sessions).toEqual([{ day: "Tue", sport: "strength", minutes: 40,
        lifts: [{ continueIndex: 1, choice: "lighter" }, { continueIndex: 0, choice: "repeat" }] }]);
      expect(brief.strengthChoices.continue[1].exercise).toBe("Floor press");
      expect(brief.strengthChoices.comparisons[0]).toMatchObject({ previousStep: 1, basis: "completed" });
      expect(brief.strengthChoices.comparisons[0]).not.toHaveProperty("previous");
      expect(prompt + raw).not.toMatch(/Private draft text|Invalid 123 kg claim/);
      return { message: output.message };
    });
    expect(result.proposal?.sessions[0]?.lifts?.map(l => l.percent)).toEqual([65, 75]);
    expect(result.proposal?.sessions[0]?.purpose).toBe(workout.purpose);
  });

  it("DC-K4: a reference move preserves unrelated approved lifts; broader edits must name them", async () => {
    const data: Evidence = { ...example, maxes: [{ exercise: "Floor press", kg: 100, loadable: true }] };
    const approved = decide(await propose({ ...walkthrough(), accepted: null }, "plan", reply(["Floor press"]), data), true);
    const original = approved.accepted!.sessions[0]!;
    original.day = "Thu";
    approved.accepted!.sessions.unshift(walkthrough().accepted!.sessions[0]!);
    approved.accepted!.reassess = "Compare Monday's run with the previous intervals.";
    const request = { athlete: data, state: approved, action: "adjust" as const, mode: "manual" as const, question: "Move Monday to Saturday" };
    const { seasonReview, message } = reply(null, false, "strength", true);
    const moves = [{ ref: "S1", day: "Sat" }];
    const reassess = "Compare effort on the final running interval before extending it.";
    const move = { seasonReview, message, followUp: null, proposal: { moves, reassess } };
    const answer = await consult(request, async (_, raw) => {
      expect(JSON.parse(raw).editable).toMatchObject([{ ref: "S1", day: "Mon" }, { ref: "S2", day: "Thu" }]);
      return move;
    });
    expect(answer.message).toMatch(/Mon.*Sat/);
    const corrected = await consult(request, async (_, raw, schema) => {
      const brief = JSON.parse(raw);
      if (!brief.problem) return { ...move, message: { ...message, why: "Invalid 123 kg claim." } };
      expect(schema.required).toEqual(["message"]);
      expect(brief.repairContext.moves).toEqual([{ ref: "S1", from: "Mon", day: "Sat", sport: "run", minutes: 40 }]);
      return { message };
    });
    expect(corrected).toEqual(answer);
    const updated = reload(respond(data, approved, request.question, answer, "adjust"));
    expect(updated.pending?.sessions[0]).toEqual(original);
    expect(updated.pending?.reassess).toEqual(reassess);
    expect(updated.accepted?.reassess).toContain("Monday");
    expect(updated.pending?.sessions[1]).toEqual({ ...approved.accepted!.sessions[0], day: "Sat" });
    expect(updated.accepted).toEqual(approved.accepted);
    expect(decide(updated, true).accepted?.sessions[0]?.lifts?.[0]?.kg).toBe(75);
    for (const proposal of [{ moves }, { moves, reassess: "Add 50 kg." }, { moves, reassess, recoveryWeek: true },
      { moves: [...moves, ...moves], reassess }, { moves: [{ ref: "S1", day: "Wed" }], reassess }])
      await expect(consult(request, async () => ({ ...move, proposal }))).rejects.toThrow();
    const broader = reply(["Floor press"], true, "strength", true);
    const change = { ...broader, followUp: null, proposal: { ...broader.proposal, changes: { refs: ["S2"], reason: "Ease the next exposure." } } };
    const revised = await consult(request, async () => change);
    expect(revised.proposal?.sessions[0]).toEqual(approved.accepted!.sessions[0]);
    expect(revised.proposal?.sessions[1]?.lifts?.[0]?.kg).toBe(65);
    expect(revised.message).toMatch(/75 kg[\s\S]*65 kg/);
    const conflict = "Floor press at 90 kg.";
    const repaired = await consult(request, async (_, raw, schema) => {
      if (!JSON.parse(raw).problem) return { ...change, proposal: { ...change.proposal,
        changes: { ...change.proposal.changes, reason: conflict } } };
      expect(schema.required).toEqual(["reason"]);
      expect(raw).not.toContain(conflict);
      return { reason: change.proposal.changes.reason };
    });
    expect(repaired).toEqual(revised);
    await expect(consult(request, async () => ({ ...change, proposal: { ...change.proposal,
      changes: { ...change.proposal.changes, refs: ["S1"] } } }))).rejects.toMatchObject({ code: "edit_scope" });
  });

  it("keeps the order of a shared day when one of its workouts is replaced or moved onto", async () => {
    const base = walkthrough();
    const run = base.accepted!.sessions[0]!;
    const work = (sport: "run" | "strength", purpose: string): Session =>
      ({ day: "Thu", sport, title: sport === "run" ? "Run" : "Strength", minutes: 30, purpose, steps: ["Easy"] });
    const { seasonReview, message } = reply(null, false, "strength", true);
    async function revise(sessions: Session[], refs: string[], added: ("run" | "strength")[]) {
      const state = walkthrough();
      state.accepted!.sessions = sessions;
      const draft = reply(null, false, "strength", true).proposal;
      const answer = await consult({ athlete, state, action: "adjust", mode: "manual", question: "Change Thursday" },
        async () => ({ seasonReview, message, followUp: null, proposal: { ...draft, intent: added,
          changes: { refs, reason: "As asked." },
          week: { ...draft.week, Tue: [], Thu: added.map(sport =>
            ({ sport, minutes: 20, purpose: "New", stepMinutes: null, steps: ["Easy"] })) } } }));
      return answer.proposal!.sessions.map(s => `${s.sport} ${s.purpose}`);
    }
    const first = work("run", "Old"), second = work("strength", "Old");
    expect(await revise([first, second], ["S1"], ["run"])).toEqual(["run New", "strength Old"]);
    expect(await revise([second, first], ["S2"], ["run"])).toEqual(["strength Old", "run New"]);
    expect(await revise([first, second], ["S1", "S2"], ["strength", "run"])).toEqual(["strength New", "run New"]);
    expect(await revise([run, second], ["S1"], ["run"])).toEqual(["strength Old", "run New"]);

    const state = walkthrough();
    state.accepted!.sessions = [run, second];
    const moved = await consult({ athlete, state, action: "adjust", mode: "manual", question: "Move Monday to Thursday" },
      async () => ({ seasonReview, message, followUp: null,
        proposal: { moves: [{ ref: "S1", day: "Thu" }], reassess: "Compare effort." } }));
    expect(moved.proposal!.sessions.map(s => s.sport)).toEqual(["strength", "run"]);
  });

  it("does not spend a wave week on a recovery week, and restarts the wave instead of testing a max", async () => {
    let state = await following(train(await first()));
    state = await following(train(state), true);
    expect(squat(state).percent).toBe(65);
    const percents: number[] = [];
    for (let i = 0; i < 6; i++) {
      state = await following(train(state));
      percents.push(squat(state).percent);
      if (squat(state).percent === 75 && percents.at(-2) === 80) {
        expect(state.decisions.at(-1)?.reason).toMatch(/step 1.*75%/);
        expect(state.decisions.at(-1)?.reason).not.toContain("Advance");
      }
    }
    expect(percents).toEqual([85, 75, 80, 80, 75, 80]);
  });
});
