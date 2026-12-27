import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { planningChecks, strengthFit } from "./planning-checks";
import { planningWindow } from "./planning-horizon";
import { buildBalance, buildDistribution, buildLosses, seasonAccount } from "./season-account";
import { reconcileCandidate } from "./roadmap-candidate";
import { losesPreparation, needsCorrection, prescriptionReview } from "./prescription-review";
import { raw, roadmap } from "./reply-fixtures";
import { swimPlanRows } from "./swim-plan-fixtures";
import { weeklyNoteBrief } from "./weekly-note";
import { pendingPreview } from "./page-model";
import { coachLabels } from "./labels";
import { previewViewOf } from "./reply-view";
import { savedComparisons, seasonSummary } from "./proposal-summary";
import { allocationLead, seasonPreview } from "./season-proposal";
import { decisionWarning } from "./coach-decisions";
import { addDaysToYmd } from "../dates";

const head = headOf(roadmap.roadmap);
const weeks = head.skeleton.weeks;

describe("rolling planning decisions", () => {
  const cycling = (rides: number[], minutes: number[]) => {
    const revision = structuredClone(head);
    revision.facts.events = [{ kind: "ride", priority: "A", date: weeks[rides.length]!.weekStart }];
    revision.skeleton.weeks = rides.map((longRide, index) => ({
      ...weeks[index]!, kind: "build", race: false, longRide,
      minutes: { ...weeks[index]!.minutes, bike: minutes[index]! },
      total: weeks[index]!.total - weeks[index]!.minutes.bike + minutes[index]!,
    }));
    return revision;
  };

  it("DC-R3/DC-K4: losing an intermediate ride exposes a larger step with the same totals, peaks and final ride", () => {
    const minutes = [150, 150, 150, 150, 200];
    const before = cycling([60, 90, 120, 140, 160], minutes);
    const after = cycling([60, 75, 145, 130, 160], minutes);
    const frozen = structuredClone(after);
    const review = prescriptionReview(before, after);
    expect(needsCorrection(review)).toBe(true);
    expect(review?.brittle).toMatchObject([{ modality: "bike", accepted: {
      oneBuildLost: { tested: 5, largestRise: { rise: 60 } },
    } }]);
    const expected = { tested: 5, measure: "long ride minutes", largestRise: {
      lostWeek: weeks[1]!.weekStart, lost: 75, rise: 85, weeksApart: 2, remainingMinutes: 650, laterBuilds: 3,
      previous: { week: weeks[0]!.weekStart, value: 60, supportMinutes: 90 },
      next: { week: weeks[2]!.weekStart, value: 145, supportMinutes: 5 },
      remainingSupportMinutes: 155,
    } };
    expect(review?.buildDistribution[0]).toMatchObject({ peakMinutes: 200, longestRide: { minutes: 160, supportMinutes: 40 },
      oneBuildLost: expected });
    const brief = weeklyNoteBrief({ before, head: after, lived: { asOf: addDaysToYmd(after.facts.start, -1), weeks: [], plannedTotal: 0, livedTotal: 0 } });
    expect(brief.training).toMatchObject({ weekly: { season: { buildDistribution: [{ oneBuildLost: expected }] } } });
    expect(needsCorrection(prescriptionReview(after, after))).toBe(false);
    expect(needsCorrection(prescriptionReview(after, before))).toBe(false);
    expect(needsCorrection(prescriptionReview(before, after, { strategy: false }))).toBe(false);
    expect(after).toEqual(frozen);
  });

  it("DC-R3: notice a wider gap or dependence on supporting rides without requiring a higher peak", () => {
    const minutes = [90, 90, 90, 90, 90];
    const compare = (a: number[], b: number[]) => prescriptionReview(cycling(a, minutes), cycling(b, minutes));
    const spacing = compare([0, 90, 90, 90, 90], [90, 90, 0, 90, 90]);
    expect(spacing?.brittle?.[0]?.accepted?.oneBuildLost.widestGap?.weeksApart).toBe(2);
    expect(spacing?.buildDistribution[0]?.oneBuildLost.widestGap).toMatchObject({
      weeksApart: 3, rise: 0, laterBuilds: 3, laterAllocated: 3, laterKeySessions: 2,
    });
    const support = compare([60, 60, 60, 60, 90], [80, 20, 80, 60, 90]);
    expect(support?.brittle?.[0]?.accepted?.oneBuildLost.leastSupport?.remainingMinutes).toBe(90);
    expect(support?.buildDistribution[0]?.oneBuildLost.leastSupport).toEqual({ lostWeek: weeks[1]!.weekStart, remainingMinutes: 50 });
  });

  it("DC-R3: each loss removes only that build, including the ends, a support-only week and an unallocated opportunity", () => {
    const builds = [45, 0, 80, 0, 110, 90].map((longRide, i) => ({
      ...weeks[i]!, longRide, minutes: { ...weeks[i]!.minutes, bike: [75, 40, 120, 0, 135, 150][i]! },
    }));
    const { losses } = buildLosses(builds, "bike");
    expect(losses.map((loss) => loss.lostWeek)).toEqual(builds.map((week) => week.weekStart));
    for (const [i, loss] of losses.entries()) {
      const kept = builds.filter((_, index) => index !== i);
      const later = kept.filter((week) => week.weekStart > loss.lostWeek);
      const previous = kept.findLast((week) => week.weekStart < loss.lostWeek && week.longRide);
      const next = later.find((week) => week.longRide);
      expect(loss).toMatchObject({
        remainingMinutes: kept.reduce((sum, week) => sum + week.minutes.bike, 0),
        remainingSupportMinutes: kept.reduce((sum, week) => sum + week.minutes.bike - week.longRide, 0),
        laterBuilds: later.length, laterAllocated: later.filter((week) => week.minutes.bike).length,
        laterKeySessions: later.filter((week) => week.longRide).length,
      });
      expect(loss.previous?.week).toBe(previous?.weekStart);
      expect(loss.next?.week).toBe(next?.weekStart);
    }
    expect(losses.map((loss) => loss.rise)).toEqual([undefined, undefined, 65, undefined, 10, undefined]);
    expect(losses[2]?.weeksApart).toBe(4);
    const unknown = buildLosses(builds.map((week, i) => i === 1 ? { ...week, longRide: undefined } : week), "bike");
    expect(unknown.losses[2]?.rise).toBeUndefined();
    expect(unknown.losses[2]?.remainingSupportMinutes).toBeUndefined();
  });

  it("held out (DC-R3): compare swim steps across a race using the prior phase, actual available Mondays and each leg's own window", () => {
    const date = (i: number) => weeks[i]!.weekStart;
    const tri = { kind: "triathlon", date: date(10), priority: "A", from: date(1) } as const;
    const race = { kind: "ride", date: date(3), priority: "B" } as const;
    const facts = { start: date(0), recent: [{ swim: 45, run: 60, bike: 100 }], events: [tri, race],
      swimming: { poolMetres: 25 }, focus: { bike: "maintain" as const }, focusUntil: { bike: date(1) } };
    const phase = { id: "base", role: "build" as const, objective: "Develop endurance.", basis: "assumed" as const,
      from: date(0), until: addDaysToYmd(date(1), -1), longestSwimMetres: 400, targets: facts.recent[0]! };
    const choice = { modality: "swim" as const, timing: "weekly" as const, minimum: 0,
      why: "Limited access.", expected: "Hold.", review: "Recheck access." };
    const phases = [phase, { ...phase, id: "later", from: date(1), until: addDaysToYmd(date(10), -1),
      longestSwimMetres: 1300, commitments: [
        { ...choice, metric: "pause" as const, from: date(1), until: addDaysToYmd(date(1), 6) },
        { ...choice, metric: "optional" as const, from: date(6), until: addDaysToYmd(date(6), 6) },
      ] }];
    const { skeleton } = reconcileCandidate({ id: "mixed", phases }, facts);
    skeleton.weeks[8]!.kind = "recovery";
    const closed = [{ modality: "swim" as const, from: date(5), until: addDaysToYmd(date(5), 6) },
      { modality: "swim" as const, from: date(7), until: addDaysToYmd(date(7), 5) }];
    const legs = buildDistribution(skeleton, facts, phases, closed);
    expect(legs.filter((leg) => "event" in leg && leg.event === tri.date)).toMatchObject([
      { modality: "swim", oneBuildLost: { tested: 4, measure: "longest swim metres",
        largestRise: { lostWeek: date(4), lost: 800, previous: { week: date(2), value: 600 },
          next: { week: date(7), value: 1100 }, rise: 500, weeksApart: 5, laterBuilds: 2, laterAllocated: 2 } } },
      { modality: "bike", oneBuildLost: { tested: 6 } },
      { modality: "run", oneBuildLost: { tested: 7, measure: "weekly minutes", widestGap: { weeksApart: 3 } } },
    ]);
    expect(buildDistribution(skeleton, { ...facts, events: [race, tri] }, phases, closed)
      .find((leg) => leg.modality === "swim")).toEqual(legs.find((leg) => leg.modality === "swim"));
    expect(buildDistribution(skeleton, { ...facts, events: [{ ...tri, date: date(3) }, { ...race, date: date(10) }] }, phases, closed)
      .find((leg) => leg.modality === "swim")).toMatchObject({ oneBuildLost: { tested: 1,
        lastBuild: { lostWeek: date(2), remainingMinutes: 0, laterBuilds: 0 } } });
  });

  it("DC-K4: compare a capped ride with the highest explicit weekly ask, not the lower phase endpoint", () => {
    const phase = { ...head.intents[0]!, from: weeks[0]!.weekStart, until: addDaysToYmd(weeks[3]!.weekStart, -1),
      longRide: 90, keySessions: { longRide: [null, 150, 90] } };
    const revision = { ...head, intents: [phase], skeleton: { ...head.skeleton, weeks: [80, 120, 90].map((longRide, i) =>
      ({ ...weeks[i]!, longRide, minutes: { ...weeks[i]!.minutes, bike: 180 } })) } };
    const account = seasonAccount({ ...revision, reconciled: [{ weekStart: weeks[1]!.weekStart,
      modality: "bike", of: "long ride", proposed: 150, used: 120, because: "session limit" }] });
    expect(account.longRide).toEqual({ week: weeks[1]!.weekStart, asked: 150, reaches: 120, because: "session limit" });
  });

  it("DC-K4: same peak and total, but losing one build now removes the only week at the estimate", () => {
    const plan = (bike: number[]) => {
      const revision = structuredClone(head);
      const race = weeks[2]!.weekStart;
      const ride = weeks[6]!.weekStart;
      revision.facts.maxWeeklyMinutes = 355;
      revision.facts.events = [{ kind: "run", priority: "A", date: race },
        { kind: "ride", priority: "B", date: ride }, { kind: "triathlon", name: "All three", priority: "B",
          goal: true, horizon: true, date: "2026-12-01" }];
      revision.doses = [{ event: ride, modality: "bike", minimum: { peakWeekMinutes: 140 }, recommended: {},
        basis: "assumed", why: "Allow time for supporting rides." }];
      revision.skeleton.weeks = bike.map((minutes, i) => ({
        ...weeks[i]!, kind: i === 3 ? "recovery" : "build", race: i === 2,
        minutes: { strength: 0, mobility: 0, hyrox: 0, bike: minutes, run: 300 - minutes, swim: 40 }, total: 340,
        longRide: i === 5 ? 150 : Math.min(minutes, 80),
      }));
      return revision;
    };
    const accepted = plan([150, 50, 250, 220, 40, 160]);
    const brittle = plan([50, 80, 250, 220, 110, 160]);
    const before = structuredClone(accepted);
    expect(needsCorrection(prescriptionReview(accepted, accepted))).toBe(false);
    const review = prescriptionReview(accepted, brittle);
    expect(needsCorrection(review)).toBe(true);
    expect(review?.initialGaps).toBeUndefined();
    expect(review?.newGaps).toEqual([]);
    const leg = review?.buildDistribution.find((row) => "event" in row && row.event === weeks[6]!.weekStart);
    expect(leg).toMatchObject({
      earlier: { weeks: 2, minutes: 130 }, later: { weeks: 2, minutes: 270 },
      sameTotalEvenSplit: { shiftToEarlierMinutes: 70, minimumMinutesDisplacedAtStatedLimit: 40 }, peakMinutes: 160,
      withoutBusiestBuild: { lostWeek: weeks[5]!.weekStart, remainingMinutes: 240, peakMinutes: 110 },
      longestRide: { minutes: 150, supportMinutes: 10, longestRemainingIfLost: 80, sameWeekMinutes: { run: 140, swim: 40 } },
      estimate: { basis: "assumed", peakWeekMinutes: 140 },
    });
    expect(review?.brittle).toContainEqual(expect.objectContaining({
      modality: "bike", accepted: expect.objectContaining({ peakMinutes: 160, earlier: { weeks: 2, minutes: 200 },
        withoutBusiestBuild: { lostWeek: weeks[5]!.weekStart, remainingMinutes: 240, peakMinutes: 150 } }),
    }));
    expect(review?.buildDistribution.filter((row) => "ongoing" in row).map((row) => row.modality)).toEqual(["swim", "bike", "run"]);
    const simultaneous = review?.buildDistribution.find((row) => "ongoing" in row && row.modality === "run");
    expect(simultaneous).toMatchObject({ earlier: { minutes: 470 }, later: { minutes: 330 } });
    expect(accepted).toEqual(before);
  });

  it("held out: an isolated swim before a later race is visible without a dose; a stated pause, closure or outside plan is not a lost opportunity", () => {
    const plan = structuredClone(head);
    const from = weeks[1]!.weekStart;
    const until = weeks[4]!.weekStart;
    plan.facts.events = [{ kind: "swim", goal: true, from, priority: "A", date: until }];
    plan.skeleton.weeks = [400, 55, 50, 55, 300].map((swim, i) => ({ ...weeks[i]!, kind: "build", race: false,
      minutes: { ...weeks[i]!.minutes, swim } }));
    const next = structuredClone(plan);
    next.skeleton.weeks[1]!.minutes.swim = next.skeleton.weeks[2]!.minutes.swim = 0;
    const project = () => buildDistribution(next.skeleton, next.facts, next.intents, next.unavailable);
    expect(project()).toMatchObject([{ allocatedBuilds: 1, peakMinutes: 55, withoutBusiestBuild: { remainingMinutes: 0 } }]);
    expect(prescriptionReview(plan, next)?.brittle).toHaveLength(1);
    next.facts.focus = { swim: "pause" };
    next.facts.focusUntil = { swim: weeks[1]!.weekStart };
    next.unavailable = [{ modality: "swim", from: weeks[2]!.weekStart, until: addDaysToYmd(weeks[2]!.weekStart, 6) }];
    expect(project()).toMatchObject([{ earlier: { weeks: 0 }, later: { weeks: 1 } }]);
    expect(prescriptionReview(plan, next)?.brittle).toBeUndefined();
    next.facts.externalPrograms = [{ modality: "swim", basis: "stated" }];
    expect(project()).toEqual([]);
  });

  it("DC-K4: a ride loses its supporting work even though both peaks and total riding time stay unchanged", () => {
    const first = structuredClone(head);
    first.facts.events = [{ kind: "ride", priority: "A", date: weeks[3]!.weekStart }];
    first.skeleton.weeks = [190, 150, 120].map((bike, index) => ({ ...weeks[index]!, kind: "build", race: false,
      minutes: { ...weeks[index]!.minutes, bike }, longRide: [100, 120, 90][index] }));
    const changed = structuredClone(first);
    changed.skeleton.weeks[1]!.minutes.bike = 120;
    changed.skeleton.weeks[2]!.minutes.bike = 150;
    const review = prescriptionReview(first, changed);
    expect(needsCorrection(review)).toBe(true);
    expect(review?.buildDistribution[0]).toMatchObject({ peakMinutes: 190,
      longestRide: { minutes: 120, supportMinutes: 0, longestRemainingIfLost: 100 },
      withoutBusiestBuild: { lostWeek: weeks[0]!.weekStart, peakMinutes: 150 } });
    expect(review?.brittle?.[0]?.accepted?.longestRide?.supportMinutes).toBe(30);
    expect(needsCorrection(prescriptionReview(changed, changed))).toBe(false);
    expect(needsCorrection(prescriptionReview(first, changed, { strategy: false }))).toBe(false);
  });

  it("held out: deferring all practice beyond another race is a choice to review, not a requirement to train before a stated start", () => {
    const first = structuredClone(head);
    const race = weeks[5]!.weekStart;
    first.facts.events = [{ kind: "ride", date: race, priority: "A" }, { kind: "swim", date: weeks[9]!.weekStart, priority: "B" }];
    first.skeleton.weeks = weeks.slice(0, 10).map((week, index) => ({
      ...week, kind: index < 4 ? "deload" : "build", race: index === 5,
      minutes: { ...week.minutes, swim: index === 4 ? 40 : index === 6 ? 0 : 60 },
    }));
    const next = structuredClone(first);
    next.skeleton.weeks[4]!.minutes.swim = 0;
    next.skeleton.weeks[6]!.minutes.swim = 40;
    const compare = () => prescriptionReview(first, next);
    expect(compare()?.brittle).toMatchObject([{ modality: "swim", accepted: { earlier: { minutes: 40 }, peakMinutes: 60 } }]);
    expect(compare()?.buildDistribution.find((leg) => leg.modality === "swim")).toMatchObject({
      earlier: { minutes: 0 }, peakMinutes: 60, withoutBusiestBuild: { peakMinutes: 60 },
    });
    next.facts.events = [next.facts.events[0]!, { ...next.facts.events[1]!, goal: true, from: weeks[6]!.weekStart }];
    expect(compare()?.brittle).toBeUndefined();
  });

  it("held out: a better cycling peak cannot erase an ongoing triathlon leg after an earlier race", () => {
    const first = structuredClone(head);
    const race = weeks[3]!.weekStart;
    first.facts.events = [{ date: weeks[1]!.weekStart, kind: "triathlon", priority: "B", goal: true, horizon: true },
      { date: race, kind: "hyrox", priority: "A" }, { date: weeks[8]!.weekStart, kind: "ride", priority: "A" }];
    for (const week of first.skeleton.weeks) week.minutes.swim = 45;
    const next = structuredClone(first);
    for (const week of next.skeleton.weeks) if (week.weekStart > race && week.weekStart < weeks[8]!.weekStart) {
      week.minutes.bike += 20;
      week.minutes.swim -= 20;
    }
    expect(losesPreparation(first, next)).toBe(false);
    for (const week of next.skeleton.weeks) if (week.weekStart > race && week.weekStart < weeks[8]!.weekStart) week.minutes.swim = 0;
    expect(losesPreparation(first, next)).toBe(true);
  });

  it("DC-K4: compares build work around races without treating an ongoing goal as a deadline or combining different peaks", () => {
    const dates = weeks.map((week) => week.weekStart);
    const events = [{ date: dates[5]!, priority: "A", kind: "ride" }, { date: dates[2]!, priority: "B", kind: "run", goal: true, horizon: true },
      { date: dates[3]!, priority: "B", kind: "swim" }] as const;
    const projected = [500, 0, 120, 300, 60, 0].map((bike, index) => ({
      ...weeks[index]!, kind: index === 4 ? "recovery" as const : "build" as const, race: false, total: bike + 30,
      minutes: { ...weeks[index]!.minutes, bike }, longRide: index === 2 ? 90 : 0,
    }));
    const balance = () => buildBalance({ ...head.skeleton, weeks: projected }, events, dates[1]!);
    expect(balance()).toMatchObject([
      { buildWeeks: 2, meanMinutes: { bike: 60 }, longestRideWeek: { rideMinutes: 90, otherBikeMinutes: 30, total: 150 } },
      { buildWeeks: 0, meanMinutes: null },
    ]);
    projected[1]!.minutes.bike = 160;
    projected[1]!.total = 190;
    expect(balance()[0]).toMatchObject({ meanMinutes: { bike: 140 }, longestRideWeek: { otherBikeMinutes: 30, total: 150 } });
  });

  it("DC-K4: flags discretionary event practice only in the affected weeks, retaining a real minimum", () => {
    const plan = structuredClone(head);
    const start = plan.facts.start;
    const second = addDaysToYmd(start, 7);
    const third = addDaysToYmd(start, 14);
    plan.facts.events = [{ kind: "triathlon", priority: "A", date: "2027-05-01" }];
    for (const week of plan.skeleton.weeks.slice(0, 3)) {
      week.kind = "build";
      week.minutes.bike = week.weekStart === third ? 0 : 60;
    }
    const base = { modality: "bike" as const, timing: "weekly" as const, why: "Travel.", expected: "Maintain.", review: "Check access." };
    for (const phase of plan.intents) phase.commitments = [
      { ...base, metric: "optional", minimum: 0, from: start, until: addDaysToYmd(second, 6) },
      { ...base, metric: "sessions", minimum: 1, from: second, until: addDaysToYmd(second, 6) },
      { ...base, metric: "pause", minimum: 0, from: third, until: addDaysToYmd(third, 6) },
    ];
    const review = () => planningChecks(plan, raw, start, []).map((row) => row.optionalPriorities?.[0]?.mode);
    expect(review()).toEqual(["optional", undefined, "paused", undefined]);
    plan.unavailable = [{ modality: "bike", from: start, until: addDaysToYmd(start, 6) }];
    expect(review()[0]).toBeUndefined();
    plan.facts.events[0]!.priority = "C";
    expect(review()[2]).toBeUndefined();
  });

  it("holds workout duration against each slot, not just the total, and leaves missing details unknown", () => {
    const lift = { title: "Press", modality: "strength", intensity: "moderate", minutes: 10 } as const;
    const fit = (restSeconds: number) => strengthFit([{ ...lift, parts: [
      { kind: "movement", slug: "press", sets: 5, reps: 5, restSeconds },
    ] }], []);
    expect(fit(60).status).toBe("estimated_fit");
    expect(fit(180)).toMatchObject({ status: "short", repair: true });
    expect(strengthFit([lift], []).status).toBe("unknown");
    expect(strengthFit([], []).status).toBe("unknown");
  });
  const decision = { modality: "strength", metric: "sessions", timing: "weekly", minimum: 2,
    why: "Keep lifting.", expected: "Maintain strength.", review: "Compare work sets.", tradeoff: "Reduce accessories." } as const;
  const phases = head.intents.slice(0, 2).map((phase) => ({ ...phase, commitments: [decision] }));

  it("DC-K4: the headline reflects remaining work, not completed minutes or distant simulations", () => {
    const next = structuredClone(head);
    next.skeleton.weeks[0]!.minutes.strength = 0;
    next.skeleton.weeks[4]!.minutes.bike += 100;
    const completed = { weekStart: weeks[0]!.weekStart, minutes: { strength: weeks[0]!.minutes.strength } };
    expect(allocationLead(head, next, completed)).toBeNull();
    next.skeleton.weeks[1]!.minutes.swim += 25;
    next.skeleton.weeks[1]!.minutes.run -= 10;
    expect(allocationLead(head, next, completed)).toMatch(/more.*swimming.*less.*running/i);
    expect(allocationLead(head, next, completed)).not.toMatch(/strength|cycling/i);
  });

  it("DC-K4: distinguishes an optional allocation from a minimum, excluding completed and externally managed work", () => {
    const [first, second] = weeks;
    const phase = { ...phases[0]!, from: first!.weekStart, until: addDaysToYmd(second!.weekStart, 6) };
    const optional = { ...decision, from: phase.from, until: phase.until, metric: "optional" as const, minimum: 0 };
    const preview = { title: "Change", lines: [], blocked: null, fact: null, ahead: null,
      completed: { weekStart: first!.weekStart, minutes: first!.minutes } };
    const proposal = { id: "change", basis: "basis", status: "pending" as const, noteId: "n", createdAt: phase.from, because: {},
      suggestion: "Adjust training.", candidate: { id: "c", phases: [{ ...phase, commitments: [optional, { ...optional, modality: "run" as const }] }] }, preview };
    const current = { ...head, facts: { ...head.facts, externalPrograms: [{ modality: "run" as const, basis: "unknown" as const }] } };
    const content = seasonSummary(proposal, preview, current, (day) => day).review?.content;
    expect(content?.find((entry) => entry.label === "Strength")?.text).toContain(second!.weekStart);
    expect(content?.find((entry) => entry.label === "Strength")?.text).not.toContain(first!.weekStart);
    expect(content?.some((entry) => entry.label === "Running")).toBe(false);
  });

  it("summarises old cards from changed minutes and a matching rationale while keeping questions separate from checks", () => {
    const day = coachLabels(null).day;
    const phase = phases[0]!;
    const first = weeks[0]!;
    const proposal = { id: "change", basis: "basis", status: "pending" as const, noteId: "n", createdAt: first.weekStart,
      suggestion: "Keep lifting.", because: {}, candidate: { id: "a", phases },
      preview: { title: "Change", blocked: null, fact: null, lines: [
        { tone: "warn" as const, text: `${decision.why} ${decision.tradeoff} ${decision.review}` },
        { tone: "ok" as const, text: `${day(phase.from)} to ${day(phase.until)} — ${phase.objective} ${decision.why} ${decision.expected} ${decision.review}` },
        { tone: "warn" as const, text: "The weekly limit conflicts with the scheduled workouts." },
        { tone: "ask" as const, text: "Is the pool available?" },
      ], ahead: [{ ...first, was: first.total, total: first.total + 15, minutes: { ...first.minutes, strength: first.minutes.strength + 15 } }] } };
    const { record, review } = seasonSummary(proposal, proposal.preview, head, day);
    expect(record.lines.filter((line) => line.tone !== "ok")).toEqual(proposal.preview.lines.slice(3));
    expect(record.lines[0]?.text).not.toContain(decision.review);
    expect(review?.reason).toContain("2 strength sessions");
    expect(review?.reason).toContain(`${first.minutes.strength} min`);
    expect(review?.checkpoint).toBeTruthy();
    expect(review?.lead).toMatch(/strength/i);
    expect(review?.lead).not.toContain("15");
    expect(review?.period).toBe("18 Jan – 24 Jan");
    expect(review?.changes).toEqual([
      { label: "Strength", before: first.minutes.strength, after: first.minutes.strength + 15, amount: "+15 min" },
      { label: "Total", before: first.total, after: first.total + 15, amount: "+15 min" },
    ]);
    const cycling = { ...proposal.preview, ahead: [{ ...first, was: first.total, total: first.total + 25, minutes: { ...first.minutes, bike: first.minutes.bike + 25 } }] };
    const alternative = seasonSummary(proposal, cycling, head, day).review;
    expect(alternative?.lead).toMatch(/cycling/i);
    expect(alternative?.reason).toBe(phase.objective);
    expect(alternative?.checkpoint).toBeUndefined();
    expect(proposal.preview.lines).toHaveLength(4);
  });
  it("does not turn repeated planned gaps into expandable warnings", () => {
    const day = coachLabels(null).day;
    const phase = phases[0]!;
    const checks = ["Space the sessions.", "Maintain pressing."].map((why) => ({ ...decision, tradeoff: undefined, why }));
    const warn = (date: string, index: number) => ({ tone: "warn" as const, text: `${day(date)}: ${decisionWarning({
      decision: checks[index]!, weekStart: date, basis: "calculated", status: "partial", value: 1,
    })}` });
    const other = [warn(weeks[1]!.weekStart, 0), { tone: "warn" as const, text: "Check the scheduled session." }];
    const preview = { title: "Change", blocked: null, fact: null, ahead: null, lines: [warn(phase.from, 0), warn(phase.from, 1), ...other] };
    const { record, review } = seasonSummary({ id: "p", basis: "b", status: "pending", noteId: "n", createdAt: phase.from,
      suggestion: "Hold.", because: {}, preview, candidate: { id: "c", phases: [{ ...phase, commitments: checks }] } }, preview, head, day);
    expect(record.lines).toEqual([]);
    expect(review?.findings ?? []).toEqual([]);
  });

  it("shows distance and race practice changes before approval even without a change of minutes", () => {
    const original = head.intents[0]!;
    const phase = { ...original, raceFocus: { source: "event-a", why: "Practise the transition after the final station." } };
    const preview = { title: "Plan", blocked: null, lines: [], fact: null, ahead: null,
      differences: [{ weekStart: original.from, lines: ["Longest swim: 800 → 1250 m"] }] };
    const proposal = { id: "p", noteId: "n", status: "pending" as const, basis: "b", createdAt: original.from, because: {},
      assessment: { scope: "season" as const, propose: true }, suggestion: "Change the sessions", candidate: { id: "c", phases: [phase] }, preview };
    const { review } = seasonSummary(proposal, preview, head, coachLabels(null).day);
    expect(review?.changes).toEqual([]);
    expect(review?.content?.map(({ text }) => text)).toEqual([expect.stringContaining("1,250 m"), phase.raceFocus.why]);
    expect(seasonSummary(proposal, { ...preview, differences: [] }, { ...head, intents: [phase] }, coachLabels(null).day).review?.content).toEqual([]);
    const check = { ...decision, why: "Practise the lift under race conditions." };
    const linked = { ...proposal, candidate: { ...proposal.candidate, phases: [{ ...phase, commitments: [check] }] } };
    const practice = seasonSummary(linked, preview, head, coachLabels(null).day).review?.content;
    expect(practice?.at(-1)?.text).toBe(phase.raceFocus.why);
    expect(JSON.stringify(practice)).not.toContain(check.why);
  });
  it("does not add estimate warnings to a review when an assumed event dose exceeds available time", () => {
    const event = addDaysToYmd(head.facts.start, 150);
    const dose = { event, modality: "bike" as const, minimum: { peakWeekMinutes: 700 }, recommended: {},
      basis: "assumed" as const, why: "Allow for the long ride." };
    const plan = { ...head, statedWeeklyMinutes: 600, doses: [dose],
      facts: { ...head.facts, events: [{ date: event, priority: "A" as const, kind: "ride" as const }] } };
    const preview = { title: "Plan", blocked: null, lines: [], fact: null, ahead: null };
    const proposal = { id: "p", noteId: "n", status: "pending" as const, basis: "b", createdAt: event, because: {},
      suggestion: "Adjust lifting", candidate: { id: "c", phases, doses: [dose] }, preview };
    const summary = () => seasonSummary(proposal, preview, plan, coachLabels(null).day);
    const original = summary();
    proposal.candidate.doses = [{ ...dose, minimum: { peakWeekMinutes: 750 } }];
    expect(summary()).toEqual(original);
    plan.doses = [];
    expect(summary()).toEqual(original);
  });
  it("distinguishes work already logged this week from a historical comparison on saved proposals", () => {
    const date = weeks[0]!.weekStart;
    const review = { changes: [], weekly: { [date]: [{ label: "Cycling", before: 30, after: 60, amount: "+30" }] } };
    const load = { weekStart: date, sessions: 1, minutes: 60, byModality: { bike: 60 } };
    const current = savedComparisons(review, [load], date);
    const previous = savedComparisons(review, [{ ...load, weekStart: addDaysToYmd(date, -7) }], date);
    expect(current).not.toEqual(previous);
    expect(savedComparisons(review, [{ ...load, unavailable: true }], date)).toEqual(savedComparisons(review, [], date));
  });
  it("keeps a redistribution visible even when the sport nets to zero, without guessing a historical breakdown", () => {
    const day = coachLabels(null).day;
    const first = weeks[0]!;
    const second = weeks[1]!;
    const moved = Math.min(10, second.minutes.strength);
    expect(moved).toBeGreaterThan(0);
    const ahead = [first, second].map((week, index) => {
      const delta = index ? -moved : moved;
      return { ...week, was: week.total, total: week.total + delta, minutes: { ...week.minutes, strength: week.minutes.strength + delta } };
    });
    const preview = { title: "Change", blocked: null, fact: null, lines: [],
      ahead: [...ahead, { ...weeks[2]!, outline: true as const, was: null }] };
    const proposal = { id: "change", basis: "basis", status: "pending" as const, noteId: "n", createdAt: first.weekStart,
      suggestion: "Move strength.", because: {}, candidate: { id: "a", phases }, preview };
    const summary = seasonSummary(proposal, preview, head, day).review;
    expect(summary?.period).toBe("18 Jan – 31 Jan");
    const total = first.total + second.total;
    const strength = first.minutes.strength + second.minutes.strength;
    expect(summary?.changes).toEqual([
      { label: "Strength", before: strength, after: strength, amount: "±0 min" },
      { label: "Total", before: total, after: total, amount: "±0 min" },
    ]);
    expect(summary?.weekly?.[first.weekStart]).toEqual([{ label: "Strength", before: first.minutes.strength, after: first.minutes.strength + moved, amount: `+${moved}` }]);
    expect(summary?.weekly?.[second.weekStart]).toEqual([{ label: "Strength", before: second.minutes.strength, after: second.minutes.strength - moved, amount: `−${moved}` }]);
    expect(seasonSummary(proposal, preview, null, day).review?.changes).toEqual([summary?.changes[1]]);
    expect(seasonSummary(proposal, { ...preview, ahead: [{ ...ahead[0]!, was: null }] }, head, day).review?.changes).toEqual([]);
  });
  it("DC-K4: freezes completed work on both sides without treating logged time as an accepted allocation", () => {
    const day = coachLabels(null).day;
    const first = weeks[0]!;
    const next = structuredClone(head);
    const changed = next.skeleton.weeks[0]!;
    changed.minutes.strength += 30;
    changed.minutes.bike = 0;
    changed.total += 30 - first.minutes.bike;
    const done = first.minutes.strength + 10;
    const completed = { weekStart: first.weekStart, minutes: { ...first.minutes, strength: done, bike: first.minutes.bike + 20 } };
    const snapshot = seasonPreview(head, next, { completed, day, tradeoffs: [], direction: [] });
    const proposal = { id: "change", basis: "basis", status: "pending" as const, noteId: "n", createdAt: first.weekStart,
      suggestion: "Move strength.", because: {}, candidate: { id: "a", phases }, preview: snapshot };
    const accounted = seasonSummary(proposal, snapshot, head, day);
    expect(seasonSummary({ ...proposal, status: "approved" }, snapshot, null, day).record).toEqual(accounted.record);
    expect(accounted.review?.weekly?.[first.weekStart]).toEqual([expect.objectContaining({ before: done, after: done + 20 })]);
    expect(accounted.record.ahead?.[0]).toMatchObject({ was: first.total + 30, total: first.total + 50 });
    expect(accounted.review?.reason).toContain(`${first.minutes.strength} min`);
    expect(changed.minutes.bike).toBe(0);
  });
  it("reprojects a stored proposal without changing the candidate, warnings or approval basis", () => {
    const day = coachLabels(null).day;
    const last = head.intents.at(-1)!;
    const phase = { ...last, targets: { ...last.targets, bike: 220 } };
    const dates = [weeks[1]!, weeks[4]!, weeks.at(-1)!];
    const proposal = {
      id: "p", noteId: "n", basis: "original", createdAt: "2027-01-18", status: "pending" as const, suggestion: "Build", because: {},
      candidate: { id: "c", phases: [phase] },
      preview: { title: "Change", blocked: null, fact: null,
        ahead: dates.map(({ weekStart, total, kind, minutes }) => ({ weekStart, kind, minutes, total, was: total - 10 })),
        differences: dates.map(({ weekStart }) => ({ weekStart, lines: ["Cycling: 200 → 220 min"] })),
        lines: [{ tone: "ok" as const, text: `3 weeks change, through ${day(last.until)}.` },
          { tone: "ok" as const, text: `${day(last.from)} to ${day(last.until)} — cycling: 220 min.` },
          { tone: "warn" as const, text: "A stated commitment conflicts." }] },
    };
    const original = structuredClone(proposal);
    const preview = previewViewOf(pendingPreview(proposal, head, day), "open", day);
    expect(preview.differences?.map((item) => item.label)).toEqual([day(weeks[1]!.weekStart)]);
    expect(preview.ahead?.weeks).toHaveLength(1);
    expect(preview.phaseChanges?.[0]?.targets.join(" ")).toMatch(/cycling/i);
    expect(JSON.stringify(preview.phaseChanges)).not.toContain("220");
    expect(preview.lines).toContainEqual(proposal.preview.lines[2]);
    expect(proposal).toEqual(original);
  });

  it("promotes a forecast to detail only as the start moves and keeps the rest of the season out of the ranges", () => {
    const first = planningWindow(head.facts.start, weeks);
    const next = planningWindow(weeks[1]!.weekStart, weeks);
    expect(first.weeks.map((w) => w.weekStart)).toEqual(weeks.slice(0, 4).map((w) => w.weekStart));
    expect(next.weeks.at(-1)?.weekStart).toBe(weeks[4]!.weekStart);
    expect(first.blocks[0]?.from).toBe(weeks[4]!.weekStart);
    expect(first.blocks.at(-1)?.until).toBe(first.outlookUntil);
    const distant = structuredClone(weeks);
    distant[12]!.total += 200;
    expect(planningWindow(head.facts.start, distant)).toEqual(first);
    const rolled = { ...head, facts: { ...head.facts, start: weeks[1]!.weekStart }, skeleton: { ...head.skeleton, weeks: weeks.slice(1) } };
    const brief = weeklyNoteBrief({ before: head, head: rolled, lived: { asOf: weeks[1]!.weekStart, weeks: [], plannedTotal: 0, livedTotal: 0 } });
    expect(brief.training).toMatchObject({ weekly: { reassess: { enteringDetail: [weeks[4]!.weekStart] } } });
  });

  it("DC-K4: a projected weekly adjustment does not buy a correction, but losing a whole future sport or a near commitment does", () => {
    const future = structuredClone(head);
    const phase = future.intents.find((item) => item.from > weeks[6]!.weekStart && item.until > item.from)!;
    const held = future.skeleton.weeks.filter((w) => w.weekStart >= phase.from && w.weekStart <= phase.until);
    const before = structuredClone(head);
    for (const week of before.skeleton.weeks) if (week.weekStart >= phase.from && week.weekStart <= phase.until) week.minutes.bike = 60;
    for (const week of held) week.minutes.bike = 60;
    future.reconciled.push({ weekStart: held[0]!.weekStart, modality: "bike", proposed: 80, used: 60, because: "weekly time" });
    expect(needsCorrection(prescriptionReview(before, future))).toBe(false);
    for (const week of held) week.minutes.bike = 0;
    expect(needsCorrection(prescriptionReview(before, future))).toBe(true);
    const near = structuredClone(head);
    near.reconciled.push({ ...future.reconciled.at(-1)!, weekStart: weeks[0]!.weekStart });
    expect(needsCorrection(prescriptionReview(head, near))).toBe(true);
  });

  it("compares active pool workouts, accepted lifting and supporting rides only within the planning window", () => {
    const plan = structuredClone(head);
    const start = plan.facts.start;
    const record = { ...raw, ...swimPlanRows({ start, weeks: 6 }) };
    plan.intents[0]!.longestSwimMetres = 3000;
    plan.facts.swimming = { recentLongestSessionMetres: 3000 };
    const first = plan.skeleton.weeks[0]!;
    first.minutes.strength = 20;
    first.minutes.bike = 120;
    first.longRide = 110;
    const evaluate = () => planningChecks(plan, record, start, [], () => [
      { title: "Lift", modality: "strength", intensity: "moderate", minutes: 45 },
      { title: "Endurance", modality: "bike", intensity: "easy", minutes: 80 },
      { title: "Spin", modality: "bike", intensity: "easy", minutes: 30 },
    ]);
    const checks = evaluate();
    expect(checks[0]?.strengthFit?.status).toBe("unknown");
    expect(checks).toHaveLength(4);
    expect(checks[0]?.scheduledSwimsMetres).toHaveLength(2);
    expect(checks[0]?.warnings.some((line) => line.includes("3000 m"))).toBe(true);
    const linked = planningChecks(plan, record, start, [], undefined, new Set([start]));
    expect(linked[0]?.scheduledSwimsMetres).toEqual(checks[0]?.scheduledSwimsMetres);
    expect(linked[0]?.warnings).toHaveLength(planningChecks(plan, record, start, [])[0]!.warnings.length - 1);
    expect(linked[1]?.warnings).toEqual(planningChecks(plan, record, start, [])[1]?.warnings);
    expect(checks[0]?.minutesBeyondLongRide).toBe(10);
    first.longRide = 90;
    expect(evaluate()[0]!.warnings.length).toBe(checks[0]!.warnings.length - 1);
    first.minutes.strength = 45;
    expect(evaluate()[0]!.warnings.length).toBe(checks[0]!.warnings.length - 2);
  });

  it("calls for a fresh decision when a phase has ended, without assuming the outcome", () => {
    const next = structuredClone(head);
    next.facts.start = head.intents[1]!.from;
    next.skeleton.weeks = weeks.filter((w) => w.weekStart >= next.facts.start);
    const lived = { asOf: head.intents[0]!.until, plannedTotal: 0, livedTotal: 0, weeks: [] };
    const brief = weeklyNoteBrief({ before: head, head: next, lived });
    expect(brief.training).toMatchObject({ weekly: { reassess: { phaseBoundary: true, objective: head.intents[1]!.objective } } });
  });
});
