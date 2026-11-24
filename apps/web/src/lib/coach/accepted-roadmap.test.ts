import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { acceptCandidate, headOf, patchAbsence, startFromCandidateOrBaseline, type AcceptContext } from "./accepted-roadmap";
import type { TrainingEvent } from "./events";
import type { Unavailable } from "./limits";
import { RECOVERY_MAX_SHARE, TAPER_MAX_SHARE } from "./plan-audit";
import { DELOAD_MAX_SHARE, MODALITIES } from "./progression-eval";
import { buildSkeleton } from "./progression-skeleton";
import { parseCandidateReply, ROADMAP_SYSTEM, roadmapBrief, withRoadmapPlan } from "./roadmap-ask";
import { SKELETON_RULES } from "./coach-prompts";
import { checkSkeleton, withSkeleton } from "./skeleton-plan";
import { checkCandidate, reconcileCandidate, type PhaseIntent, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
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
  ({ id: `p${++count}`, role, from, until, objective, targets, ...(longRide !== undefined ? { longRide } : {}), basis: "assumed" });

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
    expect(first.warnings).toEqual(skeletonFindings(first.skeleton, EVENTS, RECENT, FACTS.start).map((finding) => `${finding.source}/${finding.code}: ${finding.detail}`));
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

  it("does not let a proposal climb faster than the athlete's weeks allow, however high it asks", () => {
    const eager = candidate();
    eager.phases = eager.phases.map((entry) => (entry.role === "build" ? { ...entry, targets: Object.fromEntries(Object.entries(entry.targets).map(([key, value]) => [key, value! * 4])) } : entry));
    const { roadmap } = accepted(acceptCandidate(eager, context()));
    const { skeleton, reconciled } = headOf(roadmap);
    expect(skeletonFindings(skeleton, EVENTS, RECENT, FACTS.start).filter((finding) => finding.source === "progression" && /ramp|acute/.test(finding.code))).toEqual([]);
    expect(reconciled.filter((entry) => entry.because === "ramp").length).toBeGreaterThan(5);
  });
});

