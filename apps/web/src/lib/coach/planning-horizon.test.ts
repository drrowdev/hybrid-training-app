import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { planningChecks } from "./planning-checks";
import { planningWindow } from "./planning-horizon";
import { needsCorrection, prescriptionReview } from "./prescription-review";
import { raw, roadmap } from "./reply-fixtures";
import { swimPlanRows } from "./swim-plan-fixtures";
import { weeklyNoteBrief } from "./weekly-note";
import { pendingPreview } from "./page-model";
import { coachLabels } from "./labels";
import { previewViewOf } from "./reply-view";

const head = headOf(roadmap.roadmap);
const weeks = head.skeleton.weeks;

describe("rolling planning decisions", () => {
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
    expect(checks).toHaveLength(4);
    expect(checks[0]?.scheduledSwimsMetres).toHaveLength(2);
    expect(checks[0]?.warnings.some((line) => line.includes("3000 m"))).toBe(true);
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
