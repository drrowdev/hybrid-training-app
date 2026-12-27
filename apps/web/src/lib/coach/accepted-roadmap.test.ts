import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { withAbsences } from "./absences";
import { acceptCandidate, headOf, overwritePhases, patchRoadmap, phasesFrom, reviseRoadmap, startFromCandidateOrBaseline, type AcceptContext, type AcceptedRoadmap, type RoadmapChange } from "./accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf, roadmapFactsOf } from "./athlete-skeleton";
import type { TrainingEvent } from "./events";
import { syntheticExport } from "./synthetic-athlete";
import { applyTell, type Tell } from "./tell";
import { parseRoadmapState } from "./coach-state";
import { weekLayoutBrief } from "./week-layout";
import { weeklyNoteBrief } from "./weekly-note";
import { scheduleKey, weeklyDifferences } from "./prescription-review";
import type { Unavailable } from "./limits";
import { weekChanges } from "./revision-reader";
import { RECOVERY_MAX_SHARE } from "./plan-audit";
import { DELOAD_MAX_SHARE, MODALITIES } from "./progression-eval";
import { buildSkeleton } from "./progression-skeleton";
import { parseCandidateReply, ROADMAP_SYSTEM, roadmapBrief, withRoadmapPlan } from "./roadmap-ask";
import { SKELETON_RULES } from "./coach-prompts";
import { checkSkeleton, withSkeleton } from "./skeleton-plan";
import { describeAccount, describeRevision, seasonAccount } from "./season-account";
import { CONVENTIONAL_RISE, RAIL_RISE, RISE_EVIDENCE, RISE_WARNS_ONLY } from "./rise";
import { TAPER_EVIDENCE, taperDepth, taperFindings } from "./taper";
import { checkCandidate, fitTo, hasSwimProgression, longestSwimByWeek, readDoses, reconcileCandidate, writerPhase, type EventDose, type PhaseIntent, type Reconciliation, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { planFromSkeleton, skeletonFindings } from "./skeleton-contract";

/**
 * A roadmap the coach proposes and code accepts, one revision at a time. The candidates here are written by hand, standing for what a model
 * will propose: the question is what happens to a proposal, whoever wrote it.
 */

const EVENTS: TrainingEvent[] = [
  { date: "2026-12-20", kind: "hyrox", priority: "B", name: "Doubles", minutes: 96 },
  { date: "2027-04-16", kind: "hyrox", priority: "A", name: "Open", minutes: 110 },
  { date: "2027-07-09", kind: "ride", priority: "A", name: "ride", minutes: 814 },
];
const RECENT = Array.from({ length: 12 }, () => ({ strength: 85, run: 45, hyrox: 35, swim: 55, mobility: 75, bike: 20 }));
const FACTS: RoadmapFacts = { start: "2026-11-30", events: EVENTS, recent: RECENT, held: { mobility: 75 }, maxWeeklyMinutes: 480, maxLongRideMinutes: 240 };

let count = 0;
const phase = (role: PhaseIntent["role"], from: string, until: string, targets: PhaseIntent["targets"], longRide?: number, objective = `${role} from ${from}`): PhaseIntent =>
  ({ id: `p${++count}`, role, from, until, objective, targets, ...(longRide !== undefined ? { longRide } : {}), ...(targets.swim !== undefined ? { longestSwimMetres: targets.swim * 25 } : {}), basis: "assumed" });

const candidate = (): RoadmapCandidate => {
  count = 0;
  return {
    id: "c1",
    phases: [
      phase("build", "2026-11-30", "2026-12-13", { strength: 90, run: 45, hyrox: 40, swim: 55, bike: 25 }),
      phase("taper", "2026-12-14", "2026-12-20", { strength: 50, run: 25, hyrox: 20, swim: 25, bike: 10 }),
      phase("recovery", "2026-12-21", "2026-12-27", { strength: 50, run: 22, hyrox: 22, swim: 35, bike: 15 }),
      phase("return", "2026-12-28", "2027-01-10", { strength: 85, run: 40, hyrox: 38, swim: 55, bike: 30 }),
      phase("build", "2027-01-11", "2027-01-31", { strength: 100, run: 48, hyrox: 42, swim: 60, bike: 40 }),
      phase("deload", "2027-02-01", "2027-02-07", { strength: 50, run: 25, hyrox: 20, swim: 30, bike: 25 }),
      phase("build", "2027-02-08", "2027-02-28", { strength: 110, run: 52, hyrox: 46, swim: 70, bike: 50 }),
      phase("deload", "2027-03-01", "2027-03-07", { strength: 55, run: 28, hyrox: 22, swim: 35, bike: 30 }),
      phase("build", "2027-03-08", "2027-04-04", { strength: 115, run: 55, hyrox: 48, swim: 75, bike: 60 }),
      phase("taper", "2027-04-05", "2027-04-11", { strength: 70, run: 30, hyrox: 28, swim: 40, bike: 35 }),
      phase("taper", "2027-04-12", "2027-04-18", { strength: 40, run: 18, hyrox: 18, swim: 25, bike: 20 }),
      phase("recovery", "2027-04-19", "2027-04-25", { strength: 40, run: 18, hyrox: 12, swim: 25, bike: 30 }),
      phase("return", "2027-04-26", "2027-05-02", { strength: 75, run: 32, hyrox: 22, swim: 50, bike: 55 }, 90),
      phase("build", "2027-05-03", "2027-05-23", { strength: 90, run: 40, hyrox: 25, swim: 60, bike: 90 }, 150),
      phase("deload", "2027-05-24", "2027-05-30", { strength: 40, run: 20, hyrox: 12, swim: 28, bike: 40 }, 70),
      phase("build", "2027-05-31", "2027-06-20", { strength: 90, run: 40, hyrox: 25, swim: 60, bike: 110 }, 200),
      phase("taper", "2027-06-21", "2027-06-27", { strength: 65, run: 30, hyrox: 20, swim: 45, bike: 75 }, 150),
      phase("taper", "2027-06-28", "2027-07-04", { strength: 45, run: 25, hyrox: 15, swim: 35, bike: 50 }, 100),
      phase("taper", "2027-07-05", "2027-07-09", { strength: 25, run: 15, hyrox: 10, swim: 0, bike: 20 }, 60),
    ],
  };
};

const baseline = () => buildSkeleton({ start: FACTS.start, events: EVENTS, recent: RECENT, held: { mobility: 75 }, maxWeeklyMinutes: 480 });
const context = (extra: Partial<AcceptContext> = {}, facts: RoadmapFacts = FACTS): AcceptContext => ({ at: "2026-11-24", facts, baseline: baseline(), ...extra });
const accepted = (value: ReturnType<typeof acceptCandidate>) => {
  if (!value.accepted) throw new Error(`refused: ${value.reasons.join("; ")}`);
  return value;
};
/** A skeleton judged as the roadmap is: a week may rise as far as the coach asks, and a rise is warned of and never fails. */
const judged = (skeleton: Parameters<typeof skeletonFindings>[0], events: TrainingEvent[] = EVENTS, history: typeof RECENT = RECENT, options: Parameters<typeof skeletonFindings>[4] = {}) =>
  skeletonFindings(skeleton, events, history, FACTS.start, { ...options, riseFail: RISE_WARNS_ONLY });
/** The phases a revision comes to when the coach writes only its changes; changes that are not whole phases fail the test that wrote them. */
const written = (current: PhaseIntent[], changes: PhaseIntent[]): PhaseIntent[] => {
  const result = overwritePhases(current, changes);
  if ("errors" in result) throw new Error(result.errors.join("; "));
  return result.phases;
};
const deloadWeeks = (weeks: { kind: string; weekStart: string }[]) => weeks.filter((week) => week.kind === "deload").map((week) => week.weekStart);

describe("a roadmap the coach proposes and code accepts", () => {
  it("takes a hand-written candidate as the first revision, in the shape the coach gave it", () => {
    const taken = accepted(acceptCandidate(candidate(), context()));
    const first = headOf(taken.roadmap);
    expect(first).toMatchObject({ id: "r1", parent: null, cause: { kind: "candidate", ref: "c1" } });
    expect(deloadWeeks(first.skeleton.weeks)).toEqual(["2027-02-01", "2027-03-01", "2027-05-24"]);
    expect(deloadWeeks(baseline().weeks)).not.toEqual(deloadWeeks(first.skeleton.weeks));
    expect(first.skeleton.weeks).toHaveLength(32);
    expect(first.skeleton.phases.at(-1)!.endDate).toBe("2027-07-09");
    expect(first.warnings).toEqual([...judged(first.skeleton), ...taperFindings(first.skeleton, EVENTS).map((finding) => ({ source: "taper", ...finding }))].map((finding) => `${finding.source}/${finding.code}: ${finding.detail}`));
  });

  it("works every week out inside what the athlete has: the time they have, the longest ride they can fit in, what is held", () => {
    const { roadmap } = accepted(acceptCandidate(candidate(), context()));
    const { skeleton, reconciled } = headOf(roadmap);
    expect(Math.max(...skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(480);
    expect(Math.max(...skeleton.weeks.map((week) => week.longRide ?? 0))).toBeLessThanOrEqual(240);
    expect(skeleton.weeks.every((week) => week.minutes.mobility >= 75)).toBe(true);
    expect(reconciled.length).toBeGreaterThan(0);
    expect(reconciled.every((entry) => entry.proposed !== entry.used && entry.because.length > 0)).toBe(true);
  });

  it("holds to a tighter time and a shorter longest ride, whatever is proposed, and says what it changed", () => {
    const tight: RoadmapFacts = { ...FACTS, maxWeeklyMinutes: 300, maxLongRideMinutes: 40 };
    const { roadmap } = accepted(acceptCandidate(candidate(), context({ statedWeeklyMinutes: 300 }, tight)));
    const { skeleton, reconciled } = headOf(roadmap);
    expect(Math.max(...skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(300);
    expect(Math.max(...skeleton.weeks.map((week) => week.longRide ?? 0))).toBeLessThanOrEqual(40);
    expect(reconciled.map((entry) => entry.because)).toEqual(expect.arrayContaining(["weekly time"]));
  });

  it("does not cut or refuse a proposal for climbing fast, however high it asks, and warns of every rise past the guideline for the athlete to weigh", () => {
    const eager = candidate();
    eager.phases = eager.phases.map((entry) => (entry.role === "build" ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, value! * 4])) } : entry));
    const { roadmap } = accepted(acceptCandidate(eager, context()));
    const { skeleton, reconciled, warnings } = headOf(roadmap);
    expect(reconciled.filter((entry) => entry.because === "ramp")).toEqual([]);
    expect(judged(skeleton).filter((finding) => finding.level === "fail" && /ramp/.test(finding.code))).toEqual([]);
    // A week does rise past the highest rise any source supports, and it is warned of.
    const rises = skeleton.weeks.slice(2).filter((week, index) => week.total > Math.max(skeleton.weeks[index]!.total, skeleton.weeks[index + 1]!.total) * RISE_EVIDENCE.rail + 30);
    expect(rises.length).toBeGreaterThan(0);
    for (const week of rises) expect(warnings.some((warning) => warning.includes(week.weekStart) && /_ramp/.test(warning)), week.weekStart).toBe(true);
  });

  it.each([["hyrox", 34], ["hyrox", 33], ["swim", 38], ["bike", 39], ["strength", 33]] as const)(
    "takes a first week that rises past the guideline on the minutes the athlete did, and warns of it, when %s was %i and not on a five",
    (modality, last) => {
      const recent = RECENT.map((week, index) => (index >= RECENT.length - 2 ? { ...week, [modality]: last } : week));
      const facts: RoadmapFacts = { ...FACTS, recent };
      const eager = candidate();
      eager.phases = eager.phases.map((entry, index) => (index === 0 ? { ...entry, targets: { ...entry.targets, [modality]: entry.targets[modality]! * 4 } } : entry));
      const head = headOf(accepted(acceptCandidate(eager, context({}, facts))).roadmap);
      expect(judged(head.skeleton, EVENTS, recent).filter((finding) => finding.level === "fail" && /ramp/.test(finding.code))).toEqual([]);
      expect(head.warnings.some((warning) => /_ramp/.test(warning) && warning.includes(head.skeleton.weeks[0]!.weekStart))).toBe(true);
    },
  );

  it("takes a rise the old convention cut, and says the convention is one: the same proposal, held to the convention, is cut", () => {
    const steep = candidate();
    steep.phases = steep.phases.map((entry) => (entry.role === "build" ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, Math.round(value! * 1.6)])) } : entry));
    const { skeleton: railed, reconciled } = headOf(accepted(acceptCandidate(steep, context())).roadmap);
    const conventional = reconcileCandidate(steep, FACTS, CONVENTIONAL_RISE);
    const peakOf = (weeks: { total: number }[]) => Math.max(...weeks.map((week) => week.total));
    expect(peakOf(conventional.skeleton.weeks)).toBeLessThan(peakOf(railed.weeks));
    expect(conventional.reconciled.filter((entry) => entry.because === "ramp").length).toBeGreaterThan(reconciled.filter((entry) => entry.because === "ramp").length);
    const warnings = headOf(accepted(acceptCandidate(steep, context())).roadmap).warnings.filter((warning) => /ramp/.test(warning));
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.every((warning) => warning.includes("a convention with no source"))).toBe(true);
  });
});

