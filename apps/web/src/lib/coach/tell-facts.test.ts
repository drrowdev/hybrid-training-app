import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { commitmentListFromIntake, commitmentsFromIntake, intakeToLedger, runScheduleFromIntake, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { consider } from "./reply";
import { AS_OF, intake as baseIntake, raw, roadmap, roadmapFor } from "./reply-fixtures";
import { tellLine, tellLines } from "./reply-view";
import { applyTell, describeTell, FORM_KINDS, isRecordTell, TellError, type Tell } from "./tell";
import { readChange } from "./tell-interpret";
import { heldKey, undoneState, undoPlanOf } from "./undo";

const TODAY = "2026-12-10";
const INTAKE: Record<string, unknown> = {
  goals: { main: "keep fit", events: [], constraints: [{ text: "no training before 7", provenance: "reported" }] },
  runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }], provenance: "reported", basis: "Runna: Wednesday is the quality run" },
  commitments: [{ modality: "mobility", minutesPerWeek: 75, what: "gymnastics class, Wednesday evening", held: true, provenance: "reported" }, { modality: "swim", minutesPerWeek: 80, what: "two swims", provenance: "reported" }],
  watchClassification: [{ sport: "indoor_cardio", otherwise: "hyrox", provenance: "reported", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }],
  athlete: { sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting", provenance: "reported" },
};
const tell = (intake: Record<string, unknown>, ...tells: Tell[]) => tells.reduce((now, one) => applyTell(now, one, TODAY), intake);

describe("the runs they say are on set days (DC-K4: what the athlete says is theirs to change, in the open)", () => {
  it("replaces the days, what each is and who sets them, and stamps it as told", () => {
    const told = tell(INTAKE, { kind: "run-schedule", source: " Runna ", days: [{ day: "Sat", kind: "long" }, { day: "Tue" }, { day: "Thu", kind: "quality" }] });
    expect(runScheduleFromIntake(told)).toEqual([{ day: "Tue", kind: null }, { day: "Thu", kind: "quality" }, { day: "Sat", kind: "long" }]);
    expect(runSourceFromIntake(told)).toBe("Runna");
    expect(told["runSchedule"]).toMatchObject({ provenance: "reported", reportedOn: TODAY });
    expect(told["runSchedule"]).not.toHaveProperty("basis");
  });

  it("is not set by anyone when no source is given, and goes when it is taken away", () => {
    const told = tell(INTAKE, { kind: "run-schedule", days: [{ day: "Wed" }] });
    expect(runSourceFromIntake(told)).toBeUndefined();
    expect(runScheduleFromIntake(told)).toEqual([{ day: "Wed", kind: null }]);
    const cleared = tell(INTAKE, { kind: "clear-run-schedule" });
    expect(runScheduleFromIntake(cleared)).toEqual([]);
    expect(runSourceFromIntake(cleared)).toBeUndefined();
  });

  it("refuses no days, a day twice, a day that is not one, a kind that is not one, a long source, and runs to take away when none are set", () => {
    expect(() => tell(INTAKE, { kind: "run-schedule", days: [] })).toThrow(TellError);
    expect(() => tell(INTAKE, { kind: "run-schedule", days: [{ day: "Wed" }, { day: "Wed", kind: "long" }] })).toThrow("once");
    expect(() => tell(INTAKE, { kind: "run-schedule", days: [{ day: "Funday" as never }] })).toThrow("A day is one of");
    expect(() => tell(INTAKE, { kind: "run-schedule", days: [{ day: "Wed", kind: "easy" as never }] })).toThrow("quality run or the long run");
    expect(() => tell(INTAKE, { kind: "run-schedule", source: "x".repeat(41), days: [{ day: "Wed" }] })).toThrow("at most 40");
    expect(() => tell({}, { kind: "clear-run-schedule" })).toThrow("no run days");
  });

  it("moves the season when who sets the runs changes: taking it away stops holding the runs, and giving it holds them", () => {
    const runner = { ...baseIntake, runSchedule: { source: "Runna", days: ["Wed", "Sat"], provenance: "reported" } };
    const season = roadmapFor(runner, { externalRuns: true });
    const heldRun = (state: typeof season) => headOf(state.roadmap).facts.held?.run ?? 0;
    expect(heldRun(season)).toBeGreaterThan(0);
    const cleared = consider({ raw, intake: runner, roadmap: season, tells: [{ kind: "clear-run-schedule" }], today: AS_OF });
    expect(cleared.refused).toEqual([]);
    expect(cleared.effect).toBe("revision");
    expect(headOf(cleared.revised!.roadmap).facts.held?.run ?? 0).toBe(0);
    const given = consider({ raw, intake: baseIntake, roadmap, tells: [{ kind: "run-schedule", source: "Runna", days: [{ day: "Wed" }, { day: "Sat" }] }], today: AS_OF });
    expect(given.effect).toBe("revision");
    expect(headOf(given.revised!.roadmap).facts.held?.run ?? 0).toBeGreaterThan(0);
  });
});

