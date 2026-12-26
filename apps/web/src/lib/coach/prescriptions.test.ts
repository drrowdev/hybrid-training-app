import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { decisionsFor, phaseChecks, sessionCheck, strengthDetailDue } from "./coach-decisions";
import { bindPrescriptions, decisionSections, distinctPrescriptions, groupedPrescriptions, prescriptions, primaryDecisions, resolveOverlap, restoreReasons, strategyErrors } from "./prescriptions";
import { eventProgressionGaps, needsCorrection, prescriptionReview, scheduleKey } from "./prescription-review";
import { detailPhases, planningHorizon } from "./planning-horizon";
import { longestSwimByWeek, reconcileCandidate } from "./roadmap-candidate";
import { roadmap } from "./reply-fixtures";

const original = headOf(roadmap.roadmap);
const weeks = original.skeleton.weeks.map((week) => week.weekStart);
const from = weeks[0]!;
const until = original.intents[0]!.until;
const end = original.intents.at(-1)!.until;
const rationale = { why: "Keep the familiar sets.", expected: "Hold load.", review: "Compare effort.", tradeoff: null };
const lift = { from, until, slotMinutes: 45, check: { metric: "fullBodySessions", modality: "strength",
  minimum: 2, timing: "weekly", day: null, rationale } };
const swim = { from, until, slotMinutes: null, check: { ...lift.check, metric: "longestMetres", modality: "swim", minimum: 1800 } };
const pause = { from, until: "2027-01-24", modality: "swim", mode: "pause", why: "Pool closed.", review: "Resume when it opens." };