describe("Coach-authored key sessions", () => {
  const facts: RoadmapFacts = { start: "2027-01-18", events: [{ date: "2027-02-17", priority: "B", kind: "ride" }],
    recent: Array.from({ length: 12 }, () => ({ bike: 500, swim: 95 })), swimming: { recentLongestSessionMetres: 1500, poolMetres: 25 } };
  const first = { ...phase("build", facts.start, "2027-01-24", { bike: 500, swim: 95 }, 135), longestSwimMetres: 1500 };
  const block = phase("build", "2027-01-25", "2027-02-17", { bike: 500, swim: 95 });
  const parse = (longRide: unknown, longestSwimMetres: unknown) => parseCandidateReply(JSON.stringify({
    id: "keys", phases: [first, { ...block, longRide, longestSwimMetres }],
  }));
  const plan = (longRide: unknown, longestSwimMetres: unknown) => {
    const parsed = parse(longRide, longestSwimMetres);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    return parsed.candidate;
  };
  const accept = (written: RoadmapCandidate, data = facts) => accepted(acceptCandidate(written, context({}, data))).roadmap;
  const rides = (roadmap: AcceptedRoadmap) => headOf(roadmap).skeleton.weeks.map((week) => week.longRide);
  const swims = (roadmap: AcceptedRoadmap) => {
    const head = headOf(roadmap);
    return [...longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming).values()];
  };
  const carry = (roadmap: AcceptedRoadmap, start: string) => {
    const restored = parseRoadmapState(JSON.parse(JSON.stringify({ roadmap, tradeoffs: [], assumptions: [] })))!;
    const next = patchRoadmap(restored.roadmap, { id: start, base: headOf(roadmap).id, at: start, unavailable: [],
      facts: { ...facts, start, swimming: { ...facts.swimming, recentLongestSessionMetres: 800 }, recent: [...facts.recent, { bike: 0 }] } });
    if (!next.committed) throw new Error(next.detail.join());
    return next.roadmap;
  };

  const revise = (roadmap: AcceptedRoadmap, edit: Partial<PhaseIntent>) => {
    const head = headOf(roadmap);
    const candidate = { id: "edit", phases: head.intents.map((phase) => phase.until === block.until ? { ...phase, ...edit } : phase) };
    const next = reviseRoadmap(roadmap, { id: `edit-${head.id}`, base: head.id, at: head.facts.start,
      facts: head.facts, unavailable: head.unavailable, candidate });
    if (!next.committed) throw new Error(next.detail.join());
    return next.roadmap;
  };

  it.each([150, 0])("DC-K4: restoring bike time after a %i-minute allocation reapplies the chosen ride, not its clipped result", (cut) => {
    const chosen = plan([205, 280, 250, 420], 2300);
    const allocation = (minutes: number) => [{ modality: "bike" as const, minutes: [500, 500, minutes, 500] }];
    const original = accept(chosen);
    const limited = revise(original, { weekly: allocation(cut) });
    expect(rides(limited)).toEqual([135, 205, 280, cut || undefined, 420]);
    const unrelated = revise(limited, { targets: { ...block.targets, swim: 100 } });
    expect(rides(unrelated)).toEqual(rides(limited));
    if (cut > 0) expect(headOf(unrelated).reconciled).toContainEqual(expect.objectContaining({
      weekStart: "2027-02-08", of: "long ride", proposed: 250, used: cut,
    }));
    const restored = revise(unrelated, { weekly: allocation(480) });
    expect(rides(restored)).toEqual([135, 205, 280, 250, 420]);
    expect(rides(limited)).toEqual([135, 205, 280, cut || undefined, 420]);
    const partial = revise(limited, { weekly: allocation(210) });
    expect(headOf(partial).reconciled).toContainEqual(expect.objectContaining({
      weekStart: "2027-02-08", of: "long ride", proposed: 250, used: 210,
    }));
    const zero = revise(limited, { keySessions: { longRide: [205, 280, 0, 420] } });
    expect(rides(revise(zero, { weekly: allocation(480) }))).toEqual([135, 205, 280, 0, 420]);
    const afterRoll = carry(limited, block.from);
    expect(rides(afterRoll)).toEqual([205, 280, cut || undefined, 420]);
    expect(rides(revise(afterRoll, { weekly: allocation(480) }))).toEqual([205, 280, 250, 420]);
  });

  it("DC-K4: the scalar endpoint is a choice, but an unrelated ride projection stays as accepted", () => {
    const original = accept(plan(420, 2300));
    const limited = revise(original, { targets: { ...block.targets, bike: 280 } });
    expect(rides(limited).at(-1)).toBe(280);
    const restored = revise(limited, { targets: { ...block.targets, bike: 500 } });
    expect(rides(restored).at(-1)).toBe(420);
    expect(rides(restored)[1]).toBe(rides(original)[1]);
  });

  it.each([0, 150])("DC-K4: a deliberate allocation edit restores a projected ride after a %i-minute week", (cut) => {
    const allocation = (minutes: number) => [{ modality: "bike" as const, minutes: [500, 500, minutes, 500] }];
    const original = accept(plan(420, 2300));
    const limited = revise(original, { weekly: allocation(cut) });
    const afterRoll = carry(limited, block.from);
    expect(rides(afterRoll)).toEqual([205, 280, cut || undefined, 420]);
    const restored = revise(afterRoll, { weekly: allocation(480) });
    expect(rides(restored)).toEqual([205, 280, 350, 420]);
    expect(headOf(restored).reconciled.filter((entry) => entry.of === "long ride")).toEqual([]);
  });

  it("DC-K4: editing the ride endpoint before or after a roll uses the same dated origin, not the remaining bike time", () => {
    const initial = plan(420, 2300);
    initial.phases[0]!.targets.bike = 530;
    initial.phases[1]!.targets.bike = 530;
    const original = accept(initial);
    const expected = [190, 250, 305, 360];
    const early = revise(original, { longRide: 360 });
    expect(rides(early)).toEqual([135, ...expected]);
    const atBoundary = carry(original, block.from);
    expect(rides(revise(atBoundary, { longRide: 360 }))).toEqual(expected);
    const middle = carry(atBoundary, "2027-02-01");
    expect(rides(revise(middle, { longRide: 360 }))).toEqual(expected.slice(1));
    expect(rides(revise(carry(original, "2027-02-08"), { longRide: 360 }))).toEqual(expected.slice(2));
    expect(rides(revise(carry(early, "2027-02-01"), { longRide: 420 }))).toEqual([280, 350, 420]);
    expect(rides(original)).toEqual([135, 205, 280, 350, 420]);
  });

  it("held out: an untrusted origin cannot replace the accepted anchor or enter the writer's phase", () => {
    const spoof = { from: "2026-12-07", minutes: 695 };
    const initial = plan(420, 2300);
    initial.phases[1]!.rideOrigin = spoof;
    const parsed = parseCandidateReply(JSON.stringify(initial));
    if (!("candidate" in parsed)) throw new Error(parsed.errors.join());
    expect(parsed.candidate.phases[1]).not.toHaveProperty("rideOrigin");
    const original = accept(initial);
    expect(headOf(original).intents[1]).not.toHaveProperty("rideOrigin");
    const middle = carry(original, "2027-02-01");
    const edit = revise(middle, { longRide: 360, rideOrigin: spoof, keySessions: { longRide: [null, 0, 360] } });
    expect(rides(edit)).toEqual([250, 0, 360]);
    expect(writerPhase(headOf(edit).intents[0]!)).not.toHaveProperty("rideOrigin");
    expect(rides(revise(edit, { longRide: 300, keySessions: undefined }))).toEqual([220, 260, 300]);
  });

  it("held out: when no prior phase sets a ride, the original room still anchors later edits", () => {
    const initial = plan(420, 2300);
    delete initial.phases[0]!.longRide;
    initial.phases[1]!.weekly = [{ modality: "bike", minutes: [200, 480, 480, 500] }];
    const original = accept(initial);
    const editedBefore = revise(original, { longRide: 300 });
    expect(rides(editedBefore)).toEqual([undefined, 180, 220, 260, 300]);
    expect(rides(revise(carry(original, "2027-02-01"), { longRide: 300 }))).toEqual([220, 260, 300]);
  });

  it("DC-K4: a 135 to 420 minute endpoint uses one fixed origin; legacy accepted rides are not recalculated", () => {
    const original = accept(plan(420, 2300));
    expect(rides(original)).toEqual([135, 205, 280, 350, 420]);
    const legacy = structuredClone(original);
    const previous = [135, 205, 315, 395, 420];
    for (const skeleton of [headOf(legacy).skeleton, headOf(legacy).plain]) {
      skeleton.weeks.forEach((week, i) => { week.longRide = previous[i]!; });
    }
    const carried = carry(legacy, "2027-02-01");
    expect(rides(carried)).toEqual([315, 395, 420]);
    const head = headOf(carried);
    const edited = reviseRoadmap(carried, { id: "wording", base: head.id, at: head.facts.start, facts: head.facts, unavailable: [],
      candidate: { id: "wording", phases: head.intents.map((intent) => ({ ...intent, objective: "Keep riding." })) } });
    if (!edited.committed) throw new Error(edited.detail.join());
    expect(rides(edited.roadmap)).toEqual([315, 395, 420]);
    expect(rides(legacy)).toEqual(previous);
  });

  it("DC-K4: matched totals and endpoints can carry distinct rides and swims through review, reload and a partial phase", () => {
    const scalar = accept(plan(420, 2300));
    const wave = accept(plan([260, 0, null, 420], [1800, 0, null, 2300]));
    const [before, after] = [headOf(scalar), headOf(wave)];
    expect(before.skeleton.weeks.map((week) => week.minutes)).toEqual(after.skeleton.weeks.map((week) => week.minutes));
    expect(rides(wave)).toEqual([135, 260, 0, 350, 420]);
    expect(swims(wave)).toEqual([1500, 1800, 0, 2100, 2300]);
    expect(scheduleKey(before)).not.toBe(scheduleKey(after));
    const differences = weeklyDifferences(before, after, weekChanges(before.skeleton, after.skeleton, facts.start));
    expect(differences.map((row) => row.weekStart)).toEqual(["2027-01-25", "2027-02-01"]);
    const next = carry(carry(wave, "2027-01-25"), "2027-02-01");
    expect(rides(next)).toEqual([0, 350, 420]);
    expect(swims(next)).toEqual([0, 2100, 2300]);
    const head = headOf(next);
    const weekStart = head.facts.start;
    const weekly = weekLayoutBrief({ head, weekStart, today: weekStart, sessionLimits: [], unavailable: [] });
    const explicit = { longRideMinutes: 0, longRideBasis: "coach", longestSwimMetres: 0, longestSwimBasis: "coach" };
    const projected = { longRideMinutes: 350, longRideBasis: "projection", longestSwimMetres: 2100, longestSwimBasis: "projection" };
    expect(weekly.training).toMatchObject({ week: { plan: explicit, ahead: [projected, { longRideMinutes: 420, longestSwimMetres: 2300 }] } });
    const note = weeklyNoteBrief({ before: after, head, lived: { weeks: [], plannedTotal: 0, livedTotal: 0, asOf: weekStart } });
    expect(note.training).toMatchObject({ weekly: { ahead: [explicit, projected, { longRideMinutes: 420 }] } });
    const brief = roadmapBrief({ today: weekStart, facts: head.facts, weeklyTime: { minutes: 600, stated: false },
      sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, acceptedWeeks: head.skeleton,
      revising: { current: head.intents, lived: null } });
    expect(brief.training).toMatchObject({ roadmap: { revising: { current: [
      { longRide: [0, null, 420], longestSwimMetres: [0, null, 2300] },
    ], acceptedWeeks: [{ longRide: 0, longestSwimMetres: 0 }, { longRide: 350, longestSwimMetres: 2100 }, {}] } } });
  });

  it("held out: exact odd durations, pool rounding and a stated ride limit affect only the relevant dates", () => {
    const written = plan([223, 650, 98, 280], [1641, 1050, 1700, 2300]);
    const limited = accept(written, { ...facts, maxLongRideMinutes: 310 });
    expect(rides(limited)).toEqual([135, 223, 310, 98, 280]);
    expect(swims(limited)).toEqual([1500, 1650, 1050, 1700, 2300]);
    expect(headOf(limited).reconciled).toContainEqual(expect.objectContaining({
      weekStart: "2027-02-01", of: "long ride", proposed: 650, used: 310, because: "session limit",
    }));
    expect(rides(accept(written))).toEqual([135, 223, 500, 98, 280]);
    const layout = weekLayoutBrief({ head: headOf(limited), weekStart: block.from, today: block.from, sessionLimits: [], unavailable: [] });
    expect(layout.training).toMatchObject({ week: { plan: { longRideBasis: "coach", longestSwimBasis: "adjusted" },
      ahead: expect.arrayContaining([expect.objectContaining({ longRideMinutes: 310, longRideBasis: "adjusted" })]) } });
  });

  it("DC-K4: rejects malformed weeks and assignments to outside programmes without losing legacy scalar endpoints", () => {
    for (const invalid of [[], [120, 140, 160, null], [null, -1, 90, 120], [15.5, 2, 3, 4], [10, "20", 30, 40]]) {
      expect(parse(invalid, 2000)).toHaveProperty("errors");
      expect(parse(420, invalid)).toHaveProperty("errors");
    }
    expect(parse([721, 120, 140, 200], 2000)).toHaveProperty("errors");
    expect(parse(420, [50001, 1200, 1400, 2000])).toHaveProperty("errors");
    expect(checkCandidate(plan([120, 140, 200], 2000), facts)).not.toEqual([]);
    expect(checkCandidate(plan(420, [1200, 1400, 2000]), facts)).not.toEqual([]);
    const assigned = plan([720, 0, null, 420], [1200, 0, null, 2000]);
    expect(checkCandidate(assigned, facts)).toEqual([]);
    for (const modality of ["swim", "bike"] as const) {
      const protectedPlan = structuredClone(assigned);
      for (const phase of protectedPlan.phases) delete phase.targets[modality];
      expect(checkCandidate(protectedPlan, { ...facts, externalPrograms: [{ modality, basis: "stated" }] })).toContainEqual(
        expect.stringMatching(/^Phase 2 gives .*assigned elsewhere/));
    }
  });
});

describe("season swim workout-distance progression", () => {
  const phases = [
    { ...phase("build", "2027-01-18", "2027-02-07", { swim: 80 }), longestSwimMetres: 2000 },
    { ...phase("build", "2027-02-08", "2027-02-14", { swim: 90 }), longestSwimMetres: 2400 },
  ];

  it("DC-K4: only an explicit zero-minute endpoint supplies a null swim distance, not a whole-phase pause", () => {
    const parse = (swim: number | null, longestSwimMetres: number | null) => {
      const written = candidate();
      const [first, ...rest] = written.phases;
      const read = parseCandidateReply(JSON.stringify({ ...written, phases: [
        { ...first, targets: { ...first!.targets, swim }, longestSwimMetres }, ...rest,
      ] }));
      if ("errors" in read) throw new Error(read.errors.join("; "));
      return read.candidate;
    };
    const zero = parse(0, null);
    expect(checkCandidate(zero, FACTS)).toEqual([]);
    expect(zero).toEqual(parse(0, 0));
    expect(parse(0, 400).phases[0]?.longestSwimMetres).toBe(400);
    for (const minutes of [null, 40]) {
      const incomplete = parse(minutes, null);
      expect(incomplete.phases[0]?.longestSwimMetres).toBeUndefined();
      expect(checkCandidate(incomplete, FACTS)).toContain("Phase 1 does not give the total distance of its longest swim workout.");
    }
    const weeks = ["2027-01-18", "2027-01-25", "2027-02-01"].map((weekStart) => ({ weekStart }));
    const ending = { ...zero.phases[0]!, from: weeks[0]!.weekStart, until: "2027-02-07" };
    expect([...longestSwimByWeek([ending], weeks, { recentLongestSessionMetres: 1500 }).values()]).toEqual([1000, 500, 0]);
    expect(checkCandidate(zero, { ...FACTS, externalPrograms: [{ modality: "swim", basis: "stated" }] }))
      .toContain("Phase 1 targets swim, which the athlete has assigned elsewhere.");
  });

  it("interpolates phase-end total workout distances from the recent longest workout, and carries progression beyond the stated milestone", () => {
    const weeks = ["2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"].map((weekStart) => ({ weekStart }));
    expect([...longestSwimByWeek(phases, weeks, { recentLongestSessionMetres: 1700, poolMetres: 25 })]).toEqual([
      ["2027-01-18", 1800], ["2027-01-25", 1900], ["2027-02-01", 2000], ["2027-02-08", 2400],
    ]);
  });

  it("requires a phase-end workout total when the Coach owns swim planning, but not when swim is assigned elsewhere", () => {
    expect(hasSwimProgression(FACTS)).toBe(true);
    const missing = candidate();
    missing.phases = missing.phases.map(({ longestSwimMetres: _distance, ...entry }) => entry);
    expect(checkCandidate(missing, FACTS)).toContain("Phase 1 does not give the total distance of its longest swim workout.");
    const external = { ...FACTS, externalPrograms: [{ modality: "swim" as const, basis: "stated" as const }] };
    expect(hasSwimProgression(external)).toBe(false);
    expect(checkCandidate(candidate(), external)).toContain("Phase 1 gives a swim distance target, which the athlete has assigned elsewhere.");
  });

  it("shows measured recent distance, the stated total-workout goal, and pool length with the roadmap facts", () => {
    const facts = { ...FACTS, swimming: { recentLongestSessionMetres: 1700, goalLongestSessionMetres: 2000, poolMetres: 25 } };
    const brief = roadmapBrief({ today: "2027-01-17", facts, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null });
    expect(brief.training).toMatchObject({ roadmap: { swimming: {
      recentLongestSessionMetres: { metres: 1700, basis: "measured" },
      statedLongestSessionGoalMetres: { metres: 2000, basis: "stated" },
      poolLengthMetres: { metres: 25, basis: "stated" },
    } } });
  });
});

