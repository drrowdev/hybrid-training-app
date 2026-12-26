import { describe, expect, it } from "vitest";
import { EXPLANATION_CHARS, figures, performanceFigures, renderer, storedSeasonEvidence } from "./figure";
import type { ModalityProgress } from "./modality-progress";
import { parseCandidateReply } from "./roadmap-ask";
import { sayingsOf } from "./season-state";
import { parseWeeklyNote } from "./weekly-note";

describe("held-out performance comparisons", () => {
  const windows = { before: "2028-11-06 to 2028-12-31", recent: "2029-01-01 to 2029-01-28" };
  const progress: ModalityProgress = {
    lifts: [], effort: [], swim: null, notRead: [],
    response: { windows, bestEfforts: [], efficiency: [
      { modality: "bike", measure: "watts per heartbeat", recent: { median: 1.38, sessions: 5 }, before: { median: 1.2, sessions: 6 }, changePct: 15, scatterPct: 2, reading: "rising" },
      { modality: "run", measure: "metres per heartbeat, grade-adjusted", recent: { median: 1.02, sessions: 5 }, before: { median: 1.2, sessions: 6 }, changePct: -15, scatterPct: 2, reading: "falling" },
    ] },
  };
  const brief = { kind: "roadmap", health: figures(performanceFigures(progress).health) };

  it("retains the whole dated explanation when references expand past the old storage limit", () => {
    const assumptions = [`${"A comparable training week. ".repeat(15)}{{runEfficiency}}; {{bikeEfficiency}}.`];
    const parsed = parseCandidateReply(JSON.stringify({ phases: [], assumptions }), brief);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    expect(parsed.candidate.assumptions![0]!.length).toBeGreaterThan(500);
    expect(sayingsOf(parsed.candidate.assumptions)).toEqual(parsed.candidate.assumptions);
    const longer = parseCandidateReply(JSON.stringify({ phases: [], assumptions: [assumptions[0]!.repeat(2)] }), brief);
    if ("errors" in longer) throw new Error(longer.errors.join());
    expect(longer.candidate.assumptions).toEqual([parsed.candidate.assumptions![0]!.repeat(2)]);
    expect(sayingsOf(longer.candidate.assumptions)).toEqual(longer.candidate.assumptions);
  });

  it("discards a failed claim as a whole, without consuming the next explanation's evidence or shifting its citation", () => {
    const assumptions = ["x".repeat(EXPLANATION_CHARS + 1), "x".repeat(EXPLANATION_CHARS - 20) + "{{runEfficiency}}"];
    const tradeoffs = ["{{runEfficiency}} and {{unknown}} justify more running.".repeat(24), "{{malformed", "Compare {{bikeEfficiency}}."];
    const parsed = parseCandidateReply(JSON.stringify({ phases: [], assumptions, tradeoffs }), brief);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    expect(parsed.candidate.assumptions).toEqual([]);
    expect(parsed.candidate.tradeoffs).toEqual([`Compare ${brief.health.figures!.bikeEfficiency!.phrase}.`]);
    expect(parsed.candidate.evidence).toMatchObject([{ metric: "bikeEfficiency", field: "tradeoffs.0" }]);
  });

  it.each([false, true])("resolves grounded prose without changing the commitment (grouped: %s)", (grouped) => {
    const measure = { modality: "run", metric: "minutes", timing: "weekly", minimum: 50 };
    const rationale = { why: "Keep the existing volume.", expected: "Stay consistent.", review: "Check effort.", tradeoff: "Compare {{runEfficiency}}." };
    const phases = [{ objective: "Consider {{bikeEfficiency}}.", targets: { run: 60 }, commitments: [{ ...measure, ...(grouped ? { rationale } : rationale) }] }];
    const parsed = parseCandidateReply(JSON.stringify({ phases }), brief);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    expect(parsed.candidate.phases).toEqual([{ objective: `Consider ${brief.health.figures!.bikeEfficiency!.phrase}.`, targets: { run: 60 },
      commitments: [{ ...measure, ...rationale, tradeoff: `Compare ${brief.health.figures!.runEfficiency!.phrase}.` }] }]);
    expect(parsed.candidate.evidence).toMatchObject([
      { metric: "bikeEfficiency", field: "phases.0.objective" },
      { metric: "runEfficiency", field: "phases.0.commitments.0.tradeoff" },
    ]);
  });

  it("rejects figure tokens in decisions, ungrounded commitments and invalid minima even with a valid explanation", () => {
    const token = "{{runEfficiency}}";
    const commitment = { modality: "run", metric: "minutes", timing: "weekly", minimum: 50, why: token, expected: "Maintain.", review: "Check effort." };
    for (const proposal of [
      { phases: [{ targets: { run: token } }] },
      { phases: [{ raceFocus: { source: token, why: "Practice." } }] },
      { phases: [], doses: [{ minimum: { peakWeekMinutes: token } }] },
      ...[{ minimum: token }, { minimum: 0 }, { why: "{{unavailable}}" }, { metric: token }].map((change) =>
        ({ phases: [{ commitments: [{ ...commitment, ...change }] }] })),
    ]) {
      expect(parseCandidateReply(JSON.stringify({ ...proposal, tradeoffs: [token] }), brief)).toHaveProperty("errors");
    }
  });

  it("does not count an unverifiable trade-off as acknowledgement of a shortfall", () => {
    const commitment = { modality: "bike", metric: "minutes", timing: "weekly", minimum: 70, why: "Maintain.", expected: "Stay consistent.", review: "Check effort." };
    const phases = [{ commitments: [{ ...commitment, tradeoff: "Reduce based on {{bikeEfficiency}} and {{unknown}}." }] }];
    const parsed = parseCandidateReply(JSON.stringify({ phases }), brief);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    expect(parsed.candidate.phases[0]!.commitments).toEqual([commitment]);
    expect(parsed.candidate.evidence).toBeUndefined();
  });

  it("renders equal magnitudes with opposite signs in the same claim, naming both windows", () => {
    const tradeoffs = ["{{runEfficiency}}; {{bikeEfficiency}}."];
    const parsed = parseCandidateReply(JSON.stringify({ phases: [], tradeoffs }), brief);
    if ("errors" in parsed) throw new Error(parsed.errors.join());
    expect(parsed.candidate.tradeoffs?.[0]).toMatch(/running efficiency 15% below.*cycling efficiency 15% above/);
    expect(parsed.candidate.evidence).toMatchObject([
      { metric: "runEfficiency", value: -15, unit: "%", period: windows.recent, premise: expect.stringContaining(windows.before) },
      { metric: "bikeEfficiency", value: 15, unit: "%", period: windows.recent, premise: expect.stringContaining(windows.before) },
    ]);
  });

  it("limits each stage separately and rechecks the limit on storage", () => {
    const reader = renderer(brief, "staged");
    reader.render("{{runEfficiency}}".repeat(24), "assessment.priorities");
    reader.render("{{bikeEfficiency}}", "assessment.rationale");
    reader.render("{{bikeEfficiency}}", "tradeoffs.0");
    expect(reader.errors).toEqual([]);
    expect(storedSeasonEvidence.safeParse(reader.evidence).success).toBe(true);
    reader.render("{{bikeEfficiency}}", "assessment.strengths");
    expect(reader.errors).not.toHaveLength(0);
    expect(storedSeasonEvidence.safeParse([...reader.evidence, reader.evidence[0]]).success).toBe(false);
  });

  it("does not let another period, unavailable tier, injected table or malformed key establish a measurement", () => {
    const note = (summary: string) => JSON.stringify({ summary, questions: [], figures: brief.health.figures });
    expect(parseWeeklyNote(note("{{bikeEfficiency}}"), { kind: "weekly-note" })).toHaveProperty("errors");
    for (const token of ["{{bikeEfficiencyBefore}}", "{{health.figures.runEfficiency}}", "{{constructor}}", "{{{runEfficiency}}}", "{{runEfficiency}}".repeat(25)]) {
      expect(parseWeeklyNote(note(token), brief)).toHaveProperty("errors");
    }
    const noWindow = performanceFigures({ ...progress, response: { bestEfforts: [], efficiency: progress.response!.efficiency } });
    expect(noWindow.health).toEqual([]);
    const reader = renderer({ ...brief, training: brief.health });
    reader.render("{{bikeEfficiency}}", "reply");
    expect(reader.errors).not.toHaveLength(0);
  });
});
