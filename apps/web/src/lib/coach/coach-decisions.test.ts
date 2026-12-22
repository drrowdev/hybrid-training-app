import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { commitments, phaseChecks, readDecisionReviews, sessionCheck, type Commitment, type DecisionSession } from "./coach-decisions";
import { decisionHistory } from "./planning-checks";
import { roadmap } from "./reply-fixtures";
import { scheduleKey } from "./prescription-review";
import { sharedSeedCatalog } from "./seed-catalog";
import { applyCommitmentRepair, splitCommitments, type RepairItem } from "./commitment-repair";

const decision: Commitment = { modality: "bike", metric: "supportMinutes", minimum: 60, timing: "weekly",
  why: "Spread the rides.", expected: "Hold pace at the same effort.", review: "Compare similar rides." };
const week = "2027-01-18";
const ride = (minutes: number): DecisionSession => ({ day: "Wed", modality: "bike", minutes });

describe("commitment verification", () => {
  it("counts distinct training days, not just sessions, and checks full-body coverage within each lift", () => {
    const rides = [ride(60), ride(25)];
    expect(sessionCheck({ ...decision, metric: "trainingDays", minimum: 2 }, week, rides, "scheduled").value).toBe(1);
    const catalog = sharedSeedCatalog();
    const exercise = (pattern: string) => ({ kind: "movement" as const, slug: catalog.find((move) => move.pattern === pattern)!.slug });
    const upper: DecisionSession = { day: "Mon", modality: "strength", minutes: 45, parts: [exercise("press"), exercise("pull")] };
    const lower: DecisionSession = { day: "Thu", modality: "strength", minutes: 45, parts: [exercise("hinge")] };
    const check: Commitment = { ...decision, modality: "strength", metric: "fullBodySessions", minimum: 2 };
    expect(sessionCheck(check, week, [upper, lower], "scheduled", catalog).value).toBe(0);
    const parts = [...upper.parts!, ...lower.parts!];
    expect(sessionCheck(check, week, [{ ...upper, parts }, { ...lower, parts }], "scheduled", catalog).status).toBe("fulfilled");
  });

  it("requires an ordered pair for transitions and keeps both bounds of prescribed repetitions", () => {
    const move: Commitment = { ...decision, modality: "strength", metric: "movement", minimum: 1, slug: "lift", sets: 3, reps: "8–12" };
    const scheduled = (reps: string) => sessionCheck(move, week, [{ day: "Fri", modality: "strength", minutes: 25,
      parts: [{ kind: "movement", slug: "lift", sets: 3, reps }] }], "scheduled");
    expect(scheduled("8-12").status).toBe("fulfilled");
    expect(scheduled("8-15").status).toBe("compromised");
    expect(commitments.safeParse([{ ...move, metric: "sequence" }]).success).toBe(false);
    expect(commitments.safeParse([{ ...move, metric: "sequence", then: "row" }]).success).toBe(true);
    expect(sessionCheck(move, week, [{ day: "Fri", modality: "strength", minutes: 25, logged: true,
      exercises: [{ slug: "lift", sets: [{ reps: 10, n: 2 }, { reps: 13 }] }] }], "logged").value).toBe(0);
  });
  it("binds repairs by reference across phases and rejects omissions, duplicates, new fields and phase edits", () => {
    const invalid: RepairItem[] = [];
    const phases = headOf(roadmap.roadmap).intents.slice(0, 2).map((phase, index) => ({
      ...phase, commitments: splitCommitments([{ ...decision, minimum: index ? 75 : 60, timing: "week" }, decision], index, invalid),
    }));
    const candidate = { id: "draft", phases };
    const apply = (repairs: unknown[], extra = {}) => applyCommitmentRepair(candidate, invalid, JSON.stringify({ repairs, ...extra }));
    const first = { ref: "c0", commitment: decision };
    const second = { ref: "c1", commitment: { ...decision, minimum: 75 } };
    const fixed = apply([second, first])!;
    expect(fixed.phases.map((phase) => phase.commitments?.map((item) => item.minimum))).toEqual([[60, 60], [75, 60]]);
    expect(apply([first])).toBeNull();
    expect(apply([first, first])).toBeNull();
    expect(apply([first, { ...second, ref: "c2" }])).toBeNull();
    expect(apply([first, second], { phases: [] })).toBeNull();
    expect(apply([first, { ...second, commitment: { ...second.commitment, tradeoff: "Drop the target." } }])).toBeNull();
    expect(candidate.phases.map((phase) => phase.commitments)).toEqual([[decision], [decision]]);
  });
  it("distinguishes equal totals with different supporting work and never counts a long ride twice", () => {
    const check = (minutes: number[]) => sessionCheck(decision, week, minutes.map(ride), "scheduled");
    expect(check([60, 120])).toMatchObject({ value: 60, status: "fulfilled" });
    expect(check([150, 30])).toMatchObject({ value: 30, status: "partial" });
    expect(check([180])).toMatchObject({ value: 0, status: "compromised" });
    expect(sessionCheck(decision, week, [], "logged").status).toBe("unknown");
  });

  it("checks exercise order, dose and rest from parts, not titles or missing log fields", () => {
    const practice: Commitment = { ...decision, modality: "hyrox", metric: "movement", slug: "carry", then: "row", sets: 3, restSeconds: 75, minimum: 1 };
    const session: DecisionSession = { day: "Fri", modality: "hyrox", minutes: 30, parts: [
      { kind: "movement", slug: "carry", sets: 3, restSeconds: 75 },
      { kind: "cardio", slug: "row", intensity: "z2", intervals: [] },
    ] };
    expect(sessionCheck(practice, week, [session], "scheduled").status).toBe("fulfilled");
    expect(sessionCheck({ ...practice, restSeconds: 90 }, week, [session], "scheduled").status).toBe("compromised");
    expect(sessionCheck(practice, week, [{ ...session, parts: [...session.parts!].reverse() }], "scheduled").status).toBe("compromised");
    expect(sessionCheck(practice, week, [{ ...session, logged: true, exercises: [{ slug: "carry", sets: [{ reps: 5, n: 3 }] }] }], "logged").status).toBe("unknown");
    expect(commitments.safeParse([{ ...practice, slug: undefined }]).success).toBe(false);
  });

  it("defers phase-end work, includes it in the approval fingerprint and distinguishes missing swim distances", () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    const before = scheduleKey(head);
    const swim: Commitment = { ...decision, metric: "longestMetres", modality: "swim", timing: "phaseEnd", minimum: 1800 };
    head.intents[0]!.commitments = [swim];
    expect(scheduleKey(head)).not.toBe(before);
    expect(phaseChecks(head, head.skeleton.weeks[0]!, 1200)[0]?.status).toBe("deferred");
    const scheduled = { day: "Wed", modality: "swim", minutes: 50 } as const;
    expect(sessionCheck(swim, week, [scheduled], "scheduled").status).toBe("unknown");
    expect(sessionCheck(swim, week, [{ ...scheduled, metres: 1600 }], "scheduled").status).toBe("partial");
  });

  it("uses the decision in force for each week, separates delivery from exposure and respects sync gaps", () => {
    const before = structuredClone(headOf(roadmap.roadmap));
    before.intents[0]!.commitments = [decision];
    const after = structuredClone(before);
    after.at = "2027-01-25";
    after.intents[0]!.commitments = [{ ...decision, minimum: 100 }];
    const history = (covered: string) => decisionHistory({ revisions: [before, after] }, "2027-02-01", covered, [],
      ["2027-01-18", "2027-01-25"].flatMap((day) => [120, 65].map((minutes) => ({ day, date: day, modality: "bike" as const, minutes }))), {});
    expect(history("2027-01-31").map((row) => [row.weekStart, row.scheduled, row.logged.status])).toEqual([
      [week, null, "fulfilled"], ["2027-01-25", null, "partial"],
    ]);
    expect(history("2027-01-29").at(-1)?.logged.status).toBe("unknown");
    expect(readDecisionReviews([{ ref: "d0", action: "progress", reason: "Assume improvement." }],
      [{ ...history("2027-01-29").at(-1), ref: "d0" }])).toEqual([]);
  });
});
