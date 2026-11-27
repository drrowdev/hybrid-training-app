/**
 * What proposeSeason gives back when a check of the weeks refuses what the coach wrote. The checks clamp a real proposal to the cited bounds first and so almost never refuse one, so the refusal is stood in for here.
 */
import { describe, expect, it, vi } from "vitest";
import { headOf, phasesFrom } from "./accepted-roadmap";
import type { CoachState } from "./coach-state";
import { intake, roadmap } from "./reply-fixtures";
import { proposeSeason } from "./season-proposal";
import { syntheticExport } from "./synthetic-athlete";
import type { Ask } from "./week-run";

const reviseRoadmap = vi.fn();
vi.mock("./accepted-roadmap", async (importOriginal) => ({ ...(await importOriginal<typeof import("./accepted-roadmap")>()), reviseRoadmap: (...args: unknown[]) => reviseRoadmap(...args) }));

const raw = syntheticExport({ asOf: "2027-01-24" });
const state: CoachState = { intake, roadmap, shared: true };
const CHANGE = "Ease the first phase.";
const first = phasesFrom(headOf(roadmap.roadmap).intents, headOf(roadmap.roadmap).facts.start)[0]!;
const ask: Ask = async () => ({ text: JSON.stringify({ id: "c2", phases: [{ ...first, objective: "Ease in." }], tradeoffs: ["Because."] }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never });
const day = (ymd: string) => `d:${ymd.slice(5)}`;

describe("a change a check of the weeks refuses when it is proposed", () => {
  it("comes back refused with a card for the athlete when a check made the refusal", async () => {
    reviseRoadmap.mockReturnValue({ committed: false, reason: "failed", detail: ["progression/acute: week 2027-02-01 is 1.6 times the mean."] });
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day });
    if (result.status !== "refused") throw new Error(`not refused: ${result.status}`);
    expect(result.proposal?.preview).toMatchObject({ title: "Can't apply", blocked: "week d:02-01 is 1.6 times the mean.", ahead: null });
    expect(result.proposal?.suggestion).toBe(CHANGE);
    expect(result.costUsd).toBe(0.1);
  });

  it("comes back refused with nothing to show when no check made it", async () => {
    reviseRoadmap.mockReturnValue({ committed: false, reason: "failed", detail: ["a phase ends before it starts"] });
    const result = await proposeSeason({ raw, state, suggestion: CHANGE, ask, day });
    expect(result).toMatchObject({ status: "refused", reasons: ["a phase ends before it starts"] });
    expect((result as { proposal?: unknown }).proposal).toBeUndefined();
  });
});
