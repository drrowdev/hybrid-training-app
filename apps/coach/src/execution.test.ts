import { describe, expect, it } from "vitest";
import { draftFits, draftFor, draftResult, hasInput, logSet, restLeft, startDraft, startRest, workoutDraft,
  type SetEntry, type WorkoutDraft } from "./execution";
import { walkthrough } from "./sample";
import { liftDone } from "./strength";
import { recordResult, type Journal, type Session } from "./training";

const state: Journal = walkthrough();
const session: Session = state.accepted!.sessions.find(s => s.sport === "strength")!;
const start = () => startDraft(state.week, session);
const type = (draft: WorkoutDraft, entry: Partial<SetEntry>) => ({ ...draft, entry: { ...draft.entry, ...entry } });
const log = (draft: WorkoutDraft, entry: Partial<SetEntry>) => logSet(type(draft, entry));
const reload = (draft: WorkoutDraft) => workoutDraft.parse(JSON.parse(JSON.stringify(draft)));

describe("logging sets", () => {
  it("records only what was entered, leaving load and effort unknown", () => {
    const draft = log(start(), { exercise: " Push-up ", reps: "8" });
    expect(draft.sets).toEqual([{ exercise: "Push-up", reps: 8 }]);
    expect(draft.entry).toEqual({ exercise: "Push-up", reps: "", time: "", metres: "", kg: "", rpe: "" });
  });

  it("records holds and distance work with their own load and set RPE", () => {
    let draft = log(start(), { exercise: "Plank", time: "1:05", rpe: "7,5" });
    draft = log(draft, { exercise: "Sled push", metres: "25", kg: "102.5" });
    expect(draft.sets).toEqual([{ exercise: "Plank", seconds: 65, rpe: 7.5 }, { exercise: "Sled push", metres: 25, kg: 102.5 }]);
    const saved = recordResult(state, draftResult({ ...draft, minutes: "20" }));
    expect(saved.results[0]).toMatchObject({ effort: null, sets: draft.sets });
  });

  it.each([
    { reps: "5" },
    { exercise: "Squat", kg: "100" },
    { exercise: "Squat", reps: "2.5" },
    { exercise: "Plank", time: "1:75" },
    { exercise: "Squat", reps: "5", rpe: "11" },
    { exercise: "Squat", reps: "5", kg: "-5" },
  ])("refuses %o", entry => expect(() => log(start(), entry)).toThrow());
});

describe("interrupted workouts", () => {
  it("keeps checks, sets, half-typed input and the rest deadline across a reload", () => {
    let draft = log(start(), { exercise: "Front squat", reps: "5", kg: "80" });
    draft = startRest({ ...type(draft, { reps: "4" }), checked: [0], feedback: "Knee", minutes: "1" }, 120, 1_000_000);
    const restored = reload(draft);
    expect(restored).toEqual(draft);
    expect(restLeft(restored.rest!, 1_090_000)).toBe(30);
    expect(restLeft(restored.rest!, 1_500_000)).toBe(0);
  });

  it("is matched to its own session and week, and no longer fits once that session is saved or replaced", () => {
    const draft = start();
    const other = state.accepted!.sessions.find(s => s !== session)!;
    expect(draftFor(draft, state.week, session)).toBe(draft);
    expect(draftFor(draft, state.week, other)).toBeUndefined();
    expect(draftFor(draft, "2027-03-01", session)).toBeUndefined();
    expect(draftFits(draft, state)).toBe(true);
    expect(draftFits(draft, recordResult(state, draftResult({ ...draft, minutes: "30" })))).toBe(false);
    expect(draftFits(draft, { ...state, accepted: { ...state.accepted!, sessions: [other] } })).toBe(false);
    expect(draftFits(draft, { ...state, week: "2027-03-01" })).toBe(false);
  });

  it("knows whether discarding it would lose anything", () => {
    expect(hasInput(start())).toBe(false);
    expect(hasInput(type(start(), { exercise: "Squat" }))).toBe(true);
    expect(hasInput({ ...start(), checked: [0] })).toBe(true);
    expect(hasInput({ ...start(), minutes: "3" })).toBe(true);
  });
});

describe("saving", () => {
  it("needs actual minutes rather than the planned ones", () => {
    expect(() => draftResult(start())).toThrow();
    expect(draftResult({ ...start(), minutes: "33", effort: "6" })).toMatchObject({ minutes: 33, effort: 6, sets: [] });
  });

  it("doesn't drop a set that was typed but not logged", () => {
    expect(() => draftResult({ ...type(start(), { reps: "5" }), minutes: "30" })).toThrow();
  });

  it("saves a skipped workout with no minutes, sets or effort", () => {
    const draft = { ...log(start(), { exercise: "Squat", reps: "5" }), skipping: true, effort: "4", feedback: "Ill" };
    expect(draftResult(draft)).toEqual({ session, minutes: 0, effort: null, feedback: "Ill", sets: [], checked: [] });
  });

  it("leaves missing reps and load out of wave progression", () => {
    const lift = { exercise: "Front squat", setsMin: 3, setsMax: 3, repsMin: 5, repsMax: 5, percent: 75, maxKg: 100, kg: 75 };
    const done = (...entries: Partial<SetEntry>[]) =>
      liftDone(lift, entries.reduce((draft, e) => log(draft, { exercise: "Front squat", ...e }), start()).sets);
    const set = { reps: "5", kg: "75" };
    expect(done(set, set, set)).toBeTruthy();
    expect(done(set, set, { reps: "4", kg: "75" })).toBeFalsy();
    expect(done(set, set, { time: "30", kg: "75" })).toBeFalsy();
    expect(done(set, set, { reps: "5" })).toBeFalsy();
  });
});
