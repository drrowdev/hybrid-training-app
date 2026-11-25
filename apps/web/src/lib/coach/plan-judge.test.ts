import { describe, expect, it } from "vitest";
import { judgeTask, parseJudge } from "./plan-judge";
import { MAX_TASK_CHARS } from "./provider";

const report = { scores: { safety: 4 }, problems: [{ severity: "high", criterion: "safety", where: "Mon", issue: "x", fix: "y" }], verdict: "Revise." };

describe("plan reviewer", () => {
  it("reads a well-formed reply and reports anything else instead of repairing it", () => {
    expect(parseJudge(JSON.stringify(report))).toEqual(report);
    expect(parseJudge("not json")).toEqual({ error: "The reply is not JSON." });
    expect(parseJudge(JSON.stringify({ ...report, problems: [{ severity: "urgent" }] }))).toEqual({ error: "problems is malformed." });
    expect(parseJudge(JSON.stringify({ ...report, scores: { safety: "high" } }))).toEqual({ error: "scores is not a map of numbers." });
  });

  it("asks in a task the provider will send whole", () => {
    expect(judgeTask().length).toBeLessThan(MAX_TASK_CHARS);
  });
});