describe("a candidate that is not a plan is refused whole, and what it says of itself is not read", () => {
  it("refuses one that leaves a gap, ends early, misses an event's week or has no taper there, with the reasons", () => {
    const gap = candidate();
    gap.phases.splice(2, 1);
    expect(checkCandidate(gap, FACTS).join(" ")).toMatch(/does not follow/);
    const early = candidate();
    early.phases.pop();
    expect(checkCandidate(early, FACTS).join(" ")).toMatch(/The plan ends 2027-07-09/);
    const noTaper = candidate();
    noTaper.phases[1] = { ...noTaper.phases[1]!, role: "build" };
    expect(checkCandidate(noTaper, FACTS).join(" ")).toMatch(/which is not a taper/);
    const refused = acceptCandidate(noTaper, context());
    expect(refused.accepted).toBe(false);
    expect(checkCandidate({ id: "x", phases: [{ id: "p", role: "build", from: "2026-11-30", until: "2026-12-06", objective: "", targets: { strength: -5 }, basis: "hunch" }] }, FACTS).join(" ")).toMatch(/does not say what it is for/);
    expect(checkCandidate({ id: "x", phases: [] }, FACTS)).toEqual(["The candidate has no phases."]);
  });

  it("refuses one whose weeks fail a check the planner's own weeks must pass, and the reason it gives for itself changes nothing", () => {
    const flatEnd = (objective: string) => {
      const plan = candidate();
      // The last two weeks the same size: the event week is not lighter than the week before it.
      plan.phases = plan.phases.map((entry, index) => (index >= plan.phases.length - 2 ? { ...entry, objective, targets: { strength: 25, run: 15, hyrox: 10, swim: 0, bike: 20 } } : entry));
      return acceptCandidate(plan, context());
    };
    const plain = flatEnd("taper");
    const argued = flatEnd("The athlete is fitter than any taper assumes; keeping the week as it is is the better call, and resting now would cost more than it gives.");
    expect(plain.accepted).toBe(false);
    if (!plain.accepted) expect(plain.reasons.join(" ")).toMatch(/race_week_not_reduced/);
    expect(argued).toEqual(plain);
  });

  it("holds an easier week to no more than the week before it, says so, and so refuses a taper proposed as heavy as the building", () => {
    const heavy = candidate();
    heavy.phases = heavy.phases.map((entry) => (entry.role === "taper" ? { ...entry, targets: { strength: 999, run: 999, hyrox: 999, swim: 999, bike: 999 } } : entry));
    expect(reconcileCandidate(heavy, FACTS).reconciled.filter((entry) => entry.because === "easier").length).toBeGreaterThan(0);
    const refused = acceptCandidate(heavy, context());
    expect(refused.accepted).toBe(false);
    if (!refused.accepted) expect(refused.reasons.join(" ")).toMatch(/audit\/no_taper/);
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

  it("takes dates they cannot train as revision two, with its parent and cause, the first untouched and the drift counted by code", () => {
    const first = start();
    const before = structuredClone(first);
    const patched = patchAbsence(first, { id: "tell-1", base: "r1", at: "2026-11-25", unavailable: swimAway }, { facts: FACTS });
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
  });

  it("commits one told twice once, refuses one made against an older revision, and adds the drift of each", () => {
    const first = start();
    const once = patchAbsence(first, { id: "tell-1", base: "r1", at: "2026-11-25", unavailable: swimAway }, { facts: FACTS });
    if (!once.committed) throw new Error("not committed");
    const again = patchAbsence(once.roadmap, { id: "tell-1", base: "r1", at: "2026-11-26", unavailable: swimAway }, { facts: FACTS });
    expect(again).toMatchObject({ committed: true, duplicate: true });
    expect(again.committed && again.roadmap).toEqual(once.roadmap);
    expect(patchAbsence(once.roadmap, { id: "tell-2", base: "r1", at: "2026-11-27", unavailable: trip }, { facts: FACTS })).toMatchObject({ committed: false, reason: "stale" });
    const twice = patchAbsence(once.roadmap, { id: "tell-2", base: "r2", at: "2026-11-27", unavailable: trip }, { facts: FACTS });
    if (!twice.committed) throw new Error("not committed");
    const [, one, two] = twice.roadmap.revisions;
    expect(two!.unavailable).toEqual([...swimAway, ...trip]);
    expect(MODALITIES.every((key) => two!.drift[key] <= one!.drift[key])).toBe(true);
    expect(two!.drift.strength).toBeLessThan(one!.drift.strength);
  });

  it("is plain data: saved and read back it is the same roadmap, and a change made to it is the same revision", () => {
    const first = start();
    const restored = JSON.parse(JSON.stringify(first)) as typeof first;
    expect(restored).toEqual(first);
    const patch = { id: "tell-1", base: "r1", at: "2026-11-25", unavailable: swimAway };
    expect(patchAbsence(restored, patch, { facts: FACTS })).toEqual(patchAbsence(first, patch, { facts: FACTS }));
  });
});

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
    expect(skeletonFindings(skeleton, events, recent, start, { statedWeeklyMinutes: 330 }).filter((finding) => finding.level === "fail")).toEqual([]);
    expect(checkCandidate({ ...plan, phases: plan.phases.slice(0, -1) }, facts).join(" ")).toMatch(/The plan ends/);
  });
});

describe("asking the coach for a roadmap, and reading what it answers", () => {
  const brief = (extra: Partial<Parameters<typeof roadmapBrief>[0]> = {}) => roadmapBrief({ today: "2026-11-24", facts: FACTS, weeklyTime: { minutes: 480, stated: false, bestFourWeeksInARowMinutes: 428 }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: 271, ...extra });
  const roadmapOf = (value: ReturnType<typeof roadmapBrief>) => (value.training as { roadmap: Record<string, unknown> }).roadmap;

  it("names no sport, event or program in what it asks, and says what is measured, stated and assumed", () => {
    expect(ROADMAP_SYSTEM).not.toMatch(/marathon|triathlon|runna|strava|crossfit|ironman/i);
    // What it says an easier phase has to be is what the checks hold it to, read from them.
    for (const share of [DELOAD_MAX_SHARE, TAPER_MAX_SHARE, RECOVERY_MAX_SHARE]) expect(ROADMAP_SYSTEM).toContain(`${Math.round(share * 100)}%`);
    const asked = roadmapOf(brief());
    expect(asked).toMatchObject({ start: "2026-11-30", lastEvent: "2027-07-09", weeks: 32, weeklyTime: { minutes: 480, basis: "assumed", bestFourWeeksInARowMinutes: 428 }, held: { basis: "stated" }, longestSessionMinutes: { bike: 240, basis: "stated" }, athleteLongestRideMinutes: { minutes: 271, basis: "measured" } });
    expect(asked["recentWeeksMinutes"]).toMatchObject({ basis: "measured" });
    expect(roadmapOf(brief({ weeklyTime: { minutes: 360, stated: true } }))["weeklyTime"]).toEqual({ minutes: 360, basis: "stated" });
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
    expect(Object.keys(training.roadmap.phases[0]!).sort()).toEqual(["from", "objective", "role", "until"]);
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