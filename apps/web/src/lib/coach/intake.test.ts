import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import { commitmentsFromIntake, intakeToLedger } from "./intake";
import { prepareModelPayload } from "./outbound";

// A fictional intake in the same shape the real one has.
const intake = {
  limitations: [
    {
      area: "left knee (patellar tendinopathy)", finding: "SECRET-FINDING on imaging in May", management: "SECRET-MANAGEMENT",
      status: "ongoing; cleared for full workouts", provenance: "reported", aggravators: ["deep squats"], tolerated: ["cycling"],
      mustKeep: "physio-prescribed step-downs", clinicianNote: "SECRET-CLINICIAN-REMARK",
    },
    { area: "right shoulder", status: "unknown", provenance: "inferred", aggravators: ["SECRET-INFERRED"] },
  ],
  athlete: { sex: "male", birthYear: 1988, heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit", provenance: "reported" },
  goals: {
    main: "prepare for HYROX", alsoWants: ["keep an aerobic base"], provenance: "reported",
    events: [{ name: "HYROX Open", date: "2027-05-08", target: "under 1:20", provenance: "reported" }, { name: "Guess", date: "2027-06-01", provenance: "inferred" }],
    constraints: [{ text: "keep both runs", provenance: "reported" }, { text: "SECRET-SUGGESTION", provenance: "suggested" }],
    priorityRanking: { order: ["SECRET-RANKING"], provenance: "suggested" },
  },
  afterCurrentBlock: { direction: "SECRET-SUGGESTED-DIRECTION", provenance: "suggested" },
  swimming: {
    pool: { value: "25 m", provenance: "inferred" }, minutesPerSwim: { value: "40 to 60", provenance: "reported" },
    timedTest: { provenance: "unknown" }, notes: ["working on turns"],
  },
  sameDayTraining: { swimWithHybridWorkout: "allowed", allowsTwoADays: true, athleteStatement: "fine with two-a-days", provenance: "reported", preference: "SECRET-PREFERENCE" },
};

const context = assembleCoachContext({
  today: "2026-11-22", limitations: { read: "ok", active: 0 },
  goals: { priorityEvents: 0, seasons: 0, unstructuredNotes: false }, programs: [], upcoming: [], sessions: [],
  sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000, swim: { plans: 0 },
});

describe("intake to memory", () => {
  it("records only what the athlete reported, as the athlete's own standing statements", () => {
    const ledger = intakeToLedger(intake, "2026-11-22");
    expect(ledger.every((entry) => entry.kind === "statement" && entry.source === "athlete" && entry.standing === true)).toBe(true);
    expect(ledger.map((entry) => entry.topic)).toEqual(["athlete", "limitation", "goal", "race", "preference", "swim", "schedule"]);
    expect(JSON.stringify(ledger)).not.toMatch(/SECRET/);
  });

  it("gives the athlete's age, not the birth year, together with sex, height and training background", () => {
    const athlete = intakeToLedger(intake, "2026-11-22").find((entry) => entry.topic === "athlete");
    expect(athlete?.data).toEqual({ sex: "male", heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit", age: "37 to 38" });
    expect(JSON.stringify(athlete)).not.toContain("1988");
  });

  it("keeps the athlete's details out of the request without health consent", () => {
    const input = { today: "2026-11-22", context, memory: intakeToLedger(intake, "2026-11-22"), limitations: [] };
    expect(prepareModelPayload(input, { granted: false }).body).not.toMatch(/weight lifting and CrossFit|185/);
    expect(prepareModelPayload(input, { granted: true }).body).toMatch(/weight lifting and CrossFit/);
  });

  it("keeps the functional facts about a limitation and the body region without its diagnosis label", () => {
    const limitation = intakeToLedger(intake, "2026-11-22").find((entry) => entry.topic === "limitation");
    expect(limitation?.data).toEqual({
      area: "left knee", status: "ongoing; cleared for full workouts", aggravators: ["deep squats"], tolerated: ["cycling"],
      reportedOn: null,
    });
  });

  it("does not promote a legacy programme even when its limitation was reported today", () => {
    const today = "2026-11-22";
    for (const reportedOn of [undefined, today]) {
      const limitations = [{ ...intake.limitations[0], reportedOn }];
      const ledger = intakeToLedger({ limitations }, today);
      expect(JSON.stringify(ledger)).not.toMatch(/mustKeep|step-downs/);
      expect(ledger[0]?.data).toMatchObject({ aggravators: ["deep squats"], tolerated: ["cycling"], reportedOn: reportedOn ?? null });
    }
  });

  it("distinguishes a dated request from a preference with no usable report date, regardless of ledger creation date", () => {
    const today = "2026-11-22";
    const constraints = [today, undefined, "2026-02-30", "2026-11-23"].map((reportedOn) => ({
      text: "Include a row at my next session", provenance: "reported", reportedOn,
    }));
    const ledger = intakeToLedger({ goals: { constraints } }, today);
    const notes = ledger.filter((entry) => entry.topic === "preference");
    expect(notes.map((entry) => entry.data)).toEqual([today, null, null, null].map((reportedOn) => ({ text: constraints[0]!.text, reportedOn })));
  });

  it("held out: keeps newer functional restrictions ahead of an earlier all-clear without reviving an old drill", () => {
    const restrictions = { none: true, provenance: "reported", reportedOn: "2026-11-19" };
    const limitations = [{ area: "wrist", aggravators: ["loaded extension"], mustKeep: "Friday 4 rounds of finger curls", provenance: "reported", reportedOn: "2026-11-21" }];
    const ledger = intakeToLedger({ restrictions, limitations }, "2026-11-22");
    expect(ledger.some((entry) => entry.topic === "limitation_status")).toBe(false);
    expect(JSON.stringify(ledger)).toContain("loaded extension");
    expect(JSON.stringify(ledger)).not.toMatch(/Friday|rounds|finger curls/);
  });

  it("keeps the athlete's statement that two sessions in a day are allowed as a structured fact, and not the assistant's preference", () => {
    const schedule = intakeToLedger(intake, "2026-11-22").find((entry) => entry.topic === "schedule");
    expect(schedule?.data).toEqual({ swimWithHybridWorkout: "allowed", allowsTwoADays: true, athleteStatement: "fine with two-a-days" });
  });

  it("keeps a stated longest-swim workout total with its meaning and basis in coach memory", () => {
    const withGoal = { ...intake, swimming: { ...intake.swimming, longestSessionGoalMetres: { value: 2000, from: "longest workout total", provenance: "reported", reportedOn: "2026-11-22" } } };
    const swim = intakeToLedger(withGoal, "2026-11-22").find((entry) => entry.topic === "swim");
    expect(swim?.data).toMatchObject({ longestSessionGoal: {
      totalMetres: 2000, basis: "stated", meaning: "target for the total distance of one complete swim workout; not continuous distance and not a ceiling",
      from: "longest workout total",
    } });
  });

  it("reads the weekly minutes the athlete says they commit to, in any kind of training, and nothing they only suggested or that is not a modality", () => {
    const entry = { modality: "mobility", minutesPerWeek: 75, provenance: "reported" };
    expect(commitmentsFromIntake({ commitments: [entry, { ...entry, modality: "swim", minutesPerWeek: 80 }, { ...entry, minutesPerWeek: 15 }] })).toEqual({ mobility: 90, swim: 80 });
    expect(commitmentsFromIntake({ commitments: [{ ...entry, modality: "bike", minutesPerWeek: 90 }] })).toEqual({ bike: 90 });
    expect(commitmentsFromIntake({ commitments: [{ ...entry, provenance: "suggested" }, { ...entry, modality: "yoga" }, { ...entry, minutesPerWeek: 0 }, { ...entry, minutesPerWeek: "75" }] })).toEqual({});
    expect(commitmentsFromIntake({})).toEqual({});
    expect(commitmentsFromIntake({ commitments: [{ ...entry, held: true }, { ...entry, modality: "swim", minutesPerWeek: 80 }] }, { held: true })).toEqual({ mobility: 75 });
  });

  it("records the athlete's dated report that nothing restricts them, and only when it is reported and dated", () => {
    const status = (restrictions: object) => intakeToLedger({ restrictions }, "2026-11-24").filter((entry) => entry.topic === "limitation_status").map((entry) => entry.data);
    expect(status({ none: true, reportedOn: "2026-11-24", provenance: "reported" })).toEqual([{ restricted: false, reportedOn: "2026-11-24" }]);
    expect(status({ none: false, reportedOn: "2026-11-24", provenance: "reported" })).toEqual([{ restricted: true, reportedOn: "2026-11-24" }]);
    expect(status({ none: true, provenance: "reported" })).toEqual([]);
    expect(status({ none: true, reportedOn: "2026-11-24", provenance: "suggested" })).toEqual([]);
  });

  it("stops holding the athlete's report that nothing restricts them once they say, after it, that they cannot do something that still holds", () => {
    const said = { none: true, reportedOn: "2026-11-24", provenance: "reported" };
    const avoid = (over: object) => ({ label: "sled work", patterns: ["sled"], provenance: "reported", reportedOn: "2026-12-10", ...over });
    const status = (intake: object, today = "2026-12-20") => intakeToLedger({ restrictions: said, ...intake }, today).filter((entry) => entry.topic === "limitation_status").map((entry) => entry.data);
    expect(status({ avoid: [avoid({})] })).toEqual([]);
    expect(status({ avoid: [avoid({ until: "2026-12-31" })] })).toEqual([]);
    expect(status({ avoid: [avoid({ until: "2026-12-15" })] })).toEqual([{ restricted: false, reportedOn: "2026-11-24" }]);
    expect(status({ avoid: [avoid({ reportedOn: "2026-11-24" })] })).toEqual([{ restricted: false, reportedOn: "2026-11-24" }]);
    expect(status({ avoid: [avoid({ reportedOn: "2026-11-01" })] })).toEqual([{ restricted: false, reportedOn: "2026-11-24" }]);
    expect(status({ avoid: [avoid({ provenance: "suggested" })] })).toEqual([{ restricted: false, reportedOn: "2026-11-24" }]);
    expect(status({ avoid: [avoid({})], restrictions: { ...said, reportedOn: "2026-12-12" } })).toEqual([{ restricted: false, reportedOn: "2026-12-12" }]);
  });

  it("dates each standing statement with the day the athlete said it, and with today only when the record has no usable day", () => {
    const told = (on?: string) => ({ provenance: "reported", ...(on ? { reportedOn: on } : {}) });
    const record = {
      limitations: [{ area: "left knee", status: "ongoing", ...told("2026-09-03") }, { area: "right hip", status: "ongoing", ...told("2027-01-01") }, { area: "neck", status: "ongoing", ...told() }],
      goals: { main: "x", constraints: [{ text: "mornings only", ...told("2026-10-12") }] },
      avoid: [{ label: "sled work", patterns: ["sled"], ...told("2026-10-20") }],
      unavailable: [{ modality: "run", from: "2026-12-26", until: "2026-12-30", ...told("2026-11-30") }],
      sameDayTraining: { swimWithHybridWorkout: "allowed", athleteStatement: "fine", ...told("2026-08-01") },
    };
    const dated = intakeToLedger(record, "2026-12-20").map((entry) => [entry.topic, JSON.stringify(entry.data), entry.recordedAt] as const);
    const when = (topic: string, needle: string) => dated.find(([name, data]) => name === topic && data.includes(needle))?.[2];
    expect(when("limitation", "left knee")).toBe("2026-09-03");
    expect(when("limitation", "right hip")).toBe("2026-12-20");
    expect(when("limitation", "neck")).toBe("2026-12-20");
    expect(when("preference", "mornings only")).toBe("2026-10-12");
    expect(when("preference", "sled work")).toBe("2026-10-20");
    expect(when("preference", "run from 2026-12-26 until 2026-12-30")).toBe("2026-11-30");
    expect(when("schedule", "allowed")).toBe("2026-08-01");
    expect(when("goal", "x")).toBe("2026-12-20");
  });

  it("DC-K4 keeps the findings out of the request even when the athlete has consented to health data", () => {
    const { body } = prepareModelPayload({ today: "2026-11-22", context, memory: intakeToLedger(intake, "2026-11-22"), limitations: [] }, { granted: true });
    expect(body).not.toMatch(/SECRET|tendinopathy|imaging/);
    expect(body).toContain("deep squats");
    const withheld = prepareModelPayload({ today: "2026-11-22", context, memory: intakeToLedger(intake, "2026-11-22"), limitations: [] }, { granted: false });
    expect(withheld.body).not.toMatch(/deep squats|left knee/);
    expect(withheld.body).toContain("HYROX Open");
  });
});