describe("strategy through prescription and delivery", () => {
  it("DC-K4: checks a new triathlon leg only when a build week is available for it", () => {
    const prior = structuredClone(original);
    const date = weeks[3]!;
    prior.facts.events = [{ date, priority: "A", kind: "ride" }];
    for (const week of prior.skeleton.weeks) {
      week.minutes.run = 0;
      week.minutes.bike = 45;
      week.minutes.swim = 30;
    }
    const next = structuredClone(prior);
    next.facts.events = [{ date, priority: "A", kind: "triathlon" }];
    const gaps = () => prescriptionReview(prior, next)?.missingPreparation ?? [];
    expect(gaps()).toEqual([{ event: date, modality: "run" }]);
    expect(prescriptionReview(next, next)?.missingPreparation).toBeUndefined();
    next.facts.externalPrograms = [{ modality: "run", basis: "unknown" }];
    expect(gaps()).toEqual([]);
    next.facts.externalPrograms = [];
    next.unavailable = [{ modality: "run", from, until: date }];
    expect(gaps()).toEqual([]);
    next.unavailable = [];
    next.facts.focus = { run: "pause" };
    expect(gaps()).toEqual([]);
    next.facts.focusUntil = { run: from };
    expect(gaps()).toHaveLength(1);
    next.facts.events = [{ date, priority: "A", kind: "triathlon", goal: true, horizon: true }];
    expect(gaps()).toEqual([]);
    next.facts.events = [{ date, priority: "C", kind: "triathlon" }];
    expect(gaps()).toEqual([]);
    next.facts.events = [{ date: from, priority: "A", kind: "triathlon" }];
    expect(gaps()).toEqual([]);
  });

  it.each(["strength", "bike"] as const)("DC-K4: revisit a new or worse calculated %s gap, not an inherited compromise or scheduled shortfall", (modality) => {
    const before = structuredClone(original);
    const [item] = prescriptions.parse([{ ...lift, until: addDaysToYmd(from, 6), slotMinutes: null,
      check: { ...lift.check, modality, metric: "minutes", minimum: 95, rationale: { ...rationale, tradeoff: "Keep other sessions." } } }]);
    before.skeleton.weeks[0]!.minutes[modality] = 90;
    const proposed = structuredClone(before);
    proposed.intents[0]!.commitments = [item!];
    const review = () => prescriptionReview(before, proposed);
    expect(needsCorrection(review(), before)).toBe(true);
    expect(needsCorrection(review())).toBe(false);
    before.intents[0]!.commitments = [{ ...item!, why: "Earlier rationale." }];
    expect(needsCorrection(review(), before)).toBe(false);
    proposed.skeleton.weeks[0]!.minutes[modality] = 85;
    expect(needsCorrection(review(), before)).toBe(true);
    proposed.skeleton.weeks[0]!.minutes[modality] = 95;
    const scheduled = sessionCheck(item!, from, [], "scheduled");
    expect(needsCorrection(prescriptionReview(before, proposed, { conflicts: [scheduled] }), before)).toBe(false);
  });

  it("DC-K4: summarises the strongest simultaneous weekly floor without hiding a fixed day, milestone or rationale", () => {
    const floor = prescriptions.parse([{ ...lift, slotMinutes: null, check: { ...lift.check, metric: "minutes", minimum: 70 } }])[0]!;
    const due = [floor, { ...floor, minimum: 85, why: "Longer working sets." },
      { ...floor, day: "Mon" as const, minimum: 30 }, { ...floor, timing: "phaseEnd" as const, minimum: 95 }];
    const phase = { ...original.intents[0]!, commitments: due };
    const last = weeks.filter((week) => week <= phase.until).at(-1)!;
    const section = decisionSections([phase], [], [], [last])![0]!;
    expect(section.targets).not.toContain("70 min");
    for (const target of ["85 min", "30 min on Mon", "95 min"]) expect(section.targets).toContain(target);
    expect(section.reason).toContain(floor.why);
    expect(decisionsFor([phase], last)).toHaveLength(4);
  });

  it("DC-K4: a lifting budget needs a separate frequency decision, not a count inferred from time", () => {
    const minutes = { metric: "minutes", minimum: 85, timing: "weekly", day: null };
    const frequency = { coverage: "fullBody", metric: "trainingDays", minimum: 3, timing: "weekly", sets: null, slotMinutes: null, day: null };
    const work = { from, until, modality: "strength", rationale, checks: [minutes] };
    const deferred = { defer: "Access dates are not yet known." };
    expect(groupedPrescriptions.safeParse([work]).success).toBe(false);
    const due = groupedPrescriptions.parse([{ ...work, frequency }]);
    expect(due).toMatchObject([{ metric: "fullBodyDays", minimum: 3 }, { metric: "minutes", minimum: 85 }]);
    expect(primaryDecisions(due, weeks, end)[0]?.metric).toBe("fullBodyDays");
    expect(strengthDetailDue(due)).toBe("duration");
    const unknown = groupedPrescriptions.parse([{ ...work, frequency: deferred }]);
    expect(strengthDetailDue(unknown)).toBe("sessions");
    expect(unknown[0]?.why).toBe(rationale.why);
    const split = groupedPrescriptions.parse([{ ...work, frequency: { ...frequency, coverage: "unrestricted" }, checks: [] }]);
    expect(split).toMatchObject([{ metric: "trainingDays", minimum: 3 }]);
    for (const invalid of [{ ...work, frequency: deferred, checks: [] }, { ...work, frequency, modality: "bike" },
      { ...work, frequency, checks: [frequency] }, { ...work, frequency: { defer: " " } }]) {
      expect(groupedPrescriptions.safeParse([invalid]).success).toBe(false);
    }
  });

  it.each([30, 85, 110])("DC-K4: only a weekly commitment can cover a concurrent %i minute milestone", (minimum) => {
    const weekly = prescriptions.parse([{ ...lift, slotMinutes: null, check: { ...lift.check, metric: "minutes", minimum: 85 } }])[0]!;
    const milestone = { ...weekly, timing: "phaseEnd" as const, minimum, tradeoff: "Protect the ride." };
    const last = weeks.filter((week) => week <= until).at(-1)!;
    const sections = (checks: typeof weekly[]) => decisionSections([{ ...original.intents[0]!, commitments: checks }], [], [], [last])!
      .find(({ modality }) => modality === "strength")!;
    const summary = sections([weekly, milestone]);
    expect(summary.targets.split("\n")).toHaveLength(minimum > weekly.minimum ? 2 : 1);
    expect(summary.reason).toContain(milestone.tradeoff);
    expect(sections([milestone]).targets).toContain(`${minimum} min`);
    expect(sections([{ ...weekly, day: "Thu" }, milestone]).targets.split("\n")).toHaveLength(2);
    expect(sections([{ ...weekly, modality: "run" }, milestone]).targets).toContain(`${minimum} min`);
  });

  it("DC-K4: a time-only addition does not narrate how another group supplies the count", () => {
    const group = { from, until, modality: "strength", rationale };
    const frequency = { metric: "trainingDays", minimum: 2, coverage: "fullBody", timing: "weekly" };
    const defer = "The earlier group already supplies the count.";
    const checks = groupedPrescriptions.parse([{ ...group, frequency, checks: [] }, {
      ...group, frequency: { defer }, checks: [{ metric: "minutes", minimum: 75, timing: "weekly" }],
    }]);
    const section = decisionSections(bindPrescriptions(original.intents, checks), [], [], [from])![0]!;
    expect(section.reason).toBe(rationale.why);
    expect(section.targets).toContain("2 full-body days");
    expect(section.targets).toContain("75 min");
  });

  it("DC-K4: strength coverage and frequency are separate decisions, never inferred from the wording or minutes", () => {
    const group = (metric: string, coverage: string, sets: number | null = null, modality = "strength") => ({
      from, until, modality, rationale, checks: [{ metric, coverage, sets, day: null, minimum: 2, timing: "weekly", slotMinutes: 40 }],
    });
    expect(groupedPrescriptions.parse([group("trainingDays", "fullBody"), group("sessions", "fullBody", 6),
      group("trainingDays", "unrestricted"), group("sessions", "unrestricted")]).map((row) => row.metric))
      .toEqual(["fullBodyDays", "fullBodySessions", "trainingDays", "sessions"]);
    for (const invalid of [group("sessions", "unrestricted", 6), group("sessions", "fullBody", null, "bike"),
      group("minutes", "fullBody"), group("trainingDays", "unknown")]) {
      expect(groupedPrescriptions.safeParse([invalid]).success).toBe(false);
    }
  });

  it.each(["pause", "optional"])("DC-K4: limits broad programme additions to the weeks outside a dated %s", (mode) => {
    const off = prescriptions.parse([{ ...pause, from: weeks[1], until: "2027-01-31", modality: "strength", mode }]);
    const work = prescriptions.parse([lift]).map((item) => ({ ...item, from: undefined, until: undefined }));
    const phases = bindPrescriptions([{ ...original.intents[0]!, commitments: work }], off);
    expect(weeks.slice(0, 3).map((week) => decisionsFor(phases, week).map((item) => item.metric)))
      .toEqual([["fullBodySessions"], [mode], ["fullBodySessions"]]);
    const sections = decisionSections(phases, primaryDecisions(off, weeks, end), [], weeks.slice(0, 3));
    expect(sections?.[0]?.targets).toContain("2 full-body sessions");
    for (const week of weeks.slice(0, 3)) expect(sections?.[0]?.targets).toContain(week);
    if (mode === "optional") expect(sections?.[0]?.targets).toContain(pause.review);
    expect(decisionSections(phases, [], [], weeks.slice(0, 3), ["strength"])).toEqual([]);
    const direct = bindPrescriptions([{ ...original.intents[0]!, from: weeks[1]!, until: "2027-01-31", commitments: work }], off);
    expect(decisionSections(direct, primaryDecisions(off, weeks, end))).toBeNull();
  });

  it("DC-K4: distinguishes programme-only days between optional weeks from a full-body promise", () => {
    const dates = weeks.slice(0, 4);
    const phases = dates.map((week, index) => {
      const range = { from: week, until: addDaysToYmd(week, 6) };
      const checks = index === 0 || index === 3
        ? prescriptions.parse([{ ...pause, ...range, modality: "strength", mode: "optional" }])
        : prescriptions.parse([lift]).map((item) => ({ ...item, metric: "trainingDays" as const, slotMinutes: undefined, from: undefined, until: undefined }));
      return { ...original.intents[0]!, ...range, commitments: checks };
    });
    const strategy = primaryDecisions([phases[0]!.commitments[0]!, phases[3]!.commitments[0]!], dates, end);
    const strength = decisionSections(phases, strategy, [], dates)?.[0];
    expect(strength?.targets).toContain(`${dates[1]}, ${dates[2]}: At least 2 days`);
    expect(strength?.targets).toContain(`${dates[0]}, ${dates[3]}: Optional`);
    expect(strength?.targets).not.toContain("full-body");
  });
  it("keeps a shared trade-off once with the weeks it applies to", () => {
    const work = prescriptions.parse([lift]).map((item) => ({ ...item, tradeoff: "Shorten the warm-up ride." }));
    const sections = decisionSections(bindPrescriptions(original.intents, work), primaryDecisions(work, weeks, end));
    expect(sections?.[0]?.reason.split(work[0]!.tradeoff)).toHaveLength(2);
    expect(sections?.[0]?.reason).toContain(weeks.slice(0, 3).join(", "));
  });
  it("DC-K4: summarises the weekly target without losing a fixed day, swim milestone or station sequence", () => {
    const items = groupedPrescriptions.parse([
      { from, until, modality: "swim", rationale, checks: [
        { metric: "sessions", minimum: 1, day: "Tue", timing: "weekly" },
        { metric: "longestMetres", minimum: 1800, timing: "phaseEnd" },
        { metric: "minutes", minimum: 60, timing: "weekly" },
      ] },
      { from, until, modality: "hyrox", rationale, checks: [
        { metric: "sequence", slug: "carry", then: "run", minimum: 1, timing: "weekly" },
      ] },
      { from, until, modality: "run", rationale, checks: [{ metric: "sessions", minimum: 1, day: "Thu", timing: "weekly" }] },
    ]);
    const bound = bindPrescriptions(original.intents, items);
    const summaries = primaryDecisions(items, weeks, end);
    expect(summaries.filter((item) => item.weekStart === from)).toMatchObject([
      { modality: "swim", metric: "minutes" }, { modality: "run", metric: "sessions", day: "Thu" },
    ]);
    expect(summaries.find((item) => item.weekStart === weeks[2] && item.modality === "swim")?.metric).toBe("longestMetres");
    expect(decisionsFor(bound, weeks[2]!)).toEqual(items);
    expect(decisionSections(bound, summaries)?.find((row) => row.label === "Running")?.targets).toContain("Thu");
  });
  it("DC-K4: reads the final swim decision and refuses a missing or contradictory programme", () => {
    const due = [{ modality: "swim" as const, weekStart: from, metric: "longestMetres" as const, minimum: 1800 }];
    const phase = original.intents[0]!;
    const pool = prescriptions.parse([swim]);
    expect(decisionSections([{ ...phase, commitments: [] }], due)).toBeNull();
    expect(decisionSections([{ ...phase, commitments: [...pool, ...prescriptions.parse([pause])] }], due)).toBeNull();
    expect(decisionSections([{ ...phase, commitments: pool }], due)?.[0]?.targets).toContain("1800 m");
    expect(decisionSections([{ ...phase, commitments: prescriptions.parse([pause]) }],
      [{ ...due[0]!, metric: "pause", minimum: 0 }])?.[0]?.targets).not.toContain("1800 m");
  });
  it("DC-K4: a shorter swim or a time budget does not satisfy a promised distance", () => {
    const due = [{ modality: "swim" as const, weekStart: from, metric: "longestMetres" as const, minimum: 1800 }];
    const check = (metric: string, minimum: number) => strategyErrors(prescriptions.parse([
      { ...swim, check: { ...swim.check, metric, minimum } },
    ]), weeks, end, [], due);
    expect(check("minutes", 5)).toContain("return:swim");
    expect(check("longestMetres", 1500)).toContain("return:swim");
    expect(check("longestMetres", 1800)).toEqual([]);
  });
  it("DC-K4: grouped checks preserve timing, optional weeks and pauses and reject a broken measure as a whole", () => {
    const group = { from, until, modality: "bike", rationale, checks: [
      { metric: "longRide", minimum: 60, timing: "phaseEnd" },
      { metric: "supportMinutes", minimum: 30, timing: "weekly" },
    ] };
    const parsed = groupedPrescriptions.parse([group, pause, { ...pause, modality: "run", mode: "optional" }]);
    expect(parsed.map((item) => item.metric)).toEqual(["longRide", "supportMinutes", "pause", "optional"]);
    expect(decisionsFor(bindPrescriptions(original.intents, parsed), from).map((item) => item.metric))
      .toEqual(["supportMinutes", "pause", "optional"]);
    for (const override of [{ modality: "run" }, { minimum: 0 }, { restSeconds: 60 }, { from: weeks[1] }]) {
      expect(groupedPrescriptions.safeParse([{ ...group, checks: [group.checks[0], { ...group.checks[1], ...override }] }]).success).toBe(false);
    }
    expect(restoreReasons([{ commitments: [{ ...group.checks[0], modality: "bike", reasonRef: 1 }] }], [rationale])).toBeNull();
  });
  it("DC-K4: keeps full-body set requirements separate from a split routine", () => {
    const [full, split] = prescriptions.parse([{ ...lift, check: { ...lift.check, sets: 5 } },
      { ...lift, check: { ...lift.check, metric: "splitSessions" } }]);
    expect(full).toMatchObject({ metric: "fullBodySessions", sets: 5 });
    expect(split).toMatchObject({ metric: "sessions", minimum: 2 });
    expect(prescriptions.safeParse([{ ...swim, check: { ...swim.check, metric: "splitSessions" } }]).success).toBe(false);
  });
  it("DC-K4: checks supporting time in the long-ride week, not a different high-volume week", () => {
    const head = structuredClone(original);
    const event = weeks[2]!;
    head.facts.events = [{ date: event, kind: "ride", priority: "A" }];
    head.doses = [{ event, modality: "bike", basis: "assumed", why: "Rehearsal.",
      minimum: { peakWeekMinutes: 200 }, recommended: { peakWeekMinutes: 250 } }];
    const [first, second] = head.skeleton.weeks;
    Object.assign(first!, { kind: "build", race: false, longRide: 90 });
    Object.assign(second!, { kind: "build", race: false, longRide: 150 });
    first!.minutes.bike = 230;
    second!.minutes.bike = 180;
    expect(eventProgressionGaps(head)).toMatchObject([{ weekStart: second!.weekStart }]);
    second!.minutes.bike = 205;
    expect(eventProgressionGaps(head)).toEqual([]);
  });

  it("DC-K4: counts a station check due in the final build, not just time or an unrelated sport", () => {
    const head = structuredClone(original);
    head.facts.events = [{ date: weeks[1]!, kind: "hyrox", priority: "A" }];
    Object.assign(head.skeleton.weeks[0]!, { kind: "build", race: false });
    head.skeleton.weeks[0]!.minutes.hyrox = 40;
    head.intents[0]!.commitments = prescriptions.parse([swim]);
    expect(eventProgressionGaps(head)).toMatchObject([{ weekStart: from }]);
    head.intents[0]!.commitments = prescriptions.parse([{ from, until, slotMinutes: null, check: {
      modality: "hyrox", metric: "movement", slug: "carry", minimum: 1, timing: "weekly", rationale,
    } }]);
    expect(eventProgressionGaps(head)).toEqual([]);
  });

  it("DC-K4: coalesces only matching overlapping checks, including a bridge in a later response", () => {
    const rows = prescriptions.parse([
      { ...swim, until: "2027-01-24" }, lift, { ...swim, from: weeks[2] }, swim,
    ]);
    const snapshot = structuredClone(rows);
    const merged = distinctPrescriptions(rows, weeks, end);
    expect(merged).toEqual(prescriptions.parse([swim, lift]));
    expect(rows).toEqual(snapshot);
    const explained = distinctPrescriptions([rows[0]!, { ...rows[0]!, why: "Keep the pool booking." }], weeks, end);
    expect(explained).toHaveLength(1);
    expect(explained[0]?.why).toContain(rows[0]!.why);
    expect(explained[0]?.why).toContain("Keep the pool booking.");
    for (const week of weeks.slice(0, 3)) {
      expect(decisionsFor(bindPrescriptions(original.intents, merged), week).map((item) => item.modality)).toEqual(["swim", "strength"]);
    }
    for (const change of [{ minimum: 2000 }, { review: "Recheck only after the race." }, { tradeoff: "Keep the ride." }]) {
      const different = distinctPrescriptions([...rows, { ...rows[0]!, ...change }], weeks, end);
      expect(strategyErrors(different, weeks, end, [])).toContain("overlap");
    }
    const milestones = rows.map((item) => ({ ...item, timing: "phaseEnd" as const }));
    const invalid = distinctPrescriptions([...rows, { ...rows[0]!, until: "2027-01-29" }], weeks, end);
    expect(strategyErrors(invalid, weeks, end, [])).toContain("dates");
    expect(distinctPrescriptions(milestones, weeks, end).filter((item) => item.modality === "swim").map((item) => item.until))
      .toEqual(["2027-01-24", until]);
  });

  it("DC-K4: resolving a week off preserves both sides of the progression and unrelated work", () => {
    const week = weeks[1]!;
    const off = { ...pause, from: week, until: "2027-01-31" };
    const rows = prescriptions.parse([{ ...swim, until: end }, off, lift]);
    const omit = { ref: 0, from: week, until: off.until };
    const fixed = resolveOverlap(rows, weeks, end, { omit: [omit] });
    expect(fixed).toEqual([{ ...rows[0], until: "2027-01-24" }, { ...rows[0], from: weeks[2] }, rows[1], rows[2]]);
    expect(strategyErrors(fixed!, weeks, end, [])).toEqual([]);
    for (const invalid of [[{ ...omit, from }], [omit, omit], [omit, { ...omit, ref: 1 }], [{ ...omit, ref: 2 }],
      [{ ...omit, ref: 99 }], [{ ...omit, minimum: 5 }], []]) {
      expect(resolveOverlap(rows, weeks, end, { omit: invalid })).toBeNull();
    }
  });

  it("DC-K4: a cycling-only handoff cannot stand for a return to lifting and swimming", () => {
    const bike = { ...swim, check: { ...swim.check, modality: "bike", metric: "supportMinutes", minimum: 25 } };
    const returns = ["swim", "strength"].map((modality) => ({ modality, weekStart: from }));
    const check = (items: object[]) => strategyErrors(prescriptions.parse(items), weeks, end, [], returns);
    expect(check([bike])).toEqual(["return:swim", "return:strength"]);
    expect(check([bike, lift, swim])).toEqual([]);
    expect(check([lift, { ...swim, from: weeks[1] }])).toEqual(["return:swim"]);
    expect(check([lift, swim, pause])).toContain("overlap");
    expect(check([lift, swim, { ...swim, check: { ...swim.check, minimum: 1500 } }])).toContain("overlap");
    expect(check([{ ...lift, slotMinutes: null }, swim])).toEqual([]);
    expect(strengthDetailDue(prescriptions.parse([{ ...lift, slotMinutes: null }]))).toBe("duration");
    expect(check([lift, { ...swim, until: "2027-01-29" }])).toContain("dates");
    expect(strategyErrors(prescriptions.parse([bike]), weeks, end, ["bike"])).toContain("external");
    expect(prescriptions.safeParse([{ ...lift, check: { ...lift.check, minimum: 0 } }]).success).toBe(false);
  });

  it("DC-K4: compares lifting work by weeks covered, not identical start and end dates", () => {
    const time = { ...lift, slotMinutes: null, check: { ...lift.check, metric: "minutes", minimum: 90 } };
    const check = (items: object[]) => {
      const rows = prescriptions.parse([time, ...items]);
      expect(strategyErrors(rows, weeks, end, [])).toEqual([]);
      const bound = bindPrescriptions(original.intents, rows);
      return weeks.slice(0, 3).filter((week) => strengthDetailDue(decisionsFor(bound, week)));
    };
    const opening = { ...lift, until: "2027-01-24" };
    const rest = { ...lift, from: weeks[1] };
    expect(check([opening, rest])).toEqual([]);
    expect(check([opening, { ...rest, from: weeks[2] }])).toEqual([weeks[1]]);
    expect(check([{ ...lift, check: { ...lift.check, timing: "phaseEnd" } }])).toEqual(weeks.slice(0, 2));
    expect(check([])).toEqual(weeks.slice(0, 3));
  });

  it("DC-K4: supersedes only the inherited sport and week, never a competing new decision", () => {
    const inherited = [{ ...original.intents[0]!, commitments: prescriptions.parse([lift, swim]) }];
    const change = prescriptions.parse([{ ...lift, from: weeks[1], until: "2027-01-31", check: { ...lift.check, minimum: 1 } }]);
    const result = bindPrescriptions(inherited, change, inherited);
    expect(weeks.slice(0, 3).map((week) => decisionsFor(result, week).filter((item) => item.modality === "strength").map((item) => item.minimum)))
      .toEqual([[2], [1], [2]]);
    expect(decisionsFor(result, weeks[1]!)).toContainEqual(inherited[0]!.commitments[1]);
    expect(decisionSections(bindPrescriptions(inherited, change), primaryDecisions(change, weeks, end))).toBeNull();
  });

  it("DC-K4: a pause takes effect immediately, expires, and is not the same as optional work or a recovery label", () => {
    const make = (mode: string) => {
      const checks = prescriptions.parse([{ ...pause, mode }]);
      const phases = bindPrescriptions(original.intents, checks);
      phases[0] = { ...phases[0]!, role: "recovery" };
      const { skeleton } = reconcileCandidate({ id: "test", phases }, original.facts);
      return { ...original, intents: phases, skeleton };
    };
    const off = make("pause"), optional = make("optional");
    expect(off.skeleton.weeks[0]!.minutes.swim).toBe(0);
    expect(off.skeleton.weeks[1]!.minutes.swim).toBeGreaterThan(0);
    expect(optional.skeleton.weeks[0]!.minutes.swim).toBeGreaterThan(0);
    expect(longestSwimByWeek(off.intents, off.skeleton.weeks).get(from)).toBe(0);
    expect(decisionsFor(off.intents, weeks[1]!)).toEqual([]);
    expect(scheduleKey(off)).not.toBe(scheduleKey(optional));
    const scheduled = [{ day: "Wed" as const, minutes: 20, modality: "swim" as const }];
    const check = (head: typeof off) => decisionsFor(head.intents, from)[0]!;
    expect(sessionCheck(check(off), from, scheduled, "scheduled").status).toBe("compromised");
    expect(sessionCheck(check(off), from, [], "scheduled").status).toBe("fulfilled");
    expect(sessionCheck(check(off), from, [], "logged").status).toBe("unknown");
    const completed = { ...scheduled[0]!, logged: true };
    expect(sessionCheck(check(off), from, [completed], "mixed").status).toBe("fulfilled");
    expect(sessionCheck(check(off), from, [completed, ...scheduled], "mixed").status).toBe("compromised");
    expect(sessionCheck(check(off), from, [completed], "logged").status).toBe("compromised");
    expect(sessionCheck(check(optional), from, [], "scheduled").status).toBe("unknown");
    expect(prescriptionReview(original, off)?.removed.some((item) => item.modality === "swim")).not.toBe(true);
  });

  it("checks actual weekly room and swim distance, not the endpoint, and never calls time alone a full-body workout", () => {
    const head = { ...original, intents: bindPrescriptions(original.intents, prescriptions.parse([lift, swim])) };
    const week = original.skeleton.weeks[0]!;
    const checks = (minutes: number) => phaseChecks(head, { ...week, minutes: { ...week.minutes, strength: minutes } }, 1200);
    expect(checks(45)).toMatchObject([{ value: 1, status: "partial" }, { value: 1200, status: "partial" }]);
    expect(checks(90)[0]?.status).toBe("unknown");
    const milestone = prescriptions.parse([{ ...swim, check: { ...swim.check, timing: "phaseEnd" } }]);
    expect(decisionsFor(bindPrescriptions(original.intents, milestone), from)).toEqual([]);
    expect(decisionsFor(bindPrescriptions(original.intents, milestone), weeks[2]!)).toHaveLength(1);
  });

  it("distinguishes immediate transitions from an unspecified rest and accepts digit-only rep counts", () => {
    const [check] = prescriptions.parse([{ from, until, slotMinutes: null, check: {
      metric: "sequence", modality: "hyrox", slug: "carry", then: "row", reps: "5", restSeconds: 0,
      minimum: 1, timing: "weekly", rationale,
    } }]);
    expect(check).toMatchObject({ reps: 5, restSeconds: 0 });
    const scheduled = (restSeconds?: number) => sessionCheck(check!, from, [{ day: "Tue", modality: "hyrox", minutes: 30,
      parts: [{ kind: "movement", slug: "carry", reps: 5, restSeconds }, { kind: "movement", slug: "row" }] }], "scheduled");
    expect(scheduled(0).status).toBe("fulfilled");
    expect(scheduled(30).status).toBe("compromised");
    expect(scheduled().status).not.toBe("fulfilled");
  });

  it("held out: an accepted ride remains intact but only prompts correction once its week enters detail", () => {
    const target = { ...swim, from: weeks[4], until: end, check: { ...swim.check, metric: "longRide", modality: "bike", minimum: 120 } };
    const head = structuredClone(original);
    head.intents = bindPrescriptions(head.intents, prescriptions.parse([target]));
    expect(decisionsFor(head.intents, weeks[3]!)).toHaveLength(0);
    expect(prescriptionReview(original, head)).toBeNull();
    head.facts.start = weeks[1]!;
    expect(prescriptionReview(original, head)?.commitments.some((item) => item.weekStart === weeks[4])).toBe(true);
    const check = decisionsFor(head.intents, weeks[4]!)[0]!;
    expect(sessionCheck(check, weeks[4]!, [60, 60].map((minutes) => ({ day: "Tue", modality: "bike", minutes })), "scheduled").value).toBe(60);
  });

  it("DC-K4: limits a crossing weekly promise without pulling a later milestone forward or changing phase targets", () => {
    const weekly = prescriptions.parse([{ ...swim, until: end }])[0]!;
    const phase = { ...original.intents[0]!, until: end, commitments: [weekly, { ...weekly, timing: "phaseEnd" as const },
      { ...weekly, from: weeks[4]! }] };
    const [limited] = detailPhases([phase], from);
    expect(limited?.commitments).toEqual([{ ...weekly, until: planningHorizon(from).detailUntil }]);
    expect(limited?.targets).toEqual(phase.targets);
    expect(phase.commitments).toHaveLength(3);
  });

  it("does not substitute an early ride for a distant peak or demand station details outside the window", () => {
    const head = structuredClone(original);
    const event = weeks[7]!;
    head.facts.events = [{ date: event, kind: "ride", priority: "A" }, { date: weeks[8]!, kind: "hyrox", priority: "A" }];
    head.doses = [{ event, modality: "bike", basis: "assumed", why: "Estimate", minimum: { peakWeekMinutes: 300 }, recommended: {} }];
    for (const [i, week] of head.skeleton.weeks.entries()) {
      week.kind = "build";
      week.race = false;
      week.longRide = i === 5 ? 150 : 60;
      week.minutes.bike = week.longRide + 30;
      week.minutes.hyrox = 40;
    }
    expect(eventProgressionGaps(head)).toEqual([]);
    head.facts.start = weeks[4]!;
    expect(eventProgressionGaps(head).map((gap) => gap.weekStart)).toEqual([weeks[5], weeks[7]]);
  });
});
