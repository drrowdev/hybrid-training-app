import { describe, expect, it } from "vitest";
import { EXTERNAL_RUN_RULES, PARTS_RULE, PARTS_RULE_WITH_SPECIALISTS, REVIEW_SKELETON_RULES, SKELETON_RULES, coachSystemPrompt, planTask, reviewTask } from "./coach-prompts";
import { MAX_TASK_CHARS } from "./provider";

const task = { today: "2027-01-17", from: "2027-01-18", to: "2027-05-08", detailedWeekStarts: ["2027-01-18", "2027-01-25"] };

describe("coach task prompts", () => {
  it("requires current exercise authority across planning and review rather than carrying every logged lift forward", () => {
    for (const prompt of [coachSystemPrompt(false), coachSystemPrompt(true, ["review"], false, true, ["ride"])]) {
      expect(prompt).toContain("data.reportedOn");
      expect(prompt).toContain("still applicable request");
      expect(prompt).not.toMatch(/keep the lifts the athlete already logs|prescribed to stay|do not contradict them|use a light dose/i);
    }
  });

  it("asks for each session's exercises only when the task says so, in plans and reviews alike", () => {
    expect(planTask(task)).not.toContain(PARTS_RULE[0]);
    expect(planTask({ ...task, withParts: true })).toContain(PARTS_RULE[0]);
    expect(reviewTask({ ...task, withParts: true })).toContain(PARTS_RULE[0]);
    expect(reviewTask(task)).not.toContain(PARTS_RULE[0]);
  });

  it("leaves run sessions to the running specialist only when asked, in plans and reviews", () => {
    const text = planTask({ ...task, withParts: true, withSpecialists: true });
    expect(text).toContain(PARTS_RULE_WITH_SPECIALISTS[0]);
    expect(text).toContain("run sessions have no parts");
    expect(reviewTask({ ...task, withParts: true, withSpecialists: true })).toContain(PARTS_RULE_WITH_SPECIALISTS[0]);
    expect(coachSystemPrompt(true)).toContain("running specialist writes each run");
    expect(coachSystemPrompt(false)).not.toContain("running specialist");
    expect(planTask({ ...task, withParts: true })).not.toContain("running specialist");
  });

  it("tells the head coach not to write ramps for a main lift, which the application adds from the athlete's warm-up settings, and not to ask for one", () => {
    const prompt = coachSystemPrompt(true);
    expect(prompt).toContain("Do not write ramp sets for a main lift: the application adds the athlete's own warm-up ramp before every main lift when the session starts, from their warm-up settings.");
    expect(prompt).not.toMatch(/put one or two lighter sets of the same lift|Ramp a heavy lift in two or three sets/);
  });

  it("tells the head coach not to prescribe runs when another coach programs them", () => {
    expect(coachSystemPrompt(true, undefined, true)).toContain(EXTERNAL_RUN_RULES[0]);
    expect(coachSystemPrompt(true, undefined, true)).not.toContain("A running specialist writes each run");
    expect(coachSystemPrompt(true, ["review format"], true)).toContain("You never prescribe or change a run");
    expect(coachSystemPrompt(false, undefined, true)).not.toContain("Runna");
  });

  it("gives the rules about racing HYROX only to an athlete with a HYROX event, and every rule when the kinds are not known", () => {
    const all = coachSystemPrompt(false);
    expect(all).toContain("In HYROX Doubles");
    expect(coachSystemPrompt(false, undefined, false, false, undefined)).toBe(all);
    expect(coachSystemPrompt(false, undefined, false, false, ["hyrox", "ride"])).toBe(all);
    const ride = coachSystemPrompt(false, undefined, false, false, ["ride"]);
    expect(ride).not.toContain("In HYROX Doubles");
    expect(ride).not.toContain("eight stations");
    expect(ride).toContain("Respect every limitation");
    expect(coachSystemPrompt(true, ["review format"], false, false, ["general"])).not.toContain("In HYROX Doubles");
  });

  it("gives the coach the numbers about a ride event and what they assume, and no verdict on whether the athlete can do it", () => {
    const rules = SKELETON_RULES.join(" ");
    expect(rules).toContain("never say the athlete can or cannot prepare for it");
    expect(rules).toContain("athleteLongestRideMinutes");
    expect(rules).not.toMatch(/does not prepare|not adequately prepared|longRideEnough/);
  });

  it("keeps an event's own time out of the training hours and does not give it a length of its own", () => {
    const rules = SKELETON_RULES.join(" ");
    expect(rules).toContain("not part of the week's training minutes");
    expect(rules).toContain("a goal and not a length");
    expect(rules).not.toMatch(/\b90\b/);
  });

  it("names the other coach by what the athlete called it, and not by a name written into the rules", () => {
    expect(EXTERNAL_RUN_RULES.join(" ")).not.toMatch(/Runna/);
    expect(EXTERNAL_RUN_RULES.join(" ")).toContain("brief.training.programmedBy");
  });

  it("tells the head coach that what the athlete said is current, and that a run reserved for another coach is neither asked for nor prescribed", () => {
    const prompt = coachSystemPrompt(false, undefined, true);
    expect(prompt).toContain("never ask the athlete to change a setting or a record in the app");
    expect(prompt).toContain("an earlier injury is history");
    expect(prompt).toContain("you never ask the athlete for that plan or calendar");
    expect(prompt).toContain("brief.training.runs");
  });

  it("tells the head coach the application sets the volume, and where to list a week that differs, only when it does", () => {
    for (const rule of SKELETON_RULES) expect(coachSystemPrompt(false, undefined, false, true)).toContain(rule);
    expect(coachSystemPrompt(false, ["review format"], false, true)).toContain(REVIEW_SKELETON_RULES[0]);
    expect(coachSystemPrompt(false)).not.toContain("brief.training.skeleton");
    expect(coachSystemPrompt(true, undefined, true, true)).toContain("under the other coach");
    expect(coachSystemPrompt(true, undefined, false, true)).not.toContain("under the other coach");
  });

  it("leaves the size of a taper to the skeleton when the application sets the volume", () => {
    expect(planTask(task)).toContain("at least 20% below");
    expect(planTask({ ...task, withSkeleton: true })).not.toContain("at least 20% below");
    expect(planTask({ ...task, withSkeleton: true })).toContain("no gaps and no overlaps");
  });

  it("keeps every task short enough for the provider to send whole, so no instruction is cut off", () => {
    const weeks = Array.from({ length: 12 }, (_, index) => `2027-01-${String(index + 4).padStart(2, "0")}`);
    for (const text of [planTask({ ...task, detailedWeekStarts: weeks, withParts: true }), reviewTask({ ...task, detailedWeekStarts: weeks, withParts: true }), planTask({ ...task, detailedWeekStarts: weeks, withParts: true, withSpecialists: true }), reviewTask({ ...task, detailedWeekStarts: weeks, withParts: true, withSpecialists: true })]) {
      expect(text.length).toBeLessThan(MAX_TASK_CHARS);
    }
  });
});
