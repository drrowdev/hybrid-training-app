import { describe, expect, it, vi } from "vitest";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { acceptCandidate, headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import type { CoachState, RoadmapState } from "./coach-state";
import { MODALITIES } from "./progression-eval";
import type { CoachResult } from "./provider";
import { RISE_EVIDENCE } from "./rise";
import { hasSwimProgression, type PhaseIntent, type RoadmapCandidate } from "./roadmap-candidate";
import { syntheticExport, syntheticRaceReply } from "./synthetic-athlete";
import { writeWeekNote, type Ask } from "./week-run";

// Athletes that no part of the coach was tuned on: each is invented here with its own sports, events and weeks, and is taken through every Sunday of
// its season with a model that only writes a note. What changes the plan from one Sunday to the next is then the application, and what is checked
// is what a plan has to be whoever the athlete is: it reaches the last event, it never collapses, it rises no faster than the cited bound, and it
// answers what happened to this athlete.
type Sport = "running" | "cycling" | "lap_swimming" | "strength_training" | "yoga";
type Day = [Sport, number][];
type Week = [Day, Day, Day, Day, Day, Day, Day];
/** What the athlete did in week `week` (0 is the week of START), Monday to Sunday. */
type Behaviour = (week: number) => Week;
type EventSpec = { name: string; date: string; kind: string; priority: "A" | "B" | "C"; distanceKm?: number };
type Scenario = { who: { name: string; kg: number }; behaviour: Behaviour; events: EventSpec[]; told?: Record<string, unknown>; first: string };

const START = "2026-10-05";
const REST: Day = [];
const NONE: Week = [REST, REST, REST, REST, REST, REST, REST];
const weekIndex = (date: string) => Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${START}T00:00:00Z`)) / (7 * 86_400_000));
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const minutesOf = (week: Week, sports?: Sport[]) => week.flat().filter(([sport]) => !sports || sports.includes(sport)).reduce((total, [, minutes]) => total + minutes, 0);
const scaled = (week: Week, share: number): Week => week.map((day) => day.map(([sport, minutes]) => [sport, Math.round(minutes * share)] as [Sport, number])) as Week;
const without = (week: Week, sport: Sport): Week => week.map((day) => day.filter(([name]) => name !== sport)) as Week;
const reported = <T extends object>(value: T) => ({ ...value, provenance: "reported" });
const lastEventOf = (scenario: Scenario) => scenario.events.map((event) => event.date).sort().at(-1)!;
/** The first Sunday on which the weeks ahead have no event in them. */
const seasonOverOn = (scenario: Scenario) => addDaysToYmd(mondayOfYmd(lastEventOf(scenario)), 6);

function exportOf(asOf: string, scenario: Scenario): Record<string, unknown> {
  const base = syntheticExport({ asOf });
  const activities: Record<string, unknown>[] = [];
  for (let date = START; date <= asOf; date = addDaysToYmd(date, 1)) {
    scenario.behaviour(weekIndex(date))[weekdayOf(date)]!.forEach(([sport, minutes], index) => {
      activities.push({
        garmin_activity_id: activities.length + 1, started_at: `${date}T${index === 0 ? "06" : "18"}:02:00Z`, sport, duration_s: minutes * 60,
        distance_m: sport === "running" ? Math.round(minutes * 160) : sport === "cycling" ? Math.round(minutes * 450) : 0,
        summary: { averageHR: sport === "strength_training" ? 118 : 138, maxHR: 160, aerobicTrainingEffect: 2.6 },
      });
    });
  }
  return { ...base, profile: { ...(base["profile"] as object), display_name: scenario.who.name, bodyweight_kg: scenario.who.kg }, wellness: [], training_maxes: [], sessions: [], set_logs: [], garmin_activities: activities };
}

const intakeOf = (scenario: Scenario): Record<string, unknown> => ({
  ...scenario.told,
  goals: { main: "train well", events: scenario.events.map((event) => reported(event)) },
});

const answer = (text: string): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = () => vi.fn<Ask>(async (call) => answer(JSON.stringify({ summary: "You did what the weeks had in them.", questions: [], suggestion: null, change: null, ...syntheticRaceReply(call.prepared.body) })));

/** The season as the athlete accepts it on `asOf`: the application's own phases, which stand for a coach that proposes nothing of its own. */
function acceptedOn(scenario: Scenario, asOf: string): RoadmapState {
  const intake = intakeOf(scenario);
  const built = athleteSkeleton(exportOf(asOf, scenario), intake, { asOf });
  const external = new Set(built.externalPrograms.map((program) => program.modality));
  const facts = roadmapFactsOf(built);
  const candidate: RoadmapCandidate = {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = built.skeleton.weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: phase.kind, basis: "assumed",
        targets: Object.fromEntries(MODALITIES.filter((modality) => !external.has(modality)).map((modality) => [modality, last.minutes[modality]])),
        ...(last.longRide !== undefined && !external.has("bike") ? { longRide: last.longRide } : {}),
        ...(hasSwimProgression(facts) && !external.has("swim") ? { longestSwimMetres: facts.swimming?.goalLongestSessionMetres ?? facts.swimming?.recentLongestSessionMetres ?? 0 } : {}),
      };
    }),
  };
  const accepted = acceptCandidate(candidate, { at: asOf, facts, baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] };
}

type PlanWeek = { weekStart: string; kind: string; total: number; minutes: Record<string, number> };
type Review = { day: string; outcome: string; weeks: PlanWeek[]; plain: PlanWeek[]; warnings: string[]; body: Record<string, unknown> };

const planWeeks = (weeks: { weekStart: string; kind: string; total: number; minutes: object }[]): PlanWeek[] => weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, total: week.total, minutes: { ...week.minutes } as Record<string, number> }));

/** Every Sunday from the first review to a week after the last event, each with the coach as the Sunday before left it. */
async function season(scenario: Scenario): Promise<Review[]> {
  let state: CoachState = { intake: intakeOf(scenario), roadmap: acceptedOn(scenario, scenario.first), shared: true };
  const reviews: Review[] = [];
  for (let day = addDaysToYmd(scenario.first, 7); day <= addDaysToYmd(seasonOverOn(scenario), 7); day = addDaysToYmd(day, 7)) {
    const ask = asking();
    const result = await writeWeekNote({ raw: exportOf(day, scenario), state, ask });
    if (result.status === "done") state = { ...state, roadmap: result.roadmap };
    const head = headOf(state.roadmap!.roadmap);
    reviews.push({ day, outcome: result.status === "done" ? "done" : `${result.status}: ${"reason" in result ? result.reason : ""}`, weeks: planWeeks(head.skeleton.weeks), plain: planWeeks(head.plain.weeks), warnings: head.warnings, body: ask.mock.calls[0] ? JSON.parse(ask.mock.calls[0][0].prepared.body) as Record<string, unknown> : {} });
  }
  return reviews;
}

const found = (node: unknown, match: (value: Record<string, unknown>) => boolean, into: Record<string, unknown>[] = []): Record<string, unknown>[] => {
  if (Array.isArray(node)) node.forEach((item) => found(item, match, into));
  else if (node !== null && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (match(record)) into.push(record);
    Object.values(record).forEach((item) => found(item, match, into));
  }
  return into;
};

// 1. A cyclist with two events of different kinds: a half marathon, and then a long ride.
const CYCLIST_WEEK: Week = [REST, [["cycling", 60]], [["running", 40]], [["cycling", 60], ["strength_training", 45]], REST, [["cycling", 150]], [["cycling", 60]]];
const CYCLIST: Scenario = {
  who: { name: "Sam", kg: 72 }, behaviour: () => CYCLIST_WEEK, first: "2027-01-10",
  events: [{ name: "Half marathon", date: "2027-04-17", kind: "run", distanceKm: 21.1, priority: "B" }, { name: "120 km ride", date: "2027-06-12", kind: "ride", distanceKm: 120, priority: "A" }],
};

// 2. A runner who stops for three weeks and comes back at half of what they did.
const RUNNER_WEEK: Week = [[["strength_training", 45]], [["running", 45]], [["cycling", 60]], [["running", 40]], REST, [["running", 80]], [["lap_swimming", 40]]];
const BREAK = { from: 16, until: 18, backAtHalf: 20 };
const RUNNER: Scenario = {
  who: { name: "Kim", kg: 64 }, first: "2027-01-24",
  behaviour: (week) => (week >= BREAK.from && week <= BREAK.until ? NONE : week > BREAK.until && week <= BREAK.backAtHalf ? scaled(RUNNER_WEEK, 0.5) : RUNNER_WEEK),
  events: [{ name: "10 km", date: "2027-06-26", kind: "run", distanceKm: 10, priority: "A" }],
};

// 3. An athlete who does more than the plan for months and responds to it.
const IMPROVER_WEEK: Week = [[["strength_training", 45]], [["running", 40]], [["cycling", 60]], [["running", 40]], REST, [["cycling", 90]], [["lap_swimming", 30]]];
const IMPROVER: Scenario = {
  who: { name: "Lee", kg: 80 }, first: "2026-12-13",
  behaviour: (week) => scaled(IMPROVER_WEEK, week < 10 ? 1 : Math.min(1.45, 1 + 0.07 * (week - 9))),
  events: [{ name: "HYROX", date: "2027-04-24", kind: "hyrox", priority: "B" }, { name: "100 km ride", date: "2027-07-10", kind: "ride", distanceKm: 100, priority: "A" }],
};

// 4. An athlete whose runs are set by someone else, and whose running days change in the middle of the season.
const OTHERS_RUN = 160;
const EXTERNAL_WEEKS: [Week, Week] = [
  [[["strength_training", 45]], [["running", 50]], [["cycling", 60]], [["running", 40]], REST, [["running", 70], ["cycling", 30]], [["cycling", 90]]],
  [[["strength_training", 45], ["running", 50]], [["cycling", 60]], [["running", 40]], [["cycling", 60]], [["running", 70]], REST, [["cycling", 120]]],
];
const EXTERNAL: Scenario = {
  who: { name: "Ola", kg: 75 }, first: "2027-01-10", behaviour: (week) => EXTERNAL_WEEKS[week < 18 ? 0 : 1],
  told: { externalPrograms: [reported({ modality: "run", source: "a club coach", days: ["Tue", "Thu", "Sat"], minutesPerWeek: OTHERS_RUN })] },
  events: [{ name: "100 km ride", date: "2027-05-22", kind: "ride", distanceKm: 100, priority: "A" }],
};

// 5. A runner with an ankle that has not settled: they said so, said they cannot run for four weeks, and did not.
const ANKLE_RUNNING_OFF = { from: "2027-02-01", until: "2027-02-28" };
const ANKLE_SAID_ON = "2027-01-20";
const ANKLE: Scenario = {
  who: { name: "Dana", kg: 61 }, first: "2027-01-24",
  behaviour: (week) => (week >= 17 && week <= 20 ? without(RUNNER_WEEK, "running") : RUNNER_WEEK),
  told: {
    limitations: [reported({ area: "right ankle", status: "ongoing", aggravators: ["running"], tolerated: ["cycling", "swimming"], reportedOn: ANKLE_SAID_ON })],
    unavailable: [reported({ modality: "run", ...ANKLE_RUNNING_OFF, reportedOn: "2027-01-25" })],
  },
  events: [{ name: "10 km", date: "2027-06-26", kind: "run", distanceKm: 10, priority: "A" }],
};

const SCENARIOS: Record<string, Scenario> = { cyclist: CYCLIST, runner: RUNNER, improver: IMPROVER, external: EXTERNAL, ankle: ANKLE };
const seasons = new Map<string, Promise<Review[]>>();
const seasonOf = (name: string) => {
  if (!seasons.has(name)) seasons.set(name, season(SCENARIOS[name]!));
  return seasons.get(name)!;
};
const planned = (reviews: Review[]) => reviews.filter((review) => review.outcome === "done");

describe("a season for an athlete the coach was not built around, Sunday after Sunday", () => {
  it.each(Object.keys(SCENARIOS))("%s: every review is written, and the season is over on the first Sunday with no event ahead", async (name) => {
    const scenario = SCENARIOS[name]!;
    const reviews = await seasonOf(name);
    for (const review of reviews) expect(review.outcome, `${name} ${review.day}`).toBe(review.day > seasonOverOn(scenario) ? "nothing_new: " : "done");
    expect(reviews.at(-1)!.day > seasonOverOn(scenario)).toBe(true);
  });

  it.each(Object.keys(SCENARIOS))("%s: no week of the plan is empty, and the plan runs to the week of the last event", async (name) => {
    const scenario = SCENARIOS[name]!;
    for (const review of planned(await seasonOf(name))) {
      expect(review.weeks.length, `${name} ${review.day}`).toBeGreaterThan(0);
      for (const week of review.weeks) expect(week.total, `${name} ${review.day} ${week.weekStart}`).toBeGreaterThan(0);
      expect(review.weeks.at(-1)!.weekStart, `${name} ${review.day}`).toBe(mondayOfYmd(lastEventOf(scenario)));
    }
  });

  it.each(Object.keys(SCENARIOS))("%s: every week that rises on the weeks before it by more than the highest rise a source supports is warned of, bar the first after an absence the athlete told, which is dropped from the weeks and not made up", async (name) => {
    const scenario = SCENARIOS[name]!;
    const absences = ((scenario.told?.["unavailable"] ?? []) as { until: string }[]).map((absence) => absence.until);
    for (const review of planned(await seasonOf(name))) {
      review.weeks.forEach((week, index) => {
        if (index < 2 || week.kind === "taper" || week.kind === "recovery" || absences.some((until) => week.weekStart > until && week.weekStart <= addDaysToYmd(until, 14))) return;
        const before = Math.max(...review.weeks.slice(index - 2, index).map((entry) => entry.total));
        if (week.total <= RISE_EVIDENCE.rail * before + 30) return;
        expect(review.warnings.some((warning) => /_ramp/.test(warning) && warning.includes(week.weekStart)), `${name} ${review.day} ${week.weekStart}`).toBe(true);
      });
    }
  });

  it.each(Object.keys(SCENARIOS))("%s: no week is planned above what the Sunday before had for it, since doing more than the plan is no approval to plan more", async (name) => {
    const reviews = planned(await seasonOf(name));
    reviews.forEach((review, index) => {
      if (index === 0) return;
      for (const kind of ["plain", "weeks"] as const) {
        const before = new Map(reviews[index - 1]![kind].map((week) => [week.weekStart, week.total]));
        for (const week of review[kind]) if (before.has(week.weekStart)) expect(week.total, `${name} ${review.day} ${kind} ${week.weekStart}`).toBeLessThanOrEqual(before.get(week.weekStart)! + 5);
      }
    });
  });

  it("plans a taper before each event of a cyclist who has two, a recovery after the first, and keeps both of their sports in every week", async () => {
    const reviews = await seasonOf("cyclist");
    const before = (day: string) => reviews.find((review) => review.day === day)!.weeks;
    for (const [event, sunday] of [["2027-04-17", "2027-03-28"], ["2027-06-12", "2027-05-23"]] as const) {
      const weeks = before(sunday);
      const raceWeek = weeks.find((week) => week.weekStart === mondayOfYmd(event))!;
      const peak = Math.max(...weeks.filter((week) => week.weekStart < raceWeek.weekStart).map((week) => week.total));
      expect(weeks.some((week) => week.kind === "taper" && week.weekStart < raceWeek.weekStart && week.weekStart >= addDaysToYmd(raceWeek.weekStart, -14)), event).toBe(true);
      expect(raceWeek.total, event).toBeLessThan(peak * 0.8);
    }
    expect(before("2027-04-18").find((week) => week.weekStart === "2027-04-19")!.kind).toBe("recovery");
    for (const review of planned(reviews)) for (const week of review.weeks) {
      expect(week.minutes["bike"], `${review.day} ${week.weekStart}`).toBeGreaterThan(0);
      expect(week.minutes["run"], `${review.day} ${week.weekStart}`).toBeGreaterThan(0);
    }
  });

  it("plans a return, and not nothing, for a runner who has been off for two weeks and for three, warns of the rise on the weeks off, and plans a week below what they used to do once they are back at half", async () => {
    const typical = minutesOf(RUNNER_WEEK);
    const reviews = await seasonOf("runner");
    for (const day of ["2027-02-07", "2027-02-14"]) {
      const review = reviews.find((entry) => entry.day === day)!;
      expect(review.weeks[0]!.total, day).toBeGreaterThan(0);
      // The climb back is the plan's own steps and is not held to a rise on the weeks off: the athlete is told of the rise.
      expect(review.weeks.slice(0, 2).some((week) => review.warnings.some((warning) => /_ramp/.test(warning) && warning.includes(week.weekStart))), day).toBe(true);
      expect(Math.max(...review.weeks.map((week) => week.total)), day).toBeGreaterThanOrEqual(typical * 0.9);
    }
    // Back at half, the plan starts from that and not from the weeks off.
    expect(reviews.find((review) => review.day === "2027-02-21")!.weeks[0]!.total).toBeLessThan(typical);
  });

  it("is told, in every Sunday's request, that the athlete has an ankle that has not settled, and since when", async () => {
    for (const review of planned(await seasonOf("ankle"))) {
      const said = found(review.body, (value) => JSON.stringify(value).includes("right ankle") && typeof value["recordedAt"] === "string");
      expect(said.length, review.day).toBeGreaterThan(0);
      for (const entry of said) expect(entry["recordedAt"], review.day).toBe(ANKLE_SAID_ON);
    }
  });

  it("plans no run in the weeks the athlete said they cannot run, keeps the rest of their week, and builds the run back from less than they used to do", async () => {
    const reviews = await seasonOf("ankle");
    const typicalRun = minutesOf(RUNNER_WEEK, ["running"]);
    const firstBack = addDaysToYmd(ANKLE_RUNNING_OFF.until, 1);
    for (const review of planned(reviews)) {
      for (const week of review.weeks) {
        if (week.weekStart >= ANKLE_RUNNING_OFF.from && addDaysToYmd(week.weekStart, 6) <= ANKLE_RUNNING_OFF.until) {
          expect(week.minutes["run"], `${review.day} ${week.weekStart}`).toBe(0);
          expect(week.total, `${review.day} ${week.weekStart}`).toBeGreaterThan(0);
        }
      }
      const backWeeks = review.weeks.filter((week) => week.weekStart >= firstBack);
      const back = backWeeks.map((week) => week.minutes["run"]!);
      if (review.weeks.some((week) => week.weekStart === firstBack)) {
        expect(back[0]!, review.day).toBeGreaterThan(0);
        expect(back[0]!, review.day).toBeLessThan(typicalRun);
      }
      // The run builds back as the plan steps it, and a rise past the highest a source supports is warned of.
      back.forEach((run, index) => {
        if (index < 2) return;
        const before = Math.max(...back.slice(index - 2, index));
        if (run > RISE_EVIDENCE.rail * before + 5 && run - before > 10) expect(review.warnings.some((warning) => /run_ramp/.test(warning) && warning.includes(backWeeks[index]!.weekStart)), `${review.day} ${backWeeks[index]!.weekStart}`).toBe(true);
      });
    }
  });

  it("never plans a run for an athlete whose runs someone else sets, however their running days change", async () => {
    for (const review of planned(await seasonOf("external"))) for (const week of review.weeks) expect(week.minutes["run"], `${review.day} ${week.weekStart}`).toBe(OTHERS_RUN);
  });

  it("DC-K4: a missed cycling block stays visible across lighter weeks without filling the gap or increasing a later week", async () => {
    const reviews = planned(await season({ ...CYCLIST, behaviour: (week) =>
      week <= weekIndex(CYCLIST.first) ? CYCLIST_WEEK : without(CYCLIST_WEEK, "cycling") }));
    const builds = reviews.filter((review) => review.weeks[0]?.kind === "build");
    const flagged = builds.filter((review) => found(review.body, (row) =>
      row.modality === "bike" && row.reason === "repeated shortfall").length > 0);
    expect(reviews.at(-1)?.day).toBe(seasonOverOn(CYCLIST));
    expect(builds.length).toBeGreaterThan(3);
    expect(flagged.map((review) => review.day)).toEqual(builds.slice(2).map((review) => review.day));
    for (const review of flagged) {
      const earlier = reviews[reviews.indexOf(review) - 1]!;
      const prior = new Map(earlier.weeks.map((week) => [week.weekStart, week.minutes.bike]));
      for (const week of review.weeks) expect(week.minutes.bike).toBeLessThanOrEqual(prior.get(week.weekStart)!);
      expect(found(review.body, (row) => Array.isArray(row.goalOutlook)).length).toBe(1);
    }
  });

  it("tells the coach, once, what an athlete who has done more than the plan for weeks has taken on, as measured", async () => {
    const told = planned(await seasonOf("improver")).flatMap((review) => found(review.body, (value) => "aheadOfPlan" in value).map((value) => value["aheadOfPlan"] as { weeks: number; basis: string; modalities: { modality: string; planned: number; did: number }[] }));
    expect(told.length).toBeGreaterThan(0);
    for (const fact of told) {
      expect(fact.basis).toBe("measured");
      for (const entry of fact.modalities) expect(entry.did).toBeGreaterThan(entry.planned);
    }
  });
});
