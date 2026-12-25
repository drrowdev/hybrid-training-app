import { describe, expect, it } from "vitest";
import { figures, performanceFigures, renderer, storedSeasonEvidence } from "./figure";
import type { ModalityProgress } from "./modality-progress";
import { parseCandidateReply } from "./roadmap-ask";
import { assumptionsOf, MAX_ASSUMPTION_CHARS } from "./season-state";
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
    expect(assumptionsOf(parsed.candidate.assumptions)).toEqual(parsed.candidate.assumptions);
    const longer = parseCandidateReply(JSON.stringify({ phases: [], assumptions: [assumptions[0]!.repeat(2)] }), brief);
    if ("errors" in longer) throw new Error(longer.errors.join());
    expect(longer.candidate.assumptions).toEqual([parsed.candidate.assumptions![0]!.repeat(2)]);
    expect(assumptionsOf(longer.candidate.assumptions)).toEqual(longer.candidate.assumptions);
    expect(parseCandidateReply(JSON.stringify({ phases: [], assumptions: ["x".repeat(MAX_ASSUMPTION_CHARS) + "{{runEfficiency}}"] }), brief)).toHaveProperty("errors");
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
