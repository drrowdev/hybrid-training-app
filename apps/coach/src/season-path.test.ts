import { expect, it } from "vitest";
import { consult } from "./head-coach";
import { example } from "./sample";
import { seasonBrief } from "./season-path";
import { start, type Evidence } from "./training";

const athlete: Evidence = { ...example, goals: [{ sport: "bike", date: "2027-03-14", title: "Road race" }] };
const state = start(athlete);
const phase = (through: string, minutes: number) => ({ through, focus: "Endurance", rationale: "Build gradually.",
  outlook: { sports: [{ sport: "bike" as const, minutes, longestMinutes: minutes, sessions: 1, intensity: "Easy" }],
    paused: [], restReason: null, checkpoint: "Compare effort on the same stretch." } });

it("DC-K4: a lost week changes the remaining steps, not the approved estimates or the athlete's limits", () => {
  const phases = [phase("2027-02-14", 155), phase("2027-03-07", 200)];
  const paths = (absences: Evidence["absences"]) => seasonBrief({ ...athlete, absences }, state, phases).paths;
  expect(paths([])[1]).toMatchObject({ openWeeks: 3, evenStepMinutes: 15, withoutLastMinutes: 185,
    losingOneWeek: { riseMinutes: 30, between: ["2027-02-08", "2027-02-22"] } });
  const away = { from: "2027-02-22", until: "2027-02-28" };
  expect(paths([away])[1]).toMatchObject({ openWeeks: 2, evenStepMinutes: 23, withoutLastMinutes: 178 });
  expect(paths([{ ...away, modality: "swim" }])).toEqual(paths([]));
  expect(phases[1]!.outlook.sports[0]!.longestMinutes).toBe(200);
});

it("DC-K4: reconcile the coach's own impossible progression in the affected outlook only", async () => {
  const before = phase("2027-02-14", 155);
  const build = phase("2027-03-07", 200);
  const bridge = { sport: "bike", maxStepMinutes: 15, easierWeeks: 1 };
  const draft = { message: { why: "Your longer ride felt harder.", tradeoff: "Save speed for later.", basedOn: [] },
    followUp: null, proposal: { progression: "Build endurance", reassess: "Check the last climb.",
      milestones: [before, { ...build, outlook: { ...build.outlook, bridge } }, phase("2027-03-14", 40)],
      paused: [], restReason: null, intent: ["bike"], week: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [],
        Sat: [{ sport: "bike", minutes: 85, purpose: "Easy", steps: ["Flat route"], stepMinutes: [85] }], Sun: [] } } };
  const input = { athlete, state, action: "plan" as const, question: "Plan the season.", mode: "manual" as const };
  const result = await consult(input, async (_, raw, schema) => {
    const brief = JSON.parse(raw);
    expect(brief.preparation.events[0].openWeeks).toBe(4);
    if (!brief.problem) return draft;
    expect(schema.required).toEqual(["outlook"]);
    expect(brief.repairContext.phase).toBe(2);
    return { outlook: { ...phase(build.through, 185).outlook, bridge } };
  });
  expect(result.proposal?.phases.map(p => p.outlook?.sports[0]?.longestMinutes)).toEqual([155, 185, 40]);
  expect(result.proposal?.sessions[0]?.minutes).toBe(85);
  await expect(consult(input, async (_, raw) => JSON.parse(raw).problem ?
    { outlook: { ...build.outlook, bridge } } : draft)).rejects.toMatchObject({ code: "season_review" });
});

it("DC-K4 held out: one triathlon deadline, independent leg availability, distances and recorded efforts", () => {
  const goal = { sport: "triathlon", date: "2027-02-28", title: "Multisport",
    course: { distance: "custom", runKm: 6, rideKm: 25, swimMetres: 850, from: "athlete" } };
  const record = { ...athlete, goals: [{ ...goal, targetOnly: true as const }], allowsDoubles: false,
    bookings: [{ date: "2027-02-15", sport: "swim", title: "Club", minutes: 40 }],
    absences: [{ modality: "bike", from: "2027-02-22", until: "2027-02-28" }],
    history: [...athlete.history, { sport: "bike", date: "2027-02-23", minutes: 150, metres: 50000 }] };
  const limited = { ...state, regularDays: ["Mon" as const] };
  const { events } = seasonBrief(record, limited, []);
  expect(events.find(e => e.sport === "bike")).toMatchObject({ openWeeks: 1, goalDistance: { metres: 25000 }, farthest: null });
  expect(events.find(e => e.sport === "swim")).toMatchObject({ openWeeks: 2, goalDistance: { metres: 850 }, longest: null });
  expect(events.find(e => e.sport === "run")).toMatchObject({ openWeeks: 2, goalDistance: { metres: 6000 },
    farthest: { date: "2027-02-01", metres: 6500, effort: 4 } });
  const race = seasonBrief({ ...record, goals: [goal] }, limited, []);
  expect(race.events.find(e => e.sport === "run")?.openWeeks).toBe(1);
});