describe("what the season reaches against what the coach asked and what the events ask", () => {
  const riding = (facts: RoadmapFacts = FACTS, asked: RoadmapCandidate = candidate()) => seasonAccount(headOf(accepted(acceptCandidate(asked, context({}, facts))).roadmap));

  it("says where the longest ride fell short of the one asked for, and what held it back: the week's riding or the longest ride that fits", () => {
    const sharing = riding();
    expect(sharing.longRide).toMatchObject({ asked: 200, because: "riding share" });
    expect(sharing.longRide!.reaches).toBeLessThan(200);
    expect(riding({ ...FACTS, maxLongRideMinutes: 40 }).longRide).toMatchObject({ asked: 200, reaches: 40, because: "session limit" });
  });

  it("says where a modality peaks below the peak asked, and why: the time there is; how fast a week builds is never the reason", () => {
    const eager = candidate();
    eager.phases = eager.phases.map((entry) => (entry.role === "build" ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, value! * 4])) } : entry));
    const fast = riding(FACTS, eager).weeks;
    expect(fast.find((entry) => entry.modality === "bike")).toMatchObject({ because: "weekly time" });
    expect(fast.map((entry) => entry.because)).not.toContain("ramp");
    expect(riding({ ...FACTS, maxWeeklyMinutes: 300 }).weeks.map((entry) => entry.because)).toContain("weekly time");
    for (const entry of fast) expect(entry.asked - entry.reaches).toBeGreaterThanOrEqual(10);
  });

  it("names what cut the week that was meant to be the peak, not a smaller cut nearer the plan's own peak", () => {
    const revision = headOf(accepted(acceptCandidate(candidate(), context())).roadmap);
    const peak = Math.max(...revision.skeleton.weeks.map((week) => week.minutes.bike));
    const cut = (weekStart: string, proposed: number, used: number, because: Reconciliation["because"]): Reconciliation => ({ weekStart, modality: "bike", proposed, used, because });
    const account = seasonAccount({ ...revision, intents: [{ ...revision.intents[0]!, targets: { bike: peak + 100 } }], reconciled: [cut("2027-06-14", peak + 100, peak, "ramp"), cut("2027-06-07", peak + 20, peak + 5, "weekly time")] });
    expect(account.weeks.find((entry) => entry.modality === "bike")).toMatchObject({ asked: peak + 100, reaches: peak, because: "ramp" });
  });
  it("DC-K4: a long ride can use the available riding time regardless of the historical split", () => {
    const skeletonOf = (longRideShare?: number) => headOf(accepted(acceptCandidate(candidate(), context({}, { ...FACTS, ...(longRideShare !== undefined ? { longRideShare } : {}) }))).roadmap).skeleton;
    const [usual, whole] = [skeletonOf(), skeletonOf(1)];
    const longest = (skeleton: typeof usual) => Math.max(...skeleton.weeks.map((week) => week.longRide ?? 0));
    expect(longest(whole)).toBe(longest(usual));
    expect(longest(usual)).toBe(110);
    for (const week of usual.weeks) expect(week.longRide ?? 0).toBeLessThanOrEqual(week.minutes.bike);
    for (const week of whole.weeks) expect(week.longRide ?? 0).toBeLessThanOrEqual(week.minutes.bike);
    expect(usual.longRideShare).toBeUndefined();
    expect(whole.longRideShare).toBe(1);
    const away = withAbsences(whole, [{ modality: "swim", from: "2027-05-17", until: "2027-05-30" }]);
    expect(away.longRideShare).toBe(1);
    const half = withAbsences(whole, [{ modality: "bike", from: "2027-06-07", until: "2027-06-10" }]);
    for (const week of half.weeks) expect(week.longRide ?? 0).toBeLessThanOrEqual(week.minutes.bike);
  });
  it("DC-K4/R3: checks individual workout length without capping weekly totals or event duration", () => {
    const first = candidate();
    const phase = first.phases[0]!;
    phase.targets.bike = 900;
    phase.longRide = 720;
    const facts = { ...FACTS, maxWeeklyMinutes: 1500, maxLongRideMinutes: 720 };
    expect(checkCandidate(first, facts)).toEqual([]);
    expect(reconcileCandidate(first, facts).skeleton.weeks[1]).toMatchObject({ minutes: { bike: 900 }, longRide: 720 });
    expect(checkCandidate({ ...first, phases: [{ ...phase, longRide: 721 }, ...first.phases.slice(1)] }, facts)).not.toEqual([]);
    phase.commitments = [{ modality: "run", metric: "sessions", minimum: 1, timing: "weekly", slotMinutes: 721,
      why: "Trail event.", expected: "Practice pacing.", review: "Check effort." }];
    expect(checkCandidate(first, facts)).not.toEqual([]);
    phase.commitments[0]!.slotMinutes = 643;
    expect(checkCandidate(first, facts)).toEqual([]);
  });

  it("DC-R3: explicit weekly mobility can prescribe exercises without inventing an existing class", () => {
    const plan = candidate();
    const facts = { ...FACTS, classes: 0, held: {} };
    plan.phases[0]!.targets.mobility = 25;
    expect(reconcileCandidate(plan, facts).skeleton.weeks[1]!.minutes.mobility).toBe(0);
    plan.phases[0]!.weekly = [{ modality: "mobility", minutes: [15, 25] }];
    expect(checkCandidate(plan, facts)).toEqual([]);
    for (const target of [undefined, 25]) {
      if (target !== undefined) plan.phases[1]!.targets.mobility = target;
      const result = reconcileCandidate(plan, facts);
      expect(result.skeleton.weeks.slice(0, 4).map((week) => week.minutes.mobility)).toEqual([15, 25, 25, 25]);
    }
  });

  it.each([0, 20])("DC-K4: cancelling a class releases only the booking, retaining %i minutes of prescribed mobility", (extra) => {
    const start = "2027-01-18";
    const facts: RoadmapFacts = { start, recent: RECENT, classes: 75, held: { mobility: 75 }, maxWeeklyMinutes: 330,
      events: [{ kind: "ride", priority: "A", date: "2027-02-14" }] };
    const targets = { strength: 80, bike: 150, run: 50, swim: 0, hyrox: 0, mobility: 75 + extra };
    const plan = phase("build", start, "2027-02-14", targets);
    plan.protect = ["mobility"];
    if (extra) plan.weekly = [{ modality: "mobility", minutes: Array(4).fill(75 + extra) }];
    const first = accepted(acceptCandidate({ id: "classes", phases: [plan] }, context({ statedWeeklyMinutes: 330 }, facts))).roadmap;
    const before = headOf(first).skeleton.weeks;
    expect(before.map((week) => week.minutes.mobility)).toEqual(Array(4).fill(75 + extra));
    const change = { id: "cancel", base: "r1", at: start, facts: { ...facts, classes: 0, held: {} }, unavailable: [], statedWeeklyMinutes: 330 };
    for (const offset of [0, 1]) {
      const result = patchRoadmap(first, { ...change, facts: { ...change.facts, start: before[offset]!.weekStart } });
      if (!result.committed) throw new Error(result.detail.join());
      const next = headOf(result.roadmap);
      expect(next.skeleton.weeks.map((week) => week.minutes)).toEqual(before.slice(offset).map((week) =>
        ({ ...week.minutes, mobility: week.minutes.mobility - 75 })));
      expect(next.reconciled.some((row) => row.because === "class schedule")).toBe(true);
      const later = next.intents.map((entry) => ({ ...entry, targets: { ...entry.targets, bike: 170 } }));
      const revised = reviseRoadmap(result.roadmap, { ...change, id: "more-bike", base: next.id, facts: next.facts,
        candidate: { id: "new", phases: later } });
      if (!revised.committed) throw new Error(revised.detail.join());
      expect(headOf(revised.roadmap).skeleton.weeks.at(-1)?.minutes).toMatchObject({ bike: 170, mobility: extra });
    }
  });

  it("DC-K4: a concentrated ride warns without cutting the target; an explicit limit still applies", () => {
    const start = "2027-01-18";
    const facts: RoadmapFacts = { start, recent: RECENT, events: [{ kind: "ride", priority: "A", date: "2027-02-14" }] };
    const plan = (bike: number, ride: number, extra: Partial<RoadmapFacts> = {}) =>
      reconcileCandidate({ id: "cycle", phases: [phase("build", start, "2027-02-14", { bike }, ride)] }, { ...facts, ...extra });
    const { skeleton } = plan(120, 90);
    expect(skeleton.weeks.at(-1)?.longRide).toBe(90);
    expect(skeletonFindings(skeleton, facts.events, RECENT, start)).toContainEqual(expect.objectContaining({ code: "riding_share", level: "warn" }));
    const limited = plan(120, 90, { maxLongRideMinutes: 85 });
    expect(limited.skeleton.weeks.at(-1)?.longRide).toBe(85);
    expect(limited.reconciled.at(-1)).toMatchObject({ proposed: 90, used: 85, because: "session limit" });
    const heldOut = plan(175, 160, { longRideShare: 0.8 }).skeleton;
    expect(heldOut.weeks.at(-1)?.longRide).toBe(160);
    const partial = withAbsences(heldOut, [{ modality: "bike", from: "2027-02-08", until: "2027-02-08" }]);
    expect(partial).toEqual(heldOut);
    const closed = withAbsences(heldOut, [{ modality: "bike", from: "2027-02-08", until: "2027-02-14" }]);
    expect(closed.weeks.at(-1)?.longRide).toBeUndefined();
    expect(closed.weeks.at(-1)?.minutes.bike).toBe(0);
    const midweek = structuredClone(heldOut);
    midweek.phases.at(-1)!.endDate = "2027-02-10";
    expect(withAbsences(midweek, [{ from: "2027-02-08", until: "2027-02-10" }]).weeks.at(-1)?.total).toBe(0);
  });
  it("claims nothing was asked of a plan code built itself, and gives the length of the event with where the figure comes from", () => {
    const own = seasonAccount(headOf(startFromCandidateOrBaseline(undefined, context()).roadmap));
    expect(own.weeks).toEqual([]);
    expect(own.longRide).toBeUndefined();
    const text = describeAccount(own).join("\n");
    expect(text).toContain("814");
    expect(text).toContain("no basis");
    const known = describeAccount(seasonAccount(headOf(accepted(acceptCandidate(candidate(), context({}, { ...FACTS, events: EVENTS.map((event) => (event.kind === "ride" ? { ...event, minutesBasis: "rides" as const } : event)) }))).roadmap)));
    const ride = known.find((line) => line.includes("814"))!;
    expect(ride).toContain("pace of your own long rides");
    const longest = Math.max(...headOf(accepted(acceptCandidate(candidate(), context())).roadmap).skeleton.weeks.map((week) => week.longRide ?? 0));
    expect(ride).toContain(`${Math.round((longest / 814) * 100)}%`);
  });
});
describe("what the coach says each event asks of the athlete, measured against the weeks", () => {
  const RIDE = "2027-07-09";
  const dose = (extra: Partial<EventDose> = {}): EventDose => ({
    event: RIDE, modality: "bike", basis: "derived", why: "A ride this long is done on tired legs.",
    minimum: { longestSessionMinutes: 120, peakWeekMinutes: 200, sessionsPerWeek: 2 }, recommended: { longestSessionMinutes: 400, peakWeekMinutes: 900, sessionsPerWeek: 3 }, ...extra,
  });
  const withDoses = (doses: unknown) => ({ ...candidate(), doses: doses as EventDose[] });
  const kept = (doses: unknown, facts: RoadmapFacts = FACTS) => headOf(accepted(acceptCandidate(withDoses(doses), context({}, facts))).roadmap);

  it("sets each figure against the plan's weeks before the event, and leaves the ones the plan does not set to the athlete", () => {
    const own = seasonAccount(kept(undefined));
    const longest = own.longestRide!;
    const biggest = Math.max(...kept(undefined).skeleton.weeks.filter((week) => week.weekStart < "2027-07-05").map((week) => week.minutes.bike));
    const account = seasonAccount(kept([dose({ minimum: { longestSessionMinutes: longest - 10, peakWeekMinutes: biggest + 10, sessionsPerWeek: 2 }, recommended: { longestSessionMinutes: longest + 10, peakWeekMinutes: biggest + 50, sessionsPerWeek: 3 } })]));
    const measures = Object.fromEntries(account.doses[0]!.measures.map((entry) => [entry.measure, entry]));
    expect(measures["longestSessionMinutes"]).toMatchObject({ plan: longest, status: "meets minimum" });
    expect(measures["peakWeekMinutes"]).toMatchObject({ plan: biggest, status: "below minimum" });
    expect(measures["sessionsPerWeek"]).toMatchObject({ minimum: 2, recommended: 3, plan: null, status: "not set by the plan" });
    const text = describeAccount(account).join("\n");
    expect(text).toContain("A ride this long is done on tired legs.");
    expect(text).toContain("worked out from your record");
    expect(text).toContain(`the plan reaches ${longest} min`);
  });

  it("says below the least when the athlete's own limit keeps the weeks under it, and at what is recommended when the plan reaches it", () => {
    const longest = seasonAccount(kept(undefined)).longestRide!;
    const status = (facts: RoadmapFacts, minimum: number, recommended: number) => seasonAccount(kept([dose({ minimum: { longestSessionMinutes: minimum }, recommended: { longestSessionMinutes: recommended } })], facts)).doses[0]!.measures[0]!.status;
    expect(status(FACTS, longest - 5, longest + 40)).toBe("meets minimum");
    expect(status(FACTS, longest - 5, longest)).toBe("meets recommended");
    expect(status(FACTS, longest + 5, longest + 40)).toBe("below minimum");
    expect(status({ ...FACTS, maxLongRideMinutes: 30 }, longest - 5, longest + 40)).toBe("below minimum");
  });
  it("sets the time a dose comes to, with what is fixed in the rest of the week, against the limit the athlete gave, and says when they gave none", () => {
    const heavy = [dose({ minimum: { peakWeekMinutes: 400 }, recommended: { peakWeekMinutes: 600 } })];
    const open = Object.fromEntries(Object.entries(FACTS).filter(([key]) => key !== "maxWeeklyMinutes")) as RoadmapFacts;
    const account = (facts: RoadmapFacts) => seasonAccount(headOf(accepted(acceptCandidate(withDoses(heavy), context({}, facts))).roadmap));
    expect(account(FACTS).doses[0]!.time).toEqual({ minimum: 475, recommended: 675, limit: 480 });
    expect(account({ ...FACTS, held: { mobility: 75, strength: 40 } }).doses[0]!.time).toMatchObject({ minimum: 515, recommended: 715 });
    expect(account({ ...FACTS, maxWeeklyMinutes: 720 }).doses[0]!.time).toMatchObject({ limit: 720 });
    expect(account(open).doses[0]!.time).toEqual({ minimum: 475, recommended: 675 });
    expect(describeAccount(account(FACTS)).join("\n")).toContain("the limit you gave is 480 min");
    expect(describeAccount(account(open)).join("\n")).toContain("you have not set a weekly limit");
  });
  it("says which level the athlete chose to be built towards and how much of it the weeks reach, with the time it needs against the time there is", () => {
    const plan = (buildTo?: "minimum" | "recommended"): RoadmapFacts => ({ ...FACTS, events: EVENTS.map((event) => (event.kind === "ride" && buildTo ? { ...event, buildTo } : event)) });
    const longest = seasonAccount(kept(undefined)).longestRide!;
    const asked = dose({ minimum: { longestSessionMinutes: longest - 10, peakWeekMinutes: 30 }, recommended: { longestSessionMinutes: longest + 100, peakWeekMinutes: 900 } });
    const lines = (buildTo?: "minimum" | "recommended") => describeAccount(seasonAccount(kept([asked], plan(buildTo)))).filter((line) => line.includes("You chose"));
    expect(lines()).toEqual([]);
    expect(lines("minimum")).toEqual(["  You chose to build towards the least: the plan reaches it on 2 of 2 figures it sets."]);
    const recommended = lines("recommended")[0]!;
    expect(recommended).toContain("the plan reaches it on 0 of 2 figures it sets");
    expect(recommended).toContain(`longest ride ${longest} against ${longest + 100}`);
    expect(recommended).toContain("It needs 975 min a week and your limit is 480.");
    expect(seasonAccount(kept([asked], plan("minimum"))).doses[0]!.chosen).toBe("minimum");
  });

  it("gives the roadmap prompt the level chosen for an event and the doses the coach gave before, only when there are some", () => {
    const facts: RoadmapFacts = { ...FACTS, events: EVENTS.map((event) => (event.kind === "ride" ? { ...event, buildTo: "minimum" as const } : event)) };
    const brief = (earlierDoses?: EventDose[]) => (roadmapBrief({ today: "2026-11-24", facts, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, ...(earlierDoses ? { earlierDoses } : {}) }).training as { roadmap: { events: { kind: string; buildTo?: string }[]; earlierDoses?: unknown } }).roadmap;
    expect(brief().events.map((event) => [event.kind, event.buildTo])).toEqual([["hyrox", undefined], ["hyrox", undefined], ["ride", "minimum"]]);
    expect(brief()).not.toHaveProperty("earlierDoses");
    expect(brief([dose()]).earlierDoses).toEqual([dose()]);
  });
  it("leaves out a dose that cannot be read and says so, and never lets one refuse the plan or repairs it", () => {
    const revision = kept([dose(), dose({ event: "2027-08-01" }), dose({ modality: "golf" as never }), dose({ minimum: { longestSessionMinutes: 500 } }), dose({ recommended: { peakWeekMinutes: -5 } }), dose({ why: " " }), dose({ basis: "guess" as never }), "nonsense"]);
    expect(revision.doses).toHaveLength(1);
    expect(revision.warnings.filter((warning) => warning.startsWith("dose left out")).length).toBe(7);
    expect(kept("not a list").doses).toEqual([]);
    expect(kept(undefined).doses).toEqual([]);
    expect(seasonAccount(kept(undefined)).doses).toEqual([]);
  });

  it("is read from the coach's reply as written, and is not what the weeks are worked out from", () => {
    const reply = JSON.stringify({ id: "c9", phases: candidate().phases, doses: [dose()] });
    const read = parseCandidateReply(reply);
    if (!("candidate" in read)) throw new Error(read.errors.join("; "));
    expect(read.candidate.doses).toEqual([dose()]);
    const bare = parseCandidateReply(JSON.stringify({ id: "c9", phases: candidate().phases }));
    expect("candidate" in bare && bare.candidate).not.toHaveProperty("doses");
    const [without, high] = [kept(undefined).skeleton, kept([dose({ minimum: { peakWeekMinutes: 100 }, recommended: { peakWeekMinutes: 2000 } })]).skeleton];
    expect(high).toEqual(without);
  });
});
const scaled = (candidateIn: RoadmapCandidate, from: string, share: number): RoadmapCandidate => ({ ...candidateIn, phases: candidateIn.phases.map((entry) => (entry.from === from ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, Math.round(value! * share)])) } : entry)) });

/** The two weeks before the April event written as barely lighter than the building before them. */
const thinTaper = (candidateIn: RoadmapCandidate): RoadmapCandidate => scaled(scaled(candidateIn, "2027-04-05", 1.2), "2027-04-12", 1.5);
describe("the taper before an event the athlete peaks for is held to the evidence", () => {
  const weeksOf = (totals: number[]) => ({ weeks: totals.map((total, index) => ({ weekStart: addDaysISO("2027-01-04", index * 7), total })) }) as unknown as Parameters<typeof taperDepth>[0];
  const warned = (revision: ReturnType<typeof headOf>, date: string) => revision.warnings.filter((warning) => warning.startsWith("taper/shallow_taper") && warning.includes(`on ${date}`));

  it("reads the cut of the two weeks up to the event against the larger of the two weeks before them, and nothing when there are none to read it against", () => {
    // Event in the 6th week: the weeks 4 and 5 are 330 and 270 against 600 and 560: a mean of 300 against 600.
    expect(taperDepth(weeksOf([500, 520, 600, 560, 330, 270]), { date: "2027-02-10" })).toMatchObject({ meanMinutes: 300, referenceMinutes: 600, cut: 0.5 });
    // The reference is the larger of the two, not the smaller or the mean, and the event week is part of the window.
    expect(taperDepth(weeksOf([300, 600, 400, 330, 270]), { date: "2027-02-03" })).toMatchObject({ referenceMinutes: 600 });
    expect(taperDepth(weeksOf([600, 330, 270]), { date: "2027-01-20" })!.cut).toBeCloseTo(0.5, 5);
    expect(taperDepth(weeksOf([300, 270]), { date: "2027-01-11" })).toBeUndefined();
    expect(taperDepth(weeksOf([600, 560, 330, 270]), { date: "2027-06-01" })).toBeUndefined();
  });

  it("warns for an event of priority A cut by less than the evidence and not at it, and never for one of lower priority", () => {
    const [shallow, enough] = [weeksOf([500, 520, 600, 560, 400, 350]), weeksOf([500, 520, 600, 560, 330, 270])];
    const event = (priority: "A" | "B" | "C") => [{ date: "2027-02-10", kind: "hyrox" as const, priority, name: "race" }];
    expect(taperFindings(shallow, event("A")).map((finding) => finding.code)).toEqual(["shallow_taper"]);
    expect(taperFindings(shallow, event("A"))[0]!.detail).toContain("38%");
    expect(taperFindings(shallow, event("A"))[0]!.detail).toContain(TAPER_EVIDENCE.source);
    expect(taperFindings(enough, event("A"))).toEqual([]);
    expect(taperFindings(shallow, event("B"))).toEqual([]);
    expect(taperFindings(shallow, event("C"))).toEqual([]);
    // Exactly the least the evidence gives is enough.
    expect(taperFindings(weeksOf([500, 520, 1000, 1000, 590, 590]), event("A"))).toEqual([]);
    expect(taperFindings(weeksOf([500, 520, 1000, 1000, 590, 591]), event("A"))).toHaveLength(1);
    expect(taperFindings(weeksOf([500, 520, 1000, 1000, 595, 595]), event("A"))).toHaveLength(1);
  });

  it("is held against the weeks the coach's proposal comes to: a taper that is two weeks and deep enough is accepted without the warning, a shallow one is accepted with it", () => {
    const shallow = headOf(accepted(acceptCandidate(thinTaper(candidate()), context())).roadmap);
    expect(warned(shallow, "2027-04-16")).toHaveLength(1);
    expect(taperDepth(shallow.skeleton, { date: "2027-04-16" })!.cut).toBeLessThan(TAPER_EVIDENCE.minCut);
    const deeper = headOf(accepted(acceptCandidate(scaled(scaled(candidate(), "2027-04-05", 0.55), "2027-04-12", 0.5), context())).roadmap);
    expect(taperDepth(deeper.skeleton, { date: "2027-04-16" })!.cut).toBeGreaterThanOrEqual(TAPER_EVIDENCE.minCut);
    expect(warned(deeper, "2027-04-16")).toEqual([]);
    // Only the weeks up to that event were changed: the other A event and the B event are as they were.
    expect(deeper.skeleton.weeks.filter((week) => week.weekStart < "2027-04-05")).toEqual(shallow.skeleton.weeks.filter((week) => week.weekStart < "2027-04-05"));
  });

  it("leaves an event of priority B to the coach: the same shallow taper before it is not warned about", () => {
    const asB = { ...FACTS, events: EVENTS.map((event) => (event.date === "2027-04-16" ? { ...event, priority: "B" as const } : event)) };
    expect(warned(headOf(accepted(acceptCandidate(thinTaper(candidate()), context({}, asB))).roadmap), "2027-04-16")).toEqual([]);
  });
});