describe("the regular sessions in their week", () => {
  it("is told by its kind and what it is: the same ones replace each other and a different one stands beside it", () => {
    const told = tell(INTAKE, { kind: "commitment", modality: "mobility", minutesPerWeek: 90, what: " Gymnastics class, Wednesday evening ", held: true }, { kind: "commitment", modality: "mobility", minutesPerWeek: 20, what: "stretching" });
    expect(commitmentListFromIntake(told)).toEqual([
      { modality: "swim", minutesPerWeek: 80, what: "two swims", held: false },
      { modality: "mobility", minutesPerWeek: 90, what: "Gymnastics class, Wednesday evening", held: true },
      { modality: "mobility", minutesPerWeek: 20, what: "stretching", held: false },
    ]);
    expect(commitmentsFromIntake(told, { held: true })).toEqual({ mobility: 90 });
    expect(commitmentsFromIntake(told).mobility).toBe(110);
  });

  it("keeps held only when it is told as held, so that a change to the minutes alone does not hold it", () => {
    const told = tell(INTAKE, { kind: "commitment", modality: "mobility", minutesPerWeek: 60, what: "gymnastics class, Wednesday evening" });
    expect(commitmentsFromIntake(told, { held: true })).toEqual({});
  });

  it("takes one away by its kind and what it is, and no other", () => {
    const told = tell(INTAKE, { kind: "clear-commitment", modality: "mobility", what: "Gymnastics class, wednesday evening" });
    expect(commitmentListFromIntake(told).map((entry) => entry.modality)).toEqual(["swim"]);
    expect(() => tell(INTAKE, { kind: "clear-commitment", modality: "mobility" })).toThrow("no mobility");
    expect(tell(told, { kind: "clear-commitment", modality: "swim", what: "two swims" })["commitments"]).toBeUndefined();
  });

  it("refuses minutes out of bounds, a kind it does not read, and words that are too long", () => {
    expect(() => tell(INTAKE, { kind: "commitment", modality: "mobility", minutesPerWeek: 5 })).toThrow("between 10 and 1200");
    expect(() => tell(INTAKE, { kind: "commitment", modality: "mobility", minutesPerWeek: 1201 })).toThrow("between 10 and 1200");
    expect(() => tell(INTAKE, { kind: "commitment", modality: "bike", minutesPerWeek: 60 })).toThrow("A fixed session is one of");
    expect(() => tell(INTAKE, { kind: "commitment", modality: "run", minutesPerWeek: 60, what: "x".repeat(61) })).toThrow("at most 60");
  });

  it("holds a minute in every week of the season only when it is held", () => {
    const withHeld = consider({ raw, intake: baseIntake, roadmap, tells: [{ kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "class", held: true }], today: AS_OF });
    expect(withHeld.effect).toBe("revision");
    expect(headOf(withHeld.revised!.roadmap).facts.held?.mobility).toBe(75);
    const free = consider({ raw, intake: baseIntake, roadmap, tells: [{ kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "class" }], today: AS_OF });
    expect(headOf(free.revised?.roadmap ?? roadmap.roadmap).facts.held?.mobility).toBeUndefined();
  });
});

