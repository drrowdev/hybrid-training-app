import { describe, expect, it } from "vitest";
import { dated, named, retarget, type Aims, type Drafts } from "./drafts";

const empty: Drafts = { discuss: "", plan: "", adjust: "", next: "" };
const week = (date: string) => () => date;

describe("a question about one workout", () => {
  const prompt = "What is the purpose of Easy run on 11 Feb 2027?";
  const about = "Easy run, Thu 11 Feb 2027";

  it("names the workout once the prompt that named it is gone", () => {
    const sent = named(about, prompt, "Could I do this on a flat route?");
    expect(sent).toBe("Easy run, Thu 11 Feb 2027: Could I do this on a flat route?");
    expect(named(about, prompt, sent)).toBe(sent);
  });

  it("is sent as written while the prompt is still in it, and other messages are untouched", () => {
    expect(named(about, prompt, `${prompt} It is hilly here.`)).toBe(`${prompt} It is hilly here.`);
    expect(named(undefined, "", "How was my squat?")).toBe("How was my squat?");
  });
});

describe("a planning request left unsent while its week moves", () => {
  const drafts = { ...empty, next: "Keep Thursday free on 18 Feb" };
  const aims: Aims = { next: { week: "2027-02-15", prefill: "Plan next week" } };

  it("stays where it is while it still targets the week it was written for", () => {
    expect(retarget(drafts, aims, week("2027-02-15"))).toBeUndefined();
  });

  it("is kept as a message for that week and leaves the planning action empty", () => {
    const moved = retarget(drafts, aims, week("2027-02-22"))!;
    expect(moved.drafts).toEqual({ ...empty, discuss: drafts.next });
    expect(moved.aims).toEqual({ discuss: { week: "2027-02-15" } });
    expect(moved.moved).toEqual(["next"]);
    expect(retarget(moved.drafts, moved.aims, week("2027-02-22"))).toBeUndefined();
  });

  it("does not overwrite a message already being written", () => {
    const moved = retarget({ ...drafts, discuss: "How was my squat?", adjust: "Shorten Friday" },
      { ...aims, adjust: { week: "2027-02-08" } }, week("2027-02-22"))!;
    expect(moved.drafts).toEqual({ ...empty, discuss: "How was my squat?" });
    expect(moved.others).toEqual([
      { text: "Shorten Friday", action: "discuss", week: "2027-02-08" },
      { text: drafts.next, action: "discuss", week: "2027-02-15" },
    ]);
  });

  it("is sent with the week it was written for, named once", () => {
    const sent = dated("2027-02-08", "Move my ride to Friday.");
    expect(sent).toBe("Week of 8 Feb 2027: Move my ride to Friday.");
    expect(dated("2027-02-08", sent)).toBe(sent);
  });

  it("drops a request the athlete never edited", () => {
    const moved = retarget({ ...empty, next: "Plan next week" }, aims, week("2027-02-22"))!;
    expect(moved.drafts).toEqual(empty);
    expect(moved.others).toEqual([]);
  });
});
