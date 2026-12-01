import { describe, expect, it } from "vitest";
import { imageOutcomeOf } from "./coach-view";
import { fitSize, IMAGE_MAX_EDGE, withImageText } from "./image-fit";
import { MAX_REPLY_CHARS } from "@/lib/coach/reply-limits";

describe("the size an image is sent at", () => {
  it("keeps an image whose longer side is within the limit, and scales a larger one down to it with its shape kept", () => {
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(IMAGE_MAX_EDGE, 900)).toEqual({ width: IMAGE_MAX_EDGE, height: 900 });
    expect(fitSize(IMAGE_MAX_EDGE + 1, 900).width).toBe(IMAGE_MAX_EDGE);
    expect(fitSize(3600, 1800)).toEqual({ width: 1800, height: 900 });
    expect(fitSize(1000, 4000)).toEqual({ width: 450, height: 1800 });
    expect(fitSize(4000, 1000, 400)).toEqual({ width: 400, height: 100 });
  });

  it("is a pixel at least, whatever it is given", () => {
    expect(fitSize(0, 0)).toEqual({ width: 1, height: 1 });
    expect(fitSize(Number.NaN, 5)).toEqual({ width: 1, height: 1 });
    expect(fitSize(10_000, 1)).toEqual({ width: 1800, height: 1 });
  });
});

describe("the words read from an image, in the field", () => {
  it("are the field when it was empty, and a line after what was written when it was not", () => {
    expect(withImageText("", "Squat 3x5")).toBe("Squat 3x5");
    expect(withImageText("  \n", "  Squat 3x5\n")).toBe("Squat 3x5");
    expect(withImageText("I did this today:", "Squat 3x5")).toBe("I did this today:\nSquat 3x5");
    expect(withImageText("Earlier words.  \n\n", "Squat 3x5")).toBe("Earlier words.\nSquat 3x5");
  });

  it("are refused, and the field left as it was, when together they are more than one message holds", () => {
    expect(withImageText("", "x".repeat(MAX_REPLY_CHARS))).toHaveLength(MAX_REPLY_CHARS);
    expect(withImageText("", "x".repeat(MAX_REPLY_CHARS + 1))).toBeNull();
    expect(withImageText("y".repeat(10), "x".repeat(MAX_REPLY_CHARS - 11))).toHaveLength(MAX_REPLY_CHARS);
    expect(withImageText("y".repeat(10), "x".repeat(MAX_REPLY_CHARS - 10))).toBeNull();
  });
});

describe("what the page does with the answer to an image", () => {
  const resumes = "1 Jan";
  const out = (status: number, body: unknown) => imageOutcomeOf(status, body, resumes);

  it("puts the words in the field when they were read, and says there is no workout when there were none", () => {
    expect(out(200, { kind: "read", text: "Squat 3x5" })).toEqual({ ok: true, text: "Squat 3x5" });
    for (const body of [{ kind: "nothing" }, { kind: "read", text: "  " }, { kind: "read" }]) expect(out(200, body), JSON.stringify(body)).toMatchObject({ ok: false });
    expect(out(200, { kind: "nothing" })).toEqual(out(200, { kind: "read", text: "" }));
  });

  it("says in one line why nothing was read, and a different line for each thing the athlete can act on", () => {
    const lines = [out(200, { kind: "too_long" }), out(413, { kind: "too_large" }), out(400, { kind: "invalid" }), out(200, { kind: "failed", code: "timeout" }), out(200, { kind: "failed", code: "over_budget" }), out(200, { kind: "failed", code: "http" }), out(401, null), out(200, { kind: "not_set_up" }), out(200, { kind: "no_coach" })]
      .map((outcome) => (outcome.ok ? "" : outcome.notice));
    expect(lines.every((line) => line !== "")).toBe(true);
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines[4]).toContain(resumes);
  });

  it("does not take an answer it does not know, or none, for words", () => {
    for (const [status, body] of [[500, null], [200, { kind: "somethingelse" }], [200, "x"], [200, null]] as const) expect(out(status, body), JSON.stringify(body)).toMatchObject({ ok: false });
  });
});