describe("a weekly time nobody gave is not a ceiling", () => {
  const heavy = (): RoadmapCandidate => {
    const eager = candidate();
    eager.phases = eager.phases.map((entry) => (entry.role === "build" ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, value! * 3])) } : entry));
    return eager;
  };
  const peak = (facts: RoadmapFacts) => Math.max(...headOf(accepted(acceptCandidate(heavy(), context({}, facts))).roadmap).skeleton.weeks.map((week) => week.total));
  const open = Object.fromEntries(Object.entries(FACTS).filter(([key]) => key !== "maxWeeklyMinutes")) as RoadmapFacts;

  it("holds a season to the time the athlete gave and to nothing else but the phases' own targets: the same proposal reaches further with none given", () => {
    expect(peak(FACTS)).toBeLessThanOrEqual(480);
    expect(peak(open)).toBeGreaterThan(480);
    expect(peak({ ...FACTS, maxWeeklyMinutes: 600 })).toBeLessThanOrEqual(600);
    expect(peak({ ...FACTS, maxWeeklyMinutes: 600 })).toBeGreaterThan(peak(FACTS));
    // A rise never fails it, with or without a limit.
    expect(judged(headOf(accepted(acceptCandidate(heavy(), context({}, open))).roadmap).skeleton).filter((finding) => finding.level === "fail")).toEqual([]);
  });

  it("plans by minutes: what the watch scored each activity does not change a week of the plan the application builds", () => {
    const asOf = "2027-01-17";
    const raw = syntheticExport({ asOf });
    const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }] } };
    // Running scored high and everything else low: a plan weighted by the watch would put the minutes somewhere else.
    const scored = structuredClone(raw) as { garmin_activities: { sport: string; summary: Record<string, number> }[] };
    for (const activity of scored.garmin_activities) activity.summary["activityTrainingLoad"] = /run/.test(activity.sport) ? 300 : 5;
    expect(athleteSkeleton(scored, intake, { asOf }).skeleton).toEqual(athleteSkeleton(raw, intake, { asOf }).skeleton);
  });

  it("is read from what the athlete said and not from their best weeks, for an athlete the plan was not tuned on, and goes when they take it back", () => {
    const asOf = "2027-01-17";
    const raw = syntheticExport({ asOf });
    const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }] } };
    const built = (said?: Tell[]) => athleteSkeleton(raw, (said ?? []).reduce((now, one) => applyTell(now, one, asOf), intake as Record<string, unknown>), { asOf });
    expect(built().availability.sustainedMinutes).toBeGreaterThan(0);
    expect(built().availability.stated).toBe(false);
    expect(roadmapFactsOf(built())).not.toHaveProperty("maxWeeklyMinutes");
    expect(roadmapFactsOf(built([{ kind: "weekly-hours", hours: 7 }]))).toMatchObject({ maxWeeklyMinutes: 420 });
    expect(roadmapFactsOf(built([{ kind: "weekly-hours", hours: 7 }, { kind: "clear-weekly-hours" }]))).not.toHaveProperty("maxWeeklyMinutes");
    expect(roadmapChangeOf(built(), "r1", asOf).id).not.toBe(roadmapChangeOf(built([{ kind: "weekly-hours", hours: 7 }]), "r1", asOf).id);
  });

  it("is told to the roadmap prompt as no limit when none was given, with their best weeks as what they have sustained so far", () => {
    const brief = (stated: boolean) => (roadmapBrief({ today: "2026-11-24", facts: FACTS, weeklyTime: { minutes: 480, stated, bestFourWeeksInARowMinutes: 428 }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null }).training as { roadmap: { weeklyTime: Record<string, unknown> } }).roadmap.weeklyTime;
    expect(brief(false)).toEqual({ limit: "none set", bestFourWeeksInARowMinutes: 428, bestFourWeeksInARowBasis: "measured" });
    expect(brief(true)).toMatchObject({ limitMinutes: 480, basis: "stated" });
  });
});
describe("a candidate that is not a plan is refused whole, and what it says of itself is not read", () => {
  it("refuses one that leaves a gap, ends early or does not say what it is for, with the reasons", () => {
    const gap = candidate();
    gap.phases.splice(2, 1);
    expect(checkCandidate(gap, FACTS).join(" ")).toMatch(/does not follow/);
    const early = candidate();
    early.phases.pop();
    expect(checkCandidate(early, FACTS).join(" ")).toMatch(/The plan ends 2027-07-09/);
    const labelled = candidate();
    labelled.phases[1] = { ...labelled.phases[1]!, role: "build" };
    expect(checkCandidate(labelled, FACTS)).toEqual([]);
    expect(checkCandidate({ id: "x", phases: [{ id: "p", role: "build", from: "2026-11-30", until: "2026-12-06", objective: "", targets: { strength: -5 }, basis: "hunch" }] }, FACTS).join(" ")).toMatch(/does not say what it is for/);
    expect(checkCandidate({ id: "x", phases: [] }, FACTS)).toEqual(["The candidate has no phases."]);
  });

  it("refuses one whose weeks fail a check the planner's own weeks must pass, and the reason it gives for itself changes nothing", () => {
    // A held class of 75 minutes is more than the half hour a week the athlete has.
    const over = (objective: string) => acceptCandidate({ ...candidate(), phases: candidate().phases.map((entry) => ({ ...entry, objective })) }, context({ statedWeeklyMinutes: 30 }, { ...FACTS, maxWeeklyMinutes: 30 }));
    const plain = over("build");
    const argued = over("The athlete is fitter than the time they gave assumes; the weeks as they are are the better call, and holding them back would cost more than it gives.");
    expect(plain.accepted).toBe(false);
    if (!plain.accepted) expect(plain.reasons.join(" ")).toMatch(/audit\/over_stated_time/);
    expect(argued).toEqual(plain);
  });

  it("takes a season with no taper, or an event week no lighter than the week before it, and warns of it, for his kind of athlete and one the plan was not written for", () => {
    const warned = (plan: RoadmapCandidate, over: AcceptContext) => accepted(acceptCandidate(plan, over)).warnings.join(" ");
    const normal = warned(candidate(), context());
    expect(normal).not.toMatch(/no_taper|race_week_not_reduced/);
    // The week of the first event as heavy as the week before it, and the last two weeks the same size.
    const asked = candidate();
    asked.phases = asked.phases.map((entry, index) => (index === 1 ? { ...entry, role: "build" as const, targets: asked.phases[0]!.targets } : index >= asked.phases.length - 2 ? { ...entry, targets: { strength: 25, run: 15, hyrox: 10, swim: 0, bike: 20 } } : entry));
    const found = warned(asked, context());
    expect(found.match(/audit\/race_week_not_reduced/g)).toHaveLength(2);
    // The athlete it was not written for: building up to the event with no easier weeks at the end.
    const start = "2027-01-18";
    const events: TrainingEvent[] = [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }];
    const recent = Array.from({ length: 12 }, () => ({ strength: 60, run: 30, bike: 30 }));
    const week = (index: number) => addDaysISO(start, index * 7);
    count = 0;
    const phases = [
      phase("build", week(0), addDaysISO(week(17), 6), { strength: 70, run: 35, bike: 90 }, 120),
      phase("build", week(18), "2027-06-12", { strength: 70, run: 35, bike: 90 }, 120),
    ];
    const facts: RoadmapFacts = { start, events, recent, maxWeeklyMinutes: 330 };
    expect(warned({ id: "no-taper", phases }, { at: "2027-01-10", facts, baseline: buildSkeleton({ start, events, recent, maxWeeklyMinutes: 330 }), statedWeeklyMinutes: 330 })).toMatch(/audit\/race_week_not_reduced/);
  });

  it("DC-K4: warns of a heavy taper without cutting a sport just for its phase label", () => {
    const heavy = candidate();
    heavy.phases = heavy.phases.map((entry) => (entry.role === "taper" ? { ...entry, targets: { strength: 999, run: 999, hyrox: 999, swim: 999, bike: 999 } } : entry));
    expect(reconcileCandidate(heavy, FACTS).reconciled.filter((entry) => entry.because === "easier")).toEqual([]);
    expect(accepted(acceptCandidate(heavy, context())).warnings.join(" ")).toMatch(/audit\/no_taper/);
  });
  it("falls back to the skeleton code builds, and keeps why the candidate was refused", () => {
    const bad = candidate();
    bad.phases.pop();
    const started = startFromCandidateOrBaseline(bad, context());
    expect(started.refused.length).toBeGreaterThan(0);
    const first = headOf(started.roadmap);
    expect(first.cause).toEqual({ kind: "baseline", ref: "baseline" });
    expect(first.skeleton).toEqual(baseline());
    expect(first.warnings[0]).toMatch(/^candidate refused: /);
    expect(headOf(startFromCandidateOrBaseline(undefined, context()).roadmap).cause.kind).toBe("baseline");
    expect(headOf(startFromCandidateOrBaseline(candidate(), context()).roadmap).cause.kind).toBe("candidate");
  });
});

describe("a change the athlete tells the coach is the next revision, and the earlier ones stay as they were", () => {
  const swimAway: Unavailable[] = [{ modality: "swim", from: "2027-02-08", until: "2027-02-21" }];
  const trip: Unavailable[] = [{ from: "2027-03-15", until: "2027-03-21" }];
  const start = () => accepted(acceptCandidate(candidate(), context())).roadmap;
  const change = (id: string, base: string, extra: Partial<RoadmapChange> = {}): RoadmapChange => ({ id, base, at: "2026-11-25", facts: FACTS, unavailable: [], ...extra });
  const committed = (value: ReturnType<typeof patchRoadmap>) => {
    if (!value.committed) throw new Error(`${value.reason}: ${value.detail.join("; ")}`);
    return value.roadmap;
  };
  const peak = (roadmap: AcceptedRoadmap, pick: (week: { total: number; longRide?: number }) => number) => Math.max(...headOf(roadmap).skeleton.weeks.map(pick));

  it("takes dates they cannot train as revision two, with its parent and cause, the first untouched and the drift counted by code", () => {
    const first = start();
    const before = structuredClone(first);
    const patched = patchRoadmap(first, change("tell-1", "r1", { unavailable: swimAway }));
    if (!patched.committed) throw new Error(patched.detail.join("; "));
    expect(patched.duplicate).toBe(false);
    expect(first).toEqual(before);
    expect(patched.roadmap.revisions[0]).toEqual(before.revisions[0]);
    const second = headOf(patched.roadmap);
    expect(second).toMatchObject({ id: "r2", parent: "r1", cause: { kind: "absence", ref: "tell-1" }, unavailable: swimAway });
    expect(second.skeleton.weeks.filter((week) => week.weekStart >= "2027-02-08" && week.weekStart <= "2027-02-15").map((week) => week.minutes.swim)).toEqual([0, 0]);
    expect(second.drift.swim).toBeLessThan(-30);
    expect(second.drift.mobility).toBe(0);
    expect(second.plain).toEqual(before.revisions[0]!.plain);
    expect(second.intents).toEqual(before.revisions[0]!.intents);
  });

  it("commits one told twice once, refuses one made against an older revision, says when nothing changed, and adds the drift of each", () => {
    const once = committed(patchRoadmap(start(), change("tell-1", "r1", { unavailable: swimAway })));
    const again = patchRoadmap(once, change("tell-1", "r1", { at: "2026-11-26", unavailable: swimAway }));
    expect(again).toMatchObject({ committed: true, duplicate: true });
    expect(again.committed && again.roadmap).toEqual(once);
    expect(patchRoadmap(once, change("tell-2", "r1", { unavailable: [...swimAway, ...trip] }))).toMatchObject({ committed: false, reason: "stale" });
    expect(patchRoadmap(once, change("tell-3", "r2", { unavailable: swimAway }))).toMatchObject({ committed: false, reason: "unchanged" });
    const twice = committed(patchRoadmap(once, change("tell-2", "r2", { unavailable: [...swimAway, ...trip] })));
    const [, one, two] = twice.revisions;
    expect(two!.unavailable).toEqual([...swimAway, ...trip]);
    expect(MODALITIES.every((key) => two!.drift[key] <= one!.drift[key])).toBe(true);
    expect(two!.drift.strength).toBeLessThan(one!.drift.strength);
    // Taking them back is a change too, and brings the weeks back to what they were.
    const back = committed(patchRoadmap(twice, change("tell-4", "r3", { unavailable: [] })));
    expect(headOf(back).skeleton).toEqual(headOf(start()).skeleton);
    expect(headOf(back).drift).toEqual(zeroDrift);
  });

  it("is plain data: saved and read back it is the same roadmap, and a change made to it is the same revision", () => {
    const first = start();
    const restored = JSON.parse(JSON.stringify(first)) as typeof first;
    expect(restored).toEqual(first);
    const one = change("tell-1", "r1", { unavailable: swimAway });
    expect(patchRoadmap(restored, one)).toEqual(patchRoadmap(first, one));
    const hours = change("tell-2", "r1", { facts: { ...FACTS, maxWeeklyMinutes: 400 }, statedWeeklyMinutes: 400 });
    expect(patchRoadmap(restored, hours)).toEqual(patchRoadmap(first, hours));
  });

  it("works the same proposal out again for less time: never a bigger week for fewer hours, the proposal's phases kept, and the first revision as it was", () => {
    const first = start();
    const before = structuredClone(first);
    let last = Infinity;
    for (const minutes of [480, 420, 380, 340]) {
      const made = committed(patchRoadmap(first, change(`hours-${minutes}`, "r1", { facts: { ...FACTS, maxWeeklyMinutes: minutes }, statedWeeklyMinutes: minutes })));
      const biggest = peak(made, (week) => week.total);
      expect(biggest, `${minutes} min`).toBeLessThanOrEqual(minutes);
      expect(biggest, `${minutes} min`).toBeLessThanOrEqual(last);
      last = biggest;
      expect(headOf(made)).toMatchObject({ cause: { kind: "facts" }, statedWeeklyMinutes: minutes, facts: { maxWeeklyMinutes: minutes } });
      expect(headOf(made).intents).toEqual(before.revisions[0]!.intents);
      expect(headOf(made).facts.recent).toEqual(FACTS.recent);
    }
    expect(first).toEqual(before);
    expect(last).toBeLessThan(peak(first, (week) => week.total));
  });

  it("holds a shorter longest ride, and refuses a time that leaves no plan that passes, with why, leaving the roadmap as it was", () => {
    const first = start();
    for (const limit of [180, 90, 45]) {
      const made = committed(patchRoadmap(first, change(`ride-${limit}`, "r1", { facts: { ...FACTS, maxLongRideMinutes: limit } })));
      expect(peak(made, (week) => week.longRide ?? 0), `${limit} min`).toBeLessThanOrEqual(limit);
    }
    // The held 75-minute class alone is more than half an hour.
    const tiny = patchRoadmap(first, change("hours-30", "r1", { facts: { ...FACTS, maxWeeklyMinutes: 30 }, statedWeeklyMinutes: 30 }));
    expect(tiny.committed).toBe(false);
    if (!tiny.committed) { expect(tiny.reason).toBe("failed"); expect(tiny.detail.join(" ")).toMatch(/audit\/over_stated_time: Week 2026-11-30 is 75 min, the athlete said they have 30/); }
    expect(first.revisions).toHaveLength(1);
  });

  it("DC-K4: freeing time does not silently raise a reduced plan, but an explicit new proposal can", () => {
    const first = start();
    const limited = committed(patchRoadmap(first, change("less", "r1", {
      facts: { ...FACTS, maxWeeklyMinutes: 340 }, statedWeeklyMinutes: 340,
    })));
    const moreTime = committed(patchRoadmap(limited, change("more", "r2")));
    expect(peak(moreTime, (week) => week.total)).toBeLessThanOrEqual(340);
    const proposed = candidate();
    proposed.phases = proposed.phases.map((phase) => phase.role === "build"
      ? { ...phase, targets: { ...phase.targets, bike: (phase.targets.bike ?? 0) + 30 } } : phase);
    const approved = committed(reviseRoadmap(moreTime, { ...change("approved", "r3"), candidate: proposed }));
    expect(peak(approved, (week) => week.total)).toBeGreaterThan(340);
    expect(peak(moreTime, (week) => week.total)).toBeLessThanOrEqual(340);
  });

  it("does not patch a change of what the plan is for: an event added, moved or removed, or a start before the plan began, needs the coach to propose the season again, and says what changed", () => {
    const first = start();
    const added: TrainingEvent = { date: "2027-09-04", kind: "ride", priority: "A", name: "later ride", minutes: 600 };
    const patched = (events: TrainingEvent[], over: Partial<RoadmapFacts> = {}) => patchRoadmap(first, change("events", "r1", { facts: { ...FACTS, events, ...over } }));
    const result = patched([...EVENTS, added]);
    expect(result).toMatchObject({ committed: false, reason: "needs-candidate" });
    if (!result.committed) expect(result.detail).toEqual(["an event is added or moved: 2027-09-04 ride A"]);
    const removed = patched(EVENTS.slice(1));
    if (removed.committed) throw new Error("committed");
    expect(removed.detail).toEqual(["an event is removed or moved: 2026-12-20 hyrox B"]);
    const moved = patched(EVENTS.map((event) => (event.date === "2027-04-16" ? { ...event, date: "2027-04-23" } : event)));
    if (moved.committed) throw new Error("committed");
    expect(moved.detail).toHaveLength(2);
    const earlier = patched(EVENTS, { start: "2026-11-23" });
    if (earlier.committed) throw new Error("committed");
    expect(earlier.detail).toEqual(["the plan now starts 2026-11-23, before 2026-11-30"]);
    // An event that is only ridden through is not a change of the plan's purpose. Nor is a name that changed: no season is proposed again, and the next revision has the same weeks with the events named as the athlete names them.
    expect(patched([...EVENTS, { ...added, priority: "C" }])).toMatchObject({ committed: false, reason: "unchanged" });
    const renamed = patched(EVENTS.map((event) => ({ ...event, name: "renamed" })));
    if (!renamed.committed) throw new Error("not committed");
    const named = headOf(renamed.roadmap);
    expect(named.facts.events.map((event) => event.name)).toEqual(EVENTS.map(() => "renamed"));
    expect(named.facts.events.map((event) => [event.date, event.kind, event.priority])).toEqual(EVENTS.map((event) => [event.date, event.kind, event.priority]));
    expect(JSON.stringify(named.skeleton.weeks)).toBe(JSON.stringify(headOf(first).skeleton.weeks));
    expect(first.revisions).toHaveLength(1);
  });

  it("takes a new proposal for a changed event as the next revision through the same gate, and a refused one changes nothing", () => {
    const first = start();
    const without = EVENTS.slice(1);
    const facts: RoadmapFacts = { ...FACTS, events: without };
    // The same season without the first event: its week and the taper before it are building weeks.
    const proposal: RoadmapCandidate = { ...candidate(), id: "c2", phases: candidate().phases.map((entry) => (entry.id === "p2" ? { ...entry, role: "build" as const, objective: "No taper: the December event is gone.", targets: { strength: 100, run: 48, hyrox: 42, swim: 55, bike: 25 } } : entry)) };
    const next = reviseRoadmap(first, { id: "c2", base: "r1", at: "2026-11-26", facts, unavailable: [], candidate: proposal });
    if (!next.committed) throw new Error(next.detail.join("; "));
    const second = headOf(next.roadmap);
    expect(second).toMatchObject({ id: "r2", parent: "r1", cause: { kind: "candidate", ref: "c2" }, facts: { events: without } });
    expect(second.skeleton.weeks.find((week) => week.weekStart === "2026-12-14")!.race).toBe(false);
    expect(next.roadmap.revisions[0]).toEqual(first.revisions[0]);
    expect(MODALITIES.some((key) => second.drift[key] !== 0)).toBe(true);
    expect(reviseRoadmap(next.roadmap, { id: "c2", base: "r1", at: "2026-11-27", facts, unavailable: [], candidate: proposal })).toMatchObject({ committed: true, duplicate: true });
    expect(reviseRoadmap(first, { id: "c3", base: "r0", at: "2026-11-26", facts, unavailable: [], candidate: proposal })).toMatchObject({ committed: false, reason: "stale" });
    // An old proposal that knew nothing of an event added since is taken, with the warning that the event's week is not lighter: a taper there is the athlete's call. One that ends before the last event is refused with why.
    const extra: RoadmapFacts = { ...FACTS, events: ([...EVENTS, { date: "2027-02-27", kind: "general", priority: "B", name: "new race" }] as TrainingEvent[]).sort((a, b) => a.date.localeCompare(b.date)) };
    const old = reviseRoadmap(first, { id: "c4", base: "r1", at: "2026-11-26", facts: extra, unavailable: [], candidate: candidate() });
    if (!old.committed) throw new Error(old.detail.join("; "));
    expect(headOf(old.roadmap).warnings.join(" ")).toMatch(/audit\/no_taper: The phase holding new race/);
    const bad = candidate();
    bad.phases.pop();
    const refused = reviseRoadmap(first, { id: "c5", base: "r1", at: "2026-11-26", facts, unavailable: [], candidate: bad });
    expect(refused).toMatchObject({ committed: false, reason: "failed" });
    expect(first.revisions).toHaveLength(1);
  });
});