describe("the classes they go to, which the watch records as another sport", () => {
  const rule = (intake: Record<string, unknown>) => watchRulesFromIntake(intake)[0]!;

  it("goes in the watch's activity that holds the others, and replaces the same class on the same day", () => {
    const told = tell(INTAKE, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" }, { kind: "class", name: "gymnastics", weekday: "Wed", from: "18:00", to: "20:00" });
    expect(rule(told).classes).toEqual([{ name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" }, { name: "gymnastics", weekday: "Wed", from: "18:00", to: "20:00" }]);
    expect(rule(told).otherwise).toBe("hyrox");
  });

  it("needs the activity named when the watch holds more than one, and when it holds none", () => {
    const two = { ...INTAKE, watchClassification: [...(INTAKE["watchClassification"] as unknown[]), { sport: "cardio", otherwise: "run", provenance: "reported", classes: [] }] };
    expect(() => tell(two, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" })).toThrow("Say which");
    expect(watchRulesFromIntake(tell(two, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00", sport: "Cardio" })).find((entry) => entry.sport === "cardio")!.classes).toHaveLength(1);
    expect(() => tell({}, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" })).toThrow("no activity");
    expect(() => tell(INTAKE, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00", sport: "swimming" })).toThrow("no activity");
  });

  it("takes one away by its name and its day, and refuses one that is not there", () => {
    const told = tell(INTAKE, { kind: "clear-class", name: "Gymnastics", weekday: "Wed" });
    expect(rule(told).classes).toEqual([]);
    expect(() => tell(INTAKE, { kind: "clear-class", name: "gymnastics", weekday: "Thu" })).toThrow("no gymnastics on Thu");
  });

  it("refuses hours that are not a time, that end before they start, and a name that is empty or too long", () => {
    expect(() => tell(INTAKE, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "17:00" })).toThrow("from one time to a later one");
    expect(() => tell(INTAKE, { kind: "class", name: "Yoga", weekday: "Mon", from: "6pm", to: "7pm" })).toThrow("HH:MM");
    expect(() => tell(INTAKE, { kind: "class", name: " ", weekday: "Mon", from: "18:00", to: "19:00" })).toThrow("name");
    expect(() => tell(INTAKE, { kind: "class", name: "x".repeat(41), weekday: "Mon", from: "18:00", to: "19:00" })).toThrow("name");
  });
});

describe("who they are", () => {
  it("changes only what is given, keeps the rest, and gives the coach an age and never the year", () => {
    const told = tell(INTAKE, { kind: "athlete", heightCm: 183, trainingBackground: " CrossFit " });
    expect(told["athlete"]).toMatchObject({ sex: "male", birthYear: 1988, heightCm: 183, trainingYears: 20, trainingBackground: "CrossFit", provenance: "reported", reportedOn: TODAY });
    const entry = intakeToLedger(told, TODAY).find((item) => item.topic === "athlete")!;
    expect(entry.data).toMatchObject({ heightCm: 183, age: "37 to 38" });
    expect(JSON.stringify(entry.data)).not.toContain("1988");
  });

  it("refuses what a person cannot be, and nothing to change", () => {
    expect(() => tell(INTAKE, { kind: "athlete" })).toThrow("Say what to change");
    expect(() => tell(INTAKE, { kind: "athlete", birthYear: 2020 })).toThrow("birth year");
    expect(() => tell(INTAKE, { kind: "athlete", birthYear: 1900 })).toThrow("birth year");
    expect(() => tell(INTAKE, { kind: "athlete", heightCm: 90 })).toThrow("height");
    expect(() => tell(INTAKE, { kind: "athlete", trainingYears: 3.5 })).toThrow("Years of training");
    expect(() => tell(INTAKE, { kind: "athlete", trainingBackground: "x".repeat(121) })).toThrow("at most 120");
  });

  it("is taken in any week, like the pool: it moves nothing the season is worked out from", () => {
    expect(isRecordTell({ kind: "athlete", heightCm: 183 })).toBe(true);
    expect(consider({ raw, intake: baseIntake, roadmap, tells: [{ kind: "athlete", heightCm: 183 }], today: AS_OF })).toMatchObject({ effect: "intake", revised: null, ahead: [] });
  });
});

describe("a note they told", () => {
  it("is taken away by its words, and refused when it is not there", () => {
    const told = tell(INTAKE, { kind: "note", text: "no meetings on Fridays" }, { kind: "clear-note", text: "no training before 7" });
    expect((told["goals"] as { constraints: { text: string }[] }).constraints.map((note) => note.text)).toEqual(["no meetings on Fridays"]);
    expect((tell(told, { kind: "clear-note", text: "no meetings on Fridays" })["goals"] as Record<string, unknown>)["constraints"]).toBeUndefined();
    expect(() => tell(INTAKE, { kind: "clear-note", text: "never said" })).toThrow("isn't there");
  });
});

describe("what a form can send, as a form sends it", () => {
  it("reads each change whole, and says what is missing from one that is not", () => {
    expect(readChange({ kind: "run-schedule", source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat" }] })).toEqual({ kind: "run-schedule", source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat" }] });
    expect(readChange({ kind: "run-schedule", days: [{ day: "Someday" }] })).toBeTypeOf("string");
    expect(readChange({ kind: "run-schedule" })).toBeTypeOf("string");
    expect(readChange({ kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "class", held: true })).toEqual({ kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "class", held: true });
    expect(readChange({ kind: "commitment", modality: "mobility" })).toBeTypeOf("string");
    expect(readChange({ kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00", sport: "indoor_cardio" })).toEqual({ kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00", sport: "indoor_cardio" });
    expect(readChange({ kind: "class", name: "Yoga", weekday: "Mon" })).toBeTypeOf("string");
    expect(readChange({ kind: "athlete", heightCm: 183 })).toEqual({ kind: "athlete", heightCm: 183 });
    expect(readChange({ kind: "athlete" })).toBeTypeOf("string");
    expect(readChange({ kind: "clear-note", text: "no training before 7" })).toEqual({ kind: "clear-note", text: "no training before 7" });
  });

  it("is the kinds a form makes, and not the ones that need the catalog or the coach's reading", () => {
    for (const kind of ["run-schedule", "clear-run-schedule", "commitment", "clear-commitment", "class", "clear-class", "athlete", "session-limit", "clear-limit", "focus", "clear-focus", "clear-avoid", "injury-change", "injury-resolved", "note", "clear-note"] as const) expect(FORM_KINDS, kind).toContain(kind);
    for (const kind of ["avoid", "injury", "runs", "change-event"] as const) expect(FORM_KINDS, kind).not.toContain(kind);
  });

  it("says each change in plain words, to the coach and to the athlete", () => {
    const day = (ymd: string) => ymd;
    const changes: Tell[] = [
      { kind: "run-schedule", source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat" }] }, { kind: "clear-run-schedule" },
      { kind: "commitment", modality: "mobility", minutesPerWeek: 75, what: "class", held: true }, { kind: "clear-commitment", modality: "mobility", what: "class" },
      { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" }, { kind: "clear-class", name: "Yoga", weekday: "Mon" },
      { kind: "athlete", heightCm: 183, trainingYears: 20 }, { kind: "clear-note", text: "no training before 7" },
    ];
    for (const change of changes) {
      expect(describeTell(change), change.kind).not.toBe("");
      expect(tellLine(change, day), change.kind).not.toMatch(/undefined|\[object/);
    }
    expect(tellLine(changes[0]!, day)).toBe("Runs on Wed (quality), Sat, set in Runna");
    expect(tellLine(changes[2]!, day)).toBe("Mobility 75 min a week, class, every week");
    expect(tellLines(changes[6]!, day)).toEqual(["Height: 183 cm", "Training: 20 years"]);
  });
});

describe("putting back what a change moved", () => {
  it("gives back the runs, the sessions, the classes, who they are and the notes as they were", () => {
    const changes: Tell[] = [
      { kind: "run-schedule", days: [{ day: "Tue" }] }, { kind: "commitment", modality: "strength", minutesPerWeek: 60 }, { kind: "class", name: "Yoga", weekday: "Mon", from: "18:00", to: "19:00" },
      { kind: "athlete", heightCm: 183 }, { kind: "clear-note", text: "no training before 7" },
    ];
    const after = tell(INTAKE, ...changes);
    const plan = undoPlanOf({ intake: INTAKE, roadmap: null }, { intake: after, roadmap: null })!;
    expect(plan.after).toBe(heldKey({ intake: after, roadmap: null }));
    const back = undoneState({ intake: after, roadmap: null }, plan)!;
    expect(back.intake).toEqual(INTAKE);
  });
});
