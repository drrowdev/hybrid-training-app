import { describe, expect, it } from "vitest";
import { PARTS_RULE, planTask, reviewTask } from "./coach-prompts";

const task = { today: "2027-01-17", from: "2027-01-18", to: "2027-05-08", detailedWeekStarts: ["2027-01-18", "2027-01-25"] };

describe("coach task prompts", () => {
  it("asks for each session's exercises only when the task says so, in plans and reviews alike", () => {
    expect(planTask(task)).not.toContain(PARTS_RULE[0]);
    expect(planTask({ ...task, withParts: true })).toContain(PARTS_RULE[0]);
    expect(reviewTask({ ...task, currentPlan: "{}", withParts: true })).toContain(PARTS_RULE[0]);
    expect(reviewTask({ ...task, currentPlan: "{}" })).not.toContain(PARTS_RULE[0]);
  });
});