const zeroDrift = { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 };
describe("a candidate for an athlete it was not written for", () => {
  const start = "2027-01-18";
  const events: TrainingEvent[] = [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }];
  const recent = Array.from({ length: 12 }, () => ({ strength: 60, run: 30, bike: 30 }));
  const facts: RoadmapFacts = { start, events, recent, maxWeeklyMinutes: 330 };
  const weekOf = (index: number) => addDaysISO(start, index * 7);

  it("is accepted when it builds in blocks of three with an easier week and tapers into the event, and refused when it does not end there", () => {
    count = 0;
    const phases: PhaseIntent[] = [];
    // Weeks 0 to 15 in four-week blocks of three building weeks and an easier one, two more building weeks, two taper weeks, and the event's week, which ends on the day of the event.
    for (let block = 0; block < 4; block++) {
      phases.push(phase("build", weekOf(block * 4), addDaysISO(weekOf(block * 4 + 2), 6), { strength: 60 + block * 5, run: 30 + block * 3, bike: 40 + block * 20 }, 60 + block * 25));
      phases.push(phase("deload", weekOf(block * 4 + 3), addDaysISO(weekOf(block * 4 + 3), 6), { strength: 40, run: 20, bike: 30 }, 50));
    }
    phases.push(phase("build", weekOf(16), addDaysISO(weekOf(17), 6), { strength: 80, run: 40, bike: 120 }, 160));
    phases.push(phase("taper", weekOf(18), addDaysISO(weekOf(18), 6), { strength: 55, run: 28, bike: 80 }, 110));
    phases.push(phase("taper", weekOf(19), addDaysISO(weekOf(19), 6), { strength: 40, run: 20, bike: 50 }, 70));
    phases.push(phase("taper", weekOf(20), "2027-06-12", { strength: 25, run: 12, bike: 15 }, 30));
    const plan: RoadmapCandidate = { id: "held-out", phases };
    expect(checkCandidate(plan, facts)).toEqual([]);
    const taken = accepted(acceptCandidate(plan, { at: "2027-01-10", facts, baseline: buildSkeleton({ start, events, recent, maxWeeklyMinutes: 330 }), statedWeeklyMinutes: 330 }));
    const { skeleton } = headOf(taken.roadmap);
    expect(Math.max(...skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(330);
    expect(skeletonFindings(skeleton, events, recent, start, { statedWeeklyMinutes: 330, riseFail: RISE_WARNS_ONLY }).filter((finding) => finding.level === "fail")).toEqual([]);
    expect(checkCandidate({ ...plan, phases: plan.phases.slice(0, -1) }, facts).join(" ")).toMatch(/The plan ends/);
  });
});

describe("asking the coach for a roadmap, and reading what it answers", () => {
  const brief = (extra: Partial<Parameters<typeof roadmapBrief>[0]> = {}) => roadmapBrief({ today: "2026-11-24", facts: FACTS, weeklyTime: { minutes: 480, stated: false, bestFourWeeksInARowMinutes: 428 }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: 271, ...extra });
  const roadmapOf = (value: ReturnType<typeof roadmapBrief>) => (value.training as { roadmap: Record<string, unknown> }).roadmap;

  it("names no sport, event or program in what it asks, and says what is measured, stated and assumed", () => {
    expect(ROADMAP_SYSTEM).not.toMatch(/marathon|triathlon|runna|strava|crossfit|ironman/i);
    // The reply format it shows is one a reply can follow.
    expect(ROADMAP_SYSTEM).not.toContain("::");
    // What it says an easier phase has to be is what the checks hold it to, read from them.
    for (const share of [DELOAD_MAX_SHARE, RECOVERY_MAX_SHARE]) expect(ROADMAP_SYSTEM).toContain(`${Math.round(share * 100)}%`);
    // What it says of tapering is the evidence with its source, and the check that holds it to it; no written share of the build.
    expect(ROADMAP_SYSTEM).toContain(TAPER_EVIDENCE.source);
    expect(ROADMAP_SYSTEM).toContain(`${Math.round(TAPER_EVIDENCE.minCut * 100)} to ${Math.round(TAPER_EVIDENCE.maxCut * 100)}%`);
    expect(ROADMAP_SYSTEM).not.toContain("holds an event at most");
    expect(ROADMAP_SYSTEM).toMatch(/never describe the data or the application: no "the watch shows"/);
    // DC-P4: what the athlete's sleep, variability or resting heart rate was is not in the payload, and the coach is not told it may be.
    expect(ROADMAP_SYSTEM).toMatch(/Nothing about their sleep, heart-rate variability, resting heart rate or stress is in what you were given/);
    expect(ROADMAP_SYSTEM).not.toMatch(/may be in the payload/);
    // An event added to a season that is changed is trained for from the first week still to come, as far as it asks anything of them, and the others keep their days and tapers.
    expect(ROADMAP_SYSTEM).toMatch(/Address new event demands from startsOn or the first remaining week, preserving other events and tapers/);
    expect(ROADMAP_SYSTEM).toMatch(/When it has startsOn, the athlete said it starts that day: the weeks before it are for their other events, and no phase before it builds towards the goal/);
    const asked = roadmapOf(brief());
    expect(asked).toMatchObject({ start: "2026-11-30", lastEvent: "2027-07-09", weeks: 32, weeklyTime: { limit: "none set", bestFourWeeksInARowMinutes: 428, bestFourWeeksInARowBasis: "measured" }, held: { minutesPerWeek: { mobility: 75 } }, longestSessionMinutes: { bike: 240, basis: "stated" }, athleteLongestRideMinutes: { minutes: 271, basis: "measured" } });
    expect(asked["recentWeeksMinutes"]).toMatchObject({ basis: "measured" });
    expect(roadmapOf(brief({ weeklyTime: { minutes: 360, stated: true } }))["weeklyTime"]).toEqual({ limitMinutes: 360, basis: "stated" });
    expect(Object.keys(roadmapOf(brief({ facts: { ...FACTS, held: undefined, maxLongRideMinutes: undefined }, athleteLongestRideMinutes: null })))).not.toEqual(expect.arrayContaining(["held", "longestSessionMinutes", "athleteLongestRideMinutes", "unavailable"]));
    expect(roadmapOf(brief({ unavailable: [{ modality: "swim", from: "2027-02-08", until: "2027-02-21" }] }))["unavailable"]).toHaveLength(1);
  });

  it("reads a reply the way it was written, a fenced one with words around it included, and the plan it makes is the one it would be as data", () => {
    const written = candidate();
    const reply = `Here is the roadmap.\n\n\`\`\`json\n${JSON.stringify({ ...written, phases: written.phases.map((entry) => ({ ...entry, longRide: entry.longRide ?? null })), assumptions: ["Weekly time is assumed."], tradeoffs: ["Riding waits until the second event is done."] }, null, 2)}\n\`\`\`\nGood luck.`;
    const read = parseCandidateReply(reply);
    if (!("candidate" in read)) throw new Error(read.errors.join("; "));
    expect(read.candidate.assumptions).toEqual(["Weekly time is assumed."]);
    expect(read.candidate.tradeoffs).toEqual(["Riding waits until the second event is done."]);
    expect(read.candidate.phases).toEqual(written.phases);
    expect(acceptCandidate(read.candidate, context())).toEqual(acceptCandidate(written, context()));
  });

  it("repairs nothing: an answer with no phases, not JSON, or a phase that is not one is reported, and a phase that is wrong is refused with why", () => {
    expect(parseCandidateReply("I cannot say.")).toEqual({ errors: ["The reply holds no answer."] });
    expect(parseCandidateReply("{ not json }")).toEqual({ errors: ["The reply is not valid JSON."] });
    expect(parseCandidateReply('{"phases": 3}')).toEqual({ errors: ["The reply has no list of phases."] });
    const odd = parseCandidateReply(JSON.stringify({ phases: [{ id: "p1", role: "sprint", from: "soon", until: "later", objective: "go", targets: { strength: "lots" }, basis: "hope" }, "not a phase"] }));
    if (!("candidate" in odd)) throw new Error("not read");
    expect(odd.candidate.id).toBe("model");
    const found = checkCandidate(odd.candidate, FACTS).join(" ");
    expect(found).toMatch(/no role of/);
    expect(found).toMatch(/does not say where its numbers come from/);
    expect(found).toMatch(/no dates as YYYY-MM-DD/);
    expect(acceptCandidate(odd.candidate, context()).accepted).toBe(false);
  });
});

describe("writing sessions inside an accepted roadmap", () => {
  const written = (): RoadmapCandidate => ({ ...candidate(), assumptions: ["Weekly time is assumed."], tradeoffs: ["Riding waits until April."] });

  it("gives the coach the reasons for each phase and the weeks as they were worked out, and states no minutes of its own", () => {
    const taken = accepted(acceptCandidate(written(), context()));
    const weeks = headOf(taken.roadmap).skeleton;
    const brief = withRoadmapPlan(withSkeleton(undefined, weeks), written());
    const training = brief.training as { roadmap: { phases: Record<string, unknown>[]; assumptions: string[]; tradeoffs: string[] }; skeleton: { weeks: unknown[] } };
    expect(training.skeleton.weeks).toHaveLength(32);
    expect(training.roadmap.phases).toHaveLength(19);
    expect(Object.keys(training.roadmap.phases[0]!).sort()).toEqual(["from", "longestSwimMetres", "objective", "role", "until"]);
    expect(training.roadmap).toMatchObject({ assumptions: ["Weekly time is assumed."], tradeoffs: ["Riding waits until April."] });
    expect(JSON.stringify(training.roadmap)).not.toMatch(/"targets"|"longRide"|"basis"/);
    expect(Object.keys(withRoadmapPlan(undefined, candidate()).training as object)).toEqual(["roadmap"]);
    expect(SKELETON_RULES.join("\n")).toMatch(/brief\.training\.roadmap/);
  });

  it("is the same weeks the roadmap was accepted with, so a plan written inside them is judged against what was accepted", () => {
    const weeks = headOf(accepted(acceptCandidate(written(), context())).roadmap).skeleton;
    const brief = withSkeleton(undefined, weeks).training as { skeleton: { weeks: { weekStart: string; total: number; minutes: Record<string, number> }[] } };
    expect(brief.skeleton.weeks.map((week) => [week.weekStart, week.total])).toEqual(weeks.weeks.map((week) => [week.weekStart, week.total]));
    const plan = planFromSkeleton(weeks, EVENTS);
    expect(checkSkeleton(plan, weeks).filter((finding) => finding.level === "fail" && !finding.code.startsWith("long_ride"))).toEqual([]);
    expect(checkSkeleton(planFromSkeleton(baseline(), EVENTS), weeks).filter((finding) => finding.level === "fail").length).toBeGreaterThan(0);
  });
});

describe("what the athlete tells the coach reaches the roadmap as the next revision", () => {
  const asOf = "2027-01-17";
  const raw = syntheticExport({ asOf });
  const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };
  const told = (...tells: Tell[]) => tells.reduce((now, one) => applyTell(now, one, asOf), intake as Record<string, unknown>);
  const roadmapFrom = () => {
    const built = athleteSkeleton(raw, intake, { asOf });
    const facts = roadmapFactsOf(built);
    return { built, roadmap: startFromCandidateOrBaseline(undefined, { at: asOf, facts, baseline: built.skeleton, unavailable: built.unavailable }).roadmap };
  };
  const apply = (roadmap: AcceptedRoadmap, ...tells: Tell[]) => patchRoadmap(roadmap, roadmapChangeOf(athleteSkeleton(raw, told(...tells), { asOf }), headOf(roadmap).id, asOf));

  it("reads how the athlete rides long from their own weeks into every plan made for them, and reads the default for one with too few", () => {
    const longWeek = (date: string, minutes: number) => ({ sport: "cycling", started_at: `${date}T07:00:00Z`, duration_s: minutes * 60, distance_m: minutes * 400 });
    const rides = [longWeek("2026-10-04", 200), longWeek("2026-10-11", 180), longWeek("2026-10-18", 220)];
    const rode = { ...raw, garmin_activities: [...(raw["garmin_activities"] as unknown[]), ...rides] };
    const built = athleteSkeleton(rode, intake, { asOf });
    expect(built.longRideShare).toMatchObject({ basis: "measured", share: 1 });
    expect(roadmapFactsOf(built).longRideShare).toBe(1);
    expect(built.skeleton.longRideShare).toBe(1);
    expect(roadmapBrief({ today: asOf, facts: roadmapFactsOf(built), weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null }).training).toMatchObject({ roadmap: { longestRideShareOfWeek: { share: 1, basis: "measured" } } });
    const usual = athleteSkeleton(raw, intake, { asOf });
    expect(usual.longRideShare.basis).toBe("assumed");
    expect(roadmapFactsOf(usual).longRideShare).toBeUndefined();
    expect(roadmapChangeOf(built, "r1", asOf).id).not.toBe(roadmapChangeOf(usual, "r1", asOf).id);
    // Riding long weeks that the athlete has now recorded is a change of what the plan is held to, committed as the next revision.
    const learned = patchRoadmap(roadmapFrom().roadmap, roadmapChangeOf(built, "r1", asOf));
    if (!learned.committed) throw new Error(learned.detail.join("; "));
    expect(headOf(learned.roadmap)).toMatchObject({ id: "r2", cause: { kind: "facts" }, facts: { longRideShare: 1 } });
  });

  it("keeps an outside-programmed modality at its stated volume and requires a new candidate when ownership changes", () => {
    const assigned = told({ kind: "external-program", modality: "swim", minutesPerWeek: 80 });
    const built = athleteSkeleton(raw, assigned, { asOf });
    expect(built.externalPrograms).toEqual([{ modality: "swim", minutesPerWeek: 80, basis: "stated" }]);
    expect(built.held.swim).toBe(80);
    expect(built.skeleton.weeks.every((week) => week.minutes.swim >= 80)).toBe(true);

    const facts = roadmapFactsOf(built);
    const brief = roadmapBrief({ today: asOf, facts, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null });
    expect((brief.training as { roadmap: { externalPrograms: unknown[] } }).roadmap.externalPrograms).toEqual([{ modality: "swim", minutesPerWeek: 80, volumeBasis: "stated" }]);

    const invalid = candidate();
    invalid.phases[0] = { ...invalid.phases[0]!, protect: ["swim"] };
    expect(checkCandidate(invalid, facts)).toEqual(expect.arrayContaining([
      "Phase 1 targets swim, which the athlete has assigned elsewhere.",
      "Phase 1 protects a modality the athlete has assigned elsewhere.",
    ]));
    const dose = readDoses([{ event: "2027-04-16", modality: "swim", minimum: {}, recommended: {}, basis: "assumed", why: "A sample dose." }], facts);
    expect(dose.doses).toEqual([]);
    expect(dose.dropped).toEqual(["dose 1 is for swim, which the athlete has assigned elsewhere"]);

    for (const modality of MODALITIES) {
      const modalityFacts: RoadmapFacts = { ...FACTS, externalPrograms: [{ modality, basis: "stated" }] };
      const modalityCandidate = candidate();
      modalityCandidate.phases[0] = {
        ...modalityCandidate.phases[0]!,
        targets: { ...modalityCandidate.phases[0]!.targets, [modality]: 10 },
        protect: [modality],
        ...(modality === "bike" ? { longRide: 30 } : {}),
      };
      const errors = checkCandidate(modalityCandidate, modalityFacts);
      expect(errors).toContain(`Phase 1 targets ${modality}, which the athlete has assigned elsewhere.`);
      expect(errors).toContain("Phase 1 protects a modality the athlete has assigned elsewhere.");
      const outsideDose = readDoses([{ event: "2027-04-16", modality, minimum: {}, recommended: {}, basis: "assumed", why: "A sample dose." }], modalityFacts);
      expect(outsideDose.doses).toEqual([]);
      expect(outsideDose.dropped[0]).toContain(`is for ${modality}, which the athlete has assigned elsewhere`);
      if (modality === "bike") expect(errors).toContain("Phase 1 gives a long-ride target for cycling, which the athlete has assigned elsewhere.");
    }

    const { roadmap } = roadmapFrom();
    const changed = patchRoadmap(roadmap, roadmapChangeOf(built, headOf(roadmap).id, asOf));
    expect(changed).toMatchObject({ committed: false, reason: "needs-candidate" });
    expect(!changed.committed && changed.detail.join(" ")).toContain("swimming is now programmed elsewhere");
  });

  it("carries a stated swim-workout goal into roadmap facts and treats a goal change as a roadmap change", () => {
    const baselineRoadmap = roadmapFrom().roadmap;
    const toldGoal = told({ kind: "swim-session-goal", metres: 2000, from: "longest workout total" });
    const built = athleteSkeleton(raw, toldGoal, { asOf });
    expect(roadmapFactsOf(built).swimming).toMatchObject({ goalLongestSessionMetres: 2000 });
    expect(roadmapChangeOf(built, headOf(baselineRoadmap).id, asOf).id).not.toBe(roadmapChangeOf(athleteSkeleton(raw, intake, { asOf }), headOf(baselineRoadmap).id, asOf).id);
  });

  it("takes the level to build towards as what the plan is for: the season has to be proposed again, and each level is its own change", () => {
    const { roadmap } = roadmapFrom();
    const chosen = (level: "minimum" | "recommended" | "none"): Tell => ({ kind: "build-to", date: "2027-09-04", level });
    const least = apply(roadmap, chosen("minimum"));
    expect(least).toMatchObject({ committed: false, reason: "needs-candidate" });
    expect(!least.committed && least.detail.join(" ")).toContain("the level to build towards for the event on 2027-09-04 is now the least");
    const id = (level: "minimum" | "recommended" | "none") => roadmapChangeOf(athleteSkeleton(raw, told(chosen(level)), { asOf }), "r1", asOf).id;
    expect(new Set([id("minimum"), id("recommended"), id("none")]).size).toBe(3);
  });
  it("makes fewer hours, a shorter longest ride and a closed pool each a revision, the same words once, and a changed event a call for a new season", () => {
    const { roadmap } = roadmapFrom();
    expect(headOf(roadmap).cause.kind).toBe("baseline");
    const hours = apply(roadmap, { kind: "weekly-hours", hours: 5 });
    if (!hours.committed) throw new Error(hours.detail.join("; "));
    expect(headOf(hours.roadmap)).toMatchObject({ id: "r2", parent: "r1", cause: { kind: "facts" }, statedWeeklyMinutes: 300 });
    expect(Math.max(...headOf(hours.roadmap).skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(330);
    expect(Math.max(...headOf(hours.roadmap).skeleton.weeks.map((week) => week.total))).toBeLessThan(Math.max(...headOf(roadmap).skeleton.weeks.map((week) => week.total)));
    const again = apply(roadmap, { kind: "weekly-hours", hours: 5 });
    expect(again.committed && again.roadmap).toEqual(hours.committed && hours.roadmap);
    const repeated = patchRoadmap(hours.roadmap, roadmapChangeOf(athleteSkeleton(raw, told({ kind: "weekly-hours", hours: 5 }), { asOf }), "r1", asOf));
    expect(repeated).toMatchObject({ committed: true, duplicate: true });
    expect(apply(hours.roadmap, { kind: "weekly-hours", hours: 5 })).toMatchObject({ committed: false, reason: "unchanged" });

    const ride = apply(roadmap, { kind: "session-limit", modality: "bike", maxMinutes: 60 });
    if (!ride.committed) throw new Error(ride.detail.join("; "));
    expect(Math.max(...headOf(ride.roadmap).skeleton.weeks.map((week) => week.longRide ?? 0))).toBeLessThanOrEqual(60);

    const pool = apply(roadmap, { kind: "unavailable", modality: "swim", from: "2027-02-01", until: "2027-02-14" });
    if (!pool.committed) throw new Error(pool.detail.join("; "));
    expect(headOf(pool.roadmap)).toMatchObject({ cause: { kind: "absence" } });
    expect(headOf(pool.roadmap).skeleton.weeks.filter((week) => week.weekStart >= "2027-02-01" && week.weekStart <= "2027-02-08").map((week) => week.minutes.swim)).toEqual([0, 0]);

    const event = apply(roadmap, { kind: "add-event", name: "gravel ride", date: "2027-11-06", eventKind: "ride", priority: "B" });
    expect(event).toMatchObject({ committed: false, reason: "needs-candidate" });
  });
});

describe("when the athlete's time is shorter than the plan, what the coach said to protect is what stays", () => {
  const BIKE_FIRST = (): RoadmapCandidate => ({ ...candidate(), phases: candidate().phases.map((entry) => (entry.id >= "p14" && entry.role !== "taper" ? { ...entry, protect: ["bike" as const] } : entry)) });
  const tight: RoadmapFacts = { ...FACTS, maxWeeklyMinutes: 330 };
  const weeksOf = (value: AcceptedRoadmap) => headOf(value).skeleton.weeks;
  const shortOn = (plan: RoadmapCandidate) => accepted(acceptCandidate(plan, context({ statedWeeklyMinutes: 330 }, tight))).roadmap;

  it("takes minutes from the others in proportion first, so a protected modality keeps at least what it kept when nothing was protected, and the week is no bigger than the time", () => {
    const without = weeksOf(shortOn(candidate()));
    const protectedRoadmap = shortOn(BIKE_FIRST());
    const protectedWeeks = weeksOf(protectedRoadmap);
    const inProtected = protectedWeeks.filter((week) => week.weekStart >= "2027-04-26" && week.kind !== "taper");
    expect(inProtected.length).toBeGreaterThan(5);
    for (const week of inProtected) {
      const other = without.find((entry) => entry.weekStart === week.weekStart)!;
      expect(week.minutes.bike, week.weekStart).toBeGreaterThanOrEqual(other.minutes.bike);
      expect(week.total, week.weekStart).toBeLessThanOrEqual(330);
    }
    expect(inProtected.some((week) => week.minutes.bike > without.find((entry) => entry.weekStart === week.weekStart)!.minutes.bike)).toBe(true);
    expect(Math.max(...without.map((week) => week.total))).toBeLessThanOrEqual(330);
  });

  it("gives way in proportion and not from the biggest only: no modality is cut to nothing while another is untouched, and held minutes stay", () => {
    const weeks = weeksOf(shortOn(candidate()));
    const wide = weeks.filter((week) => week.weekStart >= "2027-03-08" && week.weekStart <= "2027-03-28");
    for (const week of wide) {
      expect(week.minutes.mobility, week.weekStart).toBeGreaterThanOrEqual(75);
      expect(week.minutes.strength, week.weekStart).toBeGreaterThan(0);
    }
    expect(fitTo({ strength: 100, run: 60, hyrox: 0, swim: 60, mobility: 75, bike: 100 }, { strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, [], 295)).toEqual({ strength: 60, run: 60, hyrox: 0, swim: 35, mobility: 75, bike: 60 });
    expect(fitTo({ strength: 100, run: 60, hyrox: 0, swim: 60, mobility: 75, bike: 100 }, { strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, ["bike"], 295)).toEqual({ strength: 35, run: 60, hyrox: 0, swim: 25, mobility: 75, bike: 100 });
    // Only when the others have nothing left to give does a protected modality give way, and never below a floor.
    expect(fitTo({ strength: 20, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 100 }, { strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, ["bike"], 200)).toEqual({ strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 65 });
    expect(fitTo({ strength: 20, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, { strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, [], 100).run).toBe(60);
    expect(fitTo({ strength: 20, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, { strength: 0, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 }, [], 500)).toEqual({ strength: 20, run: 60, hyrox: 0, swim: 0, mobility: 75, bike: 0 });
  });

  it("is a change the coach proposes and code only checks: a protect that is not a modality is refused, and it is kept in the revision it was patched into", () => {
    const bad = BIKE_FIRST();
    bad.phases[13] = { ...bad.phases[13]!, protect: ["rowing" as never] };
    expect(checkCandidate(bad, FACTS).join(" ")).toMatch(/protects something that is not one of/);
    const first = accepted(acceptCandidate(BIKE_FIRST(), context())).roadmap;
    const patched = patchRoadmap(first, { id: "hours", base: "r1", at: "2026-11-25", facts: tight, unavailable: [], statedWeeklyMinutes: 330 });
    if (!patched.committed) throw new Error(patched.detail.join("; "));
    expect(headOf(patched.roadmap).intents.filter((entry) => entry.protect).length).toBeGreaterThan(0);
    const direct = weeksOf(shortOn(BIKE_FIRST()));
    expect(weeksOf(patched.roadmap)).toEqual(direct);
  });
});

describe("time passes: the roadmap carries on from what the athlete did", () => {
  const first = () => accepted(acceptCandidate(candidate(), context())).roadmap;
  const weekStartOf = (index: number) => addDaysISO(FACTS.start, index * 7);
  /** The facts after `count` weeks, the athlete having lived each week as `lived` says (a share of what was planned). */
  const after = (roadmap: AcceptedRoadmap, count: number, lived: (index: number) => number = () => 1): RoadmapFacts => {
    const start = weekStartOf(count);
    const done = headOf(roadmap).skeleton.weeks.slice(0, count).map((week, index) => Object.fromEntries(MODALITIES.map((key) => [key, Math.round((week.minutes[key] * lived(index)) / 5) * 5])) as Record<(typeof MODALITIES)[number], number>);
    return { ...FACTS, start, recent: [...RECENT, ...done], events: EVENTS.filter((event) => event.date >= start) };
  };
  const rebase = (roadmap: AcceptedRoadmap, facts: RoadmapFacts, extra: Partial<RoadmapChange> = {}) => patchRoadmap(roadmap, { id: `rebase-${facts.start}`, base: headOf(roadmap).id, at: facts.start, facts, unavailable: [], ...extra });
  const taken = (value: ReturnType<typeof patchRoadmap>) => {
    if (!value.committed) throw new Error(`${value.reason}: ${value.detail.join("; ")}`);
    return value.roadmap;
  };

  it("is a revision of its own kind that drops the phases that are over, keeps the one under way from the next week, and leaves the first revision as it was", () => {
    const original = first();
    const before = structuredClone(original);
    const next = taken(rebase(original, after(original, 3)));
    const head = headOf(next);
    expect(head).toMatchObject({ id: "r2", parent: "r1", cause: { kind: "rebase" } });
    expect(head.skeleton.weeks[0]!.weekStart).toBe("2026-12-21");
    expect(head.intents.map((entry) => entry.id)).toEqual(before.revisions[0]!.intents.filter((entry) => entry.until >= "2026-12-21").map((entry) => entry.id));
    expect(head.intents[0]).toMatchObject({ from: "2026-12-21", role: "recovery" });
    expect(original).toEqual(before);
    // The phase under way is cut at the day the plan now starts, and keeps its end.
    const mid = taken(rebase(original, after(original, 6)));
    const under = headOf(mid).intents[0]!;
    expect(under.from).toBe(weekStartOf(6));
    expect(under.until).toBe(before.revisions[0]!.intents.find((entry) => entry.from <= weekStartOf(6) && weekStartOf(6) <= entry.until)!.until);
  });

  it("DC-K4: preserves every accepted date, including long rides, when carried from anywhere in the season", () => {
    const original = first();
    for (const count of [1, 2, 3, 5, 8, 12, 16, 22, 28]) {
      const head = headOf(taken(rebase(original, after(original, count))));
      const was = headOf(original).skeleton.weeks.slice(count);
      expect(head.skeleton.weeks.map((week) => week.weekStart), `after ${count} weeks`).toEqual(was.map((week) => week.weekStart));
      expect(weekChanges(headOf(original).skeleton, head.skeleton, head.facts.start)).toEqual([]);
    }
  });

  it("DC-K4: a missing accepted week cannot be filled from the last observation", () => {
    const original = first();
    const facts = after(original, 3);
    headOf(original).skeleton.weeks.splice(4, 1);
    expect(rebase(original, facts)).toMatchObject({ committed: false, reason: "needs-candidate" });
  });

  it("is what a revision that changes nothing gives too: the same weeks, whether the athlete lived the plan or fell short of it, and a change to one phase moves only the weeks it touches", () => {
    const original = first();
    const light = (index: number) => (index >= 5 && index <= 6 ? 0.5 : 1);
    for (const [count, lived] of [[3, () => 1], [7, light], [12, light]] as [number, (index: number) => number][]) {
      const facts = after(original, count, lived);
      const carried = headOf(taken(rebase(original, facts)));
      const phases = phasesFrom(headOf(original).intents, facts.start);
      const revise = (changes: PhaseIntent[], id: string) => reviseRoadmap(original, { id, base: "r1", at: facts.start, facts, unavailable: [], candidate: { id, phases: written(phases, changes) } });
      const unchanged = revise([], "nothing");
      if (!unchanged.committed) throw new Error(unchanged.detail.join("; "));
      expect(headOf(unchanged.roadmap).skeleton.weeks, `after ${count} weeks`).toEqual(carried.skeleton.weeks);
      // A change to the last two phases before the final event leaves the weeks before it the weeks of the roadmap carried on.
      const last = phases.at(-1)!;
      const tweaked = revise([{ ...last, id: "tweak", targets: { ...last.targets, bike: (last.targets.bike ?? 0) + 15 } }], "tweak");
      if (!tweaked.committed) throw new Error(tweaked.detail.join("; "));
      const found = weekChanges(carried.skeleton, headOf(tweaked.roadmap).skeleton, facts.start);
      expect(found.length, `after ${count} weeks`).toBeGreaterThan(0);
      expect(found.every((week) => week.weekStart >= last.from), `after ${count} weeks`).toBe(true);
    }
  });

  it("DC-K4: a revision that changes nothing keeps the accepted weeks rather than interpolating from actuals", () => {
    const original = first();
    const facts = after(original, 7, (index) => (index === 6 ? 0.2 : 1));
    const phases = phasesFrom(headOf(original).intents, facts.start);
    const totals = (level: boolean) => reconcileCandidate({ id: "x", phases }, level ? { ...facts, level: facts.recent.at(-1)! } : facts).skeleton.weeks.map((week) => week.total);
    // The two starting points give different weeks for this athlete, or the check below says nothing.
    expect(totals(true)).not.toEqual(totals(false));
    const revised = reviseRoadmap(original, { id: "level", base: "r1", at: facts.start, facts, unavailable: [], candidate: { id: "level", phases } });
    if (!revised.committed) throw new Error(revised.detail.join("; "));
    const now = headOf(revised.roadmap);
    expect(now.facts.level).toEqual(facts.recent.at(-1));
    expect(now.skeleton.weeks.map((week) => week.total)).not.toEqual(totals(true));
    expect(weekChanges(headOf(original).skeleton, now.skeleton, facts.start)).toEqual([]);
  });

  it("keeps the week a roadmap that was carried on works from when a change is patched in, so that a change that moves no week moves none", () => {
    const original = first();
    const facts = after(original, 7, (index) => (index === 6 ? 0.2 : 1));
    const carried = taken(rebase(original, facts));
    const head = headOf(carried);
    expect(head.facts.level).toBeDefined();
    const patched = patchRoadmap(carried, { id: "time", base: head.id, at: facts.start, facts: head.facts, unavailable: [], statedWeeklyMinutes: 3000 });
    if (!patched.committed) throw new Error(patched.detail.join("; "));
    const next = headOf(patched.roadmap);
    expect(next.cause.kind).toBe("facts");
    expect(next.facts.level).toEqual(head.facts.level);
    expect(next.skeleton.weeks.map((week) => week.total)).toEqual(head.skeleton.weeks.map((week) => week.total));
  });

  it("does not plan a week above what the athlete kept for it, however much more than the plan they have done", () => {
    const original = first();
    const more = (index: number) => (index >= 3 ? 1.6 : 1);
    const head = headOf(taken(rebase(original, after(original, 7, more))));
    const was = new Map(headOf(original).plain.weeks.map((week) => [week.weekStart, week]));
    for (const week of head.plain.weeks) for (const key of MODALITIES) expect(week.minutes[key], `${key} in ${week.weekStart}`).toBeLessThanOrEqual(was.get(week.weekStart)!.minutes[key]);
    expect(weekChanges(headOf(original).skeleton, head.skeleton, head.facts.start)).toEqual([]);
    // What is accepted afterwards, by a proposal that raises them, is the plan to be kept.
    const phases = phasesFrom(headOf(original).intents, after(original, 7, more).start).map((phase) => ({ ...phase, targets: Object.fromEntries(Object.entries(phase.targets).map(([key, value]) => [key, Math.round(value! * 1.3)])) }));
    const raised = reviseRoadmap(original, { id: "more", base: "r1", at: after(original, 7, more).start, facts: after(original, 7, more), unavailable: [], candidate: { id: "more", phases } });
    if (!raised.committed) throw new Error(raised.detail.join("; "));
    expect(headOf(raised.roadmap).skeleton.weeks.some((week) => week.total > was.get(week.weekStart)!.total)).toBe(true);
  });

  it("DC-K4: carries light weeks as evidence without altering the remaining prescription", () => {
    const original = first();
    const light = (index: number) => (index >= 5 && index <= 6 ? 0.5 : 1);
    const head = headOf(taken(rebase(original, after(original, 7, light))));
    const was = headOf(original).skeleton.weeks.slice(7);
    expect(head.skeleton.weeks.map((week) => week.minutes)).toEqual(was.map((week) => week.minutes));
    expect(head.facts.recent).toEqual(after(original, 7, light).recent);
    expect(head.skeleton.weeks.at(-1)!.race).toBe(true);
    expect(head.drift).toEqual(zeroDrift);
  });

  it("is committed once however often it arrives, refused against an older revision, and plain data", () => {
    const original = first();
    const facts = after(original, 4);
    const once = taken(rebase(original, facts));
    expect(rebase(once, facts)).toMatchObject({ committed: true, duplicate: true });
    expect(patchRoadmap(once, { id: "x", base: "r1", at: "2026-12-28", facts: after(original, 5), unavailable: [] })).toMatchObject({ committed: false, reason: "stale" });
    const restored = JSON.parse(JSON.stringify(original)) as AcceptedRoadmap;
    expect(rebase(restored, facts)).toEqual(rebase(original, facts));
    const again = taken(rebase(once, after(original, 6)));
    expect(headOf(again)).toMatchObject({ id: "r3", parent: "r2" });
    expect(patchRoadmap(again, { id: "back", base: "r3", at: "2027-01-10", facts: after(original, 4), unavailable: [] })).toMatchObject({ committed: false, reason: "needs-candidate" });
  });

  it("keeps the coach's doses through a rebase and reports only those for events still to come", () => {
    const one = (event: string, modality: EventDose["modality"]): EventDose => ({ event, modality, basis: "assumed", why: `What ${event} asks.`, minimum: { peakWeekMinutes: 60 }, recommended: { peakWeekMinutes: 120 } });
    const original = accepted(acceptCandidate({ ...candidate(), doses: [one("2026-12-20", "hyrox"), one("2027-07-09", "bike")] }, context())).roadmap;
    expect(seasonAccount(headOf(original)).doses.map((entry) => entry.event.date)).toEqual(["2026-12-20", "2027-07-09"]);
    // Only the weeks before an event count towards what it asks: the busiest HYROX week before the December event is not the busiest of the plan.
    const hyrox = headOf(original).skeleton.weeks.map((week) => [week.weekStart, week.minutes.hyrox] as const);
    const before = Math.max(...hyrox.filter(([week]) => week < "2026-12-14").map(([, minutes]) => minutes));
    expect(before).toBeLessThan(Math.max(...hyrox.map(([, minutes]) => minutes)));
    expect(seasonAccount(headOf(original)).doses[0]!.measures[0]).toMatchObject({ measure: "peakWeekMinutes", plan: before });
    const later = headOf(taken(rebase(original, after(original, 8))));
    expect(later.doses).toEqual(headOf(original).doses);
    expect(seasonAccount(later).doses.map((entry) => entry.event.date)).toEqual(["2027-07-09"]);
  });
  it("carries on when the runs another coach sets are held above what the athlete ran the weeks before, in place of refusing a rise the plan did not choose", () => {
    const original = first();
    const facts = after(original, 3);
    const skipped = { ...facts, recent: facts.recent.map((entry, index, all) => (index >= all.length - 2 ? { ...entry, run: 20 } : entry)), held: { mobility: 75, run: 58 } };
    const head = headOf(taken(rebase(original, skipped)));
    expect(head.cause.kind).toBe("rebase");
    expect(head.skeleton.weeks.slice(0, 4).map((week) => week.minutes.run >= 58)).toEqual([true, true, true, true]);
    // The same weeks with nothing held are the plan's own run and climb from what was run.
    const free = headOf(taken(rebase(original, { ...skipped, held: { mobility: 75 } })));
    expect(free.skeleton.weeks[0]!.minutes.run).toBeLessThan(58);
  });
  it("carries on over a stop the athlete told as it carries on without one: a rebase is held to the same bound, whatever the stop and wherever it falls", () => {
    const original = first();
    const facts = after(original, 4, (index) => (index === 3 ? 0.4 : 1));
    const refused: string[] = [];
    for (const modality of ["bike", "strength", "swim"] as const) {
      for (let from = 0; from < 8; from++) {
        for (const length of [3, 5, 7]) {
          const unavailable = [{ modality, from: addDaysISO(facts.start, from * 7), until: addDaysISO(facts.start, from * 7 + length * 7 - 1) }];
          const result = rebase(original, facts, { unavailable });
          if (!result.committed) refused.push(`${modality} ${from}/${length}: ${result.reason}`);
        }
      }
    }
    expect(refused).toEqual([]);
  });
  it("judges a plan carried on after time has passed by the same taper standard, for the events still to come", () => {
    const original = accepted(acceptCandidate(thinTaper(candidate()), context())).roadmap;
    const facts = after(original, 8);
    const later = headOf(taken(rebase(original, facts)));
    expect(later.warnings.filter((warning) => warning.startsWith("taper/shallow_taper") && warning.includes("on 2027-04-16"))).toHaveLength(1);
  });
  it("does not move a week for how the watch says they slept or recovered: the same plan and the same change from an export that still holds sleep, variability and resting heart rate as from one that does not", () => {
    const asOf = "2027-01-17";
    const raw = syntheticExport({ asOf });
    expect(raw).not.toHaveProperty("garmin_daily_health");
    // The same athlete and the same training, with a week of watch recovery readings as poor as they can be.
    const poor = (index: number) => ({ day: addDaysISO(asOf, -index), summary: { sleep: { sleepTimeSeconds: 4.5 * 3600 }, hrv: { lastNightAvg: 30, weeklyAvg: 30, status: "UNBALANCED" }, daily: { heartRate_restingValue: 70 } } });
    const worn = { ...raw, garmin_daily_health: Array.from({ length: 28 }, (_, index) => poor(index)) };
    for (const events of [
      [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }],
      [{ name: "300 km", date: "2027-06-19", kind: "ride", distanceKm: 300, provenance: "reported" }, { name: "Local race", date: "2027-03-06", kind: "general", provenance: "reported" }],
    ]) {
      const intake = { goals: { main: "keep fit", events } };
      const [rested, tired] = [athleteSkeleton(raw, intake, { asOf }), athleteSkeleton(worn, intake, { asOf })];
      expect(tired).not.toHaveProperty("readiness");
      expect(tired.skeleton).toEqual(rested.skeleton);
      expect(roadmapFactsOf(tired)).toEqual(roadmapFactsOf(rested));
      expect(roadmapChangeOf(tired, "r1", asOf).id).toBe(roadmapChangeOf(rested, "r1", asOf).id);
    }
  });
  it("carries on a season kept before it recorded who sets a sport and gave swim workout totals, as it was kept: a sport it held was already set elsewhere, and the rules that came since are asked of what the coach writes now", () => {
    const held = { mobility: 75, run: 45 };
    // The first revision as an earlier version kept it: no record of who sets a sport and no swim totals, running held in every week.
    const kept = (facts: RoadmapFacts): AcceptedRoadmap => {
      const old = structuredClone(accepted(acceptCandidate(candidate(), context({}, facts))).roadmap);
      for (const entry of old.revisions[0]!.intents) delete entry.longestSwimMetres;
      return old;
    };
    const original = kept({ ...FACTS, held });
    const running = { modality: "run" as const, minutesPerWeek: 45, basis: "measured" as const };
    const facts: RoadmapFacts = { ...after(original, 3), held, externalPrograms: [running] };

    // Its running targets rise above what is held, which the weeks of the season as it was kept followed.
    expect(headOf(original).skeleton.weeks.some((week) => week.minutes.run > 45)).toBe(true);
    const head = headOf(taken(rebase(original, facts)));
    expect(head).toMatchObject({ cause: { kind: "rebase" }, facts: { externalPrograms: [running] } });
    // From here the season records who sets running, and holds it at what is held and never at a target.
    expect(head.skeleton.weeks.every((week) => week.minutes.run === 45)).toBe(true);

    // The one input that differs: a season that did not hold the sport was drawn with it planned by the coach, and now needs a new one.
    const unheld = kept(FACTS);
    const changed = rebase(unheld, { ...after(unheld, 3), externalPrograms: [{ modality: "run", basis: "unknown" }] });
    expect(changed).toMatchObject({ committed: false, reason: "needs-candidate" });
    expect(!changed.committed && changed.detail.join(" ")).toContain("running is now programmed elsewhere");
  });

  it("holds what the coach writes now to every rule, in a season kept without swim totals or with running planned elsewhere: a phase it writes gives its swim total and sets no target for what is set elsewhere", () => {
    const held = { mobility: 75, run: 45 };
    const old = structuredClone(accepted(acceptCandidate(candidate(), context({}, { ...FACTS, held }))).roadmap);
    for (const entry of old.revisions[0]!.intents) delete entry.longestSwimMetres;
    const facts: RoadmapFacts = { ...after(old, 3), held, externalPrograms: [{ modality: "run", minutesPerWeek: 45, basis: "measured" }] };
    const phases = phasesFrom(headOf(old).intents, facts.start);
    const later = phases[3]!;
    const revise = (change: PhaseIntent | null) => reviseRoadmap(old, { id: `revise-${change?.id ?? "none"}`, base: "r1", at: facts.start, facts, unavailable: [], candidate: { id: "c", phases: written(phases, change ? [change] : []) } });
    // The phases as they were kept pass, with no total and with running targets.
    expect(revise(null)).toMatchObject({ committed: true });
    // A phase the coach writes gives its total, and sets no target for running.
    const rewritten = { ...later, id: "n1", objective: "rewritten", longestSwimMetres: 1800, targets: Object.fromEntries(Object.entries(later.targets).filter(([key]) => key !== "run")) };
    expect(revise(rewritten)).toMatchObject({ committed: true });
    const noTotal = revise({ ...rewritten, id: "n2", longestSwimMetres: undefined });
    expect(noTotal).toMatchObject({ committed: false, reason: "failed" });
    expect(!noTotal.committed && noTotal.detail.join(" ")).toContain("does not give the total distance of its longest swim workout");
    // Writing over an accepted phase under its own id is writing it now: the same phase passes, a changed one without a total does not.
    expect(revise({ ...later })).toMatchObject({ committed: true });
    expect(revise({ ...later, objective: "rewritten" })).toMatchObject({ committed: false, reason: "failed" });
    const targeted = revise({ ...rewritten, id: "n3", targets: later.targets });
    expect(targeted).toMatchObject({ committed: false, reason: "failed" });
    expect(!targeted.committed && targeted.detail.join(" ")).toContain("targets run, which the athlete has assigned elsewhere");
    // A first draw is asked for all of it.
    const fresh = candidate();
    fresh.phases = fresh.phases.map((entry) => ({ ...entry, longestSwimMetres: undefined }));
    expect(checkCandidate(fresh, facts)).toContain("Phase 1 does not give the total distance of its longest swim workout.");
  });

  it("does not present the prior course's preparation as evidence after a weekly carry", () => {
    const original = structuredClone(first());
    const head = headOf(original);
    const ride = head.facts.events.find((event) => event.kind === "ride")!;
    ride.distanceKm = 200;
    head.doses = [{ event: ride.date, modality: "bike", minimum: { longestSessionMinutes: 120 }, recommended: { longestSessionMinutes: 180 }, basis: "assumed", why: "Original course." }];
    const facts = after(original, 4);
    const carried = (distanceKm: number) => headOf(taken(rebase(original, {
      ...facts, events: facts.events.map((event) => event.date === ride.date ? { ...event, distanceKm } : event),
    }))).doses;
    expect(carried(200)).toEqual(head.doses);
    expect(carried(300)).toEqual([]);
  });

  it("takes in what else changed with it, and refuses what a later start cannot carry: an event that came or went ahead, or none left", () => {
    const original = first();
    const facts = after(original, 4);
    const both = taken(rebase(original, { ...facts, maxWeeklyMinutes: 400 }, { unavailable: [{ modality: "swim", from: "2027-02-01", until: "2027-02-14" }], statedWeeklyMinutes: 400 }));
    expect(Math.max(...headOf(both).skeleton.weeks.map((week) => week.total))).toBeLessThanOrEqual(400);
    expect(headOf(both).skeleton.weeks.filter((week) => week.weekStart >= "2027-02-01" && week.weekStart <= "2027-02-08").map((week) => week.minutes.swim)).toEqual([0, 0]);
    const added = rebase(original, { ...facts, events: [...facts.events, { date: "2027-02-27", kind: "general", priority: "B", name: "new race" }] });
    expect(added).toMatchObject({ committed: false, reason: "needs-candidate" });
    expect(rebase(original, { ...facts, events: facts.events.slice(1) })).toMatchObject({ committed: false, reason: "needs-candidate" });
    // An event that has passed is not a change.
    expect(rebase(original, { ...facts, events: EVENTS })).toMatchObject({ committed: true });
    const over = after(original, 31);
    expect(rebase(original, { ...over, start: "2027-07-12", events: [] })).toMatchObject({ committed: false, reason: "failed" });
    expect(rebase(original, { ...facts, start: "2026-12-23" })).toMatchObject({ committed: false, reason: "needs-candidate" });
  });

  it("DC-K4: even long interruptions cannot trigger a cut or automatic catch-up", () => {
    const original = first();
    // The two weeks lived as planned stand for the weeks the athlete trained; every week after them is a week of nothing.
    for (const off of [2, 3, 4, 8, 12]) {
      const facts = after(original, 2 + off, (index) => (index < 2 ? 1 : 0));
      const head = headOf(taken(rebase(original, facts)));
      expect(head.skeleton.weeks.every((week) => week.total > 0), `${off} weeks off`).toBe(true);
      expect(weekChanges(headOf(original).skeleton, head.skeleton, facts.start), `${off} weeks off`).toEqual([]);
      expect(head.facts.recent.slice(-off).every((week) => MODALITIES.every((key) => week[key] === 0)), `${off} weeks off`).toBe(true);
    }
  });

  it("retains actuals and an assumed return reference for warnings, not as the prescription", () => {
    const original = first();
    const facts = after(original, 7, (index) => (index < 4 ? 1 : 0));
    const head = headOf(taken(rebase(original, facts)));
    const lived = facts.recent.slice(-3);
    expect(head.facts.recent).toEqual(facts.recent);
    expect(lived.every((week) => MODALITIES.every((key) => week[key] === 0))).toBe(true);
    const level = head.facts.level!;
    const levelTotal = MODALITIES.reduce((sum, key) => sum + (level[key] ?? 0), 0);
    expect(levelTotal).toBeGreaterThan(0);
    // The first week is the plan's own step and is not held to a rise on the week they return from: a rise past the guideline is warned of.
    const step = head.skeleton.weeks[0]!;
    expect(step.total).toBeGreaterThan(Math.round(levelTotal * RISE_EVIDENCE.rail) + 5);
    expect(head.warnings.some((warning) => /_ramp/.test(warning) && warning.includes(step.weekStart))).toBe(true);
  });

  it("goes on committing a roadmap a patch of its facts changes after the weeks off, from the same weeks", () => {
    const original = first();
    const facts = after(original, 7, (index) => (index < 4 ? 1 : 0));
    const carried = taken(rebase(original, facts));
    const head = headOf(carried);
    const patched = patchRoadmap(carried, { id: "time", base: head.id, at: facts.start, facts: head.facts, unavailable: [], statedWeeklyMinutes: 3000 });
    if (!patched.committed) throw new Error(`${patched.reason}: ${patched.detail.join("; ")}`);
    expect(headOf(patched.roadmap).skeleton.weeks.map((week) => week.total)).toEqual(head.skeleton.weeks.map((week) => week.total));
  });

  it("holds for an athlete it was not written for: six weeks into a plan for a 100 km ride, lived as planned and lived light", () => {
    const start = "2027-01-18";
    const events: TrainingEvent[] = [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }];
    const recent = Array.from({ length: 12 }, () => ({ strength: 60, run: 30, bike: 30 }));
    const factsAt: RoadmapFacts = { start, events, recent, maxWeeklyMinutes: 330 };
    const week = (index: number) => addDaysISO(start, index * 7);
    count = 0;
    const phases: PhaseIntent[] = [];
    for (let block = 0; block < 4; block++) {
      phases.push(phase("build", week(block * 4), addDaysISO(week(block * 4 + 2), 6), { strength: 60 + block * 5, run: 30 + block * 3, bike: 40 + block * 20 }, 60 + block * 25));
      phases.push(phase("deload", week(block * 4 + 3), addDaysISO(week(block * 4 + 3), 6), { strength: 40, run: 20, bike: 30 }, 50));
    }
    phases.push(phase("build", week(16), addDaysISO(week(17), 6), { strength: 80, run: 40, bike: 120 }, 160));
    phases.push(phase("taper", week(18), addDaysISO(week(18), 6), { strength: 55, run: 28, bike: 80 }, 110));
    phases.push(phase("taper", week(19), addDaysISO(week(19), 6), { strength: 40, run: 20, bike: 50 }, 70));
    phases.push(phase("taper", week(20), "2027-06-12", { strength: 25, run: 12, bike: 15 }, 30));
    const original = accepted(acceptCandidate({ id: "held-out", phases }, { at: "2027-01-10", facts: factsAt, baseline: buildSkeleton({ start, events, recent, maxWeeklyMinutes: 330 }), statedWeeklyMinutes: 330 })).roadmap;
    for (const lived of [() => 1, (index: number) => (index === 4 || index === 5 ? 0.4 : 1), (index: number) => (index >= 3 ? 0 : 1)]) {
      const done = headOf(original).skeleton.weeks.slice(0, 6).map((entry, index) => Object.fromEntries(MODALITIES.map((key) => [key, Math.round((entry.minutes[key] * lived(index)) / 5) * 5])) as Record<(typeof MODALITIES)[number], number>);
      const next = patchRoadmap(original, { id: "six", base: "r1", at: week(6), facts: { ...factsAt, start: week(6), recent: [...recent, ...done] }, unavailable: [], statedWeeklyMinutes: 330 });
      if (!next.committed) throw new Error(`${next.reason}: ${next.detail.join("; ")}`);
      const head = headOf(next.roadmap);
      expect(head.skeleton.weeks[0]!.weekStart).toBe(week(6));
      expect(Math.max(...head.skeleton.weeks.map((entry) => entry.total))).toBeLessThanOrEqual(330);
      expect(head.skeleton.weeks.every((entry) => entry.total > 0)).toBe(true);
      expect(head.skeleton.phases.at(-1)!.endDate).toBe("2027-06-12");
    }
  });
});

describe("within-phase allocations", () => {
  const start = "2027-01-18";
  const end = "2027-02-10";
  const facts: RoadmapFacts = { start, events: [{ date: end, kind: "ride", priority: "B" }],
    recent: Array.from({ length: 12 }, () => ({ bike: 170, run: 80, swim: 35 })),
    swimming: { recentLongestSessionMetres: 1517, poolMetres: 25 } };
  const block = { ...phase("build", start, end, { bike: 325, run: 100, swim: 45 }, 180), longestSwimMetres: 2100 };
  const reply = (bike: unknown, run: unknown = 100) => parseCandidateReply(JSON.stringify({
    phases: [{ ...block, targets: { ...block.targets, bike, run } }],
  }));
  const proposal = (bike: unknown, run?: unknown) => {
    const parsed = reply(bike, run);
    if (!("candidate" in parsed)) throw new Error(parsed.errors.join("; "));
    return parsed.candidate;
  };
  const weeks = (plan: RoadmapCandidate) => headOf(accepted(acceptCandidate(plan, context({}, facts))).roadmap).skeleton.weeks;

  it("DC-K4: earlier results need no phase or dose, but a race on the first day still counts", () => {
    const past = { date: "2027-01-17", priority: "A" as const, kind: "run" as const };
    const today = { ...past, date: start };
    const mixed = { ...facts, events: [past, today, ...facts.events] };
    const plan = proposal(250);
    expect(checkCandidate(plan, mixed)).toEqual([]);
    expect(reconcileCandidate(plan, mixed).skeleton.weeks[0]?.race).toBe(true);
    const doses = [past, today].map(({ date }) => ({ event: date, modality: "run", basis: "assumed", minimum: {}, recommended: {}, why: "Race practice." }));
    expect(readDoses(doses, mixed).doses.map((dose) => dose.event)).toEqual([start]);
    expect(checkCandidate(plan, { ...facts, events: [past] })).not.toEqual([]);
  });

  it("DC-K4: a nonlinear shape with a mid-phase rest and an exact duration changes only the specified weeks", () => {
    const ordinary = weeks(proposal(325));
    const varied = weeks(proposal([237, null, 0, 325]));
    expect(varied.map((week) => week.minutes.bike)).toEqual([237, ordinary[1]!.minutes.bike, 0, 325]);
    expect(varied[2]!.longRide).toBeUndefined();
    expect(varied.map((week) => week.minutes.run)).toEqual(ordinary.map((week) => week.minutes.run));
    expect(varied.map((week) => week.total)).toEqual(varied.map((week) => Object.values(week.minutes).reduce((a, b) => a + b)));
  });

  it("held out: a swim wave can omit a week without leaving a positive swim distance or changing another sport", () => {
    const written = parseCandidateReply(JSON.stringify({ phases: [{ ...block, targets: {
      ...block.targets, swim: [45, 0, 60, 45],
    } }] }));
    if (!("candidate" in written)) throw new Error(written.errors.join());
    const varied = weeks(written.candidate);
    expect(varied.map((week) => week.minutes.swim)).toEqual([45, 0, 60, 45]);
    expect(longestSwimByWeek(written.candidate.phases, varied, facts.swimming).get("2027-01-25")).toBe(0);
    expect(varied.map((week) => week.minutes.bike)).toEqual(weeks(proposal(325)).map((week) => week.minutes.bike));
  });

  it("DC-K4: a saved wave keeps its dates, rides and pool distances over repeated rolls despite changed observations", () => {
    const wave = proposal([255, 290, 215, 325], [90, 0, 105, 100]);
    let roadmap = accepted(acceptCandidate(wave, context({}, facts))).roadmap;
    const original = headOf(roadmap);
    const swims = (head: typeof original) => [...longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming).values()];
    const intended = swims(original);
    for (const count of [1, 2, 3]) {
      const restored = parseRoadmapState(JSON.parse(JSON.stringify({ roadmap, tradeoffs: [], assumptions: [] })))!;
      const day = addDaysISO(start, count * 7);
      const next = patchRoadmap(restored.roadmap, { id: `roll-${count}`, base: headOf(roadmap).id, at: day,
        facts: { ...facts, start: day, recent: [...facts.recent, { run: 150, bike: 0, swim: 0 }],
          swimming: { ...facts.swimming, recentLongestSessionMetres: 750 } }, unavailable: [] });
      if (!next.committed) throw new Error(next.detail.join("; "));
      roadmap = next.roadmap;
      const now = headOf(roadmap);
      expect(weekChanges(original.skeleton, now.skeleton, day)).toEqual([]);
      expect(now.intents[0]?.weekly?.[0]?.minutes).toEqual([255, 290, 215, 325].slice(count));
      expect(swims(now)).toEqual(intended.slice(count));
      const brief = roadmapBrief({ today: day, facts: now.facts, weeklyTime: { minutes: 480, stated: false },
        sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, revising: { current: now.intents, lived: null } });
      expect(brief.training).toMatchObject({ roadmap: { revising: { current: [{ targets: { bike: [255, 290, 215, 325].slice(count) } }] } } });
    }
    expect(original.intents[0]?.weekly?.[0]?.minutes).toEqual([255, 290, 215, 325]);
  });

  it("held out: explicit minutes do not override a pause, a stated time limit, a closure or external ownership", () => {
    const wave = proposal([233, 190, 295, 325], [50, 75, 120, 100]);
    const constrained: RoadmapFacts = { ...facts, maxWeeklyMinutes: 280, maxLongRideMinutes: 105, focus: { run: "pause" }, focusUntil: { run: start } };
    const unavailable = [{ modality: "bike" as const, from: "2027-02-01", until: "2027-02-07" }];
    const head = headOf(accepted(acceptCandidate(wave, context({ unavailable, statedWeeklyMinutes: 280 }, constrained))).roadmap);
    expect(head.skeleton.weeks.every((week) => week.total <= 280 && (week.longRide ?? 0) <= 105)).toBe(true);
    expect(head.skeleton.weeks[0]!.minutes.run).toBe(0);
    expect(head.skeleton.weeks[2]!.minutes.bike).toBe(0);
    expect(head.plain.weeks[2]!.minutes.bike).toBeGreaterThan(0);
    expect(checkCandidate(wave, { ...facts, externalPrograms: [{ modality: "bike", basis: "stated" }] }).join()).toContain("allocates weekly bike");
  });

  it.each([["run", 87, 90], ["swim", 43, 40]] as const)("DC-K4: preserve each accepted %s slot, not a rounded estimate, on patch and roll", (modality, estimate, booked) => {
    const external = (minutes: number, basis: "measured" | "stated"): RoadmapFacts => ({
      ...facts, held: { [modality]: minutes }, externalPrograms: [{ modality, basis, minutesPerWeek: minutes }],
    });
    const planned = { ...block, targets: { bike: 250 }, longestSwimMetres: modality === "swim" ? undefined : 1600 };
    const initial = accepted(acceptCandidate({ id: "reserved", phases: [planned] }, context({}, external(booked, "measured")))).roadmap;
    const before = headOf(initial);
    // An older season can hold an estimate different from its accepted slots.
    before.facts = external(estimate, "measured");
    const revised = reviseRoadmap(initial, { id: "bike-change", base: before.id, at: start, unavailable: [],
      facts: external(estimate + 6, "measured"), candidate: { id: "more", phases: [{ ...planned, targets: { bike: 300 } }] } });
    if (!revised.committed) throw new Error(revised.detail.join());
    expect(headOf(revised.roadmap).skeleton.weeks.every((week) => week.minutes[modality] === booked)).toBe(true);
    expect(headOf(revised.roadmap).skeleton.weeks.at(-1)?.minutes.bike).toBe(300);
    for (const date of [start, "2027-01-25"]) {
      const change = (minutes: number, basis: "measured" | "stated") => {
        const next = patchRoadmap(initial, { id: "refresh", base: before.id, at: date, unavailable: [],
          facts: { ...external(minutes, basis), start: date } });
        if (!next.committed) throw new Error(next.detail.join());
        return headOf(next.roadmap);
      };
      const carried = change(estimate + 6, "measured");
      expect(weekChanges(before.skeleton, carried.skeleton, date)).toEqual([]);
      expect(carried.facts.externalPrograms?.[0]?.minutesPerWeek).toBe(estimate + 6);
      expect(change(estimate, "stated").skeleton.weeks.every((week) => week.minutes[modality] === estimate)).toBe(true);
      expect(change(estimate - 1, "stated").skeleton.weeks.every((week) => week.minutes[modality] === estimate - 1)).toBe(true);
    }
  });

  it("held out: updated measurements of outside training inform review but only a stated change takes time from other sports", () => {
    const external = (minutes: number, basis: "measured" | "stated"): RoadmapFacts => ({
      ...facts, held: { run: minutes }, maxWeeklyMinutes: 410, externalPrograms: [{ modality: "run", basis, minutesPerWeek: minutes }],
    });
    const planned = { ...block, targets: { bike: 325, swim: 45 } };
    const initial = accepted(acceptCandidate({ id: "outside", phases: [planned] }, context({}, external(80, "measured")))).roadmap;
    const roll = (minutes: number, basis: "measured" | "stated") => {
      const updated = patchRoadmap(initial, { id: "estimate", base: "r1", at: "2027-01-25", unavailable: [],
        facts: { ...external(minutes, basis), start: "2027-01-25" } });
      if (!updated.committed) throw new Error(updated.detail.join());
      return headOf(updated.roadmap);
    };
    for (const minutes of [20, 145]) {
      const next = roll(minutes, "measured");
      expect(next.facts.externalPrograms?.[0]?.minutesPerWeek).toBe(minutes);
      expect(weekChanges(headOf(initial).skeleton, next.skeleton, next.facts.start)).toEqual([]);
    }
    const stated = roll(145, "stated");
    expect(stated.skeleton.weeks.every((week) => week.minutes.run === 145 && week.total <= 410)).toBe(true);
  });

  it("rejects malformed or misaligned weekly arrays rather than falling back to a scalar", () => {
    for (const bad of [[], [0, 1, 2, null], [15, -1, 2, 3], [10.5, 2, 3, 4], [1, 2, 3, 3001], [10, "20", 30, 40]]) {
      expect(reply(bad)).toHaveProperty("errors");
    }
    for (const bad of [[1, 2, 3], [1, 2, 3, 4, 5]]) {
      expect(acceptCandidate(proposal(bad), context({}, facts))).toMatchObject({ accepted: false });
    }
  });
});

describe("a stop in the middle of a roadmap", () => {
  it("DC-K4: an unrelated absence neither hides a rise nor changes any running week", () => {
    const facts: RoadmapFacts = { start: "2027-01-18", events: [{ date: "2027-02-07", kind: "run", priority: "B" }], recent: Array.from({ length: 12 }, () => ({ run: 100 })) };
    const plan = { id: "running", phases: [phase("build", facts.start, "2027-02-07", { run: 280 })] };
    const unavailable = [{ modality: "swim" as const, from: facts.start, until: facts.start }];
    const original = accepted(acceptCandidate(plan, context({ unavailable }, facts))).roadmap;
    const head = headOf(original);
    expect(head.skeleton.weeks.map((week) => week.minutes.run)).toEqual([160, 220, 280]);
    expect(head.warnings.some((line) => line.includes("run_ramp") && line.includes(facts.start))).toBe(true);
    // A legacy return could have been lower than its undated plan. Do not restore it silently.
    const legacy = structuredClone(original);
    const second = headOf(legacy).skeleton.weeks[1]!;
    second.minutes = { ...second.minutes, run: 110 };
    second.total = second.effort = 110;
    expect(headOf(legacy).plain.weeks[1]!.minutes.run).toBe(220);
    const next = patchRoadmap(legacy, { base: head.id, id: "next", at: "2027-01-25", facts: { ...facts, start: "2027-01-25", recent: [...facts.recent, { run: 160 }] }, unavailable: [] });
    if (!next.committed) throw new Error(next.reason);
    expect(headOf(next.roadmap).skeleton.weeks[0]!.minutes.run).toBe(110);
  });

  it("DC-K4: a partial stop neither cuts a future build nor silently restores a legacy reduction", () => {
    const facts: RoadmapFacts = { start: "2027-01-18", events: [{ date: "2027-02-14", kind: "run", priority: "B" }], recent: Array.from({ length: 12 }, () => ({ run: 150 })) };
    const plan = { id: "ease", phases: [phase("build", facts.start, "2027-01-24", { run: 150 }), phase("deload", "2027-01-25", "2027-01-31", { run: 110 }), phase("build", "2027-02-01", "2027-02-14", { run: 160 })] };
    for (const unavailable of [[], [{ from: "2027-02-01", until: "2027-02-02" }]]) {
      const original = accepted(acceptCandidate(plan, context({ unavailable }, facts))).roadmap;
      const next = patchRoadmap(original, { base: "r1", id: "return", at: "2027-01-25", facts: { ...facts, start: "2027-01-25", recent: [...facts.recent, { run: 0 }] }, unavailable });
      if (!next.committed) throw new Error(next.reason);
      expect(headOf(next.roadmap).skeleton.weeks.map((week) => week.minutes.run)).toEqual([110, 135, 160]);
      expect(headOf(next.roadmap).unavailable).toEqual(unavailable);
      const prior = headOf(original);
      prior.skeleton = structuredClone(prior.skeleton);
      const reduced = prior.skeleton.weeks[2]!;
      reduced.minutes.run = reduced.total = reduced.effort = 95;
      const legacy = patchRoadmap(original, { base: "r1", id: "carry", at: "2027-01-25", facts: headOf(next.roadmap).facts, unavailable });
      if (!legacy.committed) throw new Error(legacy.reason);
      expect(headOf(legacy.roadmap).skeleton.weeks[1]!.minutes.run).toBe(95);
      expect(prior.plain.weeks[2]!.minutes.run).toBe(135);
    }
  });
  type Written = { candidate: RoadmapCandidate; facts: RoadmapFacts };
  /** The weeks of a candidate with the athlete unable to do one kind of training for a stretch, over every start and a few lengths, and how many of those fail the checks when a rise fails from `riseFail`. */
  const refused = ({ candidate: written, facts }: Written, riseFail: number): number => {
    const plain = reconcileCandidate(written, facts).skeleton;
    let failing = 0;
    for (const modality of ["bike", "strength", "swim"] as const) {
      for (let from = 0; from < 14; from++) {
        for (const length of [3, 5, 7]) {
          const unavailable = [{ modality, from: addDaysISO(facts.start, from * 7), until: addDaysISO(facts.start, from * 7 + length * 7 - 1) }];
          const skeleton = withAbsences(plain, unavailable);
          if (riseFail === RISE_WARNS_ONLY) {
            const result = acceptCandidate(written, { at: facts.start, baseline: plain, facts, unavailable });
            if (!result.accepted) throw new Error(result.reasons.join("; "));
            expect(headOf(result.roadmap).skeleton.weeks).toEqual(skeleton.weeks);
          } else if (skeletonFindings(skeleton, facts.events, facts.recent, facts.start, { unavailable, riseFail, held: facts.held ?? {} }).some((finding) => finding.level === "fail")) failing++;
        }
      }
    }
    return failing;
  };
  const heldOut = (): Written => {
    count = 0;
    const start = "2027-01-18";
    const weekOf = (index: number) => addDaysISO(start, index * 7);
    const phases: PhaseIntent[] = [];
    for (let block = 0; block < 4; block++) {
      phases.push(phase("build", weekOf(block * 4), addDaysISO(weekOf(block * 4 + 2), 6), { strength: 60 + block * 5, run: 30 + block * 3, bike: 40 + block * 20 }, 60 + block * 25));
      phases.push(phase("deload", weekOf(block * 4 + 3), addDaysISO(weekOf(block * 4 + 3), 6), { strength: 40, run: 20, bike: 30 }, 50));
    }
    phases.push(phase("build", weekOf(16), addDaysISO(weekOf(17), 6), { strength: 80, run: 40, bike: 120 }, 160));
    phases.push(phase("taper", weekOf(18), addDaysISO(weekOf(18), 6), { strength: 55, run: 28, bike: 80 }, 110));
    phases.push(phase("taper", weekOf(19), addDaysISO(weekOf(19), 6), { strength: 40, run: 20, bike: 50 }, 70));
    phases.push(phase("taper", weekOf(20), "2027-06-12", { strength: 25, run: 12, bike: 15 }, 30));
    return { candidate: { id: "held-out-stop", phases }, facts: { start, events: [{ date: "2027-06-12", kind: "ride", priority: "A", name: "100 km", minutes: 330 }], recent: Array.from({ length: 12 }, () => ({ strength: 60, run: 30, bike: 30 })) } };
  };

  it("refuses no stop for a rise after it, whatever the stop and wherever it falls: the weeks after it are warned of and not held", () => {
    const main: Written = { candidate: candidate(), facts: FACTS };
    // Under the old bound some of these stops would give a week that fails; a rise only warns now.
    expect(refused(main, RAIL_RISE.fail)).toBeGreaterThan(0);
    expect(refused(main, RISE_WARNS_ONLY)).toBe(0);
    expect(refused(heldOut(), RISE_WARNS_ONLY)).toBe(0);
  });

  it("follows a told stop in a kept roadmap instead of refusing it for a rise months after it", () => {
    const original = accepted(acceptCandidate(candidate(), context())).roadmap;
    const head = headOf(original);
    const told = patchRoadmap(original, { id: "told-stop", base: head.id, at: "2026-11-24", facts: FACTS, unavailable: [{ modality: "bike", from: "2026-12-14", until: "2027-01-17" }] });
    expect(told).toMatchObject({ committed: true });
    if (!told.committed) return;
    expect(headOf(told.roadmap).skeleton.weeks.filter((week) => week.weekStart >= "2026-12-14" && week.weekStart <= "2027-01-11").every((week) => week.minutes.bike === 0)).toBe(true);
  });
});

describe("changing a roadmap the coach proposed, for a reason the athlete gave", () => {
  const brief = (extra: Partial<Parameters<typeof roadmapBrief>[0]> = {}) => roadmapBrief({ today: "2026-11-24", facts: FACTS, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: 271, ...extra });
  type Revising = { current: Record<string, unknown>[]; lived?: unknown; athleteSaid?: string; coachSuggested?: string; yourEarlierTradeoffs?: string[] };
  const roadmapOf = (value: ReturnType<typeof roadmapBrief>) => (value.training as { roadmap: { revising?: Revising } }).roadmap;
  const head = () => headOf(accepted(acceptCandidate(candidate(), context())).roadmap);
  const lived = { asOf: "2026-12-06", plannedTotal: 100, livedTotal: 60, weeks: [{ weekStart: "2026-11-30", kind: "build", planned: { strength: 50, bike: 50, run: 0, hyrox: 0, swim: 0, mobility: 0 }, lived: { strength: 60, bike: 0, run: 0, hyrox: 0, swim: 0, mobility: 0 }, plannedTotal: 100, livedTotal: 60 }] };

  it("writes a revision as the phases it changes: the rest stay as they were, the changes stand in for whole phases, and what does not tile is refused", () => {
    const current = candidate().phases;
    const target = { strength: 70, run: 30, hyrox: 30, swim: 40, bike: 20 };
    const change = (id: string, from: string, until: string, role: PhaseIntent["role"] = "build"): PhaseIntent => ({ id, role, from, until, objective: "changed", targets: target, longestSwimMetres: target.swim! * 25, basis: "derived" });
    const errors = (changes: PhaseIntent[]) => { const result = overwritePhases(current, changes); return "errors" in result ? result.errors.join(" ") : ""; };
    // One phase replaced: every other phase is the phase it was, number for number.
    const one = written(current, [change("n1", "2026-12-14", "2026-12-20")]);
    expect(one).toHaveLength(current.length);
    expect(one.filter((entry) => entry.id !== "n1")).toEqual(current.filter((entry) => entry.id !== "p2"));
    expect(one.find((entry) => entry.id === "n1")).toMatchObject({ role: "build", objective: "changed" });
    expect(checkCandidate({ id: "x", phases: one }, FACTS)).toEqual([]);
    // A phase of three weeks written as two phases, and several phases written as one, stand in for the phases they cover; an id the coach reused is made unique.
    const split = current.find((entry) => entry.from === "2027-01-11")!;
    const two = written(current, [change("n2", "2027-01-11", "2027-01-17", "build"), change("n3", "2027-01-18", "2027-01-31", "deload")]);
    expect(two.filter((entry) => entry.from >= "2027-01-11" && entry.until <= "2027-01-31").map((entry) => [entry.from, entry.until])).toEqual([["2027-01-11", "2027-01-17"], ["2027-01-18", "2027-01-31"]]);
    expect(checkCandidate({ id: "x", phases: two }, FACTS)).toEqual([]);
    expect(split.until).toBe("2027-01-31");
    const several = written(current, [change("p1", "2026-12-21", "2027-01-31")]);
    expect(several.map((entry) => entry.from)).toEqual(current.filter((entry) => entry.until < "2026-12-21" || entry.from > "2027-01-31").map((entry) => entry.from).concat("2026-12-21").sort());
    expect(several.find((entry) => entry.id === "p1")).toEqual(current[0]);
    expect(new Set(several.map((entry) => entry.id)).size).toBe(several.length);
    expect(checkCandidate({ id: "x", phases: several }, FACTS)).toEqual([]);
    // No change is the roadmap as it is.
    expect(written(current, [])).toEqual(current);
    // A change that starts or ends inside a phase would cut it short and make its weeks climb faster to the same target: it is refused, and says to write the whole phase.
    expect(errors([change("n4", "2027-01-18", "2027-01-24")])).toMatch(/does not start where a phase starts.*does not end where a phase ends/);
    expect(errors([change("n5", "2027-01-11", "2027-01-24")])).toMatch(/does not end where a phase ends/);
    // One that runs past the last event, or overlaps another, is a plan that does not tile and is refused by the check every candidate passes.
    expect(errors([change("n6", "2027-06-28", "2027-07-18")])).toMatch(/does not end where a phase ends/);
    expect(checkCandidate({ id: "x", phases: written(current, [change("n7", "2026-12-14", "2026-12-27"), change("n8", "2026-12-21", "2027-01-10")]) }, FACTS).join(" ")).toMatch(/does not follow/);
    // A change inside another is judged by the dates the two cover together, and the overlap is what the check refuses.
    expect(errors([change("n9", "2026-12-21", "2027-01-10"), change("n10", "2026-12-28", "2027-01-03")])).toBe("");
    expect(checkCandidate({ id: "x", phases: written(current, [change("n9", "2026-12-21", "2027-01-10"), change("n10", "2026-12-28", "2027-01-03")]) }, FACTS).join(" ")).toMatch(/does not follow/);
  });
  it("lets the plan end on a new last event when the athlete's events changed: a change may start after the old end and end on the new one, and the phases past it are dropped", () => {
    const current = candidate().phases;
    const target = { strength: 70, run: 30, hyrox: 30, swim: 40, bike: 20 };
    const change = (id: string, from: string, until: string, role: PhaseIntent["role"] = "build"): PhaseIntent => ({ id, role, from, until, objective: "changed", targets: target, longestSwimMetres: target.swim! * 25, basis: "derived" });
    const result = (changes: PhaseIntent[], end?: string) => overwritePhases(current, changes, end ? { end } : {});
    const ids = (value: ReturnType<typeof overwritePhases>) => ("phases" in value ? value.phases.map((entry) => entry.id) : value.errors);
    // A later last event: the change starts the day after the old end and ends on the new one, which only a plan that says it now ends there allows.
    const later = [change("x1", "2027-07-10", "2027-07-18"), change("x2", "2027-07-19", "2027-08-01", "taper")];
    expect(ids(result(later))).toEqual([expect.stringMatching(/does not start where a phase starts/), expect.stringMatching(/does not end where a phase ends/)]);
    expect(ids(result(later, "2027-08-01"))).toEqual([...current.map((entry) => entry.id), "x1", "x2"]);
    // An earlier one: the change ends on it inside a phase, takes that phase's place, and the phases after it are gone.
    const inside = current.find((entry) => entry.from <= "2027-04-16" && "2027-04-16" <= entry.until)!;
    const earlier = result([change("y1", inside.from, "2027-04-16", "taper")], "2027-04-16");
    expect("phases" in earlier && earlier.phases.map((entry) => entry.id)).toEqual([...current.filter((entry) => entry.until < inside.from).map((entry) => entry.id), "y1"]);
    expect("phases" in earlier && earlier.phases.at(-1)!.until).toBe("2027-04-16");
    expect(checkCandidate({ id: "x", phases: "phases" in earlier ? earlier.phases : [] }, { ...FACTS, events: EVENTS.filter((event) => event.date <= "2027-04-16") })).toEqual([]);
    // Phases past the new end that no change covers are dropped too, and one that starts or ends elsewhere is still refused.
    const kept = result([change("y2", current[0]!.from, current[0]!.until)], "2027-04-16");
    expect("phases" in kept && kept.phases.every((entry) => entry.from <= "2027-04-16")).toBe(true);
    expect(ids(result([change("y3", "2027-07-12", "2027-08-01")], "2027-08-01")).join(" ")).toMatch(/does not start where a phase starts/);
    expect(ids(result([change("y4", "2027-07-10", "2027-07-31")], "2027-08-01")).join(" ")).toMatch(/does not end where a phase ends/);
  });
  it("keeps only the phases still to come from the start, the one under way continuing from it", () => {
    const phases = head().intents;
    const ahead = phasesFrom(phases, "2026-12-21");
    expect(ahead[0]).toMatchObject({ role: "recovery", from: "2026-12-21" });
    expect(ahead.every((entry) => entry.until >= "2026-12-21")).toBe(true);
    const underway = phasesFrom(phases, "2026-12-16");
    expect(underway[0]).toMatchObject({ role: "taper", from: "2026-12-16", until: "2026-12-20" });
    expect(phasesFrom(phases, "2026-11-30")).toEqual(phases);
  });

  it("tells the coach the phases it wrote that are still to come, what the athlete did against them and what was said, and nothing of it when no change is asked for", () => {
    const current = phasesFrom(head().intents, "2026-12-21");
    const revising = roadmapOf(brief({ revising: { current, lived, because: { athleteSaid: "Yes, trade lifting for HYROX.", coachSuggested: "Trade some lifting for station work." }, earlierTradeoffs: ["Kept the taper."] } })).revising!;
    expect(revising.current).toHaveLength(current.length);
    expect(revising.current[0]).toMatchObject({ role: "recovery", from: "2026-12-21", basis: "assumed" });
    expect(revising.lived).toEqual([{ weekStart: "2026-11-30", kind: "build", planned: { strength: 50, bike: 50 }, did: { strength: 60 }, plannedTotal: 100, didTotal: 60 }]);
    expect(revising).toMatchObject({ athleteSaid: "Yes, trade lifting for HYROX.", coachSuggested: "Trade some lifting for station work.", yourEarlierTradeoffs: ["Kept the taper."] });
    expect(roadmapOf(brief({ revising: { current, lived: null, earlierTradeoffs: [] } })).revising!).not.toHaveProperty("yourEarlierTradeoffs");
    expect(roadmapOf(brief())).not.toHaveProperty("revising");
    expect(roadmapOf(brief({ revising: { current, lived: null } })).revising!).not.toHaveProperty("lived");
    // No week of the plan has gone by yet: there is nothing it did to show.
    expect(roadmapOf(brief({ revising: { current, lived: { ...lived, weeks: [] } } })).revising!).not.toHaveProperty("lived");
    for (const key of Object.keys(revising)) expect(ROADMAP_SYSTEM, key).toContain(key);
  });

  it("keeps the words that asked for a revision with it, and nothing for one nobody asked for", () => {
    const first = accepted(acceptCandidate(candidate(), context())).roadmap;
    const proposal = { ...candidate(), id: "c-because" };
    const asked = reviseRoadmap(first, { id: "c-because", base: "r1", at: "2026-11-26", facts: FACTS, unavailable: [], candidate: proposal, because: { athleteSaid: "Yes, do that." } });
    if (!asked.committed) throw new Error(asked.detail.join("; "));
    expect(headOf(asked.roadmap).because).toEqual({ athleteSaid: "Yes, do that." });
    expect(asked.roadmap.revisions[0]).not.toHaveProperty("because");
    const plain = reviseRoadmap(first, { id: "c-plain", base: "r1", at: "2026-11-26", facts: FACTS, unavailable: [], candidate: proposal, because: {} });
    if (!plain.committed) throw new Error(plain.detail.join("; "));
    expect(headOf(plain.roadmap)).not.toHaveProperty("because");
  });

  it("says what a revision changed against the one it replaces, from its start on, in what is measured of the two", () => {
    const first = accepted(acceptCandidate(candidate(), context())).roadmap;
    const before = headOf(first);
    expect(describeRevision(before, before)).toContain("The busiest week of every modality is the same.");
    expect(describeRevision(before, before).find((line) => /weeks differ/.test(line))).toBe(`0 of ${before.skeleton.weeks.length} weeks differ in some modality.`);
    const swapped = { ...before, skeleton: { ...before.skeleton, weeks: before.skeleton.weeks.map((week) => ({ ...week, minutes: { ...week.minutes, swim: week.minutes.swim + 5, hyrox: week.minutes.hyrox + 20 }, total: week.total + 25, longRide: week.longRide !== undefined ? week.longRide + 10 : undefined })) } };
    const lines = describeRevision(before, swapped);
    expect(lines[0]).toMatch(/HYROX \d+ to \d+, Swimming \d+ to \d+/);
    expect(lines.some((line) => /^The longest ride goes from \d+ to \d+ min\.$/.test(line))).toBe(true);
    expect(lines.find((line) => /weeks differ/.test(line))).toBe(`${before.skeleton.weeks.length} of ${before.skeleton.weeks.length} weeks differ in some modality.`);
    expect(lines.filter((line) => line.startsWith("Week of"))).toHaveLength(4);
    expect(lines.find((line) => line.startsWith("Week of"))).toMatch(/min before, \d+ now\.$/);
    expect(describeRevision(before, { ...swapped, facts: { ...swapped.facts, start: "2027-01-04" } }).find((line) => /weeks differ/.test(line))).toBe(`${before.skeleton.weeks.filter((week) => week.weekStart >= "2027-01-04").length} of ${before.skeleton.weeks.filter((week) => week.weekStart >= "2027-01-04").length} weeks differ in some modality.`);
  });
});